// Total Lagrangian eight-node hexahedra. Integrate in the undeformed domain
// with the 2 x 2 x 2 tensor Gauss rule. Unknowns passed to the linear solver
// are u/h and the force unit is E h^2. All public fields use SI except MPa.
#include "sparse.h"
static const int corner[8][3] = {{0, 0, 0}, {1, 0, 0}, {1, 1, 0}, {0, 1, 0},
                                 {0, 0, 1}, {1, 0, 1}, {1, 1, 1}, {0, 1, 1}};
static int *hex;
static unsigned char *held;
static double *points, *disp, *load, *internal, *delta, *trial_u, *stress, *mises, *min_det;
static double grad[8][8][3], mu, lam, modulus, force_unit, load_norm;
static int thermo, no_traction, nonlinear, increments, phase, attempt, slots[8][8];
static double target_tol;
#include "plastic.h"
#include "tetra.h"

// Inverse hyperbolic tangent series for log on [sqrt(1/2),sqrt(2)] after binary
// range reduction. Avoid host callbacks in the quadrature loop. Only called on
// positive J.
static double log_j(double delta) {
  double x = 1 + delta;
  int k = 0;
  while (x < 0.7071067811865475) {
    x *= 2;
    --k;
  }
  while (x > 1.4142135623730951) {
    x *= 0.5;
    ++k;
  }
  double t = k == 0 ? delta / (2 + delta) : (x - 1) / (x + 1), v = t * t, s = 1.0 / 23;
  for (int j = 21; j >= 1; j -= 2)
    s = 1.0 / j + v * s;
  return 2 * t * s + k * 0.69314718055994530942;
}
#include "hencky.h"
#include "membrane.h"
#include "relief.h"
static void shape_functions(void) {
  for (int g = 0; g < 8; ++g) {
    double p[3];
    for (int a = 0; a < 3; ++a)
      p[a] = 0.5 + (corner[g][a] - 0.5) * 0.5773502691896258;
    for (int i = 0; i < 8; ++i)
      for (int a = 0; a < 3; ++a) {
        double d = corner[i][a] ? 1.0 : -1.0;
        for (int b = 0; b < 3; ++b)
          if (a != b)
            d *= corner[i][b] ? p[b] : 1 - p[b];
        grad[g][i][a] = d;
      }
  }
  for (int i = 0; i < 8; ++i)
    for (int j = 0; j < 8; ++j) {
      int slot = 13;
      for (int a = 0; a < 3; ++a)
        slot += (corner[j][a] - corner[i][a]) * (a == 0 ? 1 : a == 1 ? 3 : 9);
      slots[i][j] = 3 * slot;
    }
}
// Material response with Young's modulus scaled to one. B = F^-T, P is the
// first Piola stress, sigma is the symmetric Cauchy stress in Voigt order.
static int response(const double H[3][3], double P[3][3], double B[3][3], double *sigma, double *J,
                    double *beta, double *energy) {
  double F[3][3], det = 1, ln = 0;
  for (int i = 0; i < 3; ++i)
    for (int j = 0; j < 3; ++j)
      F[i][j] = (i == j) + H[i][j];
  if (nonlinear) {
    for (int i = 0; i < 3; ++i)
      for (int j = 0; j < 3; ++j)
        B[i][j] = F[(i + 1) % 3][(j + 1) % 3] * F[(i + 2) % 3][(j + 2) % 3] -
                  F[(i + 2) % 3][(j + 1) % 3] * F[(i + 1) % 3][(j + 2) % 3];
    // Compute det(I+H)-1 and F-F^-T without subtracting nearly equal
    // numbers. Small-strain loads on large, stiff airframes need this.
    double trace = H[0][0] + H[1][1] + H[2][2], higher = 0;
    for (int i = 0; i < 3; ++i) {
      int j = (i + 1) % 3, k = (i + 2) % 3;
      higher +=
          H[i][i] * H[j][j] - H[i][j] * H[j][i] + H[0][i] * (H[1][j] * H[2][k] - H[1][k] * H[2][j]);
    }
    double diff = trace + higher;
    det = 1 + diff;
    if (!(det > 1e-7 && det < 1e7))
      return INVERTED;
    ln = log_j(diff);
    double e = 0, A[3][3];
    for (int i = 0; i < 3; ++i)
      for (int j = 0; j < 3; ++j) {
        B[i][j] /= det;
        A[i][j] = H[i][j] + H[j][i] + H[i][0] * H[j][0] + H[i][1] * H[j][1] + H[i][2] * H[j][2];
        e += H[i][j] * H[i][j];
      }
    for (int i = 0; i < 3; ++i)
      for (int j = 0; j < 3; ++j)
        P[i][j] =
            mu * (A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]) + lam * ln * B[i][j];
    double remainder = fabs(diff) < 1e-4
                           ? diff * diff * (0.5 + diff * (-1.0 / 3 + diff * (0.25 - 0.2 * diff)))
                           : diff - ln;
    *energy = 0.5 * mu * e + mu * (remainder - higher) + 0.5 * lam * ln * ln;
  } else {
    double trace = H[0][0] + H[1][1] + H[2][2];
    *energy = 0;
    for (int i = 0; i < 3; ++i)
      for (int j = 0; j < 3; ++j) {
        F[i][j] = B[i][j] = (i == j);
        P[i][j] = mu * (H[i][j] + H[j][i]) + (i == j ? lam * trace : 0);
        *energy += 0.5 * P[i][j] * H[i][j];
      }
  }
  *beta = mu - lam * ln;
  *J = det;
  for (int a = 0; a < 6; ++a) {
    int i = a % 3, j = a < 3 ? i : (i + 1) % 3;
    sigma[a] = (P[i][0] * F[j][0] + P[i][1] * F[j][1] + P[i][2] * F[j][2]) / det;
  }
  return OK;
}
// Accessed by patch tests independently of the mesh and the equilibrium solve.
EXPORT(material) int material(double *data, double nu, int large) {
  if (!data || !(nu > -0.99 && nu < 0.5))
    return BAD_INPUT;
  double P[3][3], B[3][3], beta;
  mu = 0.5 / (1 + nu);
  lam = nu / ((1 + nu) * (1 - 2 * nu));
  nonlinear = large;
  int code = response((const double (*)[3])data, P, B, data + 9, data + 15, &beta, data + 16);
  if (code)
    return code;
  memcpy(data + 17, P, 9 * sizeof(double));
  return OK;
}
static int assemble(const double *u, int tangent, double scale) {
  if (tangent)
    memset(K, 0, sizeof(double) * row_start[nfree] * 9);
  memset(internal, 0, sizeof(double) * 3 * nn);
  double minj = 1e30, maxj = 0, peak = 0, energy = 0;
  double sum_dp = 0, max_dp = 0, max_gradient = 0;
  double yielded = 0;
  int nlocal = tetra ? 4 : 8;
  int gauss = tetra ? 1 : 8;
  for (int el = 0; el < ne; ++el) {
    int *ids = tetra ? tetra + 4 * el : hex + 8 * el;
    double weight = tetra ? tet_weights[el] : 1. / 8;
    double loc[8][3], avg[6] = {0}, local_vm = 0, local_min = 1e30;
    double eq_pct = 0;
    double expansion = thermo ? scale * thermal_strain[el] : 0;
    double stretch = nonlinear ? 1 + expansion : 1;
    if (!(stretch > .1))
      return INVERTED;
    for (int i = 0; i < nlocal; ++i)
      for (int a = 0; a < 3; ++a)
        loc[i][a] = u[3 * ids[i] + a] / spacing;
    for (int g = 0; g < gauss; ++g) {
      const double (*derivative)[3] =
          tetra ? (const double (*)[3])(tet_derivatives + 12 * el) : (const double (*)[3])grad[g];
      double H[3][3] = {{0}}, P[3][3], B[3][3], sig[6], jdet, beta, e;
      for (int i = 0; i < nlocal; ++i)
        for (int a = 0; a < 3; ++a)
          for (int b = 0; b < 3; ++b)
            H[a][b] += loc[i][a] * derivative[i][b];
      double shear = mu, lambda = lam, rank = 0;
      PlasticTangent alg;
      LogTangent log_alg;
      int multiplicative = nonlinear && j2;
      double mag = 0;
      for (int i = 0; i < 3; ++i)
        for (int j = 0; j < 3; ++j)
          mag += sqr(H[i][j]);
      max_gradient = dmax(max_gradient, mag);
      // At small strain subtract the free thermal strain. For the finite
      // strain model the elastic gradient is F / stretch. Use stored energy
      // per unit initial volume to differentiate with respect to total F.
      if (thermo) {
        for (int i = 0; i < 3; ++i)
          for (int j = 0; j < 3; ++j)
            H[i][j] = (H[i][j] - (i == j ? expansion : 0)) / stretch;
      }
      if (j2) {
        int gp = (el * gauss + g) * 7;
        if (multiplicative) {
          int code = log_return(H, committed + gp, candidate + gp, P, B, sig, &jdet, &e, &log_alg);
          if (code)
            return code;
          beta = 0;
        } else {
          radial_return(H, committed + gp, candidate + gp, P, sig, &e, &alg);
          shear = beta = alg.shear;
          lambda = alg.bulk_lambda;
          rank = alg.rank;
          jdet = 1;
          for (int i = 0; i < 3; ++i)
            for (int j = 0; j < 3; ++j)
              B[i][j] = i == j;
        }
        double ep = candidate[gp + 6];
        if (ep > 0)
          yielded += weight;
        eq_pct = dmax(eq_pct, 100 * ep);
        sum_dp += ep * weight;
      } else {
        int code = response(H, P, B, sig, &jdet, &beta, &e);
        if (code)
          return code;
      }
      if (thermo && nonlinear) {
        for (int i = 0; i < 3; ++i)
          for (int j = 0; j < 3; ++j)
            P[i][j] /= stretch;
        double cube = stretch * stretch * stretch;
        jdet *= cube;
        for (int i = 0; i < 6; ++i)
          sig[i] /= cube;
        shear /= sqr(stretch);
        lambda /= sqr(stretch);
        beta /= sqr(stretch);
      }
      local_min = dmin(local_min, jdet);
      maxj = dmax(maxj, jdet);
      energy += e * weight;
      for (int a = 0; a < 6; ++a)
        avg[a] += sig[a] / gauss;
      double vm2 = 0.5 * (sqr(sig[0] - sig[1]) + sqr(sig[1] - sig[2]) + sqr(sig[2] - sig[0])) +
                   3 * (sqr(sig[3]) + sqr(sig[4]) + sqr(sig[5]));
      local_vm = dmax(local_vm, sqrt(vm2));
      double bn[8][3], direction[8][3];
      for (int i = 0; i < nlocal; ++i) {
        const double *ni = derivative[i];
        if (multiplicative && tangent)
          log_gradient(&log_alg, ni, direction[i], stretch);
        for (int a = 0; a < 3; ++a) {
          internal[3 * ids[i] + a] +=
              (P[a][0] * ni[0] + P[a][1] * ni[1] + P[a][2] * ni[2]) * weight;
          bn[i][a] = B[a][0] * ni[0] + B[a][1] * ni[1] + B[a][2] * ni[2];
          if (rank > 0)
            direction[i][a] =
                alg.normal[a][0] * ni[0] + alg.normal[a][1] * ni[1] + alg.normal[a][2] * ni[2];
        }
      }
      if (tangent)
        for (int i = 0; i < nlocal; ++i) {
          if (ids[i] >= nfree)
            continue;
          for (int j = 0; j < nlocal; ++j)
            if (ids[j] <= ids[i]) {
              const double *a = derivative[i], *b = derivative[j];
              double full[3][3];
              if (multiplicative)
                log_block(&log_alg, direction[i], direction[j], full);
              double dot = shear * (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
              // Consistent derivative dP/dF, including the stress-dependent
              // term.
              for (int r = 0; r < 3; ++r) {
                int first = row_start[ids[i]], width = row_start[ids[i] + 1] - first;
                double *block = K + 9 * first + r * 3 * width +
                                (tetra ? tet_slots[16 * el + 4 * i + j] : slots[i][j]);
                for (int s = 0; s < 3; ++s) {
                  if (multiplicative) {
                    block[s] += full[r][s] * weight;
                    continue;
                  }
                  double correction = rank > 0 ? rank * direction[i][r] * direction[j][s] : 0;
                  block[s] += ((r == s ? dot : 0) + lambda * bn[i][r] * bn[j][s] +
                               beta * bn[j][r] * bn[i][s] - correction) *
                              weight;
                }
              }
            }
        }
    }
    for (int i = 0; i < 6; ++i)
      stress[6 * el + i] = avg[i] * modulus / 1e6;
    if (j2) {
      plastic_pct[el] = eq_pct;
      max_dp = dmax(max_dp, eq_pct);
    }
    mises[el] = local_vm * modulus / 1e6;
    min_det[el] = local_min;
    minj = dmin(minj, local_min);
    peak = dmax(peak, mises[el]);
  }
  info.minJ = minj;
  info.maxJ = maxj;
  info.maxMisesMPa = peak;
  info.strainEnergyJ = energy * force_unit * spacing;
  if (info.ptrSkinMises) {
    int code = membrane_assemble(u, tangent, scale);
    if (code)
      return code;
  }
  info.gradient = sqrt(max_gradient);
  if (j2) {
    info.dissipatedJ = sum_dp * y0 * force_unit * spacing;
    info.maxPlasticPct = max_dp;
    info.plasticVolumePct =
        100.0 * yielded / (tetra ? info.meshVolume / (spacing * spacing * spacing) : ne);
  }
  if (relief) {
    int code=rel_load(u,scale);
    if(code) return code;
  }
  double norm = 0, peak_u = 0, support[3] = {0};
  for (int i = 0; i < nn; ++i) {
    double dd = 0;
    for (int a = 0; a < 3; ++a) {
      int k = 3 * i + a;
      dd += sqr(u[k]);
      double diff = internal[k] * force_unit - scale * load[k];
      if (relief) diff -= inertia_load[k];
      if (i < nfree) {
        if (tangent)
          delta[k] = -diff / force_unit;
        norm += diff * diff;
        internal[k] = 0;
      } else {
        internal[k] = diff;
        support[a] += diff;
      }
    }
    peak_u = dmax(peak_u, dd);
  }
  info.rx = support[0];
  info.ry = support[1];
  info.rz = support[2];
  double applied[3] = {0}, balance[3] = {0};
  for (int i = 0; i < nn; ++i) {
    double r[3] = {points[3 * i] - info.refX, points[3 * i + 1] - info.refY,
                   points[3 * i + 2] - info.refZ};
    torque(applied, r, load + 3 * i);
    double sum[3];
    for (int j = 0; j < 3; ++j) {
      if (nonlinear)
        r[j] += u[3 * i + j];
      sum[j] = scale * load[3 * i + j] + internal[3 * i + j];
      if (relief) sum[j] += inertia_load[3 * i + j];
    }
    torque(balance, r, sum);
  }
  info.momentX = applied[0];
  info.momentY = applied[1];
  info.momentZ = applied[2];
  info.balanceNm = sqrt(sqr(balance[0]) + sqr(balance[1]) + sqr(balance[2]));
  info.maxDispMm = 1000 * sqrt(peak_u);
  info.relative = sqrt(norm) / (load_norm * (scale > 0 ? scale : 1));
  return finite(info.relative) && finite(energy) ? OK : INVERTED;
}

// Axial patch and prescribed-force tests use a regular block without a loft.
EXPORT(block) int block(int a, int b, int c, double h) {
  if (a < 1 || a > 96 || b < 1 || b > 96 || c < 1 || c > 96 || !(h > 0 && h < 1e4))
    return BAD_INPUT;
  for (int i = 0; i < 3; ++i)
    origin[i] = -3 * h;
  info.extent = imax(a, imax(b, c)) * h;
  int error = grid_init(a + 6, b + 6, c + 6, h);
  if (error)
    return error;
  for (int k = 3; k < c + 3; ++k)
    for (int j = 3; j < b + 3; ++j)
      for (int i = 3; i < a + 3; ++i)
        mask[cell(i, j, k)] = 2;
  return grid_finish();
}
static int mount(double position, double band, int axial) {
  node_id = NEW(int, total);
  hex = NEW(int, ne * 8);
  if (oom)
    return MEMORY;
  int off[8];
  for (int i = 0; i < 8; ++i)
    off[i] = cell(corner[i][0], corner[i][1], corner[i][2]);
  int left = nx, right = 0;
  nn = 0;
  for (int e = 0; e < ne; ++e) {
    for (int j = 0; j < 8; ++j) {
      int v = occupied[e] + off[j];
      if (!node_id[v]) {
        ++nn;
        node_id[v] = 1;
        left = imin(left, v % nx);
        right = imax(right, v % nx);
      }
    }
  }
  if (nn > 85000)
    return TOO_LARGE;
  host = NEW(int, nn);
  held = NEW(unsigned char, nn);
  points = NEW(double, nn * 3);
  if (oom)
    return MEMORY;
  nfree = 0;
  int last = nn;
  double cut = left + position * (right - left);
  double width = dmax(0.75, band * info.extent / spacing / 2);
  for (int i = 0; i < total; ++i)
    if (node_id[i]) {
      int x, y, z;
      ijk(i, &x, &y, &z);
      int clamp = axial ? x == left : (fabs(x - cut) <= width && fabs(y - 0.5 * ny) <= width);
      if (!relief && clamp)
        host[--last] = i;
      else
        host[nfree++] = i;
    }
  info.fixedNodes = nn - nfree;
  info.nodes = nn;
  info.dofs = nd = nfree * 3;
  if ((!relief && nn - nfree < 3) || nfree < 1)
    return SUPPORT;
  dissect(host, nfree);
  for (int i = 0; i < nn; ++i) {
    node_id[host[i]] = i + 1;
    held[i] = i >= nfree;
    for (int a = 0; a < 3; ++a)
      points[i * 3 + a] = origin[a] + spacing * axis_coord(host[i], a);
  }
  for (int e = 0; e < ne; ++e)
    for (int j = 0; j < 8; ++j)
      hex[8 * e + j] = node_id[occupied[e] + off[j]] - 1;
  PTR(ptrHex, hex);
  PTR(ptrPoints, points);
  PTR(ptrHeld, held);
  return OK;
}
#include "transfer.h"
// kind 0: distributed vertical load; 1: lifting surfaces only;
// 2: CFD pressure traction; 3: uniaxial verification block; 4: temperature
// field.
static int distribute(double magnitude, double asymmetry, int kind) {
  double sum = 0;
  for (int e = 0; e < ne; ++e) {
    int q = occupied[e];
    if (kind == 1 && mask[q] != 2 && mask[q] != 3)
      continue;
    for (int s = 0; s < 6; ++s) {
      if (mask[q + stride[s]])
        continue;
      int a = s / 2;
      double w;
      if (kind == 2)
        w = pressure_load[e * 6 + s] * sqr(spacing) * (s % 2 ? -1 : 1);
      else {
        if (s != (kind == 3 ? 1 : 5))
          continue;
        int y = (q / nx) % ny;
        w = 1 + asymmetry * (2 * (y + 0.5) - ny) * spacing / info.extent;
        sum += w;
      }
      for (int j = 0; j < 8; ++j)
        if (corner[j][a] == s % 2)
          load[3 * hex[8 * e + j] + a] += 0.25 * w;
    }
  }
  if (kind != 2 && sum <= 0)
    return NO_LOAD;
  double factor = kind == 2 ? magnitude : magnitude / sum;
  double f[3] = {0};
  load_norm = 0;
  for (int i = 0; i < 3 * nn; ++i) {
    load[i] *= factor;
    f[i % 3] += load[i];
    if (i < nd)
      load_norm += sqr(load[i]);
  }
  info.fx = f[0];
  info.fy = f[1];
  info.fz = f[2];
  load_norm = sqrt(load_norm);
  if (!(load_norm > 1e-16))
    return NO_LOAD;
  return OK;
}
EXPORT(fem_init)
int fem_init(double young, double nu, double position, double band, double magnitude,
             double asymmetry, int kind, int large, int steps, double tolerance) {
  if (ne < 1 ||
      !(young > 0 && young <= 2e12 && nu >= 0 && nu <= 0.48 && position >= 0 && position <= 1 &&
        band >= 0 && band <= 1 && fabs(magnitude) <= 1e10 && fabs(asymmetry) <= 0.95 &&
        tolerance >= 1e-10 && tolerance <= 1e-2) ||
      steps < 1 || steps > 100 || kind < 0 || kind > 6)
    return BAD_INPUT;
  if (kind == 4 && !heat_ready)
    return BAD_INPUT;
  if ((tetra && kind < 5) || (kind == 6 && (!tetra || magnitude != 0)))
    return BAD_INPUT;
  if (!tetra && info.components != 1)
    return SEPARATE;
  if (kind == 2 && !pressure_load)
    return NO_FLOW;
  if (!tetra && ne > 60000)
    return TOO_LARGE;
  int code = tetra ? tet_mount(band) : mount(position, band, kind == 3);
  if (code)
    return code;
  modulus = young;
  force_unit = young * spacing * spacing;
  mu = 0.5 / (1 + nu);
  lam = nu / ((1 + nu) * (1 - 2 * nu));
  thermo = kind == 4;
  no_traction = kind == 6;
  j2 = 0;
  unload = 0;
  nonlinear = large;
  increments = steps;
  target_tol = tolerance;
  phase = 1;
  attempt = 0;
  info.newton = 0;
  shape_functions();
  load = NEW(double, nn * 3);
  disp = NEW(double, nn * 3);
  trial_u = NEW(double, nn * 3);
  internal = NEW(double, nn * 3);
  delta = NEW(double, nd);
  stress = NEW(double, ne * 6);
  mises = NEW(double, ne);
  min_det = NEW(double, ne);
  if (oom)
    return MEMORY;
  PTR(ptrDisp, disp);
  PTR(ptrStress, stress);
  PTR(ptrMises, mises);
  PTR(ptrJ, min_det);
  PTR(ptrLoad, load);
  PTR(ptrReaction, internal);
  if (thermo) {
    // The forcing scale is the initial thermal imbalance at full heating.
    load_norm = force_unit;
    code = assemble(disp, 0, 1);
    if (code)
      return code;
    load_norm = force_unit * info.relative;
    if (!(load_norm > 1e-16))
      return NO_LOAD;
  } else if (kind == 6) {
    // A nodal force set or a temperature frame must follow before Newton.
    load_norm = 0;
  } else {
    code = kind == 5 ? transfer_pressure(magnitude) : distribute(magnitude, asymmetry, kind);
    if (code)
      return code;
  }
  return symbolic();
}
#ifdef NODAL_LOADS
// Nodal forces supplied in the original .tet order (N). Never combine
// them implicitly with a surface load, a g multiplier or a second import.
// The input digest and the complete node count are checked by the hosts.
EXPORT(tet_forces)
int tet_forces(const double *forces, int count) {
  if (!tetra || !node_id || !disp || !load || !forces || count != nn ||
      !no_traction || load_norm != 0 || attempt || phase != 1)
    return BAD_INPUT;
  double sum[3] = {0}, norm = 0;
  for (int i = 0; i < nn; ++i)
    for (int j = 0; j < 3; ++j) {
      double f = forces[3 * i + j];
      if (!(fabs(f) <= 1e12))
        return BAD_INPUT;
      sum[j] += f;
      if (node_id[i] < nfree)
        norm += sqr(f);
    }
  if (!(norm > 1e-32))
    return NO_LOAD;
  for (int i = 0; i < nn; ++i)
    for (int j = 0; j < 3; ++j)
      load[3 * node_id[i] + j] = forces[3 * i + j];
  info.fx = sum[0];
  info.fy = sum[1];
  info.fz = sum[2];
  load_norm = sqrt(norm);
  no_traction = 0;
  return OK;
}
#endif
// Each host call performs at most one Newton update. An unconverged partial
// step is never returned as a completed equilibrium configuration.
EXPORT(fem_next) int fem_next(void) {
  if (phase > increments * (1 + unload))
    return OK;
  if (phase < 1 || !diag)
    return BAD_INPUT;
  if (no_traction && load_norm == 0) {
    if (!tetra || !thermo || !heat_ready)
      return BAD_INPUT;
    // Scale the residual by the force needed to prevent thermal expansion
    // at every node. An unchanged temperature field is a valid zero state.
    load_norm = force_unit;
    int initial = assemble(disp, 0, 1);
    if (initial)
      return initial;
    load_norm = force_unit * info.relative;
    if (load_norm == 0)
      load_norm = 1;
  }
  if (no_traction && relief && attempt == 0) {
    // A zero-displacement predictor can put a slender, freely expanding
    // structure into compression and make the initial tangent indefinite.
    // Advance the stress-free uniform dilation exactly. For nonuniform
    // fields start on the tensile side of the thermal strain increment.
    double sign = phase <= increments ? 1 : -1;
    double step = sign * thermal_strain[0];
    for (int e = 1; e < ne; ++e)
      step = dmax(step, sign * thermal_strain[e]);
    for (int k = 0; k < nd; ++k)
      disp[k] += step / increments * (points[k] - base_cg[k % 3]);
  }
  // Combined TET4 studies already have a nonzero aerodynamic load. Preserve
  // that scale regardless of the size of the initial thermal imbalance so
  // a stiff, freely expanding body cannot hide a mechanical force residual.
  double scale = (double)(phase <= increments ? phase : 2 * increments - phase) / increments;
  info.loadFactor = scale;
  info.step = phase;
  int code = assemble(disp, 1, scale);
  if (code)
    return code;
  if (info.relative > target_tol) {
    if (relief)
      rel_pin();
    code = factor_solve(delta);
    if (code)
      return code;
    if (relief) {
      code=rel_project(disp);
      if(code) return code;
    }
    double prev = info.relative;
    double work0 = info.strainEnergyJ + info.dissipatedJ;
    for (int i = 0; i < nd; ++i)
      work0 -= scale * load[i] * disp[i];
    // Frozen inertial forces give a work test for the search direction.
    // Recompute the actual inertia at every trial and accept convergence
    // exclusively on all components of the updated residual.
    double inertiaWork = 0;
    if (relief)
      for (int i = 0; i < nd; ++i)
        inertiaWork += inertia_load[i] * spacing * delta[i];
    double a = 1;
    int accepted = 0;
    for (int back = 0; back < 16; ++back) {
      for (int i = 0; i < nd; ++i)
        trial_u[i] = disp[i] + a * spacing * delta[i];
      code = assemble(trial_u, 0, scale);
      if (!code) {
        double work = info.strainEnergyJ + info.dissipatedJ;
        for (int i = 0; i < nd; ++i)
          work -= scale * load[i] * trial_u[i];
        if (info.relative <= target_tol || info.relative < prev * (1 - 1e-4 * a) ||
            work - a * inertiaWork < work0 - 1e-12 * fabs(work0)) {
          accepted = 1;
          break;
        }
      }
      a *= 0.5;
    }
    if (!accepted) {
      assemble(disp, 0, scale);
      return SEARCH;
    }
    memcpy(disp, trial_u, sizeof(double) * nd);
    info.lineScale = a;
    ++attempt;
    ++info.newton;
  }
  info.iteration = attempt;
  if (info.relative <= target_tol) {
    if (j2) {
      memcpy(committed, candidate, 7 * (tetra ? 1 : 8) * ne * sizeof(double));
    }
    info.peakGradient = dmax(info.peakGradient, info.gradient);
    if (phase == increments) {
      info.atLoadMm = info.maxDispMm;
      info.atLoadMPa = info.maxMisesMPa;
    }
    ++phase;
    attempt = 0;
  } else if (attempt >= 25)
    return ITERATIONS;
  return phase > increments * (1 + unload) ? OK : MORE;
}
