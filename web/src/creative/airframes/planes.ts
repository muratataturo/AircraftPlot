import type { Mesh, Vec, Cut } from '../quadratic/model'
import { shift, surface } from '../quadratic/integrate'
import { ends } from './fromFour'
import { Element } from './fields'

export type Axis = 'x' | 'y' | 'z'
export type Plane = { axis: Axis; stationM: number; side: 1 | -1 }
export type Bounds = { low: Vec; high: Vec; fixedLow: Vec; fixedHigh: Vec }
export type PlanePair = Plane & { triangles: number; tet4: Cut; tet10: Cut }
export type Slice = { row: PlanePair; tiles: Float32Array; s4: Float32Array; s10: Float32Array }
export function bounds(m: Mesh): Bounds {
  const low: Vec = [Infinity, Infinity, Infinity],
    high: Vec = [-Infinity, -Infinity, -Infinity]
  const fixedLow: Vec = [...low],
    fixedHigh: Vec = [...high]
  for (let i = 0; i < m.nv; i++)
    for (let j = 0; j < 3; j++) {
      const x = m.xyz[3 * i + j]
      low[j] = Math.min(low[j], x)
      high[j] = Math.max(high[j], x)
      if (m.fixed[i]) {
        fixedLow[j] = Math.min(fixedLow[j], x)
        fixedHigh[j] = Math.max(fixedHigh[j], x)
      }
    }
  if (!fixedLow.every(Number.isFinite)) throw Error('support')
  return { low, high, fixedLow, fixedHigh }
}

type Point = { x: number; z: number; l: number[] }
function state(field: Element) {
  return { field, stress: [] as number[], load: [0, 0, 0, 0, 0, 0], disp: [0, 0, 0] as Vec }
}

// Intersect a TET4 in the material frame. Both solutions use the identical
// polygon and six degree-four quadrature points on every subtriangle.
export function plane(m: Mesh, base: Element, solution: Element, p: Plane): Slice {
  const { axis, stationM: at, side } = p
  const k = 'xyz'.indexOf(axis)
  if (k < 0 || !Number.isFinite(at) || !(side === 1 || side === -1)) throw Error('station')
  const i = k === 0 ? 1 : 0,
    j = k === 2 ? 1 : 2
  const { cells, xyz } = m
  const b = bounds(m)
  if (side > 0 ? at < b.fixedHigh[k] || at >= b.high[k] : at > b.fixedLow[k] || at <= b.low[k])
    throw Error('station')
  const dist = new Float64Array(4),
    l = new Float64Array(4)
  const tiles: number[] = [],
    centre: Vec = [0, 0, 0]
  const parts = [state(base), state(solution)]
  let area = 0
  for (let e = 0; e < m.nt; e++) {
    const start = 10 * e
    let count = 0
    for (let a = 0; a < 4; a++) {
      dist[a] = (xyz[3 * cells[start + a] + k] - at) * side
      if (dist[a] > 0) count++
    }
    if (!count || count === 4) continue
    const hits: Point[] = []
    let cx = 0,
      cz = 0
    for (const [a, c] of ends) {
      if (dist[a] > 0 === dist[c] > 0) continue
      const s = dist[a] / (dist[a] - dist[c])
      const r = 3 * cells[start + a],
        t = 3 * cells[start + c]
      const pos = (axis: number) => xyz[r + axis] + s * (xyz[t + axis] - xyz[r + axis])
      const x = pos(i),
        z = pos(j)
      cx += x
      cz += z
      const v = [0, 0, 0, 0]
      v[a] = 1 - s
      v[c] = s
      hits.push({ x, z, l: v })
    }
    cx /= hits.length
    cz /= hits.length
    hits.sort((a, b) => Math.atan2(a.z - cz, a.x - cx) - Math.atan2(b.z - cz, b.x - cx))
    base.prepare(m, e)
    solution.prepare(m, e)
    for (let h = 1; h < hits.length - 1; h++) {
      const a = hits[0],
        c = hits[h],
        d = hits[h + 1]
      const ar = 0.5 * Math.abs((c.x - a.x) * (d.z - a.z) - (d.x - a.x) * (c.z - a.z))
      if (ar === 0) continue
      tiles.push(a.x, a.z, c.x, c.z, d.x, d.z)
      centre[i] += (ar * (a.x + c.x + d.x)) / 3
      centre[j] += (ar * (a.z + c.z + d.z)) / 3
      area += ar
      for (const part of parts) {
        const { field, load, disp } = part
        let stress = 0
        for (let s = 0; s < 6; s++) {
          const v = s < 3 ? 0.445948490915965 : 0.091576213509771
          const w = s < 3 ? 0.223381589678011 : 0.109951743655322
          const one = s % 3 === 0 ? 1 - 2 * v : v,
            two = s % 3 === 1 ? 1 - 2 * v : v,
            three = s % 3 === 2 ? 1 - 2 * v : v
          for (let q = 0; q < 4; q++) l[q] = a.l[q] * one + c.l[q] * two + d.l[q] * three
          field.evaluate(l, true)
          const weight = ar * w
          const x = field.position[0],
            y = field.position[1],
            z = field.position[2]
          const fx = field.P[k] * side * weight,
            fy = field.P[3 + k] * side * weight,
            fz = field.P[6 + k] * side * weight
          for (let q = 0; q < 3; q++) disp[q] += field.move[q] * weight
          load[0] += fx
          load[1] += fy
          load[2] += fz
          load[3] += y * fz - z * fy
          load[4] += z * fx - x * fz
          load[5] += x * fy - y * fx
          stress += w * field.sigma[k * 4]
        }
        part.stress.push(stress)
      }
    }
  }
  if (!(area > 0)) throw Error('empty')
  centre[i] /= area
  centre[j] /= area
  centre[k] = at
  const [tet4, tet10] = parts.map(({ field, load, disp }): Cut => {
    const origin: Vec = [0, 0, 0]
    for (let j = 0; j < 3; j++) {
      disp[j] /= area
      origin[j] = centre[j] + disp[j]
    }
    const external = surface(m, field.u, { side, yM: at }, origin, 1, k)
    const fromPlane = shift(load, origin)
    if (
      ![...origin, ...Object.values(external), ...Object.values(fromPlane)].every(Number.isFinite)
    )
      throw Error('traction')
    return {
      referenceM: centre,
      originM: origin,
      meanDisplacementM: disp,
      areaM2: area,
      external,
      fromPlane,
    }
  })
  return {
    row: { axis, side, stationM: at, triangles: tiles.length / 6, tet4, tet10 },
    tiles: new Float32Array(tiles),
    s4: new Float32Array(parts[0].stress),
    s10: new Float32Array(parts[1].stress),
  }
}
