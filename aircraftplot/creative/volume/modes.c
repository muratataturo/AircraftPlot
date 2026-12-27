// Small free vibrations of the stress-free TET4 solid. The nodal mass model,
// geometry ordering, elastic operator and direct sparse solver are shared
// with the static model. Build this extension as its own WebAssembly module.
#include "kernel.c"

#define MODAL_ITERATIONS (-19)
#define MAX_BASIS 96
#define BLOCK 4
#define MAX_MODES 8
#define REPORT_WIDTH 8

static struct {
  int wanted, done, rank, cap, limit;
  uint32_t seed;
  double tol;
  double *vectors, *mass, *basis, *weighted;
  double records[MAX_MODES][REPORT_WIDTH];
  double project[MAX_BASIS][MAX_BASIS];
  double small[MAX_BASIS][MAX_BASIS];
  double axes[MAX_BASIS][MAX_BASIS];
} modes;

static double inner(const double *x, const double *y) {
  double r = 0;
  for (int k = 0; k < nd; k++)
    r += x[k] * y[k];
  return r;
}

// Project out the six rigid motions using the true nodal weights. Two
// passes through the full basis keep nearly degenerate modes orthogonal.
static int append_vector(int column) {
  int code = rel_project(disp);
  if (code)
    return code;
  double scale = 0;
  for (int k = 0; k < nd; k++)
    scale += sqr(delta[k]) * modes.mass[k];
  for (int pass = 0; pass < 2; pass++)
    for (int j = 0; j < column; j++) {
      double *x = modes.basis + j * nd;
      double coeff = inner(modes.weighted + j * nd, delta);
      for (int k = 0; k < nd; k++)
        delta[k] -= coeff * x[k];
    }
  // The projected solution can be tiny compared to the unprojected
  // vector. Project again before normalizing to avoid amplifying drift.
  code = rel_project(disp);
  if (code)
    return code;
  double norm = 0;
  for (int k = 0; k < nd; k++)
    norm += sqr(delta[k]) * modes.mass[k];
  if (!(norm > scale * 1.e-24 && finite(norm)))
    return NO_LOAD;
  double inverse = 1. / sqrt(norm);
  for (int k = 0; k < nd; k++) {
    double u = delta[k] * inverse;
    modes.basis[column * nd + k] = u;
    modes.weighted[column * nd + k] = modes.mass[k] * u;
  }
  return OK;
}
static int seed_column(int j) {
  for (int i = 0; i < nd; i++) {
    // Deterministic starting subspace, unrelated to the camera and axes.
    uint32_t x = modes.seed;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    modes.seed = x;
    delta[i] = (double)x * 0x1p-31 - 1.;
  }
  return append_vector(j);
}

// The input is a checked, undeformed cycle_mesh with its original ordering.
// Pin only the inverse solve. Its RHS is orthogonal to the kernel of K,
// so the six extra equations set a gauge without imposing a support.
EXPORT(modal_begin)
int modal_begin(int wanted, double young, double nu, double tolerance, int limit) {
  if (!points || !tetra || !relief || disp || nfree || info.ptrNodalMass ||
      !(young >= 1e6 && young <= 1e12 && nu >= 0 && nu <= .48 &&
        tolerance >= 1e-9 && tolerance <= 1e-3) ||
      wanted < 1 || wanted > MAX_MODES || limit < wanted || limit > MAX_BASIS ||
      3 * nn - 6 < wanted)
    return BAD_INPUT;
  double span = 0;
  for (int a = 0; a < 3; a++) {
    double lo = points[a], hi = points[a];
    for (int i = 1; i < nn; i++) {
      lo = dmin(lo, points[3*i+a]);
      hi = dmax(hi, points[3*i+a]);
    }
    span = dmax(span, hi-lo);
  }
  if (!(span > 0))
    return BAD_INPUT;
  reference_points = points;
  info.extent = span;
  spacing = info.h = span / 24;
  int code = fem_init(young,nu,.42,.12,0,0,6,0,1,1e-8);
  if (code)
    return code;
  load_norm = 1;
  code = assemble(disp,1,0);
  if (code)
    return code;
  rel_pin();
  code = factor_solve(delta);
  if (code)
    return code;
  // Restore all rows, including those used for the gauge. Evaluate the
  // final eigenpair residual on this complete unrestrained operator.
  code = assemble(disp,1,0);
  if (code)
    return code;
  modes.wanted = wanted;
  modes.seed = 0x735bea19u;
  modes.tol = tolerance;
  modes.limit = imin(limit, nd - 6);
  modes.cap = 0;
  modes.rank = 0;
  modes.mass = NEW(double,nd);
  modes.vectors = NEW(double,nd*wanted);
  modes.basis = NEW(double,nd*modes.limit);
  modes.weighted = NEW(double,nd*modes.limit);
  if (oom)
    return MEMORY;
  for (int k = 0; k < nd; k++)
    modes.mass[k] = nodal_mass[k/3] / info.inertialMassKg;
  for (int j = 0; j < imin(BLOCK,modes.limit); j++) {
    code = seed_column(j);
    if (code)
      return code;
    modes.cap++;
  }
  return OK;
}

// Cyclic Jacobi diagonalization of the small symmetric Ritz matrix.
static int rayleigh_ritz(int n) {
  double (*a)[MAX_BASIS] = modes.small;
  double (*v)[MAX_BASIS] = modes.axes;
  double scale = 0;
  for (int i = 0; i < n; i++) {
    for (int j = 0; j < n; j++) {
      a[i][j] = modes.project[i][j];
      v[i][j] = i == j;
    }
    scale = dmax(scale, fabs(a[i][i]));
  }
  if (!(scale > 0 && finite(scale)))
    return TANGENT;
  for (int sweep = 0; sweep < 32; sweep++) {
    int changed = 0;
    for (int i = 0; i < n; i++)
      for (int j = i + 1; j < n; j++) {
        double entry = a[i][j];
        if (fabs(entry) <= 2e-16 * scale)
          continue;
        changed++;
        double tau = (a[j][j] - a[i][i]) / (2 * entry);
        double t = (tau < 0 ? -1. : 1.) / (fabs(tau) + sqrt(tau*tau + 1));
        double c = 1 / sqrt(1+t*t), s = t*c;
        a[i][i] -= t*entry;
        a[j][j] += t*entry;
        a[i][j] = a[j][i] = 0;
        for (int k = 0; k < n; k++) {
          if (k != i && k != j) {
            double x = a[k][i], y = a[k][j];
            a[k][i] = a[i][k] = c*x - s*y;
            a[k][j] = a[j][k] = s*x + c*y;
          }
          double x = v[k][i], y = v[k][j];
          v[k][i] = c*x-s*y;
          v[k][j] = s*x+c*y;
        }
      }
    if (!changed)
      return OK;
  }
  return MODAL_ITERATIONS;
}

// The diagonal blocks are full. Each off-diagonal block is stored only
// below the diagonal and therefore also contributes its transpose.
static void elastic_product(const double *u, double *out) {
  memset(out, 0, nd * sizeof(double));
  for (int i = 0; i < nn; i++) {
    int first = row_start[i], width = row_start[i+1] - first;
    for (int j = 0; j < width; j++) {
      int other = adj[first + j];
      for (int a = 0; a < 3; a++)
        for (int b = 0; b < 3; b++) {
          double value = K[9 * first + 3 * (a * width + j) + b];
          out[3 * i + a] += value * u[3 * other + b];
          if (i != other)
            out[3 * other + b] += value * u[3 * i + a];
        }
    }
  }
}

static int eigenpair(int column, int pick) {
  double *u = trial_u;
  memset(u, 0, nd * sizeof(double));
  for (int j = 0; j < modes.rank; j++) {
    double q = modes.axes[j][pick];
    const double *base = modes.basis + nd * j;
    for (int k = 0; k < nd; k++)
      u[k] += base[k] * q;
  }
  double norm = 0, sign = 0;
  for (int k = 0; k < nd; k++) {
    norm += modes.mass[k] * sqr(u[k]);
    if (fabs(u[k]) > fabs(sign)) sign = u[k];
  }
  if (!(norm > 0 && finite(norm)))
    return TANGENT;
  double factor = (sign < 0 ? -1 : 1) / sqrt(norm);
  for (int k = 0; k < nd; k++)
    u[k] *= factor;
  elastic_product(u, internal);
  double ratio = inner(u, internal);
  if (!(ratio > 0 && finite(ratio)))
    return TANGENT;
  double defect = 0, inertia = 0, peak = 0, fractions[3] = {0};
  for (int i = 0; i < nn; i++) {
    double mag = 0;
    for (int a = 0; a < 3; a++) {
      int k = i * 3 + a;
      double force = ratio * modes.mass[k] * u[k];
      inertia += sqr(force);
      defect += sqr(internal[k] - force);
      fractions[a] += modes.mass[k] * sqr(u[k]);
      modes.vectors[nd * column + 3 * host[i] + a] = u[k];
      mag += sqr(u[k]);
    }
    peak = dmax(peak, mag);
  }
  // u has unit RMS under the nodal mass fractions. Restore stiffness
  // in N/m and total mass in kg before converting rad/s to Hz.
  double frequency = sqrt(ratio * modulus * spacing / info.inertialMassKg)
                     / 6.2831853071795864769;
  double residual = sqrt(defect / inertia);
  if (!(frequency > 0 && finite(frequency) && finite(residual)))
    return TANGENT;
  double *row = modes.records[column];
  row[0] = frequency;
  row[1] = residual;
  row[2] = sqrt(peak);
  for (int a = 0; a < 3; a++)
    row[3 + a] = fractions[a];
  row[6] = ratio;
  row[7] = 1. / modes.small[pick][pick];
  info.relative = dmax(info.relative, residual);
  return OK;
}

// Expand four columns per host call. A breakdown may simply mean that
// one invariant subspace was exhausted. Restart that column in its
// orthogonal complement, which also covers repeated eigenvalues.
EXPORT(modal_next)
int modal_next(void) {
  if (!modes.cap || modes.done)
    return BAD_INPUT;
  int end = modes.cap;
  for (int j = modes.rank; j < end; j++) {
    const double *rhs = modes.weighted + nd*j;
    for (int k = 0; k < nd; k++)
      delta[k] = gauge[k] ? 0. : rhs[k];
    substitute(delta);
    int code = rel_project(disp);
    if (code) return code;
    for (int i = 0; i <= j; i++) {
      double value = inner(modes.weighted + nd*i, delta);
      modes.project[i][j] = modes.project[j][i] = value;
    }
    if (modes.cap < modes.limit) {
      code = append_vector(modes.cap);
      if (code == NO_LOAD) code = seed_column(modes.cap);
      if (code) return code;
      modes.cap++;
    }
  }
  modes.rank = end;
  info.iteration = end;
  if (end < modes.limit && end < modes.wanted + BLOCK)
    return MORE;
  int code = rayleigh_ritz(end);
  if (code) return code;
  int used[MAX_BASIS] = {0};
  info.relative = 0;
  for (int k = 0; k < modes.wanted; k++) {
    int pick = -1;
    for (int i = 0; i < end; i++)
      if (!used[i] && modes.small[i][i] > 0 &&
          (pick < 0 || modes.small[pick][pick] < modes.small[i][i]))
        pick = i;
    if (pick < 0) return TANGENT;
    used[pick] = 1;
    code = eigenpair(k, pick);
    if (code) return code;
  }
  if (info.relative <= modes.tol) {
    modes.done = 1;
    for (int i = 0; i < nn; i++) trial_u[host[i]] = nodal_mass[i];
    return OK;
  }
  return end >= modes.limit ? MODAL_ITERATIONS : MORE;
}

EXPORT(modal_results)
uintptr_t modal_results(void) { return modes.done ? (uintptr_t) modes.records : 0; }

EXPORT(modal_vectors)
uintptr_t modal_vectors(void) { return modes.done ? (uintptr_t) modes.vectors : 0; }

EXPORT(modal_masses)
uintptr_t modal_masses(void) { return modes.done ? (uintptr_t) trial_u : 0; }
