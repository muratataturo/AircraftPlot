// Capped lofts are conservatively rasterized. Each triangle is tested against the
// cell on the face normals and nine edge cross axes. Outside air is flood filled.
// No hidden ties are inserted between disjoint objects.
static int nx, ny, nz, xy, total, ne, stride[6];
static double spacing, origin[3];
static unsigned char *mask;
static int *occupied;
static double *pressure_load;
static const double *triangle_data;
static int triangle_count;
static inline int cell(int x, int y, int z) { return x + nx * y + xy * z; }
static inline void ijk(int q, int *x, int *y, int *z) {
  *z = q / xy;
  q -= (*z) * xy;
  *y = q / nx;
  *x = q - (*y) * nx;
}
static inline int overlap(const double p[3][3], double a, double b, double c) {
  double r = 0.5 * (fabs(a) + fabs(b) + fabs(c));
  double v0 = a * p[0][0] + b * p[0][1] + c * p[0][2];
  double v1 = a * p[1][0] + b * p[1][1] + c * p[1][2];
  double v2 = a * p[2][0] + b * p[2][1] + c * p[2][2];
  return dmin(v0, dmin(v1, v2)) <= r + 1e-10 && dmax(v0, dmax(v1, v2)) >= -r - 1e-10;
}
static int intersects(const double t[3][3], int x, int y, int z) {
  double p[3][3], e[3][3];
  for (int i = 0; i < 3; ++i) {
    p[i][0] = t[i][0] - x - 0.5;
    p[i][1] = t[i][1] - y - 0.5;
    p[i][2] = t[i][2] - z - 0.5;
  }
  for (int i = 0; i < 3; ++i) {
    double a = e[i][0] = t[(i + 1) % 3][0] - t[i][0];
    double b = e[i][1] = t[(i + 1) % 3][1] - t[i][1];
    double c = e[i][2] = t[(i + 1) % 3][2] - t[i][2];
    if (!overlap(p, 0, c, -b) || !overlap(p, -c, 0, a) || !overlap(p, b, -a, 0))
      return 0;
  }
  return overlap(p, e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2],
                 e[0][0] * e[1][1] - e[0][1] * e[1][0]);
}
static int visit(int seed, int *queue, unsigned char *seen, int air) {
  int n = 1;
  queue[0] = seed;
  seen[seed] = 1;
  for (int i = 0; i < n; ++i) {
    int x, y, z;
    ijk(queue[i], &x, &y, &z);
    for (int s = 0; s < 6; ++s) {
      if ((s == 0 && !x) || (s == 1 && x == nx - 1) || (s == 2 && !y) || (s == 3 && y == ny - 1) ||
          (s == 4 && !z) || (s == 5 && z == nz - 1))
        continue;
      int q = queue[i] + stride[s];
      if (!seen[q] && (!mask[q]) == air) {
        seen[q] = 1;
        queue[n++] = q;
      }
    }
  }
  return n;
}
static int grid_init(int a, int b, int c, double h) {
  nx = a;
  ny = b;
  nz = c;
  xy = nx * ny;
  total = xy * nz;
  spacing = h;
  ne = 0;
  info.nx = nx;
  info.ny = ny;
  info.nz = nz;
  info.gridCells = total;
  info.h = h;
  info.x0 = origin[0];
  info.y0 = origin[1];
  info.z0 = origin[2];
  int steps[6] = {-1, 1, -nx, nx, -xy, xy};
  memcpy(stride, steps, sizeof(steps));
  mask = NEW(unsigned char, total);
  PTR(ptrMask, mask);
  pressure_load = NULL;
  return oom ? MEMORY : OK;
}
static double pole[3];
// Use a reference point on the centreline of the grid bounding the solid,
// independent of the size of the exterior fluid domain.
EXPORT(reference) int reference(double position) {
  if (!(position >= 0 && position <= 1) || !ne)
    return BAD_INPUT;
  int low = nx, high = 0;
  for (int i = 0; i < ne; ++i) {
    int x = occupied[i] % nx;
    low = imin(low, x);
    high = imax(high, x + 1);
  }
  pole[0] = low + position * (high - low);
  pole[1] = .5 * ny;
  pole[2] = .5 * nz;
  info.refX = origin[0] + pole[0] * spacing;
  info.refY = origin[1] + pole[1] * spacing;
  info.refZ = origin[2] + pole[2] * spacing;
  return OK;
}
static inline void torque(double *out, const double *r, const double *f) {
  out[0] += r[1] * f[2] - r[2] * f[1];
  out[1] += r[2] * f[0] - r[0] * f[2];
  out[2] += r[0] * f[1] - r[1] * f[0];
}
static int grid_finish(void) {
  uintptr_t scratch = cursor;
  unsigned char *seen = NEW(unsigned char, total);
  int *queue = NEW(int, total);
  if (oom)
    return MEMORY;
  int outside = visit(0, queue, seen, 1);
  ne = total - outside;
  if (!ne)
    return EMPTY;
  // Enclosed voids are filled. 12 denotes the interior of the union.
  for (int i = 0; i < total; ++i)
    if (!seen[i] && !mask[i])
      mask[i] = 12;
  int components = 0, largest = 0, faces = 0, projected = 0;
  for (int q = 0; q < total; ++q)
    if (mask[q]) {
      if (!seen[q]) {
        ++components;
        largest = imax(largest, visit(q, queue, seen, 0));
      }
      for (int s = 0; s < 6; ++s)
        if (!mask[q + stride[s]])
          ++faces;
    }
  for (int yz = 0; yz < ny * nz; ++yz)
    for (int x = 0; x < nx; ++x)
      if (mask[yz * nx + x]) {
        ++projected;
        break;
      }
  info.solidCells = ne;
  info.components = components;
  info.largest = largest;
  info.skinFaces = faces;
  info.frontArea = projected * sqr(spacing);
  info.blockage = (double)projected / (ny * nz);
  info.meshVolume = ne * spacing * spacing * spacing;
  rewind_to(scratch);
  occupied = NEW(int, ne);
  if (oom)
    return MEMORY;
  PTR(ptrOccupied, occupied);
  int k = 0;
  for (int i = 0; i < total; ++i)
    if (mask[i])
      occupied[k++] = i;
  return reference(.42);
}
// Ten doubles per facet: nine coordinates in metres and the part ID.
EXPORT(mesh) int mesh(const double *tri, int n, int resolution, double margin) {
  if (!tri || n < 4 || n > 150000 || resolution < 8 || resolution > 192 ||
      !(margin >= 0 && margin <= 2))
    return BAD_INPUT;
  triangle_data = tri;
  triangle_count = n;
  double lo[3] = {1e20, 1e20, 1e20}, hi[3] = {-1e20, -1e20, -1e20};
  for (int f = 0; f < n; ++f) {
    for (int i = 0; i < 9; ++i) {
      double x = tri[10 * f + i];
      if (!(fabs(x) < 1e5))
        return BAD_INPUT;
      lo[i % 3] = dmin(lo[i % 3], x);
      hi[i % 3] = dmax(hi[i % 3], x);
    }
    if (!(tri[10 * f + 9] >= 1 && tri[10 * f + 9] <= 11))
      return BAD_INPUT;
  }
  double extent = dmax(hi[0] - lo[0], dmax(hi[1] - lo[1], hi[2] - lo[2]));
  if (!(extent > 1e-8))
    return EMPTY;
  info.extent = extent;
  double h = extent / resolution;
  int border = imax(3, (int)ceil(resolution * margin));
  int size[3];
  for (int j = 0; j < 3; ++j) {
    int count = imax(1, (int)ceil((hi[j] - lo[j]) / h - 1e-9));
    if (j == 1)
      count += count % 2;
    size[j] = count + 2 * border;
    origin[j] = 0.5 * (lo[j] + hi[j] - size[j] * h);
  }
  if (margin > 0)
    size[0] += border;
  if ((double)size[0] * size[1] * size[2] > 18000000)
    return TOO_LARGE;
  int code = grid_init(size[0], size[1], size[2], h);
  if (code)
    return code;
  for (int f = 0; f < n; ++f) {
    double t[3][3];
    int low[3], high[3];
    for (int j = 0; j < 3; ++j) {
      for (int i = 0; i < 3; ++i)
        t[i][j] = (tri[10 * f + 3 * i + j] - origin[j]) / h;
      low[j] = imax(1, (int)floor(dmin(t[0][j], dmin(t[1][j], t[2][j])) + 1e-9));
      high[j] = imin(size[j] - 2, (int)floor(dmax(t[0][j], dmax(t[1][j], t[2][j])) - 1e-9));
      if (high[j] < low[j]) {
        int edge = high[j];
        high[j] = low[j];
        low[j] = edge;
      }
      // A cap exactly on the outer bounding plane must not extend the
      // body by a full cell beyond each tip.
      low[j] = imax(low[j], border);
      high[j] = imin(high[j], size[j] - 1 - border * (1 + (margin > 0 && j == 0)));
    }
    for (int z = low[2]; z <= high[2]; ++z)
      for (int y = low[1]; y <= high[1]; ++y)
        for (int x = low[0]; x <= high[0]; ++x) {
          int q = cell(x, y, z);
          if (!mask[q] && intersects(t, x, y, z))
            mask[q] = (unsigned char)tri[10 * f + 9];
        }
  }
  return grid_finish();
}
