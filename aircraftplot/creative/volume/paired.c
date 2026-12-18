// Conforming tetrahedral grids on both sides of a closed aircraft wall.
// All corner, face and cut decisions are independent of element traversal.
// Each WebAssembly instance constructs one pair from an occupied-cell mask.
#include <stddef.h>
#include <stdint.h>
#define EXPORT(name) __attribute__((export_name(#name)))
#define sqrt __builtin_sqrt
#define fabs __builtin_fabs
#define finite __builtin_isfinite
void *memset(void *dst, int c, size_t n) {
  for (size_t i = 0; i < n; i++)
    ((unsigned char *)dst)[i] = (unsigned char)c;
  return dst;
}
void *memcpy(void *dst, const void *src, size_t n) {
  for (size_t i = 0; i < n; i++)
    ((unsigned char *)dst)[i] = ((const unsigned char *)src)[i];
  return dst;
}

enum {
  D = 104,
  FLUID_N = 100000,
  SOLID_N = 55000,
  FLUID_T = 600000,
  SOLID_T = 260000,
  BOUNDARY = 150000,
  POINTS = FLUID_N + SOLID_N,
  HASH = 1 << 19
};
enum { BAD = 1, LIMIT = 2, FLAT = 3, ADAPT = 4, INVALID = 5 };
typedef struct {
  double x, y, z;
} Vec;
typedef struct {
  int x, y, z;
} Key;
typedef struct {
  Vec v;
  Key key;
  int a, b; // endpoints for cuts
  int field;
  int id[2];
  unsigned char corner, far;
} Point;
typedef struct {
  int p[4];
} Tet;
typedef struct {
  int p[3];
} Tri;
typedef struct {
  Key low;
  int size;
} Leaf;
static inline int min(int a, int b) { return a < b ? a : b; }
static inline int max(int a, int b) { return a > b ? a : b; }
static inline int iabs(int a) { return a < 0 ? -a : a; }
static inline Vec minus(Vec a, Vec b) {
  return (Vec){a.x - b.x, a.y - b.y, a.z - b.z};
}
static inline double dot(Vec a, Vec b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
static inline Vec cross(Vec a, Vec b) {
  return (Vec){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z,
               a.x * b.y - a.y * b.x};
}
static inline double jac(Vec a, Vec b, Vec c, Vec d) {
  return dot(minus(b, a), cross(minus(c, a), minus(d, a)));
}
static inline Key shift(Key a, int d, int s) {
  a.x += d == 0 ? s : 0;
  a.y += d == 1 ? s : 0;
  a.z += d == 2 ? s : 0;
  return a;
}
static inline Key corner(Key a, int s, int mask) {
  return (Key){a.x + ((mask & 1) ? s : 0), a.y + ((mask & 2) ? s : 0),
               a.z + ((mask & 4) ? s : 0)};
}
static inline Key twice(Key p) { return (Key){p.x * 2, p.y * 2, p.z * 2}; }
static inline Key mid(Key a, Key b) {
  return (Key){(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2};
}

static uint8_t mask[D * D * D];
static int prefix[(D + 1) * (D + 1) * (D + 1)];
static int nx, ny, nz, xo, yo, zo, radius;
static Vec origin;
static double h;
static int err, started;
static int point_keys[HASH], edge_keys[HASH];
static Point p[POINTS + 1];
static int np;
static Leaf leaves[POINTS];
static int nl;
static Vec air[FLUID_N], solid[SOLID_N];
static Tet fluid_cell[FLUID_T], solid_cell[SOLID_T];
static Tri skin[2][BOUNDARY];
static int nv[2], nt[2], nb, nf, far[FLUID_N];
static double vol[2], avg[2], quality[2] = {1, 1};
static double result[32];
EXPORT(input) uintptr_t input(void) { return (uintptr_t)mask; }
EXPORT(metrics) uintptr_t metrics(void) { return (uintptr_t)result; }

static int sample(int x, int y, int z) {
  if ((unsigned)x >= (unsigned)nx || (unsigned)y >= (unsigned)ny ||
      (unsigned)z >= (unsigned)nz)
    return 0;
  return mask[(z * ny + y) * nx + x] != 0;
}
static int at(int x, int y, int z) { return (z * (ny + 1) + y) * (nx + 1) + x; }
static int sum(int x, int y, int z) { return prefix[at(x, y, z)]; }
static void integral(void) {
  for (int k = 1; k <= nz; k++)
    for (int j = 1; j <= ny; j++) {
      int row = 0;
      for (int i = 1; i <= nx; i++) {
        row += sample(i - 1, j - 1, k - 1);
        prefix[at(i, j, k)] =
            row + sum(i, j - 1, k) + sum(i, j, k - 1) - sum(i, j - 1, k - 1);
      }
    }
}
// Include a lattice layer of width s around occupied samples. Two touching
// leaves can then differ by at most one level, even across an edge.
static int refine(Key lo, int s) {
  int a = max(0, lo.x - s + xo), b = max(0, lo.y - s + yo - 1),
      c = max(0, lo.z - s + zo);
  int u = min(nx, lo.x + 2 * s + xo + 1), v = min(ny, lo.y + 2 * s + yo + 1),
      w = min(nz, lo.z + 2 * s + zo + 1);
  if (a >= u || b >= v || c >= w)
    return 0;
  return sum(u, v, w) - sum(a, v, w) - sum(u, b, w) - sum(u, v, c) +
             sum(a, b, w) + sum(a, v, c) + sum(u, b, c) - sum(a, b, c) >
         0;
}
// Separable (1,2,1)/4 averaging is blended with the occupied flag. Keeping
// 60% of the original guarantees opposite samples cut strictly inside an edge.
static int scalar(int i, int j, int k) {
  int f = 0;
  for (int z = -1; z <= 1; z++)
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++)
        f += sample(i + x, j + y, k + z) * (2 - iabs(x)) * (2 - iabs(y)) *
             (2 - iabs(z));
  return 192 * sample(i, j, k) + 2 * f - 160;
}
static int level(Key k) {
  int i = k.x / 2 + xo, j = k.y / 2 + yo, l = k.z / 2 + zo;
  if (i < 1 || i >= nx - 1 || l < 1 || l >= nz - 1 || j < 1 || j >= ny)
    return -160;
  if (k.y != 0)
    return scalar(i, j - (k.y > 0), l);
  int a = scalar(i, j - 1, l), b = scalar(i, j, l);
  return (a > 0) != (b > 0) ? max(a, b) : (a + b) / 2;
}
// The extra y=0 plane preserves left/right symmetry on an even mask.
// Keys are in half steps so coarse leaf and transition face centres are exact.
static Vec position(Key k) {
  double y = .5 * k.y - (k.y > 0 ? .5 : k.y < 0 ? -.5 : 0.);
  return (Vec){origin.x + h * (.5 * k.x + xo + .5), origin.y + h * (y + yo),
               origin.z + h * (.5 * k.z + zo + .5)};
}
static inline uint32_t mix(uint32_t u) {
  u ^= u >> 16;
  u *= 0x7feb352d;
  u ^= u >> 15;
  u *= 0x846ca68b;
  return (u ^ (u >> 16)) & (HASH - 1);
}
static int vertex(Key key, int add) {
  uint32_t s =
      mix(key.x * 0x517cc1b7u + key.y * 0x9e3779b9u + key.z * 0x85ebca6bu);
  while (point_keys[s]) {
    int k = point_keys[s];
    Key a = p[k].key;
    if (a.x == key.x && a.y == key.y && a.z == key.z)
      return k;
    s = (s + 1) & (HASH - 1);
  }
  if (!add || err)
    return 0;
  if (np == POINTS) {
    err = LIMIT;
    return 0;
  }
  int k = point_keys[s] = ++np;
  p[k].key = key;
  p[k].v = position(key);
  p[k].field = level(key);
  p[k].far = (iabs(key.x) == 2 * radius || iabs(key.y) == 2 * radius ||
              iabs(key.z) == 2 * radius);
  return k;
}
static void tree(Key lo, int size) {
  if (err)
    return;
  if (size > 1 && refine(lo, size)) {
    for (int i = 0; i < 8; i++)
      tree(corner(lo, size / 2, i), size / 2);
    return;
  }
  if (nl == POINTS) {
    err = LIMIT;
    return;
  }
  leaves[nl++] = (Leaf){lo, size};
  for (int j = 0; j < 8; j++)
    p[vertex(twice(corner(lo, size, j)), 1)].corner = 1;
}

// A common pulling order induces the same triangulation on every shared
// polygon. Use the absolute lateral coordinate on each half of the aircraft.
static int before(int i, int j) {
  if (i == j)
    return 0;
  if (p[i].a || p[j].a) {
    if (!p[i].a)
      return 1;
    if (!p[j].a)
      return 0;
    return p[i].a != p[j].a ? before(p[i].a, p[j].a) : before(p[i].b, p[j].b);
  }
  Key a = p[i].key, b = p[j].key;
  if (a.z != b.z)
    return a.z < b.z;
  if (a.y != b.y)
    return iabs(a.y) < iabs(b.y);
  return a.x < b.x;
}
static int crossing(int a, int b) {
  if (before(b, a)) {
    int k = a;
    a = b;
    b = k;
  }
  unsigned s = mix(a * 0x517cc1b7u + b * 0x9e3779b9u);
  while (edge_keys[s]) {
    int k = edge_keys[s];
    if (p[k].a == a && p[k].b == b)
      return k;
    s = (s + 1) & (HASH - 1);
  }
  if (np == POINTS || err) {
    err = LIMIT;
    return 0;
  }
  int k = edge_keys[s] = ++np;
  p[k].a = a;
  p[k].b = b;
  Vec v = p[a].v, d = minus(p[b].v, v);
  double t = (double)p[a].field / (p[a].field - p[b].field);
  // STL coordinates are float32. Both adjacent volumes use exactly the same
  // rounded values to preserve the node correspondence in either direction.
  p[k].v = (Vec){(float)(v.x + d.x * t), (float)(v.y + d.y * t),
                 (float)(v.z + d.z * t)};
  return k;
}
static int register_point(int i, int body) {
  int id = p[i].id[body];
  if (id)
    return id - 1;
  if (nv[body] == (body ? SOLID_N : FLUID_N)) {
    err = LIMIT;
    return 0;
  }
  id = nv[body]++;
  p[i].id[body] = id + 1;
  (body ? solid : air)[id] = p[i].v;
  if (!body && p[i].far)
    far[nf++] = id;
  return id;
}
static void element(int body, int a, int b, int c, int d) {
  if (err)
    return;
  if (nt[body] == (body ? SOLID_T : FLUID_T)) {
    err = LIMIT;
    return;
  }
  Vec v[4] = {p[a].v, p[b].v, p[c].v, p[d].v};
  double det = jac(v[0], v[1], v[2], v[3]);
  if (det < 0) {
    int x = a;
    a = b;
    b = x;
    det = -det;
  }
  double r = 0;
  for (int j = 1; j < 4; j++)
    for (int i = 0; i < j; i++) {
      Vec z = minus(v[i], v[j]);
      r += dot(z, z);
    }
  r /= 6.;
  double q = sqrt(2.) * det / (r * sqrt(r));
  if (!(q > 1e-5 && q <= 1.0000001)) {
    err = FLAT;
    return;
  }
  if (q < quality[body])
    quality[body] = q;
  avg[body] += q;
  vol[body] += det / 6;
  Tet *e = &(body ? solid_cell : fluid_cell)[nt[body]++];
  e->p[0] = register_point(a, body);
  e->p[1] = register_point(b, body);
  e->p[2] = register_point(c, body);
  e->p[3] = register_point(d, body);
}
static void face(int a, int b, int c, int inside) {
  if (err)
    return;
  if (nb == BOUNDARY) {
    err = LIMIT;
    return;
  }
  if (jac(p[inside].v, p[a].v, p[b].v, p[c].v) < 0) {
    int x = b;
    b = c;
    c = x;
  }
  for (int body = 0; body < 2; body++) {
    int *t = skin[body][nb].p;
    t[0] = register_point(a, body);
    t[1] = register_point(b, body);
    t[2] = register_point(c, body);
  }
  ++nb;
}
// Cone all triangles on nonincident faces to the least vertex of the cell.
static void polygon(int body, int apex, int *v, int n, int wall) {
  if (n < 3)
    return;
  int pivot = 0;
  for (int k = 0; k < n; k++) {
    if (v[k] == apex)
      return;
    if (before(v[k], v[pivot]))
      pivot = k;
  }
  for (int i = 1; i + 1 < n; i++) {
    int a = v[pivot], b = v[(pivot + i) % n], c = v[(pivot + i + 1) % n];
    element(body, apex, a, b, c);
    if (body && wall)
      face(a, b, c, apex);
  }
}
static void divide(int a, int b, int c, int d) {
  if (err)
    return;
  int v[4] = {a, b, c, d}, id[2][4], n[2] = {0};
  for (int i = 0; i < 4; i++) {
    int s = p[v[i]].field > 0;
    id[s][n[s]++] = i;
  }
  if (n[0] == 4 || n[1] == 4) {
    element(n[1] == 4, a, b, c, d);
    return;
  }
  int cuts[4][4];
  for (int i = 0; i < n[0]; i++)
    for (int j = 0; j < n[1]; j++) {
      int u = id[0][i], w = id[1][j];
      cuts[u][w] = cuts[w][u] = crossing(v[u], v[w]);
    }
  if (err)
    return;
  int boundary[4], count = 0;
  if (n[1] == 2) {
    int a0 = id[0][0], a1 = id[0][1], b0 = id[1][0], b1 = id[1][1];
    boundary[0] = cuts[a0][b0];
    boundary[1] = cuts[a0][b1];
    boundary[2] = cuts[a1][b1];
    boundary[3] = cuts[a1][b0];
    count = 4;
  } else {
    int s = n[1] == 1;
    for (int i = 0; i < 3; i++)
      boundary[count++] = cuts[id[s][0]][id[!s][i]];
  }
  for (int side = 0; side < 2; side++) {
    int apex = v[id[side][0]];
    for (int i = 1; i < n[side]; i++)
      if (before(v[id[side][i]], apex))
        apex = v[id[side][i]];
    for (int f = 0; f < 4; f++) {
      int q[4], m = 0;
      for (int j = 0; j < 3; j++) {
        int u = (f + j + 1) % 4, w = (f + (j + 1) % 3 + 1) % 4;
        int su = p[v[u]].field > 0, sw = p[v[w]].field > 0;
        if (su == side)
          q[m++] = v[u];
        if (su != sw)
          q[m++] = cuts[u][w];
      }
      polygon(side, apex, q, m, 0);
    }
    polygon(side, apex, boundary, count, 1);
  }
}

// Alternating five-tetrahedron tiling. Every face, including transition
// faces, uses the diagonal joining corners of even parity.
static void unit(Key low) {
  int v[8];
  for (int j = 0; j < 8; j++) {
    v[j] = vertex(twice(corner(low, 1, j ^ ((low.x + low.y + low.z) & 1))), 0);
    if (!v[j]) {
      err = ADAPT;
      return;
    }
  }
  divide(v[0], v[3], v[5], v[6]);
  for (int i = 0; i < 4; i++) {
    int k = i == 3 ? 7 : 1 << i;
    divide(v[k], v[k ^ 1], v[k ^ 2], v[k ^ 4]);
  }
}
static void quad(int apex, Key low, int u, int v, int width) {
  int a = vertex(low, 0), b = vertex(shift(low, u, width), 0);
  int c = vertex(shift(shift(low, u, width), v, width), 0),
      d = vertex(shift(low, v, width), 0);
  if (!a || !b || !c || !d) {
    err = ADAPT;
    return;
  }
  if (((low.x + low.y + low.z) / width) & 1) {
    element(0, apex, a, b, d);
    element(0, apex, c, d, b);
  } else {
    element(0, apex, a, b, c);
    element(0, apex, a, c, d);
  }
}
static void pyramid(int apex, Key low, int u, int v, int width) {
  Key center = shift(shift(low, u, width / 2), v, width / 2);
  if (p[vertex(center, 0)].corner) {
    // A smaller cube on the other side requires four matching diagonals.
    for (int i = 0; i < 4; i++)
      quad(apex,
           shift(shift(low, u, (i & 1) * width / 2), v, (i >> 1) * width / 2),
           u, v, width / 2);
    return;
  }
  Key k[4] = {low, shift(low, u, width), shift(shift(low, u, width), v, width),
              shift(low, v, width)};
  int ring[8], count = 0;
  for (int i = 0; i < 4; i++) {
    int j = vertex(k[i], 0), m = vertex(mid(k[i], k[(i + 1) % 4]), 0);
    if (!j) {
      err = ADAPT;
      return;
    }
    ring[count++] = j;
    if (p[m].corner)
      ring[count++] = m;
  }
  if (count == 4) {
    quad(apex, low, u, v, width);
    return;
  }
  // Hanging edge midpoints are shared even when the two adjacent leaves
  // have equal size. Both sides use this same ring and centre point.
  int pivot = vertex(center, 1);
  for (int i = 0; i < count; i++)
    element(0, apex, pivot, ring[i], ring[(i + 1) % count]);
}
static void coarse(Key low, int size) {
  Key center = shift(shift(shift(twice(low), 0, size), 1, size), 2, size);
  int apex = vertex(center, 1);
  for (int d = 0; d < 3; d++)
    for (int i = 0; i < 2; i++) {
      pyramid(apex, twice(shift(low, d, i * size)), (d + 1) % 3, (d + 2) % 3,
              size * 2);
    }
}
#include "relax.h"
EXPORT(generate)
int generate(int x, int y, int z, double spacing, double startx, double starty,
             double startz, int scale) {
  if (started || !ratio || x < 6 || y < 6 || z < 6 || x > D || y > D || z > D ||
      y % 2 || !(spacing > 1e-8 && spacing < 1e5) ||
      !(fabs(startx) < 2e5 && fabs(starty) < 2e5 && fabs(startz) < 2e5) ||
      !(scale == 4 || scale == 8 || scale == 16))
    return BAD;
  started = 1;
  nx = x;
  ny = y;
  nz = z;
  xo = x / 2;
  yo = y / 2;
  zo = z / 2;
  h = spacing;
  origin = (Vec){startx, starty, startz};
  int span = 1;
  while (span < max(max(x, y), z) - 6)
    span *= 2;
  radius = scale * span;
  integral();
  int n = sum(nx, ny, nz);
  if (!n || n != sum(nx - 2, ny - 2, nz - 2) || sum(2, ny, nz) ||
      sum(nx, 2, nz) || sum(nx, ny, 2))
    return BAD;
  tree((Key){-radius, -radius, -radius}, radius * 2);
  for (int j = 0; j < nl && !err; j++) {
    if (leaves[j].size == 1)
      unit(leaves[j].low);
    else
      coarse(leaves[j].low, leaves[j].size);
  }
  if (err)
    return err;
  if ((err = fair(7)) != 0)
    return err;
  double l = 2. * radius * h, box = l * l * (l - h);
  double imbalance = fabs(vol[0] + vol[1] - box) / box;
  if (!nb || !nt[0] || !nt[1] || nf < 4 || nf >= nv[0] || !(imbalance < 1e-9))
    return INVALID;
  result[0] = nv[0];
  result[1] = nt[0];
  result[2] = nb;
  result[3] = nf;
  result[4] = nv[1];
  result[5] = nt[1];
  result[6] = (uintptr_t)air;
  result[7] = (uintptr_t)fluid_cell;
  result[8] = (uintptr_t)skin[0];
  result[9] = (uintptr_t)far;
  result[10] = (uintptr_t)solid;
  result[11] = (uintptr_t)solid_cell;
  result[12] = (uintptr_t)skin[1];
  result[13] = vol[0];
  result[14] = vol[1];
  result[15] = box;
  result[16] = imbalance;
  result[17] = quality[0];
  result[18] = quality[1];
  result[19] = avg[0] / nt[0];
  result[20] = avg[1] / nt[1];
  result[21] = nl;
  result[22] = radius;
  result[23] = n;
  return 0;
}
