// D3Q19 single-relaxation-time lattice Boltzmann flow. Store g_i=f_i-w_i
// to keep the small pressure perturbations well resolved in a float array.
// Adjacent directions form opposite pairs. x aft, y starboard, z upward.
static const int c19[19][3] = {{0, 0, 0},  {1, 0, 0},   {-1, 0, 0},  {0, 1, 0},   {0, -1, 0},
                               {0, 0, 1},  {0, 0, -1},  {1, 1, 0},   {-1, -1, 0}, {1, -1, 0},
                               {-1, 1, 0}, {1, 0, 1},   {-1, 0, -1}, {1, 0, -1},  {-1, 0, 1},
                               {0, 1, 1},  {0, -1, -1}, {0, 1, -1},  {0, -1, 1}};
static int shift[19], offset[19], stop_at, average_from, periodic;
static double axis[3][3], u0, omega, denom, ref_length;
static float *dist, *next_dist, *flow_field;
static uint32_t *wall;
static double *face_cp, *span_force;
static uintptr_t populations_start;
static inline int opposite(int i) { return (i & 1) ? i + 1 : i - 1; }
static inline void equilibrium(float *out, float dr, float x, float y, float z, float relax,
                               const float *before) {
  float p = 1 + dr;
  float k = dr - 1.5f * p * (x * x + y * y + z * z);
  float stay = 1 - relax;
  out[0] = stay * before[0] + (relax / 3) * k;
#define PAIR(i, v, w)                                                                                \
  do {                                                                                               \
    float u = 3 * (v), a = ((w) * relax) * (k + 0.5f * p * u * u), b = ((w) * relax) * p * u;        \
    out[i] = stay * before[i] + a + b;                                                               \
    out[(i) + 1] = stay * before[(i) + 1] + a - b;                                                   \
  } while (0)
  PAIR(1, x, 1.f / 18);
  PAIR(3, y, 1.f / 18);
  PAIR(5, z, 1.f / 18);
  PAIR(7, x + y, 1.f / 36);
  PAIR(9, x - y, 1.f / 36);
  PAIR(11, x + z, 1.f / 36);
  PAIR(13, x - z, 1.f / 36);
  PAIR(15, y + z, 1.f / 36);
  PAIR(17, y - z, 1.f / 36);
#undef PAIR
}
static inline void moments(const float *g, float *dr, float *x, float *y, float *z) {
  float r = g[0];
  for (int a = 1; a < 19; a += 2)
    r += g[a] + g[a + 1];
  float inv = 1 / (1 + r);
  float a = g[7] - g[8], b = g[9] - g[10], c = g[11] - g[12], d = g[13] - g[14], e = g[15] - g[16],
        f = g[17] - g[18];
  *x = inv * ((g[1] - g[2]) + a + b + c + d);
  *y = inv * ((g[3] - g[4]) + a - b + e + f);
  *z = inv * ((g[5] - g[6]) + c - d + e - f);
  *dr = r;
}
static int setup_flow(double speed, double length, double viscosity, double area, int steps,
                      int window) {
  u0 = speed;
  ref_length = length;
  stop_at = steps;
  average_from = steps - window;
  denom = 0.5 * sqr(speed) * area;
  info.latticeSpeed = u0;
  info.latticeNu = viscosity;
  info.tau = 0.5 + 3 * viscosity;
  info.stepFlow = 0;
  info.samples = 0;
  omega = 1 / info.tau;
  if (!(info.tau > 0.507 && info.tau <= 6.5))
    return BAD_INPUT;
  for (int a = 0; a < 19; ++a) {
    shift[a] = cell(c19[a][0], c19[a][1], c19[a][2]);
    offset[a] = 19 * shift[a];
  }
  flow_field = NEW(float, 4 * total);
  PTR(ptrFlow, flow_field);
  pressure_load = NEW(double, ne * 6);
  PTR(ptrPressureLoad, pressure_load);
  face_cp = NEW(double, ne * 6);
  PTR(ptrFaceCp, face_cp);
  span_force = NEW(double, 6 * ny);
  populations_start = cursor;
  dist = NEW(float, 19 * total);
  next_dist = NEW(float, 19 * total);
  wall = NEW(uint32_t, total);
  if (oom)
    return MEMORY;
  for (int z = 1; z < nz - 1; ++z)
    for (int y = 1; y < ny - 1; ++y)
      for (int x = 1; x < nx - 1; ++x) {
        int q = cell(x, y, z);
        if (mask[q])
          continue;
        uint32_t flags = 0;
        for (int a = 1; a < 19; ++a)
          if (mask[q - shift[a]])
            flags |= 1u << a;
        wall[q] = flags;
      }
  return OK;
}
static void fill_velocities(const double *profile) {
  float init[19] = {0}, zero[19] = {0};
  for (int q = 0; q < total; ++q)
    if (!mask[q]) {
      double ux = profile ? profile[((q / nx) % ny + ny - 3) % (ny - 2)] : axis[0][0] * u0;
      double uy = profile ? 0 : axis[0][1] * u0;
      double uz = profile ? 0 : axis[0][2] * u0;
      equilibrium(init, 0, ux, uy, uz, 1, zero);
      memcpy(dist + 19 * q, init, sizeof(init));
      memcpy(next_dist + 19 * q, init, sizeof(init));
      flow_field[4 * q] = ux / u0;
      flow_field[4 * q + 1] = uy / u0;
      flow_field[4 * q + 2] = uz / u0;
    }
}
EXPORT(flow_init)
int flow_init(double dx, double dy, double dz, double speed, double re, double area, int steps,
              int window) {
  if (ne < 1 ||
      !(area > 0 && speed >= 0.01 && speed <= 0.09 && re >= 5 && re <= 1000 &&
        fabs(dx * dx + dy * dy + dz * dz - 1) < 1e-7 && dx > 0.5) ||
      steps < 1 || steps > 50000 || window < 1 || window > steps)
    return BAD_INPUT;
  periodic = 0;
  axis[0][0] = dx;
  axis[0][1] = dy;
  axis[0][2] = dz;
  double r = sqrt(dx * dx + dz * dz);
  axis[1][0] = -dz / r;
  axis[1][1] = 0;
  axis[1][2] = dx / r;
  axis[2][0] = -dy * dx / r;
  axis[2][1] = r;
  axis[2][2] = -dy * dz / r;
  double length = info.extent / spacing;
  int code = setup_flow(speed, length, speed * length / re, area / sqr(spacing), steps, window);
  if (code)
    return code;
  fill_velocities(NULL);
  return OK;
}
// Decay of a transverse wave and free-stream preservation on a periodic slab.
// Exercises the production streaming, collision, moment and diagnostic code.
static int oscillation(int n, double viscosity, const double *profile, int walls) {
  if (n < 4 || n > 1024 || !(viscosity > 0) || !profile)
    return BAD_INPUT;
  int code = grid_init(6, n + 2, 6, 1);
  if (code)
    return code;
  periodic = 1;
  if (walls)
    for (int x = 0; x < nx; ++x)
      for (int z = 0; z < nz; ++z) {
        mask[cell(x, 0, z)] = 1;
        mask[cell(x, ny - 1, z)] = 1;
      }
  code = setup_flow(0.04, n, viscosity, 1, 50000, 1);
  if (code)
    return code;
  fill_velocities(profile);
  return OK;
}
EXPORT(wave) int wave(int n, double viscosity, const double *profile) {
  return oscillation(n, viscosity, profile, 0);
}
// The channel test also exercises oblique and normal wall links. The two
// y halos only flag solid walls. All their incoming populations bounce back.
EXPORT(channel) int channel(int n, double viscosity, const double *profile) {
  return oscillation(n, viscosity, profile, 1);
}
static void halos(float *f) {
  for (int z = 0; z < nz; ++z)
    for (int y = 0; y < ny; ++y)
      for (int x = 0; x < nx; ++x) {
        if (x && x < nx - 1 && y && y < ny - 1 && z && z < nz - 1)
          continue;
        int i = cell(x, y, z), j = cell(1 + (x + nx - 3) % (nx - 2), 1 + (y + ny - 3) % (ny - 2),
                                        1 + (z + nz - 3) % (nz - 2));
        memcpy(f + 19 * i, f + 19 * j, 19 * sizeof(float));
      }
}
static int stream_collide(void) {
  // Pull post-collision populations. At a wall the opposite population
  // returns to the same fluid cell (halfway no-slip bounce-back).
  for (int z = 1; z < nz - 1; ++z)
    for (int y = 1; y < ny - 1; ++y) {
      int end = cell(nx - 1, y, z);
      for (int q = end - nx + 2; q < end; ++q) {
        if (mask[q])
          continue;
        const float *f = dist + 19 * q;
        uint32_t bits = wall[q];
        float g[19];
        g[0] = f[0];
        if (!bits) {
#pragma clang loop unroll(full)
          for (int a = 1; a < 19; ++a)
            g[a] = f[a - offset[a]];
        } else {
          for (int a = 1; a < 19; ++a)
            g[a] = (bits & (1u << a)) ? f[opposite(a)] : f[a - offset[a]];
        }
        float dr, vx, vy, vz;
        moments(g, &dr, &vx, &vy, &vz);
        if (!(fabs(dr) < 0.25f && vx * vx + vy * vy + vz * vz < 0.16f))
          return UNSTABLE;
        equilibrium(next_dist + 19 * q, dr, vx, vy, vz, omega, g);
      }
      // Freestream equilibrium on the inlet and four lateral boundaries.
      // At the downstream plane extrapolate the last interior populations.
      if (!periodic)
        memcpy(next_dist + 19 * end, next_dist + 19 * (end - 1), 19 * sizeof(float));
    }
  if (periodic)
    halos(next_dist);
  float *tmp = dist;
  dist = next_dist;
  next_dist = tmp;
  info.stepFlow += 1;
  info.flowTime = info.stepFlow * u0 / ref_length;
  return OK;
}
static inline double along(const double *f, int i) {
  return (f[0] * axis[i][0] + f[1] * axis[i][1] + f[2] * axis[i][2]) / denom;
}
// Momentum-exchange force includes all 18 links. Static pressure on
// the six cell faces is a separate field for one-way traction transfer.
static void wall_forces(void) {
  double momentum[3] = {0}, normal[3] = {0}, moment[3] = {0}, pressure_moment[3] = {0};
  int sample = info.stepFlow > average_from;
  if (sample)
    info.samples += 1;
  for (int e = 0; e < ne; ++e) {
    int q = occupied[e];
    double local[3] = {0}, press[3] = {0};
    for (int a = 1; a < 19; ++a) {
      int j = q + shift[a];
      if (mask[j])
        continue;
      const float *pop = dist + j * 19;
      double amount = -2.0 * pop[opposite(a)];
      for (int i = 0; i < 3; ++i) {
        momentum[i] += amount * c19[a][i];
        local[i] += amount * c19[a][i];
      }
      if (a <= 6) {
        double dr = 0;
        for (int i = 0; i < 19; ++i)
          dr += pop[i];
        double cp = dr / (1.5 * sqr(u0));
        int k = 6 * e + (a % 2 ? a : a - 2);
        face_cp[k] = cp;
        if (sample)
          pressure_load[k] += (cp - pressure_load[k]) / info.samples;
        normal[(a - 1) / 2] += (a % 2 ? -1 : 1) * dr / 3;
        press[(a - 1) / 2] += (a % 2 ? -1 : 1) * dr / 3;
      }
    }
    // Each link force is parallel to the line from this cell centre to its
    // half-link. Both points therefore have identical moments about the pole.
    int x, y, z;
    ijk(q, &x, &y, &z);
    double arm[3] = {x + .5 - pole[0], y + .5 - pole[1], z + .5 - pole[2]};
    torque(moment, arm, local);
    torque(pressure_moment, arm, press);
    if (sample) {
      // Integrated contributions, not sectional coefficients. Summing all
      // span strips recovers the total force coefficients in the report.
      double count = stop_at - average_from;
      for (int i = 0; i < 3; ++i) {
        span_force[6 * y + i] += along(local, i) / count;
        span_force[6 * y + i + 3] += along(press, i) / count;
      }
    }
  }
  double scale = denom * ref_length;
  info.cmX = moment[0] / scale;
  info.cmY = moment[1] / scale;
  info.cmZ = moment[2] / scale;
  info.cpMx = pressure_moment[0] / scale;
  info.cpMy = pressure_moment[1] / scale;
  info.cpMz = pressure_moment[2] / scale;
  info.cd = along(momentum, 0);
  info.cl = along(momentum, 1);
  info.cy = along(momentum, 2);
  info.cpDrag = along(normal, 0);
  info.cpLift = along(normal, 1);
  info.cpSide = along(normal, 2);
  if (sample) {
#define UPDATE(mean, v) info.mean += (info.v - info.mean) / info.samples
    UPDATE(meanDrag, cd);
    UPDATE(meanLift, cl);
    UPDATE(meanSide, cy);
    UPDATE(meanCpDrag, cpDrag);
    UPDATE(meanCpLift, cpLift);
    UPDATE(meanCpSide, cpSide);
    UPDATE(meanMx, cmX);
    UPDATE(meanMy, cmY);
    UPDATE(meanMz, cmZ);
    UPDATE(meanCpMx, cpMx);
    UPDATE(meanCpMy, cpMy);
    UPDATE(meanCpMz, cpMz);
#undef UPDATE
  }
}
static int measure_flow(void) {
  double norm = 0, peak = 0, lo = 1e20, hi = -1e20, average = 0, square = 0;
  for (int q = 0; q < total; ++q)
    if (!mask[q]) {
      float dr, x, y, z;
      moments(dist + 19 * q, &dr, &x, &y, &z);
      float *f = flow_field + 4 * q;
      norm += sqr(x / u0 - f[0]) + sqr(y / u0 - f[1]) + sqr(z / u0 - f[2]);
      f[0] = x / u0;
      f[1] = y / u0;
      f[2] = z / u0;
      f[3] = dr / (1.5 * sqr(u0));
      lo = dmin(lo, dr);
      hi = dmax(hi, dr);
      average += dr;
      square += (double)dr * dr;
      peak = dmax(peak, x * x + y * y + z * z);
    }
  if (!finite(norm))
    return UNSTABLE;
  info.minDensity = 1 + lo;
  info.maxDensity = 1 + hi;
  info.maxDensityChange = dmax(fabs(lo), fabs(hi));
  info.cpMin = lo / (1.5 * sqr(u0));
  info.cpMax = hi / (1.5 * sqr(u0));
  info.meanDensity = 1 + average / (total - ne);
  info.densityRms = sqrt(square / (total - ne));
  info.maxSpeedRatio = sqrt(peak) / u0;
  info.maxMach = sqrt(3 * peak);
  info.flowResidual = sqrt(norm / (total - ne));
  return OK;
}
EXPORT(flow_next) int flow_next(int count) {
  if (!dist || count < 1 || count > 50000)
    return BAD_INPUT;
  for (int i = 0; i < count && info.stepFlow < stop_at; ++i) {
    int code = stream_collide();
    if (code)
      return code;
    if (info.stepFlow > average_from || i + 1 == count)
      wall_forces();
  }
  int code = measure_flow();
  if (code)
    return code;
  if (info.stepFlow >= stop_at) {
    // Drop the large population buffers before assembling a structural solve.
    dist = NULL;
    next_dist = NULL;
    wall = NULL;
    rewind_to(populations_start);
    return OK;
  }
  return MORE;
}
