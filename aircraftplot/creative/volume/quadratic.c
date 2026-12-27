// Hierarchical TET10 solid on a straight-sided, boundary-conforming mesh.
// Reuse the verified material law and sparse vertex solver without changing
// the archived TET4 kernel. Units throughout this extension are metres and
// newtons. Scale the assembled equations by E before factorization.
#include "kernel.c"

static const int qedge[6][2] = {{0, 1}, {1, 2}, {2, 0}, {0, 3}, {1, 3}, {2, 3}};
static int *qconn, *qid, *qhost, *qrow, *qcol, *qdiag;
static int qnodes, qfree, qblocks, qcount;
static double *qmatrix, *qinv, *qres, *qdir, *qtemp, *qprec, *qdu, *qtrial;
static double *qsolution, *qforce, *qinternal, *qdata;
static double qratio, qenergy, qnorm, qbase, qinner, qlinear, qgoal;
static int qiter, qtotal, qnewton, qlimit, qstage;
static double ql[14][4], qw[14];

static int q_order(const unsigned char *fixed) {
  host = NEW(int, nn);
  if (oom)
    return MEMORY;
  nfree = 0;
  for (int i = 0; i < nn; i++)
    if (!fixed[i])
      host[nfree++] = i;
  if (nfree < 1 || nn - nfree < 3)
    return SUPPORT;
  uintptr_t top = cursor;
  degree = NEW(int, nn);
  side = NEW(int, nn);
  work_order = NEW(int, nn);
  adj = NEW(int, MAX_NEIGHBORS *nn);
  if (oom)
    return MEMORY;
  for (int e = 0; e < ne; e++) {
    const int *cell = qconn + 10 * e;
    for (int a = 0; a < 4; a++) {
      int i = cell[a], *r = adj + MAX_NEIGHBORS * i;
      for (int b = 0; b < 4; b++) {
        int j = cell[b], k = 0;
        while (k < degree[i] && r[k] != j)
          k++;
        if (k >= MAX_NEIGHBORS)
          return TOO_LARGE;
        if (k == degree[i])
          r[degree[i]++] = j;
      }
    }
  }
  graph_order(host, nfree, 0);
  rewind_to(top);
  qid = NEW(int, qnodes);
  qhost = NEW(int, qnodes);
  if (oom)
    return MEMORY;
  for (int i = 0; i < qnodes; i++)
    qid[i] = -1;
  qfree = nfree;
  for (int i = 0; i < nfree; i++) {
    qhost[i] = host[i];
    qid[host[i]] = i;
  }
  for (int i = nn; i < qnodes; i++)
    if (!fixed[i]) {
      qid[i] = qfree;
      qhost[qfree++] = i;
    }
  nd = 3 * nfree;
  info.nodes = qnodes;
  info.fixedNodes = qnodes - qfree;
  info.dofs = 3 * qfree;
  return OK;
}

// Build the lower block triangle from node-to-element incidence. Vertex
// rows form an unmodified nested P1 space and precede all edge functions.
static int q_pattern(void) {
  qrow = NEW(int, qfree + 1);
  qdiag = NEW(int, qfree);
  if (oom)
    return MEMORY;
  uintptr_t top = cursor;
  int *head = NEW(int, qfree);
  int *next = NEW(int, ne * 10);
  int *seen = NEW(int, qfree);
  int *indices = NEW(int, ne * 55);
  if (oom)
    return MEMORY;
  for (int a = 0; a < ne * 10; a++) {
    int i = qid[qconn[a]];
    if (i < 0)
      continue;
    next[a] = head[i];
    head[i] = a + 1;
  }
  qblocks = 0;
  for (int i = 0; i < qfree; i++) {
    for (int k = head[i] - 1; k >= 0; k = next[k] - 1) {
      int *cell = qconn + 10 * (k / 10);
      for (int a = 0; a < 10; a++) {
        int j = qid[cell[a]];
        if (j < 0 || j > i || seen[j] == i + 1)
          continue;
        seen[j] = i + 1;
        if (j == i)
          qdiag[i] = qblocks;
        indices[qblocks++] = j;
      }
    }
    if (seen[i] != i + 1)
      return BAD_INPUT;
    qrow[i + 1] = qblocks;
  }
  // Use forward copy when compressing the provisional pattern.
  for (int k = 0; k < qblocks; k++)
    ((int *)top)[k] = indices[k];
  qcol = (int *)top;
  rewind_to(top + sizeof(int) * qblocks);
  row_start = qrow;
  adj = qcol;
  tetra = qconn; // select unstructured symbolic mode
  int rc = symbolic();
  if (rc)
    return rc;
  qmatrix = NEW(double, 9 * qblocks);
  qinv = NEW(double, 9 * (qfree - nfree));
  qres = NEW(double, 3 * qfree);
  qdir = NEW(double, 3 * qfree);
  qtemp = NEW(double, 3 * qfree);
  qprec = NEW(double, 3 * qfree);
  qdu = NEW(double, 3 * qfree);
  qtrial = NEW(double, 3 * qnodes);
  return oom ? MEMORY : OK;
}

static int q_gradients(void) {
  tet_derivatives = NEW(double, ne * 12);
  tet_weights = NEW(double, ne);
  if (oom)
    return MEMORY;
  for (int e = 0; e < ne; e++) {
    const int *cell = qconn + 10 * e;
    double r[3][3], *g = tet_derivatives + 12 * e;
    for (int j = 0; j < 3; j++)
      for (int d = 0; d < 3; d++)
        r[j][d] = reference_points[3 * cell[j + 1] + d] - reference_points[3 * cell[0] + d];
    for (int j = 0; j < 3; j++)
      cross3(g + 3 * (j + 1), r[(j + 1) % 3], r[(j + 2) % 3]);
    double det = dot3(r[0], g + 3);
    if (!(det > 0) || !finite(det))
      return BAD_INPUT;
    for (int j = 1; j < 4; j++)
      for (int d = 0; d < 3; d++) {
        g[3 * j + d] /= det;
        g[d] -= g[3 * j + d];
      }
    tet_weights[e] = det / 6;
    info.meshVolume += tet_weights[e];
  }
  return OK;
}

// Symmetric 4-point degree-two and Walkington 14-point degree-five rules.
// Barycentric weights normalized to sum to 1. See tests for every moment.
static void q_rule(int count) {
  qcount = count;
  for (int k = 0; k < count; k++) {
    if (count == 14 && k >= 8) {
      int first = qedge[k - 8][0], second = qedge[k - 8][1];
      for (int j = 0; j < 4; j++)
        ql[k][j] = (j == first || j == second) ? 0.04550370412564965 : 0.45449629587435035;
      qw[k] = 0.04254602077708147;
    } else {
      double a =
          count == 4 ? 0.13819660112501052 : (k < 4 ? 0.3108859192633006 : 0.09273525031089123);
      for (int j = 0; j < 4; j++)
        ql[k][j] = (j == k % 4) ? 1 - 3 * a : a;
      qw[k] = count == 4 ? 0.25 : (k < 4 ? 0.1126879257180162 : 0.07349304311636195);
    }
  }
}

// Hierarchical edge DOFs are the midpoint displacement in excess of the
// linear vertex interpolation. Their gradients are linear in barycentrics.
static inline void q_basis(double g[10][3], const double *v) {
  for (int a = 0; a < 6; a++) {
    int i = qedge[a][0], j = qedge[a][1];
    for (int d = 0; d < 3; d++)
      g[a + 4][d] = 4 * (v[i] * g[j][d] + v[j] * g[i][d]);
  }
}

static int q_assemble(const double *u, int tangent) {
  if (tangent)
    memset(qmatrix, 0, 9 * qblocks * sizeof(double));
  memset(qinternal, 0, 3 * qnodes * sizeof(double));
  double sum = 0, lo = 1e300, hi = -1;
  for (int e = 0; e < ne; e++) {
    int *cell = qconn + 10 * e;
    int rows[55], cols[55], idx[55], pairs = 0;
    if (tangent) {
      for (int a = 0; a < 10; a++) {
        int i = qid[cell[a]];
        if (i < 0)
          continue;
        for (int b = 0; b < 10; b++) {
          int j = qid[cell[b]];
          if (j > i || j < 0)
            continue;
          int m = qrow[i];
          while (m < qrow[i + 1] && qcol[m] != j)
            m++;
          if (m == qrow[i + 1])
            return BAD_INPUT;
          rows[pairs] = a;
          cols[pairs] = b;
          idx[pairs++] = m;
        }
      }
    }
    double g[10][3];
    memcpy(g, tet_derivatives + 12 * e, 12 * sizeof(double));
    for (int k = 0; k < qcount; k++) {
      q_basis(g, ql[k]);
      double H[3][3] = {{0}}, P[3][3], B[3][3], beta, J, sig[6], W;
      double weight = tet_weights[e] * qw[k];
      for (int a = 0; a < 10; a++) {
        const double *d = u + 3 * cell[a];
        for (int m = 0; m < 3; m++)
          for (int n = 0; n < 3; n++)
            H[m][n] += d[m] * g[a][n];
      }
      int rc = response(H, P, B, sig, &J, &beta, &W);
      if (rc)
        return rc;
      if (!(finite(J) && finite(W)))
        return INVERTED;
      lo = dmin(lo, J);
      hi = dmax(hi, J);
      sum += weight * W;
      for (int a = 0; a < 10; a++)
        for (int d = 0; d < 3; d++)
          qinternal[3 * cell[a] + d] += weight * dot3(P[d], g[a]);
      if (!tangent)
        continue;
      double v[10][3];
      for (int a = 0; a < 10; a++)
        for (int d = 0; d < 3; d++)
          v[a][d] = dot3(B[d], g[a]);
      // Full material plus geometric tangent dP/dF in reference form.
      for (int p = 0; p < pairs; p++) {
        int a = rows[p], b = cols[p];
        double c = mu * dot3(g[a], g[b]);
        double *block = qmatrix + 9 * idx[p];
        for (int m = 0; m < 3; m++)
          for (int n = 0; n < 3; n++)
            block[3 * m + n] +=
                weight * ((m == n ? c : 0) + lam * v[a][m] * v[b][n] + beta * v[b][m] * v[a][n]);
      }
    }
  }
  double work = 0, r = 0;
  for (int i = 0; i < qfree; i++)
    for (int j = 0; j < 3; j++) {
      int k = 3 * qhost[i] + j;
      double f = qforce[k] / modulus;
      work += u[k] * f;
      double v = f - qinternal[k];
      r += v * v;
      if (tangent)
        qres[3 * i + j] = v;
    }
  qenergy = sum - work;
  qratio = sqrt(r) / qnorm;
  qdata[0] = qratio;
  qdata[1] = sum * modulus;
  qdata[2] = work * modulus;
  qdata[3] = lo;
  qdata[4] = hi;
  return finite(qratio) && finite(qenergy) ? OK : INVERTED;
}

static inline double q_dot(const double *x, const double *y) {
  double r = 0;
  for (int i = 0; i < 3 * qfree; i++)
    r += x[i] * y[i];
  return r;
}

static inline void q_sub(double *d, const double *a, const double *v) {
  for (int m = 0; m < 3; m++)
    d[m] -= dot3(a + 3 * m, v);
}

static inline void q_sub_t(double *d, const double *a, const double *v) {
  for (int m = 0; m < 3; m++)
    d[m] -= a[m] * v[0] + a[m + 3] * v[1] + a[m + 6] * v[2];
}

static inline void q_mul(double *x, const double *a, const double *v) {
  double out[3];
  for (int m = 0; m < 3; m++)
    out[m] = dot3(a + 3 * m, v);
  for (int m = 0; m < 3; m++)
    x[m] = out[m];
}

static void q_product(const double *v, double *w) {
  memset(w, 0, 3 * qfree * sizeof(double));
  for (int i = 0; i < qfree; i++) {
    double local[3] = {0};
    for (int k = qrow[i]; k < qrow[i + 1]; k++) {
      int j = qcol[k];
      const double *a = qmatrix + 9 * k;
      for (int m = 0; m < 3; m++)
        local[m] += dot3(a + 3 * m, v + 3 * j);
      if (i != j)
        for (int m = 0; m < 3; m++)
          w[3 * j + m] += a[m] * v[3 * i] + a[m + 3] * v[3 * i + 1] + a[m + 6] * v[3 * i + 2];
    }
    for (int m = 0; m < 3; m++)
      w[3 * i + m] += local[m];
  }
}

static int q_factor(void) {
  for (int i = 0; i < nfree; i++) {
    int start = qrow[i], count = qrow[i + 1] - start;
    for (int k = start; k < start + count; k++)
      for (int m = 0; m < 3; m++)
        for (int n = 0; n < 3; n++)
          K[9 * start + 3 * (m * count + k - start) + n] = qmatrix[k * 9 + 3 * m + n];
  }
  memset(qprec, 0, nd * sizeof(double));
  int rc = factor_solve(qprec);
  if (rc)
    return rc;
  for (int i = nfree; i < qfree; i++) {
    const double *a = qmatrix + 9 * qdiag[i];
    double *b = qinv + 9 * (i - nfree);
    for (int j = 0; j < 3; j++)
      cross3(b + 3 * j, a + 3 * ((j + 1) % 3), a + 3 * ((j + 2) % 3));
    double det = dot3(a, b);
    if (!(det > 0 && a[0] > 0 && a[0] * a[4] > a[1] * a[3]))
      return TANGENT;
    for (int j = 0; j < 9; j++)
      b[j] /= det;
  }
  return OK;
}

// Symmetric block Gauss-Seidel in edge, vertex, reverse-edge order.
// The middle step is an exact solve on the full free P1 subspace.
static void q_apply(void) {
  memcpy(qprec, qres, 3 * qfree * sizeof(double));
  for (int i = nfree; i < qfree; i++) {
    double *z = qprec + 3 * i;
    for (int k = qrow[i]; k < qrow[i + 1]; k++) {
      int j = qcol[k];
      if (j >= nfree && j < i)
        q_sub(z, qmatrix + 9 * k, qprec + 3 * j);
    }
    q_mul(z, qinv + 9 * (i - nfree), z);
    for (int k = qrow[i]; k < qrow[i + 1]; k++) {
      int j = qcol[k];
      if (j < nfree)
        q_sub_t(qprec + 3 * j, qmatrix + 9 * k, z);
    }
    q_mul(qtemp + 3 * i, qmatrix + 9 * qdiag[i], z);
  }
  substitute(qprec);
  for (int i = qfree - 1; i >= nfree; i--) {
    double *z = qprec + 3 * i, *d = qtemp + 3 * i;
    for (int k = qrow[i]; k < qrow[i + 1]; k++) {
      int j = qcol[k];
      if (j < nfree)
        q_sub(d, qmatrix + 9 * k, qprec + 3 * j);
    }
    q_mul(z, qinv + 9 * (i - nfree), d);
    for (int k = qrow[i]; k < qrow[i + 1]; k++) {
      int j = qcol[k];
      if (j >= nfree && j < i)
        q_sub_t(qtemp + 3 * j, qmatrix + 9 * k, z);
    }
  }
}

static int q_start(void) {
  int rc = q_assemble(qsolution, 1);
  if (rc)
    return rc;
  if (qratio <= qgoal) {
    qstage = 0;
    for (int i = 0; i < 3 * qnodes; i++)
      qinternal[i] *= modulus;
    return OK;
  }
  if (qnewton >= 24)
    return ITERATIONS;
  rc = q_factor();
  if (rc)
    return rc;
  memset(qdu, 0, 3 * qfree * sizeof(double));
  q_apply();
  memcpy(qdir, qprec, 3 * qfree * sizeof(double));
  qbase = sqrt(q_dot(qres, qres));
  qinner = q_dot(qres, qprec);
  if (!(qinner > 0))
    return TANGENT;
  qlinear = dmax(1e-9, dmin(0.002, 0.05 * sqrt(qratio)));
  qiter = 0;
  qstage = 1;
  return MORE;
}

static int q_accept(void) {
  double slope = 0, alpha = 1, old = qenergy, norm = qratio;
  for (int i = 0; i < qfree; i++)
    for (int j = 0; j < 3; j++) {
      int k = 3 * qhost[i] + j;
      slope += qdu[3 * i + j] * (qforce[k] / modulus - qinternal[k]);
    }
  if (!(slope > 0))
    return TANGENT;
  for (int line = 0; line < 17; line++, alpha *= .5) {
    for (int i = 0; i < qfree; i++)
      for (int j = 0; j < 3; j++) {
        int k = 3 * qhost[i] + j;
        qtrial[k] = qsolution[k] + alpha * qdu[3 * i + j];
      }
    int rc = q_assemble(qtrial, 0);
    if (!rc && (qenergy <= old - 1e-4 * alpha * slope ||
                (qratio < 0.1 * norm && qenergy <= old + 2e-12 * fabs(old)))) {
      memcpy(qsolution, qtrial, 3 * qnodes * sizeof(double));
      qnewton++;
      qdata[5] = qnewton;
      qdata[8] = alpha;
      return q_start();
    }
  }
  return SEARCH;
}

EXPORT(tet10_step) int tet10_step(int batch) {
  if (qstage != 1 || batch < 1 || batch > 1000)
    return BAD_INPUT;
  for (int it = 0; it < batch; it++) {
    q_product(qdir, qtemp);
    double curve = q_dot(qdir, qtemp);
    if (!(curve > 0))
      return TANGENT;
    double alpha = qinner / curve;
    for (int i = 0; i < 3 * qfree; i++) {
      qdu[i] += alpha * qdir[i];
      qres[i] -= alpha * qtemp[i];
    }
    double norm = sqrt(q_dot(qres, qres)) / qbase;
    qdata[6] = ++qtotal;
    qdata[7] = norm;
    qdata[9] = ++qiter;
    if (norm < qlinear)
      return q_accept();
    if (qiter >= qlimit)
      return ITERATIONS;
    q_apply();
    double dot = q_dot(qres, qprec);
    if (!(dot > 0))
      return TANGENT;
    double beta = dot / qinner;
    for (int i = 0; i < 3 * qfree; i++)
      qdir[i] = qprec[i] + beta * qdir[i];
    qinner = dot;
  }
  return MORE;
}

EXPORT(tet10_begin)
int tet10_begin(const double *xyz, int count, int total, int *cells, int number,
                const unsigned char *fixed, double *u, double *f, double *inner, double *data,
                double young, double nu, int large, int rule, double tolerance, int limit) {
  if (!xyz || !cells || !fixed || !u || !f || !inner || !data || count < 4 || count > 55000 ||
      total < count + 6 || total > 500000 || number < 1 || number > 250000 ||
      !(young > 0 && young <= 1e13) || !(nu > -.99 && nu < .5) || (large != 1 && large != 0) ||
      (rule != 4 && rule != 14) || !(tolerance >= 1e-11 && tolerance < .01) || limit < 1 ||
      limit > 20000)
    return BAD_INPUT;
  for (int i = 0; i < count * 3; i++)
    if (!finite(xyz[i]))
      return BAD_INPUT;
  for (int e = 0; e < number; e++)
    for (int i = 0; i < 10; i++) {
      int a = cells[10 * e + i];
      if (i < 4 ? (a < 0 || a >= count) : (a < count || a >= total))
        return BAD_INPUT;
      for (int j = 0; j < i; j++)
        if (a == cells[10 * e + j])
          return BAD_INPUT;
    }
  for (int i = 0; i < 3 * total; i++)
    if (!finite(f[i]) || !finite(u[i]) || (fixed[i / 3] && u[i] != 0))
      return BAD_INPUT;
  nn = count;
  ne = number;
  reference_points = xyz;
  qnodes = total;
  qconn = cells;
  qsolution = u;
  qforce = f;
  qinternal = inner;
  qdata = data;
  qgoal = tolerance;
  qlimit = limit;
  info.solidCells = ne;
  modulus = young;
  mu = .5 / (1 + nu);
  lam = nu / ((1 + nu) * (1 - 2 * nu));
  nonlinear = large;
  qstage = qnewton = qtotal = 0;
  memset(qdata, 0, 16 * sizeof(double));
  q_rule(rule);
  int rc = q_order(fixed);
  if (!rc)
    rc = q_gradients();
  if (!rc)
    rc = q_pattern();
  if (rc)
    return rc;
  qnorm = 0;
  for (int i = 0; i < qfree; i++)
    for (int m = 0; m < 3; m++)
      qnorm += sqr(f[3 * qhost[i] + m] / modulus);
  qnorm = sqrt(qnorm);
  if (!(qnorm > 0) || !finite(qnorm))
    return NO_LOAD;
  qdata[10] = qblocks;
  qdata[11] = qfree;
  qdata[12] = info.factorNnz;
  qdata[13] = info.memoryMiB;
  qdata[14] = qnorm * modulus;
  return q_start();
}

// Six-point, degree-four integration over one reference cut triangle.
// Unsigned area-normalized outputs: displacement, nominal traction for
// +Y, its moment about the global origin, and mean Cauchy stress yy.
// The caller applies the side sign, area and section lever arm.
EXPORT(tet10_section)
int tet10_section(int element, const double *xyz, double *out) {
  if (!qsolution || qstage != 0 || qratio > qgoal || element < 0 || element >= ne || !xyz || !out)
    return BAD_INPUT;
  const int *cell = qconn + 10 * element;
  const double *x0 = reference_points + 3 * cell[0];
  double g[10][3];
  memcpy(g, tet_derivatives + 12 * element, 12 * sizeof(double));
  memset(out, 0, 10 * sizeof(double));
  for (int k = 0; k < 6; k++) {
    double a = k < 3 ? .445948490915965 : .091576213509771;
    double w = k < 3 ? .223381589678011 : .109951743655322;
    double X[3] = {0}, relative[3], v[10], d[3] = {0};
    for (int i = 0; i < 3; i++)
      for (int j = 0; j < 3; j++)
        X[j] += xyz[3 * i + j] * (i == k % 3 ? 1 - 2 * a : a);
    for (int i = 0; i < 3; i++)
      relative[i] = X[i] - x0[i];
    for (int i = 0; i < 4; i++) {
      v[i] = (i == 0) + dot3(relative, g[i]);
      if (!(v[i] >= -1e-7 && v[i] <= 1 + 1e-7))
        return BAD_INPUT;
    }
    q_basis(g, v);
    for (int i = 0; i < 6; i++)
      v[4 + i] = 4 * v[qedge[i][0]] * v[qedge[i][1]];
    double H[3][3] = {{0}}, P[3][3], B[3][3], beta, J, sig[6], W;
    for (int i = 0; i < 10; i++)
      for (int j = 0; j < 3; j++) {
        double value = qsolution[3 * cell[i] + j];
        d[j] += value * v[i];
        for (int m = 0; m < 3; m++)
          H[j][m] += value * g[i][m];
      }
    int rc = response(H, P, B, sig, &J, &beta, &W);
    if (rc)
      return rc;
    double tr[3], moment[3];
    for (int i = 0; i < 3; i++) {
      tr[i] = modulus * P[i][1];
      if (nonlinear)
        X[i] += d[i];
    }
    cross3(moment, X, tr);
    for (int i = 0; i < 3; i++) {
      out[i] += w * d[i];
      out[3 + i] += w * tr[i];
      out[6 + i] += w * moment[i];
    }
    out[9] += w * modulus * sig[1];
  }
  return OK;
}
