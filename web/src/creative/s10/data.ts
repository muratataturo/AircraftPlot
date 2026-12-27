import { threshold, type Pressure } from './pressure'
import { meters, type Meter, type WindowSize } from './spectrum'
import { type Artifact } from '../artifacts'
import type { T } from '../types'

export type Vec = [number, number, number]
export type Stat = { n: number; mae: number; bias: number; rmse: number; max: number }
export type Recorded = {
  id: string
  run: number
  nominalDeg: number
  nominalMps: number
  alphaDeg: number
  speedMps: number
  qPa: number
  qStdPa: number
  samples: number
  frames: number
  cameraTracks: number
  completeTracks: number
  strainMean: (number | null)[]
  strainStd: (number | null)[]
  strainSamples: number[]
  tipRatio: number
  tipDeg: number
  frequenciesHz: (number | null)[]
}
export type Root = [number, number, number] | null
export type Peak = { value: number; element: number; side: number; centerM: Vec }
export type Wind = {
  id: string
  sparMm: number
  tipRatio: number
  tipDeg: number
  projectionDeg: number
  cl: number
  linear: number
  rigidCl: number
  qPa: number
  angleDeg: number
  coarseTip: number
  coarseDeg: number
  coarseCl: number
  residual: number
  loadNorm: number
  forceError: number
  momentError: number
  noPenetration: number
  iterations: number
  iterationsCoarse: number
  negatives: number
  maxRotationRad: number
  rootNm: Vec
  structuralHz: number[]
  branches: { roots: Root[]; longWake?: Root[]; fewerModes?: Root[] }
  eigenError: number
  massError: number
  spar: { axialMicro: Peak; misesMPa: Peak }
  strip?: Vec[]
  residuals?: number[]
  shifts?: number
  field: Artifact
}

export type Side = 'LE' | 'TE'
export type Gauge = {
  sparMm: number
  configuration: Side
  mass: { totalKg: number }
  hz: number[]
  measuredHz: number[]
  percent: number[]
  mac: number[][]
  mac15mm: number[][]
  distanceM: number[]
  markerId: number[]
  nearCount: number
  xyzM: Vec[]
  measuredZ: number[][]
  predictedZ: number[][]
  residual: number[]
  field: Artifact
}
export type Design = { tag: string; sparMm: number; kg: number; wind: Wind[] }
export type Study = {
  pressure: Pressure
  observations: {
    cases: Recorded[]
    sensorYM: number[]
    spectrum: { firstHz: number; stepHz: number; relativeDB: Record<string, number[]> }
    normalizedFlutter: Record<Side, [number, number][]>
  }
  designs: Design[]
  ground: Record<Side, { geometry: Artifact; gauges: Gauge[] }>
  errors: {
    tip: Stat
    angle: Stat
    linear: Stat
    grid: Stat
    wind: Stat[]
    fewerModes: Stat[]
    longWake: Stat[]
  }
  modeCount: number
}
export type View =
  'wind' | 'vibration' | 'strain' | 'ground' | 'design' | 'motion' | 'onset' | 'signals'
export type Field = 'shape' | 'pressure' | 'axial' | 'stress'
export type State = {
  view: View
  id: string
  field: Field
  side: Side
  mode: number
  marker: number
  frame: number
  station: number
  match: number
  instrument: Meter
  channel: number
  windowSize: WindowSize
  period: number
  gain: number
  run: number
  point: number
  chart: 'bend' | 'angle' | 'markers'
  origin: number
  quality: 'all' | 'guarded' | 'near'
  axis: number
  residual: boolean
  linear: boolean
  upper: boolean
  sensor: number
  thickness: number
  decay: boolean
  requireQ: boolean
  targetQ: number
  damped: boolean
  scanPoint: number
  limitTip: number
  limitHz: number
  limitStress: number
}
export type Change = (patch: Partial<State>) => void
export type Panel = {
  t: T
  data: Study
  c: State
  set: Change
  row: Recorded
  run: Wind
  design: Design
  gauge: Gauge
  index: number
}
export const angles = [0, 1, 3, 5, 7, 10]
export const gauges = [1.95, 2.1, 2.25, 2.4, 2.55, 2.7, 3]
export const nominal = 2.25
export const keys = (angle: number) =>
  [20, 30, 40, 50, 60, ...(angle === 10 ? [] : [70])].map((v) => 'a' + angle + '-v' + v)
const query = new URLSearchParams(location.search)
export const active = query.get('study') === 's10'
const choices = <K extends string>(key: string, values: readonly K[], fallback: K): K =>
  (active ? values.find((k) => k === query.get(key)) : undefined) ?? fallback
function bounded(key: string, lo: number, hi: number, step: number, fallback: number) {
  const x = Number(query.get(key))
  return active &&
    query.get(key)?.trim() &&
    x >= lo &&
    x <= hi &&
    Math.abs(x / step - Math.round(x / step)) < 1e-7
    ? x
    : fallback
}
export function initial(): State {
  const view = choices(
    's10',
    ['wind', 'ground', 'strain', 'design', 'vibration', 'onset', 'motion', 'signals'] as const,
    'wind',
  )
  const thickness = Number(query.get('spar'))
  const field = choices(
    'field',
    ['shape', 'pressure', 'axial', 'stress'] as const,
    view === 'strain' ? 'axial' : 'shape',
  )
  return {
    view,
    id: choices('trial', angles.flatMap(keys), view === 'vibration' ? 'a7-v70' : 'a10-v60'),
    mode: bounded('mode', 1, 3, 1, 1) - 1,
    marker: bounded('marker', 1, 32, 1, 1) - 1,
    point: bounded('point', 1, 32, 1, 17) - 1,
    instrument: choices('instrument', meters, 'strain'),
    channel: bounded('channel', 1, 32, 1, 0) - 1,
    windowSize: Number(choices('window', ['5', '10', '20'] as const, '10')) as WindowSize,
    period: bounded('period', 0, 235, 1, -1),
    station: bounded('station', 0, 300, 1, -1),
    match: bounded('match', 1, 3, 1, 3) - 1,
    frame: bounded('frame', 0, 2971, 1, 0),
    gain: Number(choices('gain', ['1', '4', '8'] as const, '4')),
    run: Number(
      choices(
        'flutter',
        [
          '4020',
          '4021',
          '4022',
          '4023',
          '4024',
          '4030',
          '4031',
          '4032',
          '4033',
          '4034',
          '4035',
        ] as const,
        '4035',
      ),
    ),
    chart: choices('chart', ['bend', 'angle', 'markers'] as const, 'bend'),
    origin: bounded('origin', 20, 70, 10, 20),
    quality: choices('quality', ['all', 'guarded', 'near'] as const, 'all'),
    axis: bounded('axis', 0, 2, 1, 2),
    residual: active && query.get('error') === '1',
    linear: active && query.get('linear') === '1',
    sensor: bounded('sensor', 1, 30, 1, 16) - 1,
    side: choices('mass', ['LE', 'TE'] as const, 'TE'),
    field: view === 'strain' && !['axial', 'stress'].includes(field) ? 'axial' : field,
    upper: active && query.get('face') === 'upper',
    thickness: active && gauges.includes(thickness) ? thickness : nominal,
    decay: active && query.get('decay') === '1',
    requireQ: active && query.get('ramp') === '1',
    targetQ: bounded('target', 800, 5000, 50, 3200),
    damped: active && query.get('damping') === '1',
    scanPoint: bounded('scanpt', 0, 120, 1, -1),
    limitTip: bounded('bend', 20, 55, 1, 35),
    limitHz: bounded('hz', 3, 8, 0.1, 4),
    limitStress: bounded('stress', 150, 400, 5, 300),
  }
}
export function share(c: State) {
  const lang = new URLSearchParams(location.search).get('lang')
  const u = new URL(location.pathname, location.origin)
  const q = u.searchParams
  if (lang) q.set('lang', lang)
  q.set('study', 's10')
  q.set('s10', c.view)
  if (c.view === 'motion' || c.view === 'onset' || c.view === 'signals') {
    if (c.view === 'signals') {
      q.set('instrument', c.instrument)
      if (c.channel >= 0) q.set('channel', String(c.channel + 1))
      q.set('window', String(c.windowSize))
      if (c.period >= 0) q.set('period', String(c.period))
    }
    if (c.station >= 0) q.set('station', String(c.station))
    q.set('match', String(c.match + 1))
    q.set('point', String(c.point + 1))
    q.set('frame', String(c.frame))
    q.set('gain', String(c.gain))
    q.set('flutter', String(c.run))
    q.set('mode', String(c.mode + 1))
    return u
  }
  q.set('trial', c.id)
  q.set('field', c.field)
  q.set('mass', c.side)
  q.set('mode', String(c.mode + 1))
  q.set('marker', String(c.marker + 1))
  if (c.chart !== 'bend') q.set('chart', c.chart)
  if (c.chart === 'markers') {
    q.set('origin', String(c.origin))
    q.set('quality', c.quality)
    q.set('axis', String(c.axis))
    if (c.residual) q.set('error', '1')
  }
  if (c.linear) q.set('linear', '1')
  q.set('sensor', String(c.sensor + 1))
  if (c.upper) q.set('face', 'upper')
  q.set('spar', String(c.thickness))
  if (c.decay) q.set('decay', '1')
  if (c.requireQ) q.set('ramp', '1')
  if (c.damped) q.set('damping', '1')
  if (c.targetQ !== 3200) q.set('target', String(c.targetQ))
  if (c.scanPoint >= 0) q.set('scanpt', String(c.scanPoint))
  q.set('bend', String(c.limitTip))
  q.set('hz', String(c.limitHz))
  q.set('stress', String(c.limitStress))
  return u
}
export function growth(d: Design) {
  const resolved = d.wind.flatMap((row) =>
    row.branches.roots.flatMap((root, i) =>
      root ? [{ row, mode: i, rate: root[1], hz: root[0] }] : [],
    ),
  )
  const highest = resolved.length ? resolved.reduce((a, b) => (a.rate > b.rate ? a : b)) : null
  const missing = d.wind.length * 3 - resolved.length
  const increasing = resolved.filter((r) => r.rate > 0).length
  return { highest, missing, increasing, decays: !missing && !!highest && highest.rate < 0 }
}

export function ranking(data: Study, c: State) {
  return data.designs
    .map((d, i) => {
      const bending = d.wind.reduce((a, b) =>
        Math.abs(a.tipRatio) >= Math.abs(b.tipRatio) ? a : b,
      )
      const peak = d.wind.reduce((a, b) => (a.spar.misesMPa.value >= b.spar.misesMPa.value ? a : b))
      const hz = data.ground.TE.gauges[i].hz[0]
      const tip = Math.abs(bending.tipRatio) * 100
      const stress = peak.spar.misesMPa.value
      const assessment = growth(d)
      const scan = data.pressure.gauges.find((g) => g.sparMm === d.sparMm)
      const cap = scan ? threshold(scan, c.damped ? 'damped' : 'roots') : null
      const meetsQ = cap != null && cap >= c.targetQ
      const pass =
        (!c.requireQ || meetsQ) &&
        tip <= c.limitTip &&
        hz >= c.limitHz &&
        stress <= c.limitStress &&
        (!c.decay || assessment.decays)
      return { design: d, bending, peak, hz, tip, stress, pass, scan, cap, meetsQ, ...assessment }
    })
    .sort((a, b) => a.design.kg - b.design.kg)
}

export const show = (n: number | undefined | null, digits = 2) =>
  n == null ? '—' : n.toFixed(digits)
export const signed = (n: number, digits = 2) =>
  (n >= 0.5 * 10 ** -digits ? '+' : '') + show(n, digits)
export const pct = (n: number, digits = 2) => show(100 * n, digits) + '%'
export const sci = (n: number) => n.toExponential(1)
export const readings = (v: Recorded) => v.strainSamples.filter((n) => n === v.samples).length
export const fieldLabel = (t: T, k: Field) =>
  ({
    shape: t('上下変位', 'Vertical motion'),
    pressure: t('圧力差', 'Pressure jump'),
    axial: t('桁のひずみ', 'Spar strain'),
    stress: t('桁の相当応力', 'Spar stress'),
  })[k]
