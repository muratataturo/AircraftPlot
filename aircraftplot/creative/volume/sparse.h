// Symmetric direct solver on the free displacement DOFs.
// Dissect grid nodes into smaller subdomains and order the separator last.
// The elimination tree and column capacities are reused across Newton steps.
static int *node_id, *host, *adj, *pattern, *mark, *tree, *counts, *col, *index_l, *path;
static int nn, nfree, nd;
static int *row_start, *tetra;
static double *K, *diag, *L, *ywork;
static inline int axis_coord(int node, int axis) {
  return axis == 0 ? node % nx : axis == 1 ? (node / nx) % ny : node / xy;
}
static int partition_nodes(int *nodes, int count, int axis, int cutoff) {
  int i = 0;
  for (int j = 0; j < count; ++j)
    if (axis_coord(nodes[j], axis) < cutoff) {
      int t = nodes[i];
      nodes[i++] = nodes[j];
      nodes[j] = t;
    }
  return i;
}
static void dissect(int *nodes, int n) {
  if (n <= 8)
    return;
  int lo[3] = {nx, ny, nz}, hi[3] = {0, 0, 0};
  for (int i = 0; i < n; ++i)
    for (int a = 0; a < 3; ++a) {
      int x = axis_coord(nodes[i], a);
      lo[a] = imin(lo[a], x);
      hi[a] = imax(hi[a], x);
    }
  int axis = 0;
  for (int a = 1; a < 3; ++a)
    if (hi[a] - lo[a] > hi[axis] - lo[axis])
      axis = a;
  int split = (hi[axis] + lo[axis]) / 2;
  int m = partition_nodes(nodes, n, axis, split);
  int s = partition_nodes(nodes + m, n - m, axis, split + 1);
  dissect(nodes, m);
  dissect(nodes + m + s, n - m - s);
  dissect(nodes + m, s);
}
static int symbolic(void) {
  if (nd < 1)
    return SUPPORT;
  if (!tetra) {
    adj = NEW(int, nfree * 27);
    row_start = NEW(int, nfree + 1);
    if (oom)
      return MEMORY;
    for (int i = 0; i <= nfree; i++)
      row_start[i] = 27 * i;
  }
  K = NEW(double, row_start[nfree] * 9);
  pattern = NEW(int, nd);
  mark = NEW(int, nd);
  tree = NEW(int, nd);
  counts = NEW(int, nd);
  col = NEW(int, nd + 1);
  path = NEW(int, nd);
  diag = NEW(double, nd);
  ywork = NEW(double, nd);
  if (oom)
    return MEMORY;
  if (!tetra)
    for (int i = 0; i < nfree; ++i) {
      int v = host[i];
      for (int s = 0; s < 27; ++s) {
        int q = v + (s % 3 - 1) + (s / 3 % 3 - 1) * nx + (s / 9 - 1) * xy;
        int neighbor = node_id[q] - 1;
        adj[27 * i + s] = neighbor < nfree ? neighbor : -1;
      }
    }
  int64_t nz_l = 0;
  for (int k = 0; k < nd; ++k) {
    mark[k] = k + 1;
    for (int s = row_start[k / 3]; s < row_start[k / 3 + 1]; ++s) {
      int f = 3 * adj[s];
      if (f < 0 || f > k)
        continue;
      for (int j = f; j < imin(k, f + 3); ++j) {
        for (int i = j; mark[i] != k + 1; i = tree[i]) {
          if (!tree[i])
            tree[i] = k;
          mark[i] = k + 1;
          ++counts[i];
          ++nz_l;
        }
      }
    }
    // Both sparse arrays share the selected host budget. Reject before allocation.
    if (nz_l > (int64_t)((budget - cursor) / (sizeof(int) + sizeof(double))))
      return MEMORY;
  }
  info.factorNnz = (double)nz_l + nd;
  for (int i = 0; i < nd; ++i)
    col[i + 1] = col[i] + counts[i];
  L = NEW(double, nz_l);
  index_l = NEW(int, nz_l);
  return oom ? MEMORY : OK;
}
static inline void substitute(double *rhs) {
  for (int j = 0; j < nd; ++j) {
    for (int p = col[j]; p < col[j + 1]; ++p)
      rhs[index_l[p]] -= L[p] * rhs[j];
  }
  for (int j = 0; j < nd; ++j)
    rhs[j] /= diag[j];
  for (int j = nd - 1; j >= 0; --j) {
    for (int p = col[j]; p < col[j + 1]; ++p)
      rhs[j] -= L[p] * rhs[index_l[p]];
  }
}
static int factor_solve(double *rhs) {
  memset(mark, 0, sizeof(int) * nd);
  memset(counts, 0, sizeof(int) * nd);
  for (int k = 0; k < nd; ++k) {
    int top = nd;
    mark[k] = k + 1;
    int left_row = row_start[k / 3], width = row_start[k / 3 + 1] - left_row;
    for (int s = 0; s < width; ++s) {
      int f = 3 * adj[left_row + s];
      if (f < 0 || f > k)
        continue;
      for (int j = f; j < imin(k + 1, f + 3); ++j) {
        ywork[j] = K[left_row * 9 + ((k % 3) * width + s) * 3 + (j - f)];
        int n = 0;
        for (int i = j; mark[i] != k + 1; i = tree[i]) {
          path[n++] = i;
          mark[i] = k + 1;
        }
        while (n)
          pattern[--top] = path[--n];
      }
    }
    double pivot = ywork[k];
    ywork[k] = 0;
    while (top < nd) {
      int j = pattern[top++];
      double v = ywork[j];
      ywork[j] = 0;
      int left = col[j], right = left + counts[j]++;
      for (int p = left; p < right; ++p)
        ywork[index_l[p]] -= L[p] * v;
      double entry = v / diag[j];
      pivot -= v * entry;
      index_l[right] = k;
      L[right] = entry;
    }
    if (!(pivot > 1e-13))
      return TANGENT;
    diag[k] = pivot;
  }
  substitute(rhs);
  return OK;
}
