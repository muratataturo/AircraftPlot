// Incremental 3D J2 plasticity in the small-strain regime. An integration
// point holds six tensor components of deviatoric plastic strain followed by
// accumulated equivalent plastic strain. Commit only after global equilibrium.
static int j2, unload;
static double y0, hardening, *committed, *candidate, *plastic_pct;
typedef struct {
  double shear, bulk_lambda, rank, normal[3][3];
} PlasticTangent;

static void radial_return(const double H[3][3], const double *old, double *trial, double P[3][3],
                          double sigma[6], double *energy, PlasticTangent *alg) {
  double trace = H[0][0] + H[1][1] + H[2][2];
  double bulk = lam + 2 * mu / 3, pressure = bulk * trace;
  double dev[6], norm2 = 0;
  for (int a = 0; a < 6; ++a) {
    int i = a % 3, j = a < 3 ? i : (i + 1) % 3;
    double strain = .5 * (H[i][j] + H[j][i]) - (i == j ? trace / 3 : 0);
    dev[a] = 2 * mu * (strain - old[a]);
    norm2 += (a < 3 ? 1 : 2) * sqr(dev[a]);
  }
  double q = sqrt(1.5 * norm2), f = q - y0 - hardening * old[6];
  double dp = f > 0 ? f / (3 * mu + hardening) : 0;
  double fraction = f > 0 ? 3 * mu * dp / q : 0;
  for (int a = 0; a < 6; ++a) {
    int i = a % 3, j = a < 3 ? i : (i + 1) % 3;
    double n = f > 0 ? dev[a] / q : 0;
    alg->normal[i][j] = alg->normal[j][i] = n;
    trial[a] = old[a] + 1.5 * dp * n;
    sigma[a] = (1 - fraction) * dev[a] + (i == j ? pressure : 0);
    P[i][j] = P[j][i] = sigma[a];
  }
  trial[6] = old[6] + dp;
  alg->shear = mu * (1 - fraction);
  alg->bulk_lambda = bulk - 2 * alg->shear / 3;
  alg->rank = f > 0 ? 3 * mu * (3 * mu / (3 * mu + hardening) - fraction) : 0;
  *energy =
      .5 * bulk * sqr(trace) + sqr(1 - fraction) * norm2 / (4 * mu) + .5 * hardening * sqr(trial[6]);
}

// Homogeneous strain path for checking a material point without the mesh.
EXPORT(plastic_point) int plastic_point(double *data, double nu, double strength, double slope) {
  if (!data || !(nu >= 0 && nu <= 0.48 && strength > 0 && slope >= 0))
    return BAD_INPUT;
  mu = 0.5 / (1 + nu);
  lam = nu / ((1 + nu) * (1 - 2 * nu));
  y0 = strength;
  hardening = slope;
  double P[3][3];
  PlasticTangent tangent;
  radial_return((const double (*)[3])data, data + 9, data + 16, P, data + 23, data + 29, &tangent);
  return OK;
}

EXPORT(plastic_init) int plastic_init(double yield_pa, double hardening_pa, int unload_after) {
  if (nonlinear || phase != 1 || attempt || !(yield_pa > 0 && hardening_pa >= 0 && modulus > 0))
    return BAD_INPUT;
  j2 = 1;
  unload = unload_after;
  y0 = yield_pa / modulus;
  hardening = hardening_pa / modulus;
  int entries = ne * (tetra ? 1 : 8) * 7;
  committed = NEW(double, entries);
  candidate = NEW(double, entries);
  plastic_pct = NEW(double, ne);
  PTR(ptrPlastic, plastic_pct);
  return oom ? MEMORY : OK;
}
