import type { Artifact } from '../artifacts'
export type Side = 'upper' | 'lower'
export type Match = 'lift' | 'alpha'
export type Trace = [number, number, number][]
export type Profile = { le: number; chord: number; upper: Trace; lower: Trace }
export type Station = {
  eta: number
  y: number
  nominalChord: number
  start: number
  taps: { x: number; side: Side }[]
}
export type Value = number | null
export type Scores = {
  n: number
  medianAbsolute: number
  mae: number
  rms: number
  max: number
  bias: number
}
export type Reading = {
  alpha: number
  lift: number
  drag: number
  pitch: number
  mach: number
  reMillions: number
}
export type Observation = Reading & { point: number; cp: Value[] }
export type Weight = Reading & { run: number; lo: number; hi: number; weight: number }
export type Reference = {
  taps: Value[][]
  weights: Weight[]
  reference: Reading
  all: Scores
  shared?: { ntf: Scores; ames: Scores; spread: Scores }
  byStation: Scores[]
}
export type Sample = {
  level: string
  selected: boolean
  computed: Value[]
  wall: Artifact
  bilinear: Value[]
  q1: Scores
  profiles: Profile[]
  point: {
    index: number
    cells: number
    angle: number
    CL: number
    CD: number
    CMy: number
    logRho: number
    iterations: number
    medianYPlus: number
  }
  maxMirror: number
  maxVtu: number
  maxInverseM: number
  alpha: Reference
  lift: Reference
}
export type Study = {
  cases: Sample[]
  layout: Station[]
  records: { run: number; points: Observation[] }[]
  sources: Record<string, string>
  panel: string
  database: string
}
export type Database = Study & { ames: Study; pairs: [number, number][] }
export type Facility = 'ntf' | 'ames'
export type Settings = {
  facility: Facility
  level: string
  point: number
  match: Match
  station: number
  slot: number
  side: Side
  start: number
  end: number
  strips: boolean
  wing: boolean
  tilt: boolean
  delta: boolean
}
export type Tap = {
  x: number
  side: Side
  slot: number
  values: Value[]
  cp: Value
  q1: Value
  mean: Value
  error: Value
  index: number
}
export const signed = (x: Value, d = 4) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(d))
export const percent = (f: number) => Number((100 * f).toFixed(3)) + '%'
export const levelName = (c: Sample) => c.level + ' · ' + c.point.cells.toLocaleString('en-US')
export const fmt = (x: Value, n = 4) => (x === null ? '—' : x.toFixed(n))
export function taps(c: Sample, ref: Reference, r: Station, index: number): Tap[] {
  return r.taps.map(({ x, side }, j) => {
    const slot = r.start + j
    const values = ref.taps.map((row) => row[slot])
    const cp = c.computed[slot],
      q1 = c.bilinear[slot]
    const mean = values.every((v) => v !== null)
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null
    return {
      x,
      side,
      values,
      slot,
      index,
      cp,
      q1,
      mean,
      error: cp === null || mean === null ? null : cp - mean,
    }
  })
}
export const worst = (list: Tap[]) =>
  list.reduce((a, b) => (Math.abs(b.error ?? 0) > Math.abs(a.error ?? 0) ? b : a))
export const unique = (data: Study) => data.cases.filter((item) => item.selected)
export function initial(db: Database): Settings {
  const h = new URLSearchParams(location.search)
  const q = h.get('study') === 'pressure' ? h : new URLSearchParams()
  const facility = q.get('tunnel') === 'ames' ? 'ames' : 'ntf'
  const data = facility === 'ames' ? db.ames : db
  const choices = unique(data)
  const base = choices.find((c) => c.level === q.get('level')) ?? choices.at(-1)!
  const c =
    data.cases.find((c) => c.level === base.level && String(c.point.index) === q.get('point')) ??
    base
  const match = q.get('match') === 'alpha' ? 'alpha' : 'lift'
  const a = Number(q.get('x0') ?? 4),
    b = Number(q.get('x1') ?? 85)
  const within = Number.isInteger(a) && Number.isInteger(b) && a >= 4 && a < b && b <= 85
  const station = Math.max(
    0,
    data.layout.findIndex((s) => s.eta === Number(q.get('eta') ?? '.603')),
  )
  const r = data.layout[station]
  const section = taps(c, c[match], r, station)
  const side = q.get('side') === 'lower' ? 'lower' : 'upper'
  const allowed = section.filter((t) => t.side === side)
  const tap = allowed.find((t) => String(t.slot) === q.get('tap')) ?? worst(allowed)
  return {
    facility,
    level: c.level,
    point: c.point.index,
    match,
    station,
    slot: tap.slot,
    side,
    start: within ? a : 4,
    end: within ? b : 85,
    strips: q.get('strips') === '1',
    wing: q.get('area') !== 'all',
    tilt: q.get('camera') === 'oblique',
    delta: q.get('display') !== 'cp',
  }
}
export function query(data: Study, state: Settings, lang: string) {
  return new URLSearchParams({
    lang,
    study: 'pressure',
    tunnel: state.facility,
    level: state.level,
    point: String(state.point),
    match: state.match,
    eta: data.layout[state.station].eta.toFixed(3),
    tap: String(state.slot),
    side: state.side,
    x0: String(state.start),
    x1: String(state.end),
    strips: state.strips ? '1' : '0',
    area: state.wing ? 'wing' : 'all',
    camera: state.tilt ? 'oblique' : 'normal',
    display: state.delta ? 'error' : 'cp',
  })
}
export function lookup(data: Study, state: Settings) {
  const c = data.cases.find((r) => r.level === state.level && r.point.index === state.point)!
  const ref = c[state.match]
  return { c, ref, rows: data.layout.map((r, i) => taps(c, ref, r, i)) }
}
export function next(data: Study, s: Settings, change: Partial<Settings>) {
  const n = { ...s, ...change }
  if (n.level !== s.level && change.point === undefined)
    n.point = unique(data).find((c) => c.level === n.level)!.point.index
  const { rows } = lookup(data, n)
  const allowed = rows[n.station].filter((t) => t.side === n.side)
  if (!allowed.some((t) => t.slot === n.slot)) n.slot = worst(allowed).slot
  return n
}
export type Select = (p: Partial<Settings>) => void
export const slotFor = (tap: Tap) => ({ station: tap.index, side: tap.side, slot: tap.slot })

// Files have different tap orderings. Map by geometry, never by array index.
export function switchTap(from: Study, to: Study, state: Settings) {
  const src = from.layout[state.station]
  const tap = src.taps[state.slot - src.start]
  const station = to.layout.findIndex((s) => s.eta === src.eta)
  const section = to.layout[station]
  const best = section.taps
    .map((t, j) => ({ ...t, slot: j + section.start }))
    .filter((t) => t.side === tap.side)
    .reduce((a, b) => (Math.abs(b.x - tap.x) < Math.abs(a.x - tap.x) ? b : a))
  return { station, slot: best.slot, before: tap.x, after: best.x }
}
export function pairedReadings(db: Database, s: Settings) {
  const ntf = lookup(db, s)
  const ames = lookup(db.ames, s)
  const a = ntf.rows.flat(),
    b = ames.rows.flat()
  const paired = db.pairs.map(([i, j]) => ({ ntf: a[i], ames: b[j], gap: b[j].mean! - a[i].mean! }))
  const peak = paired.reduce((p, q) => (Math.abs(q.gap) > Math.abs(p.gap) ? q : p))
  return {
    shared: ntf.ref.shared!,
    peak,
    paired,
    selected: paired.find((p) => p[s.facility].slot === s.slot),
  }
}
export type Paired = ReturnType<typeof pairedReadings>
