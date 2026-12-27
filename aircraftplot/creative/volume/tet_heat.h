// Steady heat conduction on the fitted TET4 solid. Use the undeformed
// configuration and prescribe a film coefficient on all exterior triangles.
// The fluid solver has an adiabatic wall. It does not supply this coefficient.
static void thermal_product(const double *x, double *y, const double *film,
                            double k) {
  for (int i = 0; i < nn; i++)
    y[i] = film[i] * x[i];
  for (int e = 0; e < ne; e++) {
    const int *ids = tetra + 4 * e;
    const double *g = tet_derivatives + 12 * e;
    // Derivatives are with respect to x/h and volumes are divided by h^3.
    double scale = k * tet_weights[e] * spacing;
    double d[3] = {0};
    for (int j = 1; j < 4; j++)
      for (int a = 0; a < 3; a++)
        d[a] += (x[ids[j]] - x[ids[0]]) * g[3 * j + a];
    for (int j = 0; j < 4; j++)
      y[ids[j]] += scale * dot3(g + 3 * j, d);
  }
}

// Wall Robin terms use a lumped face mass. Save each loss in its unique
// adjacent tetrahedron so the spanwise and VTK sums reproduce the heat budget.
static int thermal_boundary(double h, double *film, int *owner,
                            double *conductance) {
  int *first = NEW(int, nn), *next = NEW(int, 4 * ne);
  if (oom)
    return MEMORY;
  for (int j = 0; j < ne * 4; j++) {
    int i = tetra[j];
    next[j] = first[i];
    first[i] = j + 1;
  }
  for (int f = 0; f < triangle_count; f++) {
    const int *v = boundary + 3 * f;
    int count = 0;
    for (int p = first[v[0]]; p; p = next[p - 1]) {
      int el = (p - 1) / 4, b = 0, c = 0;
      for (int j = 0; j < 4; j++) {
        int i = tetra[4 * el + j];
        b |= i == v[1];
        c |= i == v[2];
      }
      if (b && c) {
        count++;
        owner[f] = el;
      }
    }
    if (count != 1)
      return BAD_INPUT;
    double a[3], b[3], n[3];
    for (int j = 0; j < 3; j++) {
      a[j] = points[3 * v[1] + j] - points[3 * v[0] + j];
      b[j] = points[3 * v[2] + j] - points[3 * v[0] + j];
    }
    cross3(n, a, b);
    double w = h * sqrt(dot3(n, n)) / 6;
    if (!(w > 0))
      return BAD_INPUT;
    conductance[f] = w;
    for (int j = 0; j < 3; j++)
      film[v[j]] += w;
  }
  return OK;
}

// Apply either a uniform volume source or a compact source at one or two
// payload stations. Integrate with vertex quadrature and normalize each
// station independently to its requested share of the total input.
static int thermal_source(double watts, int mode, double x, double y, double z,
                          double radius, double *rhs) {
  double lo[3] = {1e100, 1e100, 1e100}, hi[3] = {-1e100, -1e100, -1e100};
  for (int i = 0; i < nn; i++)
    for (int k = 0; k < 3; k++) {
      lo[k] = dmin(lo[k], points[3 * i + k]);
      hi[k] = dmax(hi[k], points[3 * i + k]);
    }
  double length = 0;
  for (int k = 0; k < 3; k++)
    length = dmax(length, hi[k] - lo[k]);
  double *shape = NEW(double, nn);
  if (oom)
    return MEMORY;
  int units = mode == 2 ? 2 : 1;
  for (int j = 0; j < units; j++) {
    double t[3] = {x, .5 * (1 + (j ? -y : y)), z};
    double sum = 0;
    int nodes = 0;
    for (int i = 0; i < nn; i++) {
      double r2 = 0;
      for (int k = 0; k < 3; k++)
        r2 += sqr((points[3 * i + k] - lo[k] - t[k] * (hi[k] - lo[k])) /
                  (length * radius));
      shape[i] = mode ? sqr(dmax(0, 1 - r2)) : 1;
      nodes += shape[i] > 0;
    }
    if (nodes < 4)
      return NO_SOURCE;
    for (int e = 0; e < ne; e++)
      for (int k = 0; k < 4; k++)
        sum += tet_weights[e] * shape[tetra[4 * e + k]];
    if (!(sum > 0))
      return NO_SOURCE;
    for (int e = 0; e < ne; e++)
      for (int k = 0; k < 4; k++) {
        int i = tetra[4 * e + k];
        double power = watts / units * tet_weights[e] * shape[i] / sum;
        power_cell[e] += power;
        rhs[i] += power;
      }
  }
  return OK;
}

static int thermal_pcg(double k, const double *film, const double *rhs) {
  double *diag = NEW(double, nn), *p = NEW(double, nn), *r = NEW(double, nn),
         *ap = NEW(double, nn);
  if (oom)
    return MEMORY;
  for (int e = 0; e < ne; e++) {
    double factor = k * tet_weights[e] * spacing;
    for (int j = 0; j < 4; j++) {
      const double *g = tet_derivatives + 12 * e + 3 * j;
      diag[tetra[4 * e + j]] += factor * dot3(g, g);
    }
  }
  double b2 = 0, rz = 0;
  for (int i = 0; i < nn; i++) {
    diag[i] += film[i];
    if (!(diag[i] > 0))
      return HEAT_STOP;
    r[i] = rhs[i];
    b2 += sqr(rhs[i]);
    p[i] = rhs[i] / diag[i];
    rz += r[i] * p[i];
  }
  for (int it = 1; it <= 4096; it++) {
    thermal_product(p, ap, film, k);
    double pap = 0, norm = 0, next = 0;
    for (int i = 0; i < nn; i++)
      pap += p[i] * ap[i];
    if (!(pap > 0))
      return HEAT_STOP;
    double step = rz / pap;
    for (int i = 0; i < nn; i++) {
      node_temperature[i] += step * p[i];
      r[i] -= step * ap[i];
      norm += sqr(r[i]);
      next += sqr(r[i]) / diag[i];
    }
    info.conductionIterations = it;
    if (norm <= 1e-20 * b2)
      break;
    if (it == 4096 || !finite(next))
      return HEAT_STOP;
    for (int i = 0; i < nn; i++)
      p[i] = r[i] / diag[i] + (next / rz) * p[i];
    rz = next;
  }
  thermal_product(node_temperature, ap, film, k);
  double norm = 0;
  for (int i = 0; i < nn; i++)
    norm += sqr(ap[i] - rhs[i]);
  info.heatResidual = sqrt(norm / b2);
  return info.heatResidual <= 1e-7 ? OK : HEAT_STOP;
}

EXPORT(tet_heat)
int tet_heat(double watts, double ambient, double conductivity, double film_h,
             double alpha, int mode, double x, double y, double z, double radius) {
  if (!tetra || !tet_derivatives || !disp || heat_ready || attempt || phase != 1 ||
      !(watts > 0 && watts <= 1e8 && ambient >= -160 && ambient <= 600 &&
        conductivity > 0 && conductivity <= 5000 && film_h > 0 && film_h <= 1e6 &&
        fabs(alpha) <= .01 && mode >= 0 && mode <= 2 &&
        x >= 0 && x <= 1 && fabs(y) <= 1 && z >= 0 && z <= 1 &&
        radius >= .01 && radius <= 1))
    return BAD_INPUT;
  info.inputW = watts;
  node_temperature = NEW(double, nn);
  temperature = NEW(double, ne);
  power_cell = NEW(double, ne);
  cooling = NEW(double, ne);
  thermal_strain = NEW(double, ne);
  double *face_heat = NEW(double, triangle_count);
  double *flux = NEW(double, 3 * ne);
  if (oom)
    return MEMORY;
  uintptr_t scratch = cursor;
  int *owner = NEW(int, triangle_count);
  double *film = NEW(double, nn), *rhs = NEW(double, nn);
  if (oom)
    return MEMORY;
  int code = thermal_boundary(film_h, film, owner, face_heat);
  if (code)
    return code;
  code = thermal_source(watts, mode, x, y, z, radius, rhs);
  if (code)
    return code;
  code = thermal_pcg(conductivity, film, rhs);
  if (code)
    return code;
  double rejected = 0;
  for (int f = 0; f < triangle_count; f++) {
    const int *v = boundary + 3 * f;
    face_heat[f] *= node_temperature[v[0]] + node_temperature[v[1]] + node_temperature[v[2]];
    rejected += face_heat[f];
    cooling[owner[f]] += face_heat[f];
  }
  info.rejectedW = rejected;
  info.heatBalance = fabs(rejected - watts) / watts;
  if (!(info.heatBalance <= 1e-7))
    return HEAT_STOP;
  double low = 1e100, high = -1e100, integral = 0, volume = 0;
  for (int i = 0; i < nn; i++) {
    double rise = node_temperature[i];
    if (!finite(rise) || fabs(rise) > 5000 || ambient + rise <= -273.15)
      return HEAT_RANGE;
    low = dmin(low, rise);
    high = dmax(high, rise);
  }
  for (int e = 0; e < ne; e++) {
    double rise = 0;
    for (int j = 0; j < 4; j++)
      rise += .25 * node_temperature[tetra[4 * e + j]];
    for (int j = 1; j < 4; j++) {
      double dt = node_temperature[tetra[4 * e + j]] - node_temperature[tetra[4 * e]];
      for (int a = 0; a < 3; a++)
        flux[3 * e + a] -= conductivity * dt * tet_derivatives[12 * e + 3 * j + a] / spacing;
    }
    thermal_strain[e] = alpha * rise;
    temperature[e] = ambient + rise;
    volume += tet_weights[e];
    integral += tet_weights[e] * rise;
    info.heatedCells += power_cell[e] > 0;
  }
  for (int i = 0; i < nn; i++)
    node_temperature[i] += ambient;
  info.minC = low + ambient;
  info.maxC = high + ambient;
  info.meanC = integral / volume + ambient;
  PTR(ptrTemperature, temperature);
  PTR(ptrNodeTemp, node_temperature);
  PTR(ptrFaceHeat, face_heat);
  PTR(ptrHeatFlux, flux);
  PTR(ptrHeatSource, power_cell);
  PTR(ptrCooling, cooling);
  rewind_to(scratch);
  thermal_alpha = alpha;
  thermal_ambient = ambient;
  heat_ready = 1;
  thermo = 1;
  return OK;
}


// Drive one quasi-static solve from a time of a separate thermal integration.
// Values are in input .tet order, before the sparse solver renumbers nodes.
EXPORT(tet_snapshot)
int tet_snapshot(const double *values, int count, double reference, double alpha,
                 double conductivity) {
  if (!tetra || !node_id || !tet_derivatives || !disp || !values || count != nn ||
      heat_ready || attempt || phase != 1 || !(reference >= -160 && reference <= 600 &&
      fabs(alpha) <= .01 && conductivity > 0 && conductivity <= 5000))
    return BAD_INPUT;
  node_temperature = NEW(double, nn);
  temperature = NEW(double, ne);
  thermal_strain = NEW(double, ne);
  double *flux = NEW(double, 3 * ne);
  if (oom)
    return MEMORY;
  double low = 1e30, high = -1e30, total = 0, volume = 0;
  for (int i = 0; i < nn; i++) {
    if (!(values[i] > -273.15 && values[i] < 2500))
      return HEAT_RANGE;
    node_temperature[node_id[i]] = values[i];
    low = dmin(low, values[i]);
    high = dmax(high, values[i]);
  }
  for (int e = 0; e < ne; e++) {
    const int *ids = tetra + 4 * e;
    for (int j = 0; j < 4; j++) {
      double t = node_temperature[ids[j]];
      temperature[e] += .25 * t;
      double dt = t - node_temperature[ids[0]];
      for (int k = 0; k < 3; k++)
        flux[3 * e + k] -= conductivity * dt * tet_derivatives[12 * e + 3 * j + k] / spacing;
    }
    thermal_strain[e] = alpha * (temperature[e] - reference);
    total += tet_weights[e] * temperature[e];
    volume += tet_weights[e];
  }
  info.minC = low;
  info.maxC = high;
  info.meanC = total / volume;
  PTR(ptrNodeTemp, node_temperature);
  PTR(ptrTemperature, temperature);
  PTR(ptrHeatFlux, flux);
  thermal_alpha = alpha;
  thermal_ambient = reference;
  heat_ready = thermo = 1;
  return OK;
}
