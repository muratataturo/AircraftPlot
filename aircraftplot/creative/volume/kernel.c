// Whole-aircraft solid and flow models. Independent of any JS or Python runtime.
// The host starts one instance per study. No filesystem, network, WASI or allocator imports.
#include <stdint.h>
#include <stddef.h>
#define EXPORT(name) __attribute__((export_name(#name)))
#define sqr(x) ((x) * (x))
#define sqrt __builtin_sqrt
#define fabs __builtin_fabs
#define floor __builtin_floor
#define ceil __builtin_ceil
#define finite __builtin_isfinite
static inline int imin(int a, int b) { return a < b ? a : b; }
static inline int imax(int a, int b) { return a > b ? a : b; }
static inline double dmax(double a, double b) { return a > b ? a : b; }
static inline double dmin(double a, double b) { return a < b ? a : b; }

void *memset(void *dst, int c, size_t n) {
  unsigned char *p = dst;
  for (size_t i = 0; i < n; ++i)
    p[i] = (unsigned char)c;
  return dst;
}
void *memcpy(void *dst, const void *src, size_t n) {
  unsigned char *d = dst;
  const unsigned char *s = src;
  for (size_t i = 0; i < n; ++i)
    d[i] = s[i];
  return dst;
}
#define VALUE(name) double name;
static struct {
#include "values.def"
} info;
#undef VALUE
static uintptr_t cursor;
extern unsigned char __heap_base;
#define MIB 1048576u
static uintptr_t budget;
static int oom, relief;
EXPORT(reset) uintptr_t reset(int maxMiB) {
  cursor = (uintptr_t)&__heap_base;
  budget = imin(768, imax(8, maxMiB)) * MIB;
  oom = relief = 0;
  memset(&info, 0, sizeof(info));
  return (uintptr_t)&info;
}
static void rewind_to(uintptr_t old) {
  cursor = old;
  info.memoryMiB = cursor / (double)MIB;
}
EXPORT(reserve) uintptr_t reserve(size_t bytes) {
  uintptr_t begin = (cursor + 15u) & ~15u;
  if (oom || bytes > budget || begin > budget - bytes) {
    oom = 1;
    return 0;
  }
  uintptr_t end = begin + bytes;
  size_t pages = (end + 65535u) >> 16;
  size_t now = __builtin_wasm_memory_size(0);
  if (pages > now && __builtin_wasm_memory_grow(0, pages - now) == (size_t)-1) {
    oom = 1;
    return 0;
  }
  rewind_to(end);
  info.peakMemoryMiB = dmax(info.memoryMiB, info.peakMemoryMiB);
  return begin;
}
static void *zero_array(size_t count, size_t size) {
  if (count > budget / size) {
    oom = 1;
    return NULL;
  }
  uintptr_t a = reserve(count * size);
  if (a)
    memset((void *)a, 0, count * size);
  return (void *)a;
}
#define NEW(T, n) (T *)zero_array((size_t)(n), sizeof(T))
#define PTR(field, addr) info.field = (double)(uintptr_t)(addr)
enum Code {
  OK = 0,
  MORE = 1,
  BAD_INPUT = -1,
  MEMORY = -2,
  EMPTY = -3,
  SEPARATE = -4,
  SUPPORT = -5,
  NO_LOAD = -6,
  TANGENT = -7,
  INVERTED = -8,
  SEARCH = -9,
  ITERATIONS = -10,
  UNSTABLE = -11,
  NO_FLOW = -12,
  TOO_LARGE = -13,
  NO_SOURCE = -14,
  HEAT_STOP = -15,
  HEAT_RANGE = -16,
  PAYLOAD_EMPTY = -17,
  MASS_BUDGET = -18
};
#include "grid.h"
#include "flow.h"
#include "heat.h"
#include "solid.h"
#include "tet_heat.h"
#include "tet_cycle.h"

// One strip per y-cell across *all* components, including fuselage and pods.
// The host labels only fields actually computed by the requested solvers.
// Columns follow BAND_COLUMNS in settings.py.
EXPORT(sections) int sections(int solid, int fluid, int heat) {
  if (!ne || (fluid && !span_force) || (solid && !disp) || (heat && !heat_ready))
    return BAD_INPUT;
  double *bands = NEW(double, 14 * ny);
  if (oom)
    return MEMORY;
  PTR(ptrBands, bands);
  for (int y = 0; y < ny; ++y) {
    double *r = bands + 14 * y;
    r[0] = origin[1] + (y + .5) * spacing;
    if (fluid)
      for (int i = 0; i < 6; ++i)
        r[2 + i] = span_force[6 * y + i];
  }
  for (int e = 0; e < ne; ++e) {
    int y;
    if (tetra) {
      double cy = 0;
      for (int j = 0; j < 4; j++)
        cy += .25 * points[3 * tetra[4 * e + j] + 1];
      y = (int)floor((cy - origin[1]) / spacing);
    } else
      y = (occupied[e] / nx) % ny;
    double *r = bands + 14 * y;
    if (solid) {
      r[8] = dmax(r[8], mises[e]);
      for (int j = 0; j < (tetra ? 4 : 8); ++j) {
        const double *u = disp + 3 * (tetra ? tetra[4 * e + j] : hex[8 * e + j]);
        r[9] = dmax(r[9], 1000 * sqrt(sqr(u[0]) + sqr(u[1]) + sqr(u[2])));
      }
      if (j2)
        r[10] = dmax(r[10], plastic_pct[e]);
    }
    if (heat) {
      r[11] = r[1] > 0 ? dmax(r[11], temperature[e]) : temperature[e];
      r[12] += power_cell[e];
      r[13] += cooling[e];
    }
    r[1] += 1;
  }
  return OK;
}
