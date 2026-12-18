import type { Mesh } from './inputs'

export type Cut = {
  side: string
  etaPct: number
  yM: number
  areaM2: number
  zMm: number
  twistDeg: number
  fitRmsMm: number
}
export const cutColumns = ['side', 'etaPct', 'yM', 'areaM2', 'zMm', 'twistDeg', 'fitRmsMm'] as const
type Sample = { x: number; z: number; dx: number; dz: number }
const edges = [
  [0, 1],
  [1, 2],
  [2, 0],
  [0, 3],
  [1, 3],
  [2, 3],
] as const

// Three symmetric quadrature points per cut triangle integrate all quadratic
// moments exactly. Shift the origin to the first cut point for large STL offsets.
class Integrals {
  area = 0
  x = 0
  z = 0
  dx = 0
  dz = 0
  polar = 0
  sine = 0
  dot = 0
  motion = 0
  anchor?: Sample

  triangle(a: Sample, b: Sample, c: Sample) {
    const area = 0.5 * Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x))
    if (!(area > 0)) return
    const origin = this.anchor ?? (this.anchor = { ...a })
    this.area += area
    const w = area / 3
    const x0 = (a.x - origin.x + (b.x - origin.x) + (c.x - origin.x)) / 6
    const z0 = (a.z - origin.z + (b.z - origin.z) + (c.z - origin.z)) / 6
    const dx0 = (a.dx - origin.dx + (b.dx - origin.dx) + (c.dx - origin.dx)) / 6
    const dz0 = (a.dz - origin.dz + (b.dz - origin.dz) + (c.dz - origin.dz)) / 6
    for (const p of [a, b, c]) {
      const x = x0 + (p.x - origin.x) / 2,
        z = z0 + (p.z - origin.z) / 2
      const dx = dx0 + (p.dx - origin.dx) / 2,
        dz = dz0 + (p.dz - origin.dz) / 2
      this.x += w * x
      this.z += w * z
      this.dx += w * dx
      this.dz += w * dz
      this.polar += w * (x * x + z * z)
      this.sine += w * (z * dx - x * dz)
      this.dot += w * (x * dx + z * dz)
      this.motion += w * (dx * dx + dz * dz)
    }
  }

  finish(side: string, etaPct: number, yM: number): Cut {
    const w = this.area
    if (!(w > 0) || !this.anchor) throw new Error('Empty material section')
    const polar = this.polar - (this.x * this.x + this.z * this.z) / w
    const cosTerm = polar + this.dot - (this.x * this.dx + this.z * this.dz) / w
    const sinTerm = this.sine - (this.z * this.dx - this.x * this.dz) / w
    if (!(Math.hypot(sinTerm, cosTerm) > 1e-12 * polar)) throw new Error('No unique rotation')
    const angle = Math.atan2(sinTerm, cosTerm)
    const motion = this.motion - (this.dx * this.dx + this.dz * this.dz) / w
    const error = motion + 4 * Math.sin(angle / 2) ** 2 * cosTerm - 2 * Math.sin(angle) * sinTerm
    return {
      side,
      etaPct,
      yM,
      areaM2: w,
      zMm: 1000 * (this.anchor.dz + this.dz / w),
      twistDeg: (angle * 180) / Math.PI,
      fitRmsMm: 1000 * Math.sqrt(Math.max(0, error / w)),
    }
  }
}

/** Integrate all stations in one visit to each TET4. The half-span starts at
 * the midpoint of the y limits. Use the reference mesh, never the display scale. */
export function spanCuts(fields: Mesh): Cut[] {
  const { Points: x, Disp: u, Tets: ids } = fields
  if (!x || !u || !ids || x.length !== u.length)
    throw new Error('Expected a TET4 displacement field')
  let lo = Infinity,
    hi = -Infinity
  for (let i = 1; i < x.length; i += 3) {
    lo = Math.min(lo, x[i])
    hi = Math.max(hi, x[i])
  }
  const midpoint = (hi + lo) / 2,
    half = (hi - lo) / 2
  const stations = [...Array.from({ length: 40 }, (_, i) => 20 + 2 * i), 99]
  const planes = [...stations.map((n) => -n).reverse(), ...stations].map((n) => ({
    y: midpoint + (half * n) / 100,
    eta: Math.abs(n),
    side: n < 0 ? 'left' : 'right',
    sum: new Integrals(),
  }))
  const polygon = Array.from({ length: 4 }, () => ({ x: 0, z: 0, dx: 0, dz: 0 }))
  const active: Sample[] = []
  for (let e = 0; e < ids.length; e += 4) {
    const p = x[3 * ids[e] + 1],
      q = x[3 * ids[e + 1] + 1],
      r = x[3 * ids[e + 2] + 1],
      s = x[3 * ids[e + 3] + 1]
    const start = Math.min(p, q, r, s),
      end = Math.max(p, q, r, s)
    let l = 0,
      h = planes.length
    while (l < h) {
      const m = (l + h) >>> 1
      if (planes[m].y < start) l = m + 1
      else h = m
    }
    for (let k = l; k < planes.length && planes[k].y < end; k++) {
      const { y, sum } = planes[k]
      active.length = 0
      for (const [i, j] of edges) {
        const a = 3 * ids[e + i],
          b = 3 * ids[e + j]
        if (x[a + 1] <= y === x[b + 1] <= y) continue
        const t = (y - x[a + 1]) / (x[b + 1] - x[a + 1])
        const v = polygon[active.length]
        v.x = x[a] + t * (x[b] - x[a])
        v.z = x[a + 2] + t * (x[b + 2] - x[a + 2])
        v.dx = u[a] + t * (u[b] - u[a])
        v.dz = u[a + 2] + t * (u[b + 2] - u[a + 2])
        active.push(v)
      }
      if (active.length === 4) {
        const cx = (active[0].x + active[1].x + active[2].x + active[3].x) / 4
        const cz = (active[0].z + active[1].z + active[2].z + active[3].z) / 4
        active.sort((a, b) => Math.atan2(a.z - cz, a.x - cx) - Math.atan2(b.z - cz, b.x - cx))
        sum.triangle(active[0], active[2], active[3])
      }
      sum.triangle(active[0], active[1], active[2])
    }
  }
  return planes
    .map((p) => p.sum.finish(p.side, p.eta, p.y))
    .sort((a, b) => a.etaPct - b.etaPct || (a.side === 'left' ? -1 : 1))
}
