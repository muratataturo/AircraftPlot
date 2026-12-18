// Isotropic multiplicative J2 plasticity with quadratic logarithmic elastic
// energy. State = six entries of Cp^{-1} - I (xx yy zz xy yz zx) and the
// accumulated equivalent plastic strain. This layout starts at zero, but is
// distinct from the small-strain J2 state. The return is in Kirchhoff stress.
// See J.C. Simo, Comput. Methods Appl. Mech. Engrg. 99 (1992), 61-112.
typedef struct {
  double Q[3][3]; // principal directions of the trial elastic metric
  double R[3][3]; // Q^T F^{-T}, for reference shape gradients
  double normal[3][3], direct[3][3], cross[3][3];
} LogTangent;

// Symmetric Jacobi diagonalization of b_e^tr - I. Subtracting the identity
// before the products retains accuracy for very small strains and rotations.
static int log_frame(double a[3][3], double Q[3][3]) {
  double scale = 0;
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) {
      Q[i][j] = (i == j);
      if (!(fabs(a[i][j]) < 1.e12))
        return INVERTED;
      scale = dmax(scale, fabs(a[i][j]));
    }
  for (int sweep = 0; sweep < 12; sweep++) {
    int done = 1;
    for (int i = 0; i < 2; i++)
      for (int j = i + 1; j < 3; j++) {
        double x = a[i][j];
        if (fabs(x) <= 2.e-16 * scale)
          continue;
        done = 0;
        double w = (a[j][j] - a[i][i]) / (2 * x);
        double t = (w >= 0 ? 1. : -1.) / (fabs(w) + sqrt(1 + w * w));
        double c = 1 / sqrt(1 + t * t), s = t * c;
        a[i][i] -= t * x;
        a[j][j] += t * x;
        a[i][j] = a[j][i] = 0;
        int k = 3 - i - j;
        double r = a[k][i], v = a[k][j];
        a[i][k] = a[k][i] = c * r - s * v;
        a[j][k] = a[k][j] = s * r + c * v;
        for (int h = 0; h < 3; h++) {
          r = Q[h][i];
          v = Q[h][j];
          Q[h][i] = c * r - s * v;
          Q[h][j] = s * r + c * v;
        }
      }
    if (done)
      return OK;
  }
  return INVERTED;
}

static double exp_minus_one(double x) {
  int k = 0;
  while (fabs(x) > .25) {
    x *= .5;
    k++;
  }
  double p = 1;
  for (int n = 15; n > 1; n--)
    p = 1 + x * p / n;
  double y = p * x;
  while (k-- > 0)
    y *= 2 + y;
  return y;
}

// Derivative of log(b) at nearly coincident eigenvalues. Use the convergent
// series of atanh((x-y)/(x+y)) instead of subtracting nearly equal logs.
static double log_ratio(double x, double y, double lx, double ly) {
  double q = (x - y) / (x + y);
  if (fabs(q) > .01)
    return (lx - ly) / (x - y);
  double z = q * q;
  return (2 / (x + y)) * (1 + z * (1. / 3 + z * (1. / 5 + z * (1. / 7 + z / 9))));
}

static int log_return(const double H[3][3], const double *old, double *trial, double P[3][3],
                      double B[3][3], double *sig, double *J, double *energy, LogTangent *alg) {
  double F[3][3], A[3][3], FA[3][3], metric[3][3];
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++)
      F[i][j] = H[i][j] + (i == j);
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++)
      B[i][j] = F[(i + 1) % 3][(j + 1) % 3] * F[(i + 2) % 3][(j + 2) % 3] -
                F[(i + 2) % 3][(j + 1) % 3] * F[(i + 1) % 3][(j + 2) % 3];
  *J = F[0][0] * B[0][0] + F[0][1] * B[0][1] + F[0][2] * B[0][2];
  if (!(*J > 1.e-7 && *J < 1.e7 && old[6] >= 0 && old[6] < 1.e6))
    return INVERTED;
  for (int k = 0; k < 6; k++) {
    int i = k % 3, j = k < 3 ? i : (i + 1) % 3;
    A[i][j] = A[j][i] = old[k];
  }
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) {
      B[i][j] /= *J;
      FA[i][j] = F[i][0] * A[0][j] + F[i][1] * A[1][j] + F[i][2] * A[2][j];
    }
  // b_trial = F (I + A) F^T
  for (int i = 0; i < 3; i++)
    for (int j = i; j < 3; j++) {
      double x = H[i][j] + H[j][i];
      for (int k = 0; k < 3; k++)
        x += H[i][k] * H[j][k] + FA[i][k] * F[j][k];
      metric[i][j] = metric[j][i] = x;
    }
  double (*Q)[3] = alg->Q, (*R)[3] = alg->R;
  int code = log_frame(metric, Q);
  if (code)
    return code;
  double b[3], lb[3], tr = 0;
  for (int i = 0; i < 3; i++) {
    double d = metric[i][i];
    b[i] = 1 + d;
    if (!(b[i] > 1.e-12 && b[i] < 1.e12))
      return INVERTED;
    lb[i] = log_j(d);
    tr += .5 * lb[i];
    for (int j = 0; j < 3; j++)
      R[i][j] = Q[0][i] * B[0][j] + Q[1][i] * B[1][j] + Q[2][i] * B[2][j];
  }
  double bulk = lam + 2 * mu / 3, dev[3], norm2 = 0;
  for (int i = 0; i < 3; i++) {
    dev[i] = mu * (lb[i] - 2 * tr / 3);
    norm2 += sqr(dev[i]);
  }
  double q = sqrt(1.5 * norm2), f = q - y0 - hardening * old[6];
  double dp = f > 0 ? f / (3 * mu + hardening) : 0, frac = f > 0 ? 3 * mu * dp / q : 0;
  double n[3], tau[3], change[3] = {0};
  double shear = mu * (1 - frac);
  double rank = f > 0 ? 3 * mu * (3 * mu / (3 * mu + hardening) - frac) : 0;
  for (int i = 0; i < 3; i++) {
    n[i] = f > 0 ? dev[i] / q : 0;
    tau[i] = (1 - frac) * dev[i] + bulk * tr;
    // Principal elastic stretches return by the exponential map.
    if (f > 0)
      change[i] = b[i] * exp_minus_one(-3 * dp * n[i]);
  }
  trial[6] = old[6] + dp;
  *energy = .5 * bulk * sqr(tr) + sqr(1 - frac) * norm2 / (4 * mu) + .5 * hardening * sqr(trial[6]);
  for (int k = 0; k < 6; k++) {
    int i = k % 3, j = k < 3 ? i : (i + 1) % 3;
    double a = old[k], s = 0;
    for (int l = 0; l < 3; l++) {
      a += R[l][i] * R[l][j] * change[l];
      s += Q[i][l] * Q[j][l] * tau[l];
    }
    trial[k] = a;
    sig[k] = s / (*J);
  }
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) {
      P[i][j] =
          Q[i][0] * tau[0] * R[0][j] + Q[i][1] * tau[1] * R[1][j] + Q[i][2] * tau[2] * R[2][j];
      // In the trial principal frame dP F^T = d(tau) - tau L^T,
      // L=dF F^{-1}. The second term supplies the geometric stiffness.
      alg->normal[i][j] =
          bulk - 2 * shear / 3 - rank * n[i] * n[j] + (i == j ? 2 * shear - tau[i] : 0);
      if (i != j) {
        double h = shear * log_ratio(b[i], b[j], lb[i], lb[j]);
        alg->direct[i][j] = h * b[j];
        alg->cross[i][j] = h * b[i] - tau[i];
      } else {
        alg->direct[i][j] = alg->cross[i][j] = 0;
      }
    }
  return OK;
}

static inline void log_gradient(const LogTangent *alg, const double *v, double *g, double stretch) {
  for (int i = 0; i < 3; i++)
    g[i] = (alg->R[i][0] * v[0] + alg->R[i][1] * v[1] + alg->R[i][2] * v[2]) / stretch;
}

static void log_block(const LogTangent *alg, const double *a, const double *b, double Kij[3][3]) {
  const double (*Q)[3] = alg->Q;
  double D[3][3], T[3][3];
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) {
      D[i][j] = alg->normal[i][j] * a[i] * b[j];
      if (i == j) {
        for (int l = 0; l < 3; l++)
          D[i][j] += alg->direct[i][l] * a[l] * b[l];
      } else
        D[i][j] += alg->cross[i][j] * a[j] * b[i];
    }
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++)
      T[i][j] = Q[i][0] * D[0][j] + Q[i][1] * D[1][j] + Q[i][2] * D[2][j];
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++)
      Kij[i][j] = T[i][0] * Q[j][0] + T[i][1] * Q[j][1] + T[i][2] * Q[j][2];
}

// Material-point diagnostic. Inputs H[9], state[7]. Outputs new state[7],
// Cauchy[6], W, J, first Piola[9], row-major dP/dF[9][9].
EXPORT(log_point)
int log_point(double *data, double nu, double strength, double slope) {
  if (!data || !(nu >= 0 && nu <= .48 && strength > 0 && slope >= 0))
    return BAD_INPUT;
  mu = .5 / (1 + nu);
  lam = nu / ((1 + nu) * (1 - 2 * nu));
  y0 = strength;
  hardening = slope;
  LogTangent alg;
  double B[3][3];
  int code = log_return((const double (*)[3])data, data + 9, data + 16, (double (*)[3])(data + 31),
                        B, data + 23, data + 30, data + 29, &alg);
  if (code)
    return code;
  for (int i = 0; i < 3; i++)
    for (int j = 0; j < 3; j++) {
      double a[3], b[3], block[3][3];
      for (int k = 0; k < 3; k++) {
        a[k] = alg.R[k][i];
        b[k] = alg.R[k][j];
      }
      log_block(&alg, a, b, block);
      for (int r = 0; r < 3; r++)
        for (int s = 0; s < 3; s++)
          data[40 + 9 * (3 * r + i) + 3 * s + j] = block[r][s];
    }
  return OK;
}
