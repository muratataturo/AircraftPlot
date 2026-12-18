// A prescribed pressure coefficient at each STL face corner. We integrate
// the lumped triangle load (area vector / 3 per vertex) in the reference
// configuration. Trilinear HEX8 weights reproduce positions as well as the
// partition of unity, hence the resultant and moment are both conserved.
static const double *surface_cp;
static double external_area;
static const double *skin_vectors, *wall_motion;
static int skin_rows, include_shear;
EXPORT(skin_pressure)
int skin_pressure(const double *cp, int count, double area, double dx,
                  double dy, double dz) {
  if (!cp || count != 3 * triangle_count || !(area > 0 && area <= 1e7) ||
      ne < 1 || !(fabs(dx * dx + dy * dy + dz * dz - 1) < 1e-7 && dx > 0.5))
    return BAD_INPUT;
  surface_cp = cp;
  skin_vectors = 0;
  wall_motion = 0;
  skin_rows = 0;
  external_area = area;
  axis[0][0] = dx;
  axis[0][1] = dy;
  axis[0][2] = dz;
  double r = sqrt(dx * dx + dz * dz);
  axis[1][0] = -dz / r;
  axis[1][1] = 0;
  axis[1][2] = dx / r;
  axis[2][0] = -dx * dy / r;
  axis[2][1] = r;
  axis[2][2] = -dz * dy / r;
  info.cpMin = 1e20;
  info.cpMax = -1e20;
  for (int j = 0; j < count; j++) {
    if (!(fabs(cp[j]) <= 100))
      return BAD_INPUT;
    info.cpMin = dmin(info.cpMin, cp[j]);
    info.cpMax = dmax(info.cpMax, cp[j]);
  }
  span_force = NEW(double, 6 * ny);
  return oom ? MEMORY : OK;
}
// One row per distinct vertex, addressed by its first STL corner index.
// The two three-vectors are integrated pressure and skin-friction loads in
// N/Pa. Cp, |Cf| and y+ are interpolated for display only. Never multiply
// the transferred loads by another area or use the display Cp to load them.
EXPORT(skin_traction)
int skin_traction(const double *rows, int count, int total) {
  if (!surface_cp || wall_motion || !rows || count < 1 ||
      count > 3 * triangle_count || (total != 0 && total != 1))
    return BAD_INPUT;
  int previous = -1;
  for (int i = 0; i < count; i++) {
    const double *a = rows + i * 9;
    if (!(a[0] > previous && a[0] < 3 * triangle_count && a[0] == floor(a[0])))
      return BAD_INPUT;
    previous = (int)a[0];
    for (int j = 1; j < 9; j++)
      if (!(fabs(a[j]) <= 1e6))
        return BAD_INPUT;
  }
  skin_vectors = rows;
  skin_rows = count;
  include_shear = total;
  return OK;
}
static int project_vertex(const double *p, const double *f, const double *fp) {
  double v[3];
  int base[3], neighbor[3];
  for (int i = 0; i < 3; i++) {
    v[i] = (p[i] - origin[i]) / spacing;
    base[i] = (int)floor(v[i]);
    double u = v[i] - base[i];
    neighbor[i] = u < 1e-7 ? -1 : u > 1 - 1e-7 ? 1 : 0;
  }
  // An exactly aligned surface can touch the element on either side.
  for (int j = 0; j < 8; j++) {
    int elem[3];
    for (int i = 0; i < 3; i++)
      elem[i] = base[i] + neighbor[i] * corner[j][i];
    int q = cell(elem[0], elem[1], elem[2]);
    if (!mask[q])
      continue;
    for (int k = 0; k < 8; k++) {
      double weight = 1;
      for (int i = 0; i < 3; i++) {
        double t = v[i] - elem[i];
        weight *= corner[k][i] ? t : 1 - t;
      }
      int id = node_id[q + cell(corner[k][0], corner[k][1], corner[k][2])] - 1;
      for (int i = 0; i < 3; i++)
        load[3 * id + i] += weight * f[i];
    }
    for (int i = 0; i < 3; i++) {
      double dc = along(f, i);
      span_force[elem[1] * 6 + i] += dc;
      span_force[elem[1] * 6 + i + 3] += along(fp, i);
    }
    return OK;
  }
  return NO_LOAD;
}
// Displacements in metres on the last CFD wall. Reuse its area vectors
// while solving on the reference solid. New normals are obtained only by
// moving the fluid grid and rerunning CFD between structural solves.
EXPORT(skin_motion)
int skin_motion(const double *d, int length) {
  if (!surface_cp || skin_vectors || !d || length != 9 * triangle_count)
    return BAD_INPUT;
  for (int i = 0; i < length; i++)
    if (!(fabs(d[i]) <= 1e4))
      return BAD_INPUT;
  wall_motion = d;
  return OK;
}
static void corner_area(const double *p, double *area) {
  for (int i = 0; i < 3; i++) {
    int j = (i + 1) % 3, k = (i + 2) % 3;
    area[i] = ((p[j + 3] - p[j]) * (p[k + 6] - p[k]) -
               (p[k + 3] - p[k]) * (p[j + 6] - p[j])) /
              6;
  }
}
static int transfer_pressure(double pressure) {
  if (!surface_cp || !triangle_data || !(pressure > 0))
    return NO_FLOW;
  double F[3] = {0}, M[3] = {0}, P[3] = {0};
  int row = 0;
  double ref[3] = {info.refX, info.refY, info.refZ};
  denom = pressure * external_area;
  for (int t = 0; t < triangle_count; t++) {
    const double *p = triangle_data + 10 * t;
    double area[3];
    corner_area(p, area);
    if (wall_motion) {
      double shifted[9], original[3];
      for (int i = 0; i < 9; i++)
        shifted[i] = p[i] + wall_motion[9 * t + i];
      for (int i = 0; i < 3; i++)
        original[i] = area[i];
      corner_area(shifted, area);
      double prod = 0, a0 = 0, a1 = 0;
      for (int i = 0; i < 3; i++) {
        prod += area[i] * original[i];
        a0 += original[i] * original[i];
        a1 += area[i] * area[i];
      }
      if (!(prod > 0 && a1 >= .04 * a0 && a1 <= 25 * a0))
        return BAD_INPUT;
    }
    for (int k = 0; k < 3; k++) {
      const double *a = 0;
      if (skin_vectors) {
        if (row == skin_rows || (int)skin_vectors[9 * row] != 3 * t + k)
          continue;
        a = skin_vectors + 9 * row++;
      }
      double force[3], fp[3], r[3];
      for (int i = 0; i < 3; i++) {
        fp[i] = a ? pressure * a[1 + i]
                  : -pressure * surface_cp[t * 3 + k] * area[i];
        force[i] = a && include_shear ? fp[i] + pressure * a[4 + i] : fp[i];
        P[i] += fp[i];
        r[i] = p[3 * k + i] - ref[i];
        F[i] += force[i];
      }
      torque(M, r, force);
      if (tetra) {
        int n = boundary[3 * t + k];
        int y = (int)floor((points[3 * n + 1] - origin[1]) / spacing);
        y = imin(y, ny - 4);
        for (int i = 0; i < 3; i++) {
          load[3 * n + i] += force[i];
          double dc = along(force, i);
          span_force[y * 6 + i] += dc;
          span_force[y * 6 + 3 + i] += along(fp, i);
        }
      } else {
        int code = project_vertex(p + 3 * k, force, fp);
        if (code)
          return code;
      }
    }
  }
  double f[3] = {0}, m[3] = {0};
  load_norm = 0;
  for (int i = 0; i < nn; i++) {
    double arm[3];
    for (int j = 0; j < 3; j++) {
      f[j] += load[3 * i + j];
      arm[j] = points[3 * i + j] - ref[j];
      if (i < nfree)
        load_norm += sqr(load[3 * i + j]);
    }
    torque(m, arm, load + 3 * i);
  }
  load_norm = sqrt(load_norm);
  if (!(load_norm > 1e-16))
    return NO_LOAD;
  info.fx = f[0];
  info.fy = f[1];
  info.fz = f[2];
  info.meanDrag = along(F, 0);
  info.meanLift = along(F, 1);
  info.meanSide = along(F, 2);
  info.meanCpDrag = along(P, 0);
  info.meanCpLift = along(P, 1);
  info.meanCpSide = along(P, 2);
  info.transferN = sqrt(sqr(f[0] - F[0]) + sqr(f[1] - F[1]) + sqr(f[2] - F[2]));
  info.transferNm =
      sqrt(sqr(m[0] - M[0]) + sqr(m[1] - M[1]) + sqr(m[2] - M[2]));
  return OK;
}
