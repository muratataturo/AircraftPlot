import type { Mesh, Stats } from './inputs'
import { vtkWriter } from './export'

const tet = [
  [0, 1],
  [1, 2],
  [2, 0],
  [0, 3],
  [1, 3],
  [2, 3],
]
const hex = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
]
export const components = ['xx', 'yy', 'zz', 'xy', 'yz', 'zx'] as const
export type Polygon = {
  cell: number
  corners: number[][]
  values: Record<string, number>
}

export function dimensions(x: Float64Array) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < x.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], x[i])
    hi[i % 3] = Math.max(hi[i % 3], x[i])
  }
  return { lo, hi }
}

/** Same reference cut as volume.plane. On a shared face use the cell on the
 * positive side. For HEX8, planes cutting regular cubes give exact rectangles. */
export function intersect(f: Mesh, a: Stats, k: number, position: number): Polygon[] {
  const x = f.Points!,
    u = f.Disp!,
    ids = (f.Tets || f.Hex)!
  const [width, edges] = f.Tets ? ([4, tet] as const) : ([8, hex] as const)
  const i = (k + 1) % 3,
    j = (k + 2) % 3,
    rows: Polygon[] = []
  for (let e = 0; e < ids.length; e += width) {
    const side = x[ids[e] * 3 + k] <= position
    let h = 1
    while (h < width && x[ids[e + h] * 3 + k] <= position === side) h++
    if (h === width) continue
    const corners: number[][] = []
    for (const [v1, v2] of edges) {
      let p = ids[e + v1] * 3,
        q = ids[e + v2] * 3
      if (x[p + k] <= position === x[q + k] <= position) continue
      if (x[q + k] < x[p + k]) [p, q] = [q, p]
      const t = (position - x[p + k]) / (x[q + k] - x[p + k])
      const v = [0, 0, 0, 0, 0, 0]
      for (let d = 0; d < 3; d++) {
        v[d] = x[p + d] + t * (x[q + d] - x[p + d])
        v[d + 3] = u[p + d] + t * (u[q + d] - u[p + d])
      }
      if (f.NodeTemp) v[6] = f.NodeTemp[p / 3] + t * (f.NodeTemp[q / 3] - f.NodeTemp[p / 3])
      v[k] = position
      if (!corners.some((w) => v[i] === w[i] && v[j] === w[j])) corners.push(v)
    }
    const n = corners.length
    if (n < 3) continue
    const mean = [0, 0, 0, 0, 0, 0]
    for (const v of corners) for (let d = 0; d < 6; d++) mean[d] += v[d] / n
    const theta = (v: number[]) => Math.atan2(v[j] - mean[j], v[i] - mean[i])
    corners.sort((p, q) => theta(p) - theta(q))
    let area = 0
    const sum: number[] = Array(f.NodeTemp ? 7 : 6).fill(0)
    for (let l = 1; l < n - 1; l++) {
      const p = corners[0],
        q = corners[l],
        r = corners[l + 1]
      const w = 0.5 * Math.abs((q[i] - p[i]) * (r[j] - p[j]) - (q[j] - p[j]) * (r[i] - p[i]))
      area += w
      for (let d = 0; d < sum.length; d++) sum[d] += (w * (p[d] + q[d] + r[d])) / 3
    }
    if (!(area > 0)) continue
    const centre = f.Tets ? sum.map((v) => v / area) : mean
    const cell = e / width
    const values: Record<string, number> = {
      cell,
      step: a.step,
      factor: a.loadFactor,
      area_m2: area,
      x_m: centre[0],
      y_m: centre[1],
      z_m: centre[2],
      ux_mm: centre[3] * 1000,
      uy_mm: centre[4] * 1000,
      uz_mm: centre[5] * 1000,
      mises_MPa: f.Mises![cell],
    }
    if (f.NodeTemp && f.HeatFlux) {
      values[f.HeatSource ? 'steady_temperature_C' : 'temperature_C'] = centre[6]
      for (let a = 0; a < 3; a++) values['q' + 'xyz'[a] + '_W_m2'] = f.HeatFlux[3 * cell + a]
    }
    if (f.Plastic) values.plastic_pct = f.Plastic[cell]
    if (f.Stress)
      components.forEach((key, c) => {
        values['s' + key + '_MPa'] = f.Stress![6 * cell + c]
      })
    rows.push({ cell, values, corners })
  }
  return rows
}

export function planeTable(rows: Polygon[]) {
  const names = Object.keys(rows[0].values)
  return [names, ...rows.map((r) => names.map((k) => r.values[k]))]
}

export function planeVtk(rows: Polygon[]) {
  const { list, line, scalar, numbers } = vtkWriter()
  const points = rows.flatMap((r) => r.corners)
  line('# vtk DataFile Version 3.0\nCreative Mode - reference section - element values\nBINARY')
  line('DATASET UNSTRUCTURED_GRID')
  line('POINTS ' + points.length + ' double')
  numbers(3 * points.length, 'd', (i) => points[Math.floor(i / 3)][i % 3])
  const ids: number[] = []
  let first = 0
  for (const r of rows) {
    ids.push(r.corners.length)
    for (let i = 0; i < r.corners.length; i++) ids.push(first++)
  }
  line('CELLS ' + rows.length + ' ' + ids.length)
  numbers(ids.length, 'i', (i) => ids[i])
  line('CELL_TYPES ' + rows.length)
  numbers(rows.length, 'i', (i) => (rows[i].corners.length === 3 ? 5 : 9))
  line('POINT_DATA ' + points.length)
  line('VECTORS displacement_m double')
  numbers(3 * points.length, 'd', (i) => points[Math.floor(i / 3)][3 + (i % 3)])
  if (points[0]?.length === 7)
    scalar('nodal_temperature_C', points.length, 'd', (i) => points[i][6])
  line('CELL_DATA ' + rows.length)
  for (const key of Object.keys(rows[0].values)) {
    scalar(
      key,
      rows.length,
      key === 'cell' || key === 'step' ? 'i' : 'd',
      (i) => rows[i].values[key],
    )
  }
  return new Blob(list, { type: 'application/octet-stream' })
}
