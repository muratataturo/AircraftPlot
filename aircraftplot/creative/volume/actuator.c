// Independent full-domain MAC implementation for the interactive rotor study.
// Coordinates and time are scaled by the motor diagonal and induced velocity.
// A single instance accepts one setup, has a fixed memory bound and no imports.
#include <stddef.h>
#include <stdint.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define absd __builtin_fabs
#define finite __builtin_isfinite
#define floor __builtin_floor
#define PI 3.14159265358979323846

void *memset(void *dst, int c, size_t size) {
  for (size_t k = 0; k < size; ++k) ((unsigned char *)dst)[k] = (unsigned char)c;
  return dst;
}

void *memcpy(void *dst, const void *src, size_t size) {
  for (size_t k = 0; k < size; ++k) ((unsigned char *)dst)[k] = ((const unsigned char *)src)[k];
  return dst;
}

enum {
  SIDE = 42, DEPTH = 72, NODES = 55000, ACTIVE = 16000,
  PAD = (SIDE + 1) * (SIDE + 1) * (DEPTH + 1),
  CELLS = SIDE * SIDE * DEPTH
};

static int dims[3], stride[3], up, n, nz, nodes, ready, failed;
static double diameter, h, h3, viscosity, bias, safety, stop, window, ramp, penalty;
static double source[PAD], u[3][PAD], rate[3][PAD], prev[3][PAD];
static double avg[4][PAD], pressure[CELLS], tri[CELLS], work[CELLS], buffer[PAD];
static double basis[SIDE][SIDE], inverse[SIDE][SIDE];
static double points[NODES][4], reactions[NODES][3];
static int jumps[27];
typedef struct { int center; double w[27]; } Row;
static Row rows[3][ACTIVE];
static int indices[PAD], used[3];
static double time_now, dt_old, previous[3], impulse[3], total, limit, peak_div, peak_flux, peak_error;
static int steps;
static double report[22];

static inline double maximum(double a, double b) { return a > b ? a : b; }
static inline double minimum(double a, double b) { return a < b ? a : b; }
static inline int index3(int i, int j, int k) { return i * stride[0] + j * stride[1] + k; }

// Reduce to +/- pi/2, then evaluate sin(pi x) without a host math import.
static double sinpi(double x) {
  x -= 2.0 * floor((x + 1.0) / 2.0);
  if (x > 0.5) x = 1 - x;
  if (x < -0.5) x = -1 - x;
  double y = x * PI, r = 1.0;
  for (int k = 11; k > 0; --k) r = 1 - (y * y / ((2*k)*(2*k+1))) * r;
  return y * r;
}

// Uniform circular actuators. First normalize sampled area, then spread it
// with weights [1/4, 1/2, 1/4] to faces at one spacing either side and at s=0.
static int disks(void) {
  double area = 0.0;
  const double center = __builtin_sqrt(0.125), r2 = 0.25 * diameter * diameter;
  for (int i = 0; i < n; ++i) {
    for (int j = 0; j < n; ++j) {
      double x = (i + 0.5 - n/2) * h, y = (j + 0.5 - n/2) * h;
      int count = 0;
      for (int a = 0; a < 12; ++a) {
        double rx = absd(x + (a - 5.5) * (h / 12)) - center;
        for (int b = 0; b < 12; ++b) {
          double ry = absd(y + (b - 5.5) * (h / 12)) - center;
          count += rx*rx + ry*ry < r2;
        }
      }
      source[index3(i,j,up)] = count;
      area += count;
    }
  }
  if (area <= 0) return -2;
  total = 2 * PI * diameter * diameter;
  double scale = total / (area * h3);
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int k = index3(i,j,up);
      source[k-1] = source[k+1] = 0.25 * source[k] * scale;
      source[k] *= 0.5 * scale;
    }
  return 0;
}

static int weights(int a, int node, int id[8], double w[8]) {
  int corner[3];
  double f[3];
  for (int b = 0; b < 3; ++b) {
    double t = (points[node][b] + (b == 2 ? up : n/2) * h) / h - (b != a ? 0.5 : 0);
    if (!(t >= 1 && t < dims[b] + (a == b) - 2)) return -3;
    corner[b] = (int)floor(t);
    f[b] = t - corner[b];
  }
  for (int q = 0; q < 8; ++q) {
    int i = q >> 2, j = (q >> 1) & 1, k = q & 1;
    id[q] = index3(corner[0]+i,corner[1]+j,corner[2]+k);
    w[q] = (i ? f[0] : 1-f[0]) * (j ? f[1] : 1-f[1]) * (k ? f[2] : 1-f[2]);
  }
  return 0;
}

// H^T V H has at most 27 entries per occupied face. Preassemble only their
// rows. The row sum bounds the rate of decay of a linear resistance source.
static int immerse(void) {
  int pattern[8][8];
  for (int r = 0; r < 27; ++r) jumps[r] = index3(r/9-1,(r/3)%3-1,r%3-1);
  for (int p = 0; p < 8; ++p)
    for (int q = 0; q < 8; ++q)
      pattern[p][q] = 13 + 9*((q>>2)-(p>>2)) + 3*(((q>>1)&1)-((p>>1)&1)) + (q&1)-(p&1);
  for (int a = 0; a < 3; ++a) {
    memset(indices,0,sizeof(indices));
    for (int node = 0; node < nodes; ++node) {
      double v = points[node][3];
      if (!(v > 0 && v < 10)) return -3;
      int id[8];
      double w[8];
      if (weights(a,node,id,w) < 0) return -3;
      for (int p = 0; p < 8; ++p) {
        if (!indices[id[p]]) {
          if (used[a] >= ACTIVE) return -4;
          indices[id[p]] = ++used[a];
        }
        Row *row = &rows[a][indices[id[p]]-1];
        row->center = id[p];
        double c = w[p] * (v * (penalty / h3));
        for (int q = 0; q < 8; ++q) row->w[pattern[p][q]] += c * w[q];
      }
    }
    for (int i = 0; i < used[a]; ++i) {
      double sum = 0;
      for (int j = 0; j < 27; ++j) sum += rows[a][i].w[j];
      limit = maximum(limit,sum);
    }
  }
  return 0;
}

static double resistance(void) {
  double drag = 0;
  for (int a = 0; a < 3; ++a) {
    for (int i = 0; i < used[a]; ++i) {
      const Row *row = &rows[a][i];
      const double *v = &u[a][row->center];
      double q = 0;
      for (int j = 0; j < 27; ++j) q += row->w[j] * v[jumps[j]];
      rate[a][row->center] -= q;
      if (a == 2) drag += q;
    }
  }
  return drag * h3;
}

// The three face grids share a padded layout. Advect only across interior
// edges and use zero normal derivatives of the transported quantity at open
// faces. A normal velocity has a half-cell control volume at either end.
static inline double flux(double s, double l, double r, double visc) {
  return 0.5 * s * (l+r) - (visc + 0.5*bias*absd(s)) * (r-l);
}

static void transport(int a) {
  const double *q = u[a];
  double *r = rate[a];
  int dx = n + (a == 0), dy = n + (a == 1), dz = nz + (a == 2);
  int step = stride[a];
  double diff = viscosity / h;
  for (int i = 0; i < dx; ++i)
    for (int j = 0; j < dy; ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < dz; ++k, ++p) {
        int axis = a == 0 ? i : a == 1 ? j : k;
        double l = axis ? flux(0.5*(q[p-step]+q[p]),q[p-step],q[p],diff) : q[p]*q[p];
        double h0 = axis < dims[a] ? flux(0.5*(q[p]+q[p+step]),q[p],q[p+step],diff) : q[p]*q[p];
        r[p] = axis == 0 || axis == dims[a] ? 2*(l-h0) : l-h0;
      }
    }
  for (int b = 0; b < 3; ++b) {
    if (a == b) continue;
    const double *v = u[b];
    int jump = stride[b];
    for (int i = 0; i < dx; ++i)
      for (int j = 0; j < dy; ++j) {
        int p = index3(i,j,0);
        for (int k = 0; k < dz; ++k, ++p) {
          int axis = a == 0 ? i : a == 1 ? j : k;
          int cross = b == 0 ? i : b == 1 ? j : k;
          // Interpolate v at each of the two b-normal faces of u_a.
          int low = p - (axis > 0 ? step : 0);
          int high = p - (axis == dims[a] ? step : 0);
          double s0 = 0.5 * (v[low] + v[high]);
          double s1 = 0.5 * (v[low+jump] + v[high+jump]);
          double l = cross ? flux(s0,q[p-jump],q[p],diff) : s0*q[p];
          double h0 = cross+1 < dims[b] ? flux(s1,q[p],q[p+jump],diff) : s1*q[p];
          r[p] += l-h0;
        }
      }
  }
  for (int i = 0; i < dx; ++i)
    for (int j = 0; j < dy; ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < dz; ++k, ++p) r[p] /= h;
    }
}

// Integrate the outgoing downward momentum independently of the flux loops.
static double outgoing(void) {
  const double *w = u[2];
  double q = 0;
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      q += w[p+nz]*w[p+nz]-w[p]*w[p];
    }
  for (int a = 0; a < 2; ++a) {
    const double *v = u[a];
    int da = stride[a], db = stride[1-a];
    for (int j = 0; j < n; ++j) {
      for (int k = 0; k < nz; ++k) {
        int low = j*db + k, high = low + n*da;
        q += 0.5*(v[high]*(w[high-da]+w[high-da+1])-v[low]*(w[low]+w[low+1]));
      }
    }
  }
  return q*h*h;
}

static double momentum(void) {
  double q = 0;
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      q += 0.5*(u[2][p] + u[2][p+nz]);
      for (int k = 1; k < nz; ++k) q += u[2][p+k];
    }
  return q*h3;
}

// Orthogonal DST-II on transverse pressure lines and an exact tridiagonal
// solve downstream. The ambient pressure is zero at each outer face. Thus
// the first and last diagonal entries of -h^2 L_z are three, not two.
static void factors(void) {
  double eig[SIDE];
  for (int i = 0; i < n; ++i) {
    double t = 2*sinpi((i+1)/(2.0*n));
    eig[i] = t*t;
    double scale = __builtin_sqrt((i == n-1 ? 1.0 : 2.0)/n);
    for (int j = 0; j < n/2; ++j) {
      double a = scale * sinpi((j+0.5)*(i+1)/n);
      basis[i][j] = inverse[j][i] = a;
      basis[i][n-1-j] = inverse[n-1-j][i] = i%2 ? -a : a;
    }
  }
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      double base = 2 + eig[i] + eig[j];
      double v = 0;
      for (int k = 0; k < nz; ++k) {
        v = 1.0/(base + (k == 0 || k == nz-1) - v);
        tri[(i*n+j)*nz+k] = v;
      }
    }
}

// Along one set of transverse lines at once, leaving z contiguous. Symmetric
// and antisymmetric pairs share half the operations of a dense transform.
static void transform(double *restrict out, const double *restrict in, int axis, int back) {
  int step = axis ? nz : n*nz, gap = axis ? n*nz : nz;
  double line[SIDE][DEPTH];
  int half = n/2;
  for (int s = 0; s < n; ++s) {
    for (int j = 0; j < half; ++j) {
      const double *lo = in + s*gap + (back ? 2*j : j)*step;
      const double *hi = in + s*gap + (back ? 2*j+1 : n-1-j)*step;
      for (int k = 0; k < nz; ++k) {
        line[j][k] = back ? lo[k] : lo[k] + hi[k];
        line[j+half][k] = back ? hi[k] : lo[k] - hi[k];
      }
    }
    for (int i = 0; i < half; ++i) {
      double *first = out + s*gap + (back ? i : 2*i)*step;
      double *second = out + s*gap + (back ? n-1-i : 2*i+1)*step;
      for (int k = 0; k < nz; ++k) first[k] = second[k] = 0;
      for (int j = 0; j < half; ++j) {
        double a = back ? inverse[i][2*j] : basis[2*i][j];
        double b = back ? inverse[i][2*j+1] : basis[2*i+1][j];
        for (int k = 0; k < nz; ++k) {
          first[k] += a * line[j][k];
          second[k] += b * line[j+half][k];
        }
      }
      if (back) {
        for (int k = 0; k < nz; ++k) {
          double a = first[k], b = second[k];
          first[k] = a+b;
          second[k] = a-b;
        }
      }
    }
  }
}

static inline double net(int p) {
  return (u[0][p+stride[0]]-u[0][p]) + (u[1][p+stride[1]]-u[1][p]) + (u[2][p+1]-u[2][p]);
}

static void project(void) {
  // Store the pressure impulse scaled by 1/h until velocity is projected.
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < nz; ++k) pressure[(i*n+j)*nz+k] = -net(p+k);
    }
  transform(work,pressure,0,0);
  transform(pressure,work,1,0);
  for (int p = 0; p < n*n*nz; p+=nz) {
    pressure[p] *= tri[p];
    for (int k = 1; k < nz; ++k)
      pressure[p+k] = tri[p+k]*(pressure[p+k]+pressure[p+k-1]);
    for (int k = nz-2; k >= 0; --k) pressure[p+k] += tri[p+k]*pressure[p+k+1];
  }
  transform(work,pressure,1,1);
  transform(pressure,work,0,1);
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      int v = (i*n+j)*nz;
      for (int k = 0; k < nz; ++k) {
        double q = pressure[v+k];
        u[0][p+k] -= i ? q-pressure[v+k-n*nz] : 2*q;
        u[1][p+k] -= j ? q-pressure[v+k-nz] : 2*q;
        u[2][p+k] -= k ? q-pressure[v+k-1] : 2*q;
        if (i+1 == n) u[0][p+k+stride[0]] += 2*q;
        if (j+1 == n) u[1][p+k+stride[1]] += 2*q;
      }
      u[2][p+nz] += 2*pressure[v+nz-1];
    }
}

static double disk_speed(const double *v) {
  double q = 0;
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,up);
      for (int k = p-1; k <= p+1; ++k) q += v[k] * source[k];
    }
  return q*h3/total;
}

static int observe(double drag) {
  double div = 0, flux_sum = 0;
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < nz; ++k) {
        double v = net(p+k);
        flux_sum += v;
        div = maximum(div,absd(v));
      }
    }
  double m = momentum(), residual = (m-impulse[0]+impulse[1]+impulse[2])/total;
  peak_div = maximum(peak_div,div/h);
  peak_flux = maximum(peak_flux,absd(flux_sum)*h*h);
  peak_error = maximum(peak_error,absd(residual));
  if (!(peak_div < 1e-8 && peak_flux < 1e-8 && peak_error < 1e-8 && finite(m))) return -6;
  report[0] = time_now;
  report[1] = steps;
  report[2] = dt_old;
  report[3] = total;
  report[4] = limit;
  report[5] = peak_div;
  report[6] = peak_flux;
  report[7] = peak_error;
  report[8] = impulse[0];
  report[9] = impulse[1];
  report[10] = impulse[2];
  report[11] = m;
  report[12] = disk_speed(u[2]);
  report[13] = drag/total;
  report[14] = outgoing()/total;
  return 0;
}

static int advance(void) {
  int size = stride[0]*(n+1);
  double bound = 0;
  for (int a = 0; a < 3; ++a) {
    double v = 0;
    for (int i = 0; i < size; ++i) v = maximum(v,absd(u[a][i]));
    bound += v;
  }
  if (!(bound <= 25.0)) return -5;
  double dt = safety*h/(maximum(2.0,(1.0+bias)*bound) + 8.0*viscosity/h + h*limit);
  dt = minimum(dt,stop-time_now);
  if (steps) dt = minimum(dt,1.1*dt_old);
  for (int a = 0; a < 3; ++a) transport(a);
  double f = time_now >= ramp ? 1.0 : 0.5-0.5*sinpi(0.5+time_now/ramp);
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,up);
      for (int k = p-1; k <= p+1; ++k) rate[2][k] += f*source[k];
    }
  double drag = resistance();
  double rates[] = {f*total,drag,outgoing()};
  double b = steps ? 0.5*dt/dt_old : 0.0;
  for (int a = 0; a < 3; ++a) {
    impulse[a] += dt*(rates[a]+b*(rates[a]-previous[a]));
    previous[a] = rates[a];
    for (int p = 0; p < size; ++p) {
      u[a][p] += dt*((1+b)*rate[a][p]-b*prev[a][p]);
      prev[a][p] = rate[a][p];
    }
  }
  dt_old = dt;
  project();
  steps++;
  time_now += dt;
  double weight = minimum(dt,time_now-(stop-window));
  if (weight > 0) {
    for (int a = 0; a < 3; ++a)
      for (int p = 0; p < size; ++p) avg[a][p] += weight*u[a][p];
    for (int p = 0; p < n*n*nz; ++p) avg[3][p] += weight*(h/dt)*pressure[p];
  }
  if (steps == 1 || steps%20 == 0 || time_now >= stop-1e-12) return observe(drag);
  return 0;
}

static int finalize(void) {
  int size = stride[0]*(n+1);
  for (int a = 0; a < 4; ++a)
    for (int p = 0; p < size; ++p) {
      avg[a][p] /= window;
      if (!finite(avg[a][p])) return -5;
    }
  double loss = 0, slip = 0, volume = 0;
  for (int node = 0; node < nodes; ++node) {
    double v = points[node][3];
    volume += v;
    for (int a = 0; a < 3; ++a) {
      int id[8];
      double w[8], q = 0;
      if (weights(a,node,id,w) < 0) return -3;
      for (int j = 0; j < 8; ++j) q += w[j]*avg[a][id[j]];
      reactions[node][a] = v*penalty*q;
      slip += v*q*q;
    }
    loss += reactions[node][2];
  }
  report[15] = disk_speed(avg[2]);
  report[16] = loss/total;
  report[17] = nodes ? __builtin_sqrt(slip/volume) : 0;
  report[18] = slip*penalty;
  report[19] = volume;
  report[20] = dt_old;
  double maxdiv = 0;
  for (int i = 0; i < n; ++i)
    for (int j = 0; j < n; ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < nz; ++k, ++p) {
        double q = 0;
        for (int a = 0; a < 3; ++a) q += avg[a][p+stride[a]]-avg[a][p];
        maxdiv = maximum(maxdiv,absd(q));
      }
    }
  report[21] = maxdiv/h;
  if (!(report[21] < 1e-8 && report[15] > 0 && report[16] > -0.2 && report[16] < 0.75))
    return -6;
  return 1;
}

EXPORT(coordinates) uintptr_t coordinates(void) { return (uintptr_t)points; }
EXPORT(stats) uintptr_t stats(void) { return (uintptr_t)report; }

EXPORT(start) int start(int resolution, int side, int before, int after,
                        double ratio, double nu, double upwind, double cfl, double end,
                        double mean, double startup, double resistance_rate, int nn) {
  if (ready || failed) return -1;
  failed = 1;
  if (resolution < 4 || resolution > 16 || side < resolution || side > SIDE/2 ||
      before < resolution || before > DEPTH/2 || after < resolution ||
      after > DEPTH-before || nn < 0 || nn > NODES ||
      !(ratio >= 0.16 && ratio <= __builtin_sqrt(0.5) &&
        nu >= 0.001 && nu <= 0.1 && upwind >= 0 && upwind <= 1 && cfl >= 0.05 && cfl <= 0.8 &&
        startup >= 0 && mean > 0 && startup+mean <= end && end <= 100 &&
        resistance_rate > 0 && resistance_rate <= 1000)) return -1;
  n = dims[0] = dims[1] = 2*side;
  nz = dims[2] = before+after;
  stride[2] = 1;
  stride[1] = nz+1;
  stride[0] = (n+1)*(nz+1);
  up = before;
  h = 1.0/resolution;
  h3 = h*h*h;
  diameter = ratio;
  viscosity = nu;
  bias = upwind;
  safety = cfl;
  stop = end;
  window = mean;
  ramp = startup;
  penalty = resistance_rate;
  nodes = nn;
  int code = disks();
  if (code < 0) return code;
  code = immerse();
  if (code < 0) return code;
  factors();
  ready = 1;
  failed = 0;
  return 0;
}

EXPORT(run) int run(int count) {
  if (!ready || failed || count < 1 || count > 10000) return -1;
  if (ready == 2) return 1;
  failed = 1;
  for (int k = 0; k < count; ++k) {
    if (steps >= 120000) return -7;
    int code = advance();
    if (code < 0) return code;
    if (time_now >= stop-1e-12) {
      code = finalize();
      if (code < 0) return code;
      ready = 2;
      break;
    }
  }
  failed = 0;
  return ready-1;
}

// Copy one staggered component to C-order contiguous storage. The caller
// must copy the view before requesting another velocity component.
EXPORT(field) uintptr_t field(int key) {
  if (ready != 2 || failed || key < 0 || key > 8) return 0;
  if (key == 3) return (uintptr_t)avg[3];
  if (key == 4) return (uintptr_t)reactions;
  int a = key == 8 ? 2 : key >= 5 ? key-5 : key;
  const double *v = key == 8 ? source : key >= 5 ? u[a] : avg[a];
  int count = 0;
  for (int i = 0; i < n+(a==0); ++i)
    for (int j = 0; j < n+(a==1); ++j) {
      int p = index3(i,j,0);
      for (int k = 0; k < nz+(a==2); ++k) buffer[count++] = v[p+k];
    }
  return (uintptr_t)buffer;
}
