// Quasi-static inertia relief in a mass-centred frame. Body accelerations
// are updated at each trial state. There are no physical supports. Only the
// linear correction uses a temporary 3-2-1 gauge. Every DOF contributes to
// the convergence test, including all six used for the temporary gauge.
static double *nodal_mass, *inertia_load, *added_mass, base_cg[3];
static double mass_total, lump_density, payload_kg, payload_center[3],
    payload_radius;
static int paired_mass;
static unsigned char *gauge;

EXPORT(relief_set)
int relief_set(double gross, double rho, double mass, double x, double y,
               double z, double radius, int pair) {
  if (!(gross >= 0 && gross <= 1e7 && rho >= 0.01 && rho <= 30000 &&
        mass >= 0 && mass <= 1e7 && x >= 0 && x <= 1 && y >= -1 && y <= 1 &&
        z >= 0 && z <= 1 && radius >= .01 && radius <= 1 &&
        (pair == 0 || pair == 1)) ||
      info.ptrDisp)
    return BAD_INPUT;
  relief = 1;
  mass_total = gross;
  lump_density = rho;
  payload_kg = mass;
  payload_center[0] = x;
  payload_center[1] = .5 * (y + 1);
  payload_center[2] = z;
  payload_radius = radius;
  paired_mass = pair;
  return OK;
}

static void rel_product(double a[3][3], const double *left, const double *right,
                        double w) {
  // left x (omega x right) = ((left . right) I - right outer left) omega
  double dot = dot3(left, right);
  for (int j = 0; j < 3; j++)
    for (int k = 0; k < 3; k++)
      a[j][k] += w * ((j == k ? dot : 0) - right[j] * left[k]);
}

static int rel_solve(const double a[3][3], const double *b, double *x) {
  double cofactor[3][3];
  for (int j = 0; j < 3; j++)
    cross3(cofactor[j], a[(j + 1) % 3], a[(j + 2) % 3]);
  double det = dot3(a[0], cofactor[0]), trace = a[0][0] + a[1][1] + a[2][2];
  if (!(trace > 0 && det > 1e-14 * trace * trace * trace))
    return SUPPORT;
  for (int k = 0; k < 3; k++)
    x[k] = (cofactor[0][k] * b[0] + cofactor[1][k] * b[1] +
            cofactor[2][k] * b[2]) /
           det;
  return OK;
}

static int rel_gauge(void) {
  // First point near the mass centre, longest projected baseline, then
  // largest projected triangle with that baseline. Avoid collinear pins.
  int first = 0, second = 0, third = 0, line = 0, normal = 0;
  double best = 1e100;
  for (int i = 0; i < nn; i++) {
    double distance = 0;
    for (int k = 0; k < 3; k++)
      distance += sqr(points[3 * i + k] - base_cg[k]);
    if (distance < best) {
      first = i;
      best = distance;
    }
  }
  double *origin = points + 3 * first;
  best = 0;
  for (int i = 0; i < nn; i++)
    for (int k = 0; k < 3; k++) {
      double gap = fabs(points[3 * i + k] - origin[k]);
      if (gap > best) {
        best = gap;
        second = i;
        line = k;
      }
    }
  double size = best;
  best = 0;
  for (int i = 0; i < nn; i++)
    for (int k = 0; k < 3; k++)
      if (k != line) {
        double area = fabs((points[3 * second + line] - origin[line]) *
                               (points[3 * i + k] - origin[k]) -
                           (points[3 * second + k] - origin[k]) *
                               (points[3 * i + line] - origin[line]));
        if (area > best) {
          best = area;
          third = i;
          normal = 3 - line - k;
        }
      }
  if (!(best > 1e-10 * size * size))
    return SUPPORT;
  for (int k = 0; k < 3; k++) {
    gauge[3 * first + k] = 1;
    if (k != line)
      gauge[3 * second + k] = 1;
  }
  gauge[3 * third + normal] = 1;
  return OK;
}

static int rel_mass(void) {
  if (nn != nfree || nn < 4)
    return SUPPORT;
  nodal_mass = NEW(double, nn);
  inertia_load = NEW(double, 3 * nn);
  added_mass = NEW(double, nn);
  gauge = NEW(unsigned char, nd);
  if (oom)
    return MEMORY;
  int width = tetra ? 4 : 8;
  double unit = lump_density * spacing * spacing * spacing / width;
  for (int e = 0; e < ne; e++) {
    double w = tetra ? unit * tet_weights[e] : unit;
    int *ids = tetra ? tetra + 4 * e : hex + 8 * e;
    for (int j = 0; j < width; j++)
      nodal_mass[ids[j]] += w;
  }
  double core = 0;
  for (int i = 0; i < nn; i++)
    core += nodal_mass[i];
  if (mass_total > 0) {
    double available = mass_total - payload_kg - info.skinMassKg;
    if (!(available > 0 && core > 0))
      return MASS_BUDGET;
    for (int i = 0; i < nn; i++)
      nodal_mass[i] *= available / core;
    core = available;
  }
  info.coreMassKg = core;
  if (payload_kg) {
    double lo[3] = {1e100, 1e100, 1e100}, hi[3] = {-1e100, -1e100, -1e100};
    for (int i = 0; i < nn; i++)
      for (int j = 0; j < 3; j++) {
        lo[j] = dmin(lo[j], points[3 * i + j]);
        hi[j] = dmax(hi[j], points[3 * i + j]);
      }
    double span = 0;
    for (int j = 0; j < 3; j++)
      span = dmax(span, hi[j] - lo[j]);
    double radius = span * payload_radius;
    for (int side = 0; side <= paired_mass; side++) {
      double x[3], sum = 0;
      for (int k = 0; k < 3; k++) {
        double f = payload_center[k];
        if (side && k == 1)
          f = 1 - f;
        x[k] = lo[k] + f * (hi[k] - lo[k]);
      }
      int count = 0;
      for (int i = 0; i < nn; i++) {
        double d2 = 0;
        for (int k = 0; k < 3; k++)
          d2 += sqr((points[3 * i + k] - x[k]) / radius);
        double w = sqr(dmax(0, 1 - d2)) * nodal_mass[i];
        // Use the load buffer as scratch before its first assembly.
        inertia_load[i] = w;
        sum += w;
        if (w > 0)
          count++;
      }
      if (count < 4 || !(sum > 0))
        return PAYLOAD_EMPTY;
      for (int i = 0; i < nn; i++)
        added_mass[i] +=
            payload_kg / (1 + paired_mass) * (inertia_load[i] / sum);
    }
  }
  if (info.ptrSkinArea) {
    double w = info.skinMassKg / (3 * info.skinAreaM2);
    for (int f = 0; f < triangle_count; f++)
      for (int j = 0; j < 3; j++)
        nodal_mass[boundary[3 * f + j]] += skin_area[f] * w;
  }
  double total = 0;
  for (int k = 0; k < 3; k++)
    base_cg[k] = 0;
  for (int i = 0; i < nn; i++) {
    nodal_mass[i] += added_mass[i];
    if (!(nodal_mass[i] > 0 && finite(nodal_mass[i])))
      return BAD_INPUT;
    total += nodal_mass[i];
    for (int k = 0; k < 3; k++)
      base_cg[k] += points[3 * i + k] * nodal_mass[i];
  }
  for (int k = 0; k < 3; k++)
    base_cg[k] /= total;
  info.inertialMassKg = total;
  info.payloadKg = payload_kg;
  info.cgX = base_cg[0];
  info.cgY = base_cg[1];
  info.cgZ = base_cg[2];
  PTR(ptrNodalMass, nodal_mass);
  PTR(ptrInertia, inertia_load);
  PTR(ptrPayload, added_mass);
  return rel_gauge();
}

// Evaluate linear and angular acceleration for the applied force and current
// lever arms. The relative motion has no rigid drift in the mass inner product.
// Use the reference geometry throughout in a small-displacement analysis.
static int rel_load(const double *u, double scale) {
  if (!info.ptrNodalMass) {
    int code = rel_mass();
    if (code)
      return code;
  }
  double m = info.inertialMassKg;
  double translation[3] = {0}, first[3] = {0}, rotation[3], arm[3], base[3];
  double mass[3][3] = {{0}}, angular[3] = {0}, drift[3] = {0},
         spread[3][3] = {{0}};
  for (int i = 0; i < nn; i++) {
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      first[j] += nodal_mass[i] * u[k];
      translation[j] += scale * load[k];
    }
  }
  for (int j = 0; j < 3; j++) {
    first[j] /= m;
    translation[j] /= m;
  }
  info.frameShiftM = sqrt(dot3(first, first));
  for (int i = 0; i < nn; i++) {
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      base[j] = points[k] - base_cg[j];
      arm[j] = base[j] + (nonlinear ? u[k] - first[j] : 0);
    }
    rel_product(mass, arm, arm, nodal_mass[i]);
    rel_product(spread, base, base, nodal_mass[i]);
    torque(angular, arm, load + 3 * i);
    double res[3] = {0};
    torque(res, base, u + 3 * i);
    for (int j = 0; j < 3; j++)
      drift[j] += nodal_mass[i] * res[j];
  }
  double twist[3];
  if (rel_solve(spread, drift, twist) || rel_solve(mass, angular, rotation))
    return SUPPORT;
  info.frameTwistRad = sqrt(dot3(twist, twist));
  for (int k = 0; k < 3; k++)
    rotation[k] *= scale;
  double force[3] = {0}, remainder[3] = {0};
  for (int i = 0; i < nn; i++) {
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      arm[j] = points[k] - base_cg[j] + (nonlinear ? u[k] - first[j] : 0);
    }
    double a[3];
    cross3(a, rotation, arm);
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      inertia_load[k] = -nodal_mass[i] * (translation[j] + a[j]);
      force[j] += inertia_load[k];
      remainder[j] += scale * load[k] + inertia_load[k];
    }
  }
  info.accelX = translation[0];
  info.accelY = translation[1];
  info.accelZ = translation[2];
  info.alphaX = rotation[0];
  info.alphaY = rotation[1];
  info.alphaZ = rotation[2];
  info.inertiaFx = force[0];
  info.inertiaFy = force[1];
  info.inertiaFz = force[2];
  info.balanceN = sqrt(dot3(remainder, remainder));
  return OK;
}

static void rel_pin(void) {
  // Zero the six rows and columns in the linear system only.
  for (int i = 0; i < nn; i++) {
    int start = row_start[i], width = row_start[i + 1] - start;
    for (int j = 0; j < width; j++) {
      int neighbor = adj[start + j];
      if (neighbor < 0 || neighbor > i)
        continue;
      for (int a = 0; a < 3; a++)
        for (int b = 0; b < 3; b++) {
          int r = 3 * i + a, c = 3 * neighbor + b;
          if (gauge[r] || gauge[c])
            K[9 * start + 3 * (a * width + j) + b] = r == c;
        }
    }
  }
  for (int i = 0; i < nd; i++)
    if (gauge[i])
      delta[i] = 0;
}

static int rel_project(const double *u) {
  // Subtract a rigid increment so the *total* updated displacement
  // stays orthogonal to translations and infinitesimal rotations of X.
  double first[3] = {0}, rhs[3] = {0}, a[3][3] = {{0}}, x[3], r[3], theta[3],
         shift[3] = {0};
  for (int i = 0; i < nn; i++)
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      first[j] += nodal_mass[i] * delta[k];
      shift[j] += nodal_mass[i] * u[k];
    }
  for (int k = 0; k < 3; k++) {
    first[k] /= info.inertialMassKg;
    shift[k] /= info.inertialMassKg;
  }
  for (int i = 0; i < nn; i++) {
    double d[3];
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      x[j] = points[k] - base_cg[j];
      r[j] = x[j] + (nonlinear ? u[k] - shift[j] : 0);
      d[j] = nodal_mass[i] * (delta[k] - first[j]);
    }
    torque(rhs, x, d);
    rel_product(a, x, r, nodal_mass[i]);
  }
  if (rel_solve(a, rhs, theta))
    return SUPPORT;
  for (int i = 0; i < nn; i++) {
    double spin[3];
    for (int j = 0; j < 3; j++) {
      int k = 3 * i + j;
      r[j] = points[k] - base_cg[j] + (nonlinear ? u[k] - shift[j] : 0);
    }
    cross3(spin, theta, r);
    for (int j = 0; j < 3; j++)
      delta[3 * i + j] -= first[j] + spin[j];
  }
  return OK;
}
