// Boundary-conforming four-node volume elements. Coordinates are in metres.
// The diagnostic raster is retained for the camera and spanwise bins only.
// No raster cell contributes to the mechanical matrices of a fitted study.
static int *boundary, *degree, *work_order, *side, *tet_slots;
static double *tet_weights, *tet_derivatives;
static const double *reference_points;
#define MAX_NEIGHBORS 72

static inline void cross3(double *v, const double *a, const double *b) {
  for (int i = 0; i < 3; i++)
    v[i] = a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3];
}
static inline double dot3(const double *a, const double *b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// A center cut through a swept wing can create a large, expensive separator.
// Count crossing vertices on both banks of several planes, then select a
// small separator with balanced subgraphs. Side zero means outside this call.
static int choose_cut(int *ids, int count, const double *low,
                      const double *high, int *axis, double *mid) {
  if (count < 48)
    return 1;
  const int cuts = 9;
  int bank = 1;
  double best = 1e30;
  for (int i = 0; i < count; i++)
    side[ids[i]] = 1;
  for (int a = 0; a < 3; a++) {
    if (!(high[a] > low[a]))
      continue;
    int left[9] = {0}, edge[2][9] = {{0}};
    double planes[9];
    for (int k = 0; k < cuts; k++)
      planes[k] = low[a] + (high[a] - low[a]) * (.5 + (k - 4) * .075);
    for (int i = 0; i < count; i++) {
      int j = ids[i];
      double x = reference_points[3 * j + a], lo = x, hi = x;
      for (int m = 0; m < degree[j]; m++) {
        int n = adj[j * MAX_NEIGHBORS + m];
        if (side[n]) {
          double v = reference_points[3 * n + a];
          lo = dmin(lo, v);
          hi = dmax(hi, v);
        }
      }
      for (int k = 0; k < cuts; k++) {
        if (x < planes[k]) {
          ++left[k];
          edge[0][k] += hi >= planes[k];
        } else {
          edge[1][k] += lo < planes[k];
        }
      }
    }
    for (int k = 0; k < cuts; k++)
      for (int b = 0; b < 2; b++) {
        int boundary_size = edge[b][k];
        int small = imin(left[k] - (b ? 0 : boundary_size),
                         count - left[k] - (b ? boundary_size : 0));
        if (small * 8 < count)
          continue;
        double score =
            (1. + boundary_size) * (1. + 2. * sqr(1. - 2. * small / count));
        if (score < best) {
          best = score;
          bank = b + 1;
          *axis = a;
          *mid = planes[k];
        }
      }
  }
  return bank;
}

// Order the separator after both disjoint halves.
static void graph_order(int *ids, int count, int depth) {
  if (count <= 14 || depth >= 36)
    return;
  double low[3] = {1e20, 1e20, 1e20}, high[3] = {-1e20, -1e20, -1e20};
  for (int i = 0; i < count; i++)
    for (int k = 0; k < 3; k++) {
      double v = reference_points[3 * ids[i] + k];
      low[k] = dmin(low[k], v);
      high[k] = dmax(high[k], v);
    }
  int a = 0;
  for (int k = 1; k < 3; k++)
    if (high[k] - low[k] > high[a] - low[a])
      a = k;
  double mid = .5 * (low[a] + high[a]);
  int bank = choose_cut(ids, count, low, high, &a, &mid);
  for (int i = 0; i < count; i++) {
    int j = ids[i];
    side[j] = reference_points[3 * j + a] < mid ? 1 : 2;
  }
  int sizes[3] = {0};
  for (int i = 0; i < count; i++) {
    int j = ids[i];
    if (side[j] == bank)
      for (int k = 0; k < degree[j]; k++) {
        if (side[adj[j * MAX_NEIGHBORS + k]] == 3 - bank) {
          side[j] = 3;
          break;
        }
      }
    sizes[side[j] - 1]++;
  }
  int pos[3] = {0, sizes[0], sizes[0] + sizes[1]};
  for (int i = 0; i < count; i++) {
    int j = ids[i];
    work_order[pos[side[j] - 1]++] = j;
    side[j] = 0;
  }
  if (imax(imax(sizes[0], sizes[1]), sizes[2]) == count)
    return;
  memcpy(ids, work_order, sizeof(int) * count);
  for (int j = 0; j < 3; j++) {
    graph_order(ids, sizes[j], depth + 1);
    ids += sizes[j];
  }
}

// Build reference gradients with respect to X / h for use in the same
// non-dimensional total-Lagrangian formulation as the brick elements.
static int tet_gradients(void) {
  double sum = 0;
  info.minTetQuality = 1;
  tet_weights = NEW(double, ne);
  tet_derivatives = NEW(double, ne * 12);
  if (oom)
    return MEMORY;
  for (int e = 0; e < ne; e++) {
    int *ids = tetra + 4 * e;
    double edge[3][3], *g = tet_derivatives + 12 * e;
    for (int j = 0; j < 3; j++)
      for (int k = 0; k < 3; k++)
        edge[j][k] =
            (points[3 * ids[j + 1] + k] - points[3 * ids[0] + k]) / spacing;
    for (int j = 0; j < 3; j++)
      cross3(g + 3 * (j + 1), edge[(j + 1) % 3], edge[(j + 2) % 3]);
    double det = dot3(edge[0], g + 3);
    if (!(det > 1e-14))
      return BAD_INPUT;
    double edges = 0;
    for (int i = 0; i < 4; i++)
      for (int j = i + 1; j < 4; j++)
        for (int k = 0; k < 3; k++)
          edges +=
              sqr((points[3 * ids[i] + k] - points[3 * ids[j] + k]) / spacing);
    // 6 sqrt(2) V divided by the cube of RMS edge length. One for a regular
    // tet.
    double rms = sqrt(edges / 6);
    info.minTetQuality =
        dmin(info.minTetQuality, sqrt(2.) * det / (rms * rms * rms));
    for (int j = 1; j < 4; j++)
      for (int k = 0; k < 3; k++) {
        g[3 * j + k] /= det;
        g[k] -= g[3 * j + k];
      }
    sum += det / 6;
    tet_weights[e] = det / 6;
  }
  info.meshVolume = sum * spacing * spacing * spacing;
  return OK;
}

EXPORT(tetra_mesh)
int tetra_mesh(const double *xyz, int count, int *cells, int elements, int *tri,
               int faces) {
  if (!xyz || !cells || !tri || count < 4 || count > 55000 || elements < 1 ||
      elements > 260000 || triangle_count != faces || !triangle_data ||
      ne < 1 || !spacing)
    return BAD_INPUT;
  for (int i = 0; i < 3 * count; i++) {
    int k = i % 3;
    double c = (xyz[i] - origin[k]) / spacing;
    if (!(c >= 1 && c <= (k == 0 ? nx : k == 1 ? ny : nz) - 1))
      return BAD_INPUT;
  }
  for (int i = 0; i < 4 * elements; i++)
    if (cells[i] < 0 || cells[i] >= count)
      return BAD_INPUT;
  for (int i = 0; i < 3 * faces; i++) {
    if (tri[i] < 0 || tri[i] >= count)
      return BAD_INPUT;
    for (int k = 0; k < 3; k++)
      if (fabs(xyz[3 * tri[i] + k] -
               triangle_data[(i / 3) * 10 + i % 3 * 3 + k]) >
          1e-8 * info.extent)
        return BAD_INPUT;
  }
  nn = count;
  reference_points = xyz;
  tetra = cells;
  boundary = tri;
  info.referenceCells = ne;
  ne = elements;
  info.solidCells = ne;
  info.skinFaces = faces;
  return OK;
}
static int tet_mount(double band) {
  double radius = band * info.extent / 2;
  held = NEW(unsigned char, nn);
  points = NEW(double, nn * 3);
  node_id = NEW(int, nn);
  host = NEW(int, nn);
  row_start = NEW(int, nn + 1);
  tet_slots = NEW(int, ne * 16);
  if (oom)
    return MEMORY;
  degree = NEW(int, nn);
  side = NEW(int, nn);
  work_order = NEW(int, nn);
  adj = NEW(int, nn *MAX_NEIGHBORS);
  if (oom)
    return MEMORY;
  nfree = 0;
  int last = nn;
  for (int i = 0; i < nn; i++) {
    int clamp = fabs(reference_points[3 * i] - info.refX) <= radius &&
                fabs(reference_points[3 * i + 1] - info.refY) <= radius;
    if (!relief && clamp)
      host[--last] = i;
    else
      host[nfree++] = i;
  }
  if (last < 1 || (!relief && nn - last < 3))
    return SUPPORT;
  for (int e = 0; e < ne; e++)
    for (int i = 0; i < 4; i++) {
      int a = tetra[4 * e + i], *row = adj + a * MAX_NEIGHBORS;
      for (int j = 0; j < 4; j++) {
        int b = tetra[4 * e + j], k = 0;
        while (k < degree[a] && row[k] != b)
          ++k;
        if (k == degree[a]) {
          if (k == MAX_NEIGHBORS)
            return TOO_LARGE;
          row[k] = b;
          ++degree[a];
        }
      }
    }
  for (int i = 0; i < nn; i++)
    if (!degree[i])
      return BAD_INPUT;
  // An STL can encode separate closed regions. Require a connected structural
  // graph.
  int reach = 1;
  side[0] = 1;
  for (int k = 0; k < reach; k++) {
    int a = work_order[k];
    for (int j = 0; j < degree[a]; j++) {
      int b = adj[a * MAX_NEIGHBORS + j];
      if (!side[b]) {
        side[b] = 1;
        work_order[reach++] = b;
      }
    }
  }
  if (reach != nn)
    return SEPARATE;
  memset(side, 0, nn * sizeof(int));
  graph_order(host, nfree, 0);
  info.nodes = nn;
  info.dofs = nd = 3 * nfree;
  info.fixedNodes = nn - nfree;
  for (int i = 0; i < nn; i++) {
    int a = host[i];
    node_id[a] = i;
    held[i] = i >= nfree;
    memcpy(points + 3 * i, reference_points + 3 * a, 3 * sizeof(double));
  }
  for (int i = 0; i < nfree; i++) {
    int a = host[i];
    for (int j = 0; j < degree[a]; j++)
      if (node_id[adj[a * MAX_NEIGHBORS + j]] <= i)
        row_start[i + 1]++;
    row_start[i + 1] += row_start[i];
  }
  int *lower = NEW(int, row_start[nfree]);
  if (oom)
    return MEMORY;
  for (int i = 0; i < nfree; i++) {
    int a = host[i], idx = row_start[i];
    for (int j = 0; j < degree[a]; j++) {
      int b = node_id[adj[a * MAX_NEIGHBORS + j]];
      if (b <= i)
        lower[idx++] = b;
    }
  }
  // Move lower into the beginning of the temporary graph. Source and
  // destination cannot overlap since the sparse lower triangle fits the graph.
  memcpy(adj, lower, row_start[nfree] * sizeof(int));
  rewind_to((uintptr_t)(adj + row_start[nfree]));
  for (int i = 0; i < 4 * ne; i++)
    tetra[i] = node_id[tetra[i]];
  for (int i = 0; i < 3 * triangle_count; i++)
    boundary[i] = node_id[boundary[i]];
  for (int e = 0; e < ne; e++)
    for (int i = 0; i < 4; i++) {
      int a = tetra[4 * e + i];
      if (a >= nfree)
        continue;
      for (int j = 0; j < 4; j++) {
        int b = tetra[4 * e + j];
        if (a < b)
          continue;
        int k = row_start[a];
        while (k < row_start[a + 1] && adj[k] != b)
          k++;
        if (k == row_start[a + 1])
          return BAD_INPUT;
        tet_slots[16 * e + 4 * i + j] = 3 * (k - row_start[a]);
      }
    }
  PTR(ptrTetra, tetra);
  PTR(ptrBoundary, boundary);
  PTR(ptrPoints, points);
  PTR(ptrHeld, held);
  int code = tet_gradients();
  if (code)
    return code;
  PTR(ptrVolumes, tet_weights);
  return OK;
}
