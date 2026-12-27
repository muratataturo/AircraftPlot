// Steady conduction in the same solid voxels as the mechanics. Unknowns at
// cell centres are temperature rises above the ambient, in kelvin. Each wet
// face sees a half-cell conduction resistance in series with a film resistance.
static double *temperature, *power_cell, *cooling, *thermal_strain;
static int heat_ready;
static double *node_temperature, thermal_alpha, thermal_ambient;
static int heated(int tag, int source) {
  switch (source) {
  case 0:
    return 1;
  case 1:
    return tag == 1 || tag == 10 || tag == 12;
  case 2:
    return tag == 2 || tag == 3;
  case 3:
    return tag == 6;
  }
  return 0;
}
EXPORT(conduction)
int conduction(double watts, double ambient, double conductivity, double film, int source,
               double alpha) {
  if (ne < 1 ||
      !(watts > 0 && watts <= 1e8 && ambient >= -160 && ambient <= 600 && conductivity > 0 &&
        conductivity <= 5000 && film > 0 && film <= 1e6 && fabs(alpha) <= .01) ||
      source < 0 || source > 3)
    return BAD_INPUT;
  heat_ready = 0;
  int count = 0;
  for (int i = 0; i < ne; ++i)
    count += heated(mask[occupied[i]], source);
  if (!count)
    return NO_SOURCE;
  info.heatedCells = count;
  info.inputW = watts;
  temperature = NEW(double, ne);
  power_cell = NEW(double, ne);
  cooling = NEW(double, ne);
  thermal_strain = NEW(double, ne);
  if (oom)
    return MEMORY;
  PTR(ptrTemperature, temperature);
  PTR(ptrHeatSource, power_cell);
  PTR(ptrCooling, cooling);
  uintptr_t scratch = cursor;
  int *id = NEW(int, total), *adjacent = NEW(int, 6 * ne);
  double *diagonal = NEW(double, ne), *p = NEW(double, ne), *r = NEW(double, ne),
         *ap = NEW(double, ne);
  if (oom)
    return MEMORY;
  for (int i = 0; i < ne; ++i)
    id[occupied[i]] = i + 1;
  double g = conductivity * spacing;
  double loss = sqr(spacing) / (1 / film + spacing / (2 * conductivity));
  double rz = 0, b2 = 0;
  for (int i = 0; i < ne; ++i) {
    int q = occupied[i];
    int wall_faces = 0;
    for (int s = 0; s < 6; ++s) {
      int j = id[q + stride[s]] - 1;
      adjacent[6 * i + s] = j;
      if (j < 0)
        ++wall_faces;
    }
    cooling[i] = wall_faces * loss;
    diagonal[i] = (6 - wall_faces) * g + cooling[i];
    power_cell[i] = heated(mask[q], source) ? watts / count : 0;
    r[i] = power_cell[i];
    p[i] = r[i] / diagonal[i];
    b2 += sqr(r[i]);
    rz += r[i] * p[i];
  }
  // Diagonally preconditioned conjugate gradients. Every finite component
  // loses heat at its boundary so the discrete conduction operator is SPD.
  for (int it = 1; it <= 4096; ++it) {
    double pa = 0;
    for (int i = 0; i < ne; ++i) {
      double v = diagonal[i] * p[i];
      for (int s = 0; s < 6; ++s) {
        int j = adjacent[6 * i + s];
        if (j >= 0)
          v -= g * p[j];
      }
      ap[i] = v;
      pa += v * p[i];
    }
    if (!(pa > 0))
      return HEAT_STOP;
    double step = rz / pa, next = 0, norm = 0;
    for (int i = 0; i < ne; ++i) {
      temperature[i] += step * p[i];
      r[i] -= step * ap[i];
      next += sqr(r[i]) / diagonal[i];
      norm += sqr(r[i]);
    }
    info.conductionIterations = it;
    info.heatResidual = sqrt(norm / b2);
    if (info.heatResidual <= 1e-10)
      break;
    if (it == 4096 || !finite(next))
      return HEAT_STOP;
    for (int i = 0; i < ne; ++i)
      p[i] = r[i] / diagonal[i] + (next / rz) * p[i];
    rz = next;
  }
  double lo = 1e50, hi = -1e50, mean = 0, removed = 0, actual2 = 0;
  for (int i = 0; i < ne; ++i) {
    double rise = temperature[i];
    if (!finite(rise) || rise > 5000 || rise < -1e-5)
      return HEAT_RANGE;
    cooling[i] *= rise;
    removed += cooling[i];
    double balance = power_cell[i] - cooling[i];
    for (int s = 0; s < 6; ++s) {
      int j = adjacent[6 * i + s];
      if (j >= 0)
        balance -= g * (rise - temperature[j]);
    }
    actual2 += sqr(balance);
    thermal_strain[i] = alpha * rise;
    lo = dmin(lo, rise);
    hi = dmax(hi, rise);
    mean += rise;
  }
  for (int i = 0; i < ne; ++i)
    temperature[i] += ambient;
  info.heatResidual = sqrt(actual2 / b2);
  info.minC = lo + ambient;
  info.maxC = hi + ambient;
  info.meanC = mean / ne + ambient;
  info.rejectedW = removed;
  info.heatBalance = fabs(watts - removed) / watts;
  if (!(info.heatResidual <= 1e-7 && info.heatBalance <= 1e-7))
    return HEAT_STOP;
  rewind_to(scratch);
  heat_ready = 1;
  return OK;
}
