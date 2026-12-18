// Steady ideal-gas Euler equations on vertex-centred median-dual tetrahedra.
// An instance owns one immutable grid, one flow and no external resources.
#include <stddef.h>
#include <stdint.h>
#define EXPORT(name) __attribute__((export_name(#name)))
#define sqrt __builtin_sqrt
#define fabs __builtin_fabs
#define finite __builtin_isfinite
static inline double fmax(double a, double b) { return a > b ? a : b; }
static inline double fmin(double a, double b) { return a < b ? a : b; }
void *memset(void *dst, int c, size_t n) {
  for (size_t i = 0; i < n; i++)
    ((unsigned char *)dst)[i] = (unsigned char)c;
  return dst;
}
void *memcpy(void *dst, const void *src, size_t n) {
  for (size_t i = 0; i < n; i++)
    ((unsigned char *)dst)[i] = ((const unsigned char *)src)[i];
  return dst;
}
#define MIB 1048576u
#define MAX_BYTES (192u * MIB)
extern unsigned char __heap_base;
static uintptr_t cursor;
static unsigned char *buffer;
static size_t length;
static int ready, failed;
static void *request(size_t n, size_t w) {
  if (!n || !w || n > MAX_BYTES / w)
    return NULL;
  uintptr_t begin = (cursor + 15u) & ~15u;
  if (begin > MAX_BYTES - n * w)
    return NULL;
  uintptr_t end = begin + n * w;
  size_t pages = (end + 65535u) >> 16, now = __builtin_wasm_memory_size(0);
  if (pages > now && __builtin_wasm_memory_grow(0, pages - now) == (size_t)-1)
    return NULL;
  cursor = end;
  // The arena grows monotonically over fresh, zero-initialised WebAssembly
  // memory.
  return (void *)begin;
}
EXPORT(input) uintptr_t input(int bytes) {
  if (cursor || bytes < 96 || bytes > 16 * (int)MIB)
    return 0;
  cursor = (uintptr_t)&__heap_base;
  length = bytes;
  buffer = request(bytes, 1);
  return (uintptr_t)buffer;
}
#define NEW(t, n) ((t *)request(n, sizeof(t)))
static double state[32];
EXPORT(metrics) uintptr_t metrics(void) { return (uintptr_t)state; }
#define MAX_STEPS 4800
#define LAG 24
static double past[LAG][3];
static int mode;
static int NT, NB;

static uint32_t *tet, *skin;
static double reference_length;
static double *result;
static double ca, sa, cb, sb;

typedef struct {
  double x, y, z;
} Vec;
typedef struct {
  double d;
  Vec m;
  double e;
} Conserved;
typedef struct {
  double d;
  Vec v;
  double p, h, c;
} Primitive;
typedef struct {
  Vec n;
  double area, rate;
  int j;
} Edge;
typedef struct {
  Conserved u, r, correction;
  Primitive w;
  Vec x, normal;
  double volume, denominator, local, wallCp;
  int wall;
} Point;
typedef struct {
  int k;
  Vec n;
  double area;
} Boundary;
static int N, E, NW, NF, *first;
static Point *nodes;
static Edge *edges;
static Boundary *wall, *outside;
static Primitive infinity;
static double area, M;
static double initial, rms, cl, cd, cy, residual_max, max_m, min_p, total_mass;
static int updates;

static inline Vec sum(Vec a, Vec b) {
  return (Vec){a.x + b.x, a.y + b.y, a.z + b.z};
}
static inline Vec sub(Vec a, Vec b) {
  return (Vec){a.x - b.x, a.y - b.y, a.z - b.z};
}
static inline Vec mul(Vec a, double f) {
  return (Vec){a.x * f, a.y * f, a.z * f};
}
static inline double dot(Vec a, Vec b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
static inline double norm(Vec a) { return sqrt(dot(a, a)); }
static inline Vec tangent(Vec a, Vec n) { return sub(a, mul(n, dot(a, n))); }
static inline Conserved add(Conserved a, Conserved b) {
  return (Conserved){a.d + b.d, sum(a.m, b.m), a.e + b.e};
}
static inline Conserved minus(Conserved a, Conserved b) {
  return (Conserved){a.d - b.d, sub(a.m, b.m), a.e - b.e};
}
static inline Conserved times(Conserved a, double f) {
  return (Conserved){a.d * f, mul(a.m, f), a.e * f};
}
static inline double pof(Conserved u) {
  return 0.4 * (u.e - .5 * dot(u.m, u.m) / u.d);
}
static inline Primitive primitive(Conserved a) {
  double p = pof(a);
  return (Primitive){a.d, mul(a.m, 1 / a.d), p, (a.e + p) / a.d,
                     sqrt(1.4 * p / a.d)};
}
static inline Conserved conservative(double d, Vec v, double p) {
  return (Conserved){d, mul(v, d), p * 2.5 + .5 * d * dot(v, v)};
}
static inline Conserved toU(Primitive w) {
  return (Conserved){w.d, mul(w.v, w.d), w.h * w.d - w.p};
}
static inline Conserved physical(Primitive w, Vec n) {
  double f = w.d * dot(w.v, n);
  return (Conserved){f, sum(mul(w.v, f), mul(n, w.p)), f * w.h};
}

// Split the five-wave Roe dissipation into transport and two acoustic
// corrections.
static inline Conserved flux(Primitive a, Primitive b, Vec n, double s,
                             double *rate) {
  double k = sqrt(b.d / a.d), blend = 1 / (1 + k);
  Vec v = mul(sum(a.v, mul(b.v, k)), blend);
  double h = (a.h + k * b.h) * blend;
  double c2 = .4 * (h - .5 * dot(v, v)), c = sqrt(c2);
  double un = dot(v, n), spec = fabs(un) + c;
  *rate = spec * s;
  double cutoff = .001 * spec;
  double d0 = fmax(fabs(un), cutoff);
  double dp = b.p - a.p, du = a.d * k * c * dot(sub(b.v, a.v), n);
  double ap = (fmax(fabs(un + c), cutoff) - d0) * .5 * (dp + du) / c2;
  double am = (fmax(fabs(un - c), cutoff) - d0) * .5 * (dp - du) / c2;
  double mass = ap + am, ac = (ap - am) * c;
  Conserved diff = times(minus(toU(b), toU(a)), d0);
  diff.d += mass;
  diff.m = sum(diff.m, sum(mul(v, mass), mul(n, ac)));
  diff.e += h * mass + un * ac;
  return times(minus(add(physical(a, n), physical(b, n)), diff), .5 * s);
}

// Directional derivative of the physical flux applied to dU.
static inline Conserved action(Primitive w, Vec n, Conserved x) {
  double f = dot(x.m, n), vn = dot(w.v, n);
  double p = .4 * (x.e - dot(x.m, w.v) + .5 * dot(w.v, w.v) * x.d);
  double g = f - vn * x.d;
  return (Conserved){f, sum(sum(mul(w.v, g), mul(x.m, vn)), mul(n, p)),
                     w.h * g + vn * (x.e + p)};
}

static Vec *xyz;

typedef struct {
  int i, j;
  Vec area;
} Pair;
static Vec pole;

static inline Vec cross(Vec a, Vec b) {
  return (Vec){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z,
               a.x * b.y - a.y * b.x};
}
static int boundary(Boundary *out, int idx, Vec v) {
  double s = norm(v);
  if (!(s > 0 && finite(s)))
    return 1;
  out->area = s;
  out->n = mul(v, 1 / s);
  out->k = idx;
  return 0;
}
// Layout is little endian. Header, points, positively oriented cells, body
// faces (out of the solid, in matching STL order) and fixed farfield node IDs.
EXPORT(setup) int setup(void) {
  if (!buffer || ready || failed)
    return 1;
  failed = 1;
  const char *magic = "AEROEUL1";
  for (int i = 0; i < 8; i++)
    if (buffer[i] != magic[i])
      return 1;
  uint32_t *head = (uint32_t *)(buffer + 8);
  N = head[0];
  NT = head[1];
  NB = head[2];
  NF = head[3];
  if (N < 8 || N > 100000 || NT < 1 || NT > 600000 || NB < 4 || NB > 150000 ||
      NF < 4 || NF >= N ||
      length != 96 + N * 24u + NT * 16u + NB * 12u + NF * 4u)
    return 1;
  double *ref = (double *)(buffer + 24);
  area = ref[0];
  reference_length = ref[1];
  pole = (Vec){ref[2], ref[3], ref[4]};
  if (!(area > 0 && area <= 1e7 && reference_length > 1e-6 &&
        reference_length <= 1e6 && dot(pole, pole) < 1e14))
    return 1;
  xyz = (Vec *)(buffer + 96);
  tet = (uint32_t *)(xyz + N);
  skin = tet + NT * 4;
  uint32_t *far = skin + 3 * NB;
  int bound = NT + 3 * N + 4096;
  int nslot = 1;
  while (nslot < bound * 2)
    nslot *= 2;
  uint32_t *slots = NEW(uint32_t, nslot);
  Pair *pairs = NEW(Pair, bound);
  nodes = NEW(Point, N);
  first = NEW(int, N + 1);
  if (!slots || !pairs || !nodes || !first)
    return 2;
  for (int i = 0; i < N; i++) {
    if (!(dot(xyz[i], xyz[i]) <= 1e16))
      return 1;
    nodes[i].x = xyz[i];
  }
  for (int k = 0; k < NT; k++) {
    uint32_t *ids = tet + 4 * k;
    for (int i = 0; i < 4; i++)
      if (ids[i] >= (uint32_t)N)
        return 1;
    Vec origin = xyz[ids[0]], a = sub(xyz[ids[1]], origin),
        b = sub(xyz[ids[2]], origin), c = sub(xyz[ids[3]], origin);
    Vec grad[4];
    grad[1] = mul(cross(b, c), 1. / 24.);
    grad[2] = mul(cross(c, a), 1. / 24.);
    grad[3] = mul(cross(a, b), 1. / 24.);
    grad[0] = mul(sum(grad[1], sum(grad[2], grad[3])), -1);
    double quarter = dot(a, grad[1]);
    if (!(quarter > 0 && finite(quarter)))
      return 3;
    for (int r = 0; r < 4; r++) {
      nodes[ids[r]].volume += quarter;
      for (int s = r + 1; s < 4; s++) {
        int i = ids[r], j = ids[s];
        // Oriented area within this tetrahedron: V/4 (grad Nj - grad Ni).
        Vec v = sub(grad[s], grad[r]);
        if (i > j) {
          int tmp = i;
          i = j;
          j = tmp;
          v = mul(v, -1);
        }
        uint32_t h = (i * 0x9e3779b1u) ^ (j * 0x85ebca6bu);
        h = (h ^ (h >> 16)) & (nslot - 1);
        int probes = 0;
        while (slots[h] &&
               (pairs[slots[h] - 1].i != i || pairs[slots[h] - 1].j != j)) {
          if (++probes > 1024)
            return 1;
          h = (h + 1) & (nslot - 1);
        }
        if (!slots[h]) {
          if (E == bound)
            return 2;
          pairs[E].i = i;
          pairs[E].j = j;
          slots[h] = ++E;
          first[i + 1]++;
        }
        Pair *entry = pairs + (slots[h] - 1);
        entry->area = sum(entry->area, v);
      }
    }
  }
  for (int i = 1; i <= N; i++)
    first[i] += first[i - 1];
  edges = NEW(Edge, E);
  int *row = NEW(int, N);
  Vec *balance = NEW(Vec, N);
  if (!edges || !row || !balance)
    return 2;
  for (int k = 0; k < E; k++) {
    Pair p = pairs[k];
    int i = p.i, j = p.j;
    Edge *e = edges + first[i] + row[i]++;
    double s = norm(p.area);
    if (!(s > 0 && dot(p.area, sub(xyz[j], xyz[i])) > 0))
      return 3;
    e->j = j;
    e->area = s;
    e->n = mul(p.area, 1 / s);
    nodes[i].denominator += s;
    nodes[j].denominator += s;
    balance[i] = sum(balance[i], p.area);
    balance[j] = sub(balance[j], p.area);
  }
  for (int k = 0; k < NB; k++) {
    uint32_t *ids = skin + 3 * k;
    for (int i = 0; i < 3; i++)
      if (ids[i] >= (uint32_t)N)
        return 1;
    Vec a = xyz[ids[0]], b = xyz[ids[1]], c = xyz[ids[2]];
    // Fluid outward normal is opposite to the STL normal.
    Vec v = mul(cross(sub(b, a), sub(c, a)), -1. / 6.);
    if (!(dot(v, v) > 0))
      return 3;
    for (int r = 0; r < 3; r++) {
      Point *p = nodes + ids[r];
      if (!p->wall) {
        NW++;
        p->wall = 1;
      }
      p->normal = sum(p->normal, v);
    }
  }
  wall = NEW(Boundary, NW);
  outside = NEW(Boundary, NF);
  result = NEW(double, 7 * N);
  if (!wall || !outside || !result)
    return 2;
  for (int k = 0; k < NF; k++) {
    if (far[k] >= (uint32_t)N)
      return 1;
    int i = far[k];
    if (nodes[i].wall || boundary(outside + k, i, mul(balance[i], -1)))
      return 3;
    balance[i] = (Vec){0};
  }
  int w = 0;
  for (int i = 0; i < N; i++) {
    Point *p = nodes + i;
    if (!(p->volume > 0 && p->denominator > 0))
      return 3;
    if (p->wall) {
      if (boundary(wall + w, i, p->normal))
        return 3;
      balance[i] = sum(balance[i], p->normal);
      p->normal = wall[w++].n;
    }
    if (norm(balance[i]) > 1e-8 * p->denominator)
      return 3;
  }
  ready = 1;
  failed = 0;
  return 0;
}

// Optional MUSCL reconstruction in density, velocity and pressure. The
// gradients remain live after the limiter coefficients have been frozen.
typedef struct {
  Vec gradient[5];
  double low[5], high[5], phi[5];
} Slope;
static Slope *slopes;

static inline void reconstruct_slope(int i, int j, Edge *e, int limit) {
  Point *a = nodes + i, *b = nodes + j;
  Slope *l = slopes + i, *r = slopes + j;
  double diff[5] = {b->w.d - a->w.d, b->w.v.x - a->w.v.x, b->w.v.y - a->w.v.y,
                    b->w.v.z - a->w.v.z, b->w.p - a->w.p};
  Vec area = mul(e->n, e->area * .5);
  for (int k = 0; k < 5; k++) {
    Vec g = mul(area, diff[k]);
    l->gradient[k] = sum(l->gradient[k], g);
    r->gradient[k] = sum(r->gradient[k], g);
    if (limit) {
      l->low[k] = fmin(l->low[k], diff[k]);
      l->high[k] = fmax(l->high[k], diff[k]);
      r->low[k] = fmin(r->low[k], -diff[k]);
      r->high[k] = fmax(r->high[k], -diff[k]);
    }
  }
}
static inline void bound_slope(Slope *s, Vec d) {
  for (int v = 0; v < 5; v++) {
    double a = dot(s->gradient[v], d);
    double b = a < 0 ? s->low[v] : s->high[v];
    // Smooth monotone weights, evaluated in local primitive units.
    double a2 = a * a, b2 = b * b, ab = a * b, eps = 1.e-16;
    double phi = (b2 + 2 * ab + eps) / (b2 + ab + 2 * a2 + eps);
    s->phi[v] = fmin(s->phi[v], phi);
  }
}
static void gradients(double order, int limit) {
  for (int i = 0; i < N; i++) {
    for (int k = 0; k < 5; k++) {
      slopes[i].gradient[k] = (Vec){0};
      if (limit) {
        slopes[i].low[k] = 0;
        slopes[i].high[k] = 0;
        slopes[i].phi[k] = 1;
      }
    }
  }
  for (int i = 0; i < N; i++)
    for (int q = first[i]; q < first[i + 1]; q++)
      reconstruct_slope(i, edges[q].j, edges + q, limit);
  for (int i = 0; i < N; i++) {
    Slope *s = slopes + i;
    double w = .5 / nodes[i].volume;
    for (int v = 0; v < 5; v++)
      s->gradient[v] = mul(s->gradient[v], w);
  }
  if (limit) {
    for (int i = 0; i < N; i++)
      for (int q = first[i]; q < first[i + 1]; q++) {
        int j = edges[q].j;
        Vec d = sub(nodes[j].x, nodes[i].x);
        bound_slope(slopes + i, d);
        bound_slope(slopes + j, mul(d, -1));
      }
  }
  for (int i = 0; i < N; i++) {
    Slope *s = slopes + i;
    for (int v = 0; v < 5; v++)
      s->gradient[v] = mul(s->gradient[v], s->phi[v] * order);
  }
}
static inline Primitive reconstructed(int i, Vec d) {
  Slope *s = slopes + i;
  Primitive w = nodes[i].w;
  double rho = w.d + dot(s->gradient[0], d);
  double p = w.p + dot(s->gradient[4], d);
  if (rho <= .1 * w.d || p <= .1 * w.p)
    return w;
  Vec v = {w.v.x + dot(s->gradient[1], d), w.v.y + dot(s->gradient[2], d),
           w.v.z + dot(s->gradient[3], d)};
  return (Primitive){rho, v, p, 3.5 * p / rho + .5 * dot(v, v), 0};
}

EXPORT(start) int start(double vx, double vy, double vz, int method) {
  if (ready != 1 || failed || method < 0 || method > 2)
    return 1;
  Vec v = {vx, vy, vz};
  double m = norm(v), xz = sqrt(vx * vx + vz * vz);
  if (!(m >= .199999 && m <= .950001 && vx > 0 && xz > 0))
    return 1;
  M = m;
  ca = vx / xz;
  sa = vz / xz;
  cb = xz / M;
  sb = vy / M;
  mode = method;
  if (mode == 2) {
    slopes = NEW(Slope, N);
    if (!slopes)
      return 2;
  }
  infinity = primitive(conservative(1, v, 1 / 1.4));
  for (int i = 0; i < N; i++) {
    Point *p = &nodes[i];
    p->u = conservative(1, mode == 1 && p->wall ? tangent(v, p->normal) : v,
                        1 / 1.4);
  }
  initial = 0;
  updates = 0;
  ready = 2;
  return 0;
}
static int step(double cfl) {
  max_m = 0;
  min_p = 1e6;
  for (int i = 0; i < N; i++) {
    Point *p = &nodes[i];
    p->w = primitive(p->u);
    if (!(p->w.p > 1e-5 && p->w.d > 1e-5 && p->w.d < 100))
      return 4;
    if (p->w.p < min_p)
      min_p = p->w.p;
    double m2 = dot(p->w.v, p->w.v) / (p->w.c * p->w.c);
    if (m2 > max_m)
      max_m = m2;
    p->r = (Conserved){0};
    p->denominator = 0;
  }
  max_m = sqrt(max_m);
  double order = mode == 2 ? fmin(1, fmax(0, (updates - 25) / 50.)) : 0;
  if (order > 0)
    gradients(order, updates <= 225);
  for (int i = 0; i < N; i++) {
    Point *a = nodes + i;
    for (int q = first[i]; q < first[i + 1]; q++) {
      Edge *e = edges + q;
      Point *b = nodes + e->j;
      Primitive left = a->w, right = b->w;
      if (order > 0) {
        Vec d = sub(b->x, a->x);
        left = reconstructed(i, d);
        right = reconstructed(e->j, mul(d, -1));
      }
      Conserved f = flux(left, right, e->n, e->area, &e->rate);
      a->r = add(a->r, f);
      b->r = minus(b->r, f);
      a->denominator += e->rate;
      b->denominator += e->rate;
    }
  }
  Vec outer = {0};
  double energy = 0;
  total_mass = 0;
  for (int k = 0; k < NF; k++) {
    Boundary b = outside[k];
    Point *p = &nodes[b.k];
    double d;
    Conserved f = flux(p->w, infinity, b.n, b.area, &d);
    p->r = add(p->r, f);
    p->denominator += d;
    total_mass += f.d;
    energy += f.e;
    outer = sub(outer, f.m);
  }
  Vec force = {0}, mom = {0}, discrete = {0};
  double den = .5 * M * M * area;
  double highest = -1e6, lowest = 1e6, maxWall = 0;
  for (int k = 0; k < NW; k++) {
    Boundary b = wall[k];
    Point *p = &nodes[b.k];
    double un = dot(p->w.v, b.n);
    double pw = p->w.p;
    double reaction;
    if (mode == 1) {
      // Strong slip. Pressure sampling matches the external reference
      // convention. The numerical momentum constraint also has a discrete
      // normal reaction.
      reaction = -dot(p->r.m, b.n) / b.area;
      p->r.m = tangent(p->r.m, b.n);
    } else {
      // A mirrored velocity and the Roe normal flux impose zero mass and
      // energy flux. The normal momentum flux is the applied pressure.
      pw += p->w.d * un * (un + sqrt(p->w.c * p->w.c + .2 * un * un));
      p->r.m = sum(p->r.m, mul(b.n, b.area * pw));
      reaction = pw;
    }
    p->denominator += b.area * (p->w.c + fabs(un));
    double cp = (pw - infinity.p) / (.5 * M * M);
    if (!(pw > 0 && fabs(cp) < 100))
      return 4;
    p->wallCp = cp;
    maxWall = fmax(maxWall, fabs(un) / M);
    highest = fmax(highest, cp);
    lowest = fmin(lowest, cp);
    Vec f = mul(b.n, (pw - infinity.p) * b.area / den);
    force = sum(force, f);
    discrete = sum(discrete, mul(b.n, (reaction - infinity.p) * b.area / den));
    mom = sum(mom, cross(sub(p->x, pole), mul(f, 1 / reference_length)));
  }
  cl = -force.x * sa + force.z * ca;
  cd = dot(force, infinity.v) / M;
  cy = -(force.x * ca + force.z * sa) * sb + force.y * cb;
  double ss = 0, srho = 0;
  residual_max = 0;
  for (int i = 0; i < N; i++) {
    Point *p = &nodes[i];
    p->correction = times(p->r, -1);
    p->local = 1 / (p->denominator * (.5 + 1 / cfl));
    double inv = 1 / p->denominator;
    double s =
        (p->r.d * p->r.d + dot(p->r.m, p->r.m) + p->r.e * p->r.e) * inv * inv;
    ss += s;
    srho += p->r.d * p->r.d * inv * inv;
    if (s > residual_max)
      residual_max = s;
  }
  residual_max = sqrt(residual_max);
  rms = sqrt(ss / N);
  if (!(finite(rms) && finite(total_mass) && finite(energy)))
    return 4;
  if (!initial)
    initial = fmax(1e-30, rms);
  double relative = rms / initial;
  double massError = fabs(total_mass) / (area * M);
  double energyError = fabs(energy) / (area * M * infinity.h);
  double momentumError = norm(sub(discrete, mul(outer, 1 / den)));
  double gap = norm(sub(force, discrete));
  double dc[3] = {0};
  for (int j = 0; j < LAG; j++) {
    dc[0] = fmax(dc[0], fabs(cl - past[j][0]));
    dc[1] = fmax(dc[1], fabs(cd - past[j][1]));
    dc[2] = fmax(dc[2], fabs(cy - past[j][2]));
  }
  int p = updates % LAG;
  past[p][0] = cl;
  past[p][1] = cd;
  past[p][2] = cy;
  updates++;
  int settled = updates > (mode == 2 ? 250 : 50) && relative < 1.e-6 &&
                residual_max < 1.e-6 && massError < 1.e-5 &&
                energyError < 1.e-5 && momentumError < 1.e-5 && dc[0] < 1.e-5 &&
                dc[1] < 1.e-5 && dc[2] < 1.e-5;
  double metrics_now[] = {updates,
                          relative,
                          rms,
                          residual_max,
                          sqrt(srho / N),
                          massError,
                          energyError,
                          momentumError,
                          gap,
                          cl,
                          cd,
                          cy,
                          mom.x,
                          mom.y,
                          mom.z,
                          max_m,
                          min_p * 1.4,
                          dc[0],
                          dc[1],
                          dc[2],
                          settled,
                          N,
                          E,
                          NB,
                          NT,
                          cursor / (double)MIB,
                          maxWall,
                          force.x,
                          force.y,
                          force.z,
                          highest,
                          lowest};
  _Static_assert(sizeof(metrics_now) == sizeof(state),
                 "Unexpected Euler history layout");
  memcpy(state, metrics_now, sizeof(state));
  if (settled || updates == MAX_STEPS) {
    ready = settled ? 3 : 4;
    return 0;
  }
  // One approximate block LU-SGS solve. The diagonal contains a local
  // pseudo-time term and the scalar wave radius of all incident faces.
  for (int i = 0; i < N; i++) {
    Point *a = nodes + i;
    Conserved d = times(a->correction, a->local);
    if (mode == 1 && a->wall)
      d.m = tangent(d.m, a->normal);
    a->correction = d;
    for (int q = first[i]; q < first[i + 1]; q++) {
      Edge *e = edges + q;
      Point *b = nodes + e->j;
      Conserved term = add(times(action(a->w, e->n, d), .5 * e->area),
                           times(d, .5 * e->rate));
      b->correction = add(b->correction, term);
    }
  }
  for (int i = N - 1; i >= 0; i--) {
    Point *a = nodes + i;
    Conserved delta = {0};
    for (int q = first[i]; q < first[i + 1]; q++) {
      Edge *e = edges + q;
      Point *b = nodes + e->j;
      Conserved d = b->correction;
      Conserved term = minus(times(d, .5 * e->rate),
                             times(action(b->w, e->n, d), .5 * e->area));
      delta = add(delta, term);
    }
    a->correction = add(a->correction, times(delta, a->local));
    if (mode == 1 && a->wall)
      a->correction.m = tangent(a->correction.m, a->normal);
  }
  for (int i = 0; i < N; i++) {
    Point *a = nodes + i;
    double s = 1;
    while (s > 1e-5) {
      Conserved nu = add(a->u, times(a->correction, s));
      if (nu.d > 0.3 * a->u.d && pof(nu) > 0.3 * a->w.p) {
        a->u = nu;
        break;
      }
      s *= .5;
    }
    if (s <= 1e-5)
      return 4;
  }

  return 0;
}

EXPORT(advance) int advance(int count) {
  if (ready != 2 || failed || count < 1 || count > MAX_STEPS)
    return 1;
  while (count-- > 0 && ready == 2) {
    int code = step(fmin(24., .38 + updates * .18));
    if (code) {
      failed = 1;
      return code;
    }
  }
  return 0;
}
// Structure of arrays: sampled static Cp, Mach, u/a0, v/a0, w/a0,
// rho/rho0, and wall Cp (from the selected pressure convention).
EXPORT(fields) uintptr_t fields(void) {
  if (ready < 2 || failed || updates == 0)
    return 0;
  for (int i = 0; i < N; i++) {
    Point *p = nodes + i;
    result[i] = (p->w.p - infinity.p) / (.5 * M * M);
    result[N + i] = norm(p->w.v) / p->w.c;
    result[2 * N + i] = p->w.v.x;
    result[3 * N + i] = p->w.v.y;
    result[4 * N + i] = p->w.v.z;
    result[5 * N + i] = p->w.d;
    result[6 * N + i] = p->wallCp;
  }
  return (uintptr_t)result;
}
