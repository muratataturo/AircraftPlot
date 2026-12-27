import type { Panel, Vec } from './data'

type Track = {
  track: number
  xyz: Vec
  sd: Vec
  repeatRate: number
  maxStep: number
  distance: number
  gap: number
  guarded: boolean
}
type Record3 = {
  measured: (Track | null)[]
  coupled: Vec[]
  linear: Vec[]
}
type Policy = 'all' | 'guarded' | 'near'
type Error3 = { rms: number[]; mae: number[]; max: number[] }
export type Optical = {
  extensionsM: number[]
  roots: number[]
  scores: Record<Policy, { count: number; coupled: Error3; linear: Error3 }>
  cases: Record<string, Record3>
}
export const minus = (a: Vec, b: Vec) => a.map((x, j) => x - b[j]) as Vec
const mm = (a: Vec, b: Vec) => a.map((x, j) => 1000 * (x - b[j])) as Vec
const norm = (v: Vec) => Math.hypot(...v)
export function pair(d: Optical, p: Panel) {
  const { row, c, data, gauge } = p
  const others = data.observations.cases.filter(
    (a) => a.nominalDeg === row.nominalDeg && a.id !== row.id,
  )
  const from = others.find((a) => a.nominalMps === c.origin) ?? others[0]
  const a = d.cases[row.id],
    b = d.cases[from.id]
  const points = a.measured.flatMap((m, i) => {
    const v = b.measured[i]
    if (!m || !v || d.roots.includes(i)) return []
    const guarded = m.guarded && v.guarded
    const extension = d.extensionsM[i]
    const near = guarded && extension <= 0.015
    const measured = mm(m.xyz, v.xyz)
    const coupled = mm(a.coupled[i], b.coupled[i])
    const linear = mm(a.linear[i], b.linear[i])
    const e = minus(coupled, measured)
    const position = b.coupled[i].map((x, k) => x + measured[k] * 0.001) as Vec
    return [
      {
        i,
        m,
        v,
        guarded,
        near,
        measured,
        linear,
        coupled,
        e,
        position,
        prediction: a.coupled[i],
        y: gauge.xyzM[i][1] * 1000,
        extension,
        err: norm(e),
      },
    ]
  })
  const kept = points.filter((q) => c.quality === 'all' || q[c.quality])
  const rms = (k: 'coupled' | 'linear') =>
    Math.sqrt(kept.reduce((a, v) => a + norm(minus(v[k], v.measured)) ** 2, 0) / kept.length)
  const active = kept.find((v) => v.i === c.marker) ?? kept[0]
  return {
    points,
    kept,
    from,
    others,
    active,
    rms: rms('coupled'),
    linear: rms('linear'),
    worst: kept.reduce((a, b) => (a.err > b.err ? a : b)),
    scores: d.scores[c.quality],
  }
}
export type Pair = ReturnType<typeof pair>
