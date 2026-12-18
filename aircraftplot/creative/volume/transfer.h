// A prescribed pressure coefficient at each STL face corner. We integrate
// the lumped triangle load (area vector / 3 per vertex) in the reference
// configuration. Trilinear HEX8 weights reproduce positions as well as the
// partition of unity, hence the resultant and moment are both conserved.
static const double *surface_cp;
static double external_area;
EXPORT(skin_pressure)
int skin_pressure(const double *cp, int count, double area, double dx, double dy, double dz) {
  if (!cp || count != 3 * triangle_count || !(area > 0 && area <= 1e7) || ne < 1 ||
      !(fabs(dx * dx + dy * dy + dz * dz - 1) < 1e-7 && dx > 0.5))
    return BAD_INPUT;
  surface_cp = cp;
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
static int project_vertex(const double *p, const double *f) {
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
      span_force[elem[1] * 6 + i + 3] += dc;
    }
    return OK;
  }
  return NO_LOAD;
}
static int transfer_pressure(double pressure) {
  if (!surface_cp || !triangle_data || !(pressure > 0))
    return NO_FLOW;
  double F[3] = {0}, M[3] = {0};
  double ref[3] = {info.refX, info.refY, info.refZ};
  denom = pressure * external_area;
  for (int t = 0; t < triangle_count; t++) {
    const double *p = triangle_data + 10 * t;
    double area[3];
    for (int i = 0; i < 3; i++) {
      int j = (i + 1) % 3, k = (i + 2) % 3;
      area[i] = ((p[j + 3] - p[j]) * (p[k + 6] - p[k]) - (p[k + 3] - p[k]) * (p[j + 6] - p[j])) / 6;
    }
    for (int k = 0; k < 3; k++) {
      double force[3], r[3];
      for (int i = 0; i < 3; i++) {
        force[i] = -pressure * surface_cp[t * 3 + k] * area[i];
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
          span_force[y * 6 + 3 + i] += dc;
        }
      } else {
        int code = project_vertex(p + 3 * k, force);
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
  info.meanCpDrag = along(F, 0);
  info.meanCpLift = along(F, 1);
  info.meanCpSide = along(F, 2);
  info.transferN = sqrt(sqr(f[0] - F[0]) + sqr(f[1] - F[1]) + sqr(f[2] - F[2]));
  info.transferNm = sqrt(sqr(m[0] - M[0]) + sqr(m[1] - M[1]) + sqr(m[2] - M[2]));
  return OK;
}
