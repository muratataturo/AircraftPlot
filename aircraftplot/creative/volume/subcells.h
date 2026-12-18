// A finer mask resolves the occupied centroid and width in each coarse
// cell. The relaxation below treats these as targets, not hard constraints.
#define HIGH 200
static unsigned char fine[HIGH * HIGH * HIGH];
EXPORT(samples) uintptr_t samples(void) { return (uintptr_t)fine; }
static int axis[3], ratio;
EXPORT(source) int source(int a, int b, int c, int k) {
  if (started || a < 6 || b < 6 || c < 6 || a > HIGH || b > HIGH || c > HIGH ||
      b % 2 || k < 1 || k > 12)
    return BAD;
  axis[0] = a;
  axis[1] = b;
  axis[2] = c;
  ratio = k;
  return 0;
}
static Vec target[POINTS + 1], width[POINTS + 1];
static void sample_target(int i) {
  Key key = p[i].key;
  int u[3] = {key.x + 2 * xo + 1 - nx, key.y - (key.y > 0) + (key.y < 0),
              key.z + 2 * zo + 1 - nz};
  int l[3], r[3], lo[3], hi[3];
  for (int k = 0; k < 3; k++) {
    int center = u[k] * ratio + axis[k];
    lo[k] = center - ratio;
    hi[k] = center + ratio;
    l[k] = max(0, lo[k] / 2);
    r[k] = min(axis[k], (hi[k] + 1) / 2);
  }
  double sum = 0, m[3] = {0}, q[3] = {0};
  for (int z = l[2]; z < r[2]; z++)
    for (int y = l[1]; y < r[1]; y++)
      for (int x = l[0]; x < r[0]; x++) {
        if (!fine[(z * axis[1] + y) * axis[0] + x])
          continue;
        int pos[3] = {2 * x, 2 * y, 2 * z};
        double w = 1, v[3], t[3];
        for (int j = 0; j < 3; j++) {
          int a = max(pos[j], lo[j]), b = min(pos[j] + 2, hi[j]);
          w *= b - a;
          v[j] = (a + b - lo[j] - hi[j]) / (4. * ratio);
          t[j] = (b - a) / (2. * ratio);
        }
        sum += w;
        for (int j = 0; j < 3; j++) {
          m[j] += w * v[j];
          q[j] += w * (12 * v[j] * v[j] + t[j] * t[j]);
        }
      }
  if (!sum) {
    width[i] = (Vec){1, 1, 1};
    target[i] = base[i];
    return;
  }
  for (int j = 0; j < 3; j++) {
    m[j] /= sum;
    double var = q[j] / sum - 12 * m[j] * m[j];
    q[j] = var >= 1 ? 1 : (var <= .04 ? .2 : sqrt(var));
  }
  target[i] = plus(base[i], mul((Vec){m[0], m[1], m[2]}, h));
  width[i] = (Vec){q[0], q[1], q[2]};
}
static void targets(void) {
  for (int i = 1; i <= np; i++)
    if (p[i].field > 0)
      sample_target(i);
  for (int i = 1; i <= np; i++)
    if (p[i].a) {
      int v = p[p[i].a].field > 0 ? p[i].a : p[i].b;
      Vec d = minus(base[i], base[v]), w = width[v];
      target[i] = plus(target[v], (Vec){d.x * w.x, d.y * w.y, d.z * w.z});
    }
}
