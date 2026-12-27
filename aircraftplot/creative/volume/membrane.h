// A fully bonded, isotropic triangular membrane on the TET4 boundary.
// Membrane gradients are 3 x 2 in the reference face basis, stored by columns.
// The thickness stretch is condensed locally by enforcing zero normal stress.
// No bending, wrinkling, contact, debonding or plasticity in the membrane.
typedef struct {
  double a[2][3], b[2][3], p[2][3], normal[3], inverse[2][2];
  double shear, beta, lambda, energy, thickness, jac;
} MembraneState;
static double membrane_ratio, membrane_nu, membrane_depth;
static double *skin_mises, *skin_stress, *skin_stretch, *skin_area;

static int membrane_state(const double base[2][3], const double h[2][3],
                          double nu, int large, MembraneState *s) {
  double g = 0.5 / (1 + nu), lambda = nu / ((1 + nu) * (1 - 2 * nu));
  double d[2][2], stress2[2][2];
  s->shear = g;
  // d = A^T A - I, with the quadratic term omitted in the small-strain limit.
  for (int i = 0; i < 2; ++i) {
    for (int r = 0; r < 3; ++r)
      s->a[i][r] = base[i][r] + (large ? h[i][r] : 0);
    for (int j = 0; j < 2; ++j)
      d[i][j] = dot3(base[i], h[j]) + dot3(base[j], h[i]) +
                (large ? dot3(h[i], h[j]) : 0);
  }
  double trace = d[0][0] + d[1][1];
  double delta = large ? trace + d[0][0] * d[1][1] - sqr(d[0][1]) : 0;
  double det = 1 + delta;
  if (!(det > 1e-12 && det < 1e12))
    return INVERTED;
  cross3(s->normal, s->a[0], s->a[1]);
  for (int r = 0; r < 3; ++r)
    s->normal[r] /= sqrt(det);
  s->inverse[0][0] = large ? (1 + d[1][1]) / det : 1;
  s->inverse[1][1] = large ? (1 + d[0][0]) / det : 1;
  s->inverse[0][1] = s->inverse[1][0] = large ? -d[0][1] / det : 0;
  double pressure;
  if (large) {
    // x = stretch^2 - 1. Solve g*x + lambda*log(J) = 0 with x > -1.
    double logdet = log_j(delta), x = 0, logj = 0;
    for (int k = 0; k < 48; ++k) {
      logj = .5 * (logdet + log_j(x));
      double unbalance = g * x + lambda * logj;
      if (fabs(unbalance) < 8e-15 * (1 + fabs(x)))
        break;
      if (k == 47)
        return INVERTED;
      double step = unbalance / (g + .5 * lambda / (1 + x));
      x -= dmin(step, .5 * (1 + x));
      if (!(1 + x > 1e-12 && finite(x)))
        return INVERTED;
    }
    s->jac = sqrt(det * (1 + x));
    s->thickness = sqrt(1 + x);
    pressure = lambda * logj;
    s->beta = g - pressure;
    s->lambda = 2 * s->beta * lambda / (2 * s->beta + lambda);
    s->energy = .5 * (g * (trace + x - 2 * logj) + lambda * sqr(logj));
  } else {
    s->jac = 1;
    s->thickness = 1 - .5 * trace * nu / (1 - nu);
    s->beta = g;
    s->lambda = nu / (1 - nu * nu);
    pressure = .5 * trace * s->lambda;
    s->energy = 0;
  }
  // First Piola P = A (A^T A)^-1 [g*d + pressure*I].
  for (int i = 0; i < 2; ++i) {
    for (int j = 0; j < 2; ++j)
      stress2[i][j] = g * d[i][j] + (i == j ? pressure : 0);
    for (int r = 0; r < 3; ++r)
      s->b[i][r] =
          s->a[0][r] * s->inverse[0][i] + s->a[1][r] * s->inverse[1][i];
  }
  for (int i = 0; i < 2; ++i) {
    for (int r = 0; r < 3; ++r)
      s->p[i][r] = s->b[0][r] * stress2[0][i] + s->b[1][r] * stress2[1][i];
    if (!large)
      s->energy += .5 * dot3(s->p[i], h[i]);
  }
  return finite(s->energy) ? OK : INVERTED;
}

// Schur complement of the thickness degree of freedom. The normal projector
// term cancels the unstressed transverse stiffness and retains geometric
// stress.
static void membrane_block(const MembraneState *s, const double a[2],
                           const double b[2], double *block, int stride,
                           double weight) {
  double d = (a[0] * b[0] + a[1] * b[1]) * s->shear;
  double w =
      s->beta * (a[0] * (s->inverse[0][0] * b[0] + s->inverse[0][1] * b[1]) +
                 a[1] * (s->inverse[1][0] * b[0] + s->inverse[1][1] * b[1]));
  double left[3], right[3];
  for (int r = 0; r < 3; r++) {
    left[r] = s->b[0][r] * a[0] + s->b[1][r] * a[1];
    right[r] = s->b[0][r] * b[0] + s->b[1][r] * b[1];
  }
  for (int r = 0; r < 3; r++)
    for (int c = 0; c < 3; c++)
      block[r * stride + c] +=
          weight *
          ((r == c ? d : 0) - w * s->normal[r] * s->normal[c] +
           s->lambda * left[r] * right[c] + s->beta * right[r] * left[c]);
}

// Six increments in, then energy, thickness, 6 Piola entries and a 6 x 6
// tangent out. Independent finite-difference and rigid-motion tests use this.
EXPORT(membrane_point)
int membrane_point(double *data, double nu, int large) {
  if (!data || !(nu >= 0 && nu <= .48))
    return BAD_INPUT;
  const double base[2][3] = {{1, 0, 0}, {0, 1, 0}},
               axes[2][2] = {{1, 0}, {0, 1}};
  MembraneState s;
  int code = membrane_state(base, (const double (*)[3])data, nu, large, &s);
  if (code)
    return code;
  data[6] = s.energy;
  data[7] = s.thickness;
  memcpy(data + 8, s.p, sizeof(s.p));
  memset(data + 14, 0, 36 * sizeof(double));
  for (int i = 0; i < 2; i++)
    for (int j = 0; j < 2; j++)
      membrane_block(&s, axes[i], axes[j], data + 14 + 18 * i + 3 * j, 6, 1);
  return OK;
}

EXPORT(membrane_init)
int membrane_init(double thickness, double young, double nu, double density) {
  if (!tetra || !boundary || !diag || phase != 1 || attempt ||
      info.ptrSkinMises ||
      !(thickness > 0 && thickness <= .05 && young > 0 && young <= 1e12 &&
        nu >= 0 && nu <= .48 && density > 0 && density <= 30000 && modulus > 0))
    return BAD_INPUT;
  membrane_ratio = young / modulus;
  membrane_nu = nu;
  membrane_depth = thickness;
  skin_mises = NEW(double, triangle_count);
  skin_stress = NEW(double, 6 * triangle_count);
  skin_stretch = NEW(double, triangle_count);
  skin_area = NEW(double, triangle_count);
  if (oom)
    return MEMORY;
  double area = 0;
  for (int f = 0; f < triangle_count; f++) {
    int *ids = boundary + 3 * f;
    double u[3], v[3], normal[3];
    for (int r = 0; r < 3; r++) {
      u[r] = points[3 * ids[1] + r] - points[3 * ids[0] + r];
      v[r] = points[3 * ids[2] + r] - points[3 * ids[0] + r];
    }
    cross3(normal, u, v);
    skin_area[f] = .5 * sqrt(dot3(normal, normal));
    if (!(skin_area[f] > 0))
      return BAD_INPUT;
    area += skin_area[f];
  }
  info.skinAreaM2 = area;
  info.skinVolumeM3 = area * thickness;
  info.skinMassKg = area * thickness * density;
  PTR(ptrSkinMises, skin_mises);
  PTR(ptrSkinStress, skin_stress);
  PTR(ptrSkinStretch, skin_stretch);
  PTR(ptrSkinArea, skin_area);
  return OK;
}

static int membrane_assemble(const double *u, int tangent, double scale) {
  double energy = 0, peak = 0, min_stretch = 1e30;
  for (int f = 0; f < triangle_count; f++) {
    const int *ids = boundary + 3 * f;
    double base[2][3], x[3], y[3], normal[3];
    for (int r = 0; r < 3; r++) {
      x[r] = points[3 * ids[1] + r] - points[3 * ids[0] + r];
      y[r] = points[3 * ids[2] + r] - points[3 * ids[0] + r];
    }
    double length = sqrt(dot3(x, x)), height = 2 * skin_area[f] / length;
    for (int r = 0; r < 3; r++)
      base[0][r] = x[r] / length;
    cross3(normal, base[0], y);
    for (int r = 0; r < 3; r++)
      normal[r] /= height;
    cross3(base[1], normal, base[0]);
    double off = dot3(base[0], y) / length;
    double g[3][2] = {{-spacing / length, spacing * (off - 1) / height},
                      {spacing / length, -spacing * off / height},
                      {0, spacing / height}};
    double h[2][3] = {{0}};
    for (int r = 0; r < 3; r++)
      for (int a = 0; a < 2; a++)
        for (int j = 1; j < 3; j++)
          h[a][r] +=
              g[j][a] * (u[3 * ids[j] + r] - u[3 * ids[0] + r]) / spacing;
    // A fully bonded skin follows the core surface temperature and shares
    // its expansion coefficient. Scale the reference gradients for both
    // the internal force and the consistent condensed tangent.
    double stretch = 1;
    if (thermo && node_temperature) {
      double t = 0;
      for (int i = 0; i < 3; i++)
        t += (node_temperature[ids[i]] - thermal_ambient) / 3;
      double strain = scale * thermal_alpha * t;
      if (nonlinear)
        stretch += strain;
      if (!(stretch > .1))
        return INVERTED;
      for (int a = 0; a < 2; a++)
        for (int r = 0; r < 3; r++) {
          h[a][r] = (h[a][r] - base[a][r] * strain) / stretch;
          g[r][a] /= stretch;
        }
    }
    MembraneState s;
    int code = membrane_state(base, h, membrane_nu, nonlinear, &s);
    if (code)
      return code;
    double weight = skin_area[f] * membrane_depth * membrane_ratio /
                    (sqr(spacing) * spacing);
    energy += s.energy * weight;
    skin_stretch[f] = s.thickness * stretch;
    min_stretch = dmin(min_stretch, skin_stretch[f]);
    double *sig = skin_stress + 6 * f;
    for (int k = 0; k < 6; k++) {
      int r = k % 3, c = k < 3 ? r : (r + 1) % 3;
      double sigma = s.p[0][r] * s.a[0][c] + s.p[1][r] * s.a[1][c];
      sig[k] = sigma * modulus * membrane_ratio / (1e6 * s.jac * stretch * stretch * stretch);
    }
    double vm2 = .5 * (sqr(sig[0] - sig[1]) + sqr(sig[1] - sig[2]) +
                       sqr(sig[2] - sig[0])) +
                 3 * (sqr(sig[3]) + sqr(sig[4]) + sqr(sig[5]));
    skin_mises[f] = sqrt(vm2);
    peak = dmax(peak, skin_mises[f]);
    for (int i = 0; i < 3; i++) {
      int a = ids[i];
      for (int r = 0; r < 3; r++)
        internal[3 * a + r] +=
            weight * (s.p[0][r] * g[i][0] + s.p[1][r] * g[i][1]);
      if (!tangent || a >= nfree)
        continue;
      int begin = row_start[a], end = row_start[a + 1], width = end - begin;
      for (int j = 0; j < 3; j++) {
        if (ids[j] > a)
          continue;
        int k = begin;
        while (k < end && adj[k] != ids[j])
          ++k;
        if (k == end)
          return BAD_INPUT;
        membrane_block(&s, g[i], g[j], K + 9 * begin + 3 * (k - begin),
                       3 * width, weight);
      }
    }
  }
  info.skinMisesMPa = peak;
  info.minSkinStretch = min_stretch;
  info.skinEnergyJ = energy * force_unit * spacing;
  info.strainEnergyJ += info.skinEnergyJ;
  return OK;
}
