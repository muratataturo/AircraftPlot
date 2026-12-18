// Coupled surface and volume relaxation. Both materials share every wall
// move. The limiter considers every adjacent tetrahedron before committing.
static int original[2][FLUID_N];
static Vec trial[POINTS + 1], displacement[POINTS + 1], base[POINTS + 1];
static double weight[POINTS + 1], step[POINTS + 1], V0[2][FLUID_T];
static uint8_t cut[POINTS + 1], near[POINTS + 1];
static Vec plus(Vec x, Vec y) { return (Vec){x.x + y.x, x.y + y.y, x.z + y.z}; }
static Vec mul(Vec x, double q) { return (Vec){q * x.x, q * x.y, q * x.z}; }
static void contribute(int a, int b, double w) {
  displacement[a] = plus(displacement[a], mul(minus(p[b].v, p[a].v), w));
  weight[a] += w;
}
static double evaluate(Vec *v, double *q) {
  double det = jac(v[0], v[1], v[2], v[3]), r = 0;
  for (int j = 1; j < 4; j++)
    for (int i = 0; i < j; i++) {
      Vec e = minus(v[i], v[j]);
      r += dot(e, e);
    }
  r /= 6;
  *q = sqrt(2.) * det / (r * sqrt(r));
  return det;
}
#include "subcells.h"
static int fair(int cycles) {
  for (int i = 1; i <= np; i++) {
    base[i] = p[i].v;
    for (int b = 0; b < 2; b++)
      if (p[i].id[b])
        original[b][p[i].id[b] - 1] = i;
  }
  for (int b = 0; b < 2; b++) {
    Tet *mesh = b ? solid_cell : fluid_cell;
    for (int j = 0; j < nt[b]; j++) {
      int id[4], wall = 0;
      for (int k = 0; k < 4; k++) {
        id[k] = original[b][mesh[j].p[k]];
        wall += p[id[k]].a > 0;
      }
      if (wall)
        for (int k = 0; k < 4; k++)
          near[id[k]] = 1;
      V0[b][j] = jac(base[id[0]], base[id[1]], base[id[2]], base[id[3]]);
    }
  }
  targets();
  for (int loop = 0; loop < cycles; loop++) {
    for (int i = 1; i <= np; i++) {
      displacement[i] = (Vec){0};
      weight[i] = 0;
    }
    for (int j = 0; j < nb; j++)
      for (int k = 0; k < 3; k++) {
        int u = original[0][skin[0][j].p[k]],
            v = original[0][skin[0][j].p[(k + 1) % 3]];
        contribute(u, v, 1.);
        contribute(v, u, 1.);
      }
    for (int b = 0; b < 2; b++) {
      Tet *mesh = b ? solid_cell : fluid_cell;
      for (int j = 0; j < nt[b]; j++) {
        int idx[4];
        for (int k = 0; k < 4; k++)
          idx[k] = original[b][mesh[j].p[k]];
        for (int k = 0; k < 4; k++) {
          int a = idx[k];
          if (!near[a] || p[a].a || p[a].far)
            continue;
          for (int m = 0; m < 4; m++)
            if (m != k)
              contribute(a, idx[m], 1.);
        }
      }
    }
    for (int j = 1; j <= np; j++) {
      step[j] = weight[j] > 0 ? (p[j].a ? .52 : .37) / weight[j] : 0.;
      if (step[j] == 0)
        continue;
      if (p[j].a || p[j].field > 0) {
        displacement[j] = plus(mul(displacement[j], .85 * step[j]),
                               mul(minus(target[j], p[j].v), .35));
        step[j] = 1.;
      }
      Vec d = minus(plus(p[j].v, mul(displacement[j], step[j])), base[j]);
      double len = sqrt(dot(d, d)) / h;
      if (len > .7) {
        displacement[j] = minus(plus(base[j], mul(d, .7 / len)), p[j].v);
        step[j] = 1.;
      }
    }
    int ok = 0;
    for (int round = 0; round < 32 && !ok; round++) {
      for (int i = 1; i <= np; i++) {
        cut[i] = 0;
        Vec z = plus(p[i].v, mul(displacement[i], step[i]));
        trial[i] = p[i].a ? (Vec){(float)z.x, (float)z.y, (float)z.z} : z;
      }
      ok = 1;
      for (int b = 0; b < 2; b++) {
        Tet *mesh = b ? solid_cell : fluid_cell;
        for (int j = 0; j < nt[b]; j++) {
          Vec v[4];
          int active = 0;
          for (int k = 0; k < 4; k++) {
            int i = original[b][mesh[j].p[k]];
            v[k] = trial[i];
            active |= step[i] > 0;
          }
          if (!active)
            continue;
          double q, det = evaluate(v, &q);
          if (!(det >= .10 * V0[b][j] && q >= .042)) {
            ok = 0;
            for (int k = 0; k < 4; k++)
              cut[original[b][mesh[j].p[k]]] = 1;
          }
        }
      }
      if (!ok)
        for (int i = 1; i <= np; i++)
          if (cut[i])
            step[i] *= round >= 7 ? 0. : .5;
    }
    if (!ok)
      break;
    for (int i = 1; i <= np; i++)
      p[i].v = trial[i];
    result[24]++;
  }
  // Re-evaluate every tetrahedron after the accepted displacements.
  // Store both volumes so a large change remains visible to the operator.
  result[25] = vol[1];
  for (int b = 0; b < 2; b++) {
    Tet *mesh = b ? solid_cell : fluid_cell;
    Vec *x = b ? solid : air;
    for (int i = 0; i < nv[b]; i++)
      x[i] = p[original[b][i]].v;
    quality[b] = 1;
    avg[b] = vol[b] = 0.;
    for (int j = 0; j < nt[b]; j++) {
      Vec v[4];
      for (int k = 0; k < 4; k++)
        v[k] = x[mesh[j].p[k]];
      double q, det = evaluate(v, &q);
      if (!(det > 0 && q > 1e-5))
        return FLAT;
      vol[b] += det / 6;
      avg[b] += q;
      if (q < quality[b])
        quality[b] = q;
    }
  }
  return 0;
}
