import { useEffect, useState } from 'react'
import manifest from '../../generated/wake-index.json'
import { reference, type Trial, type Format } from '../rotor'
import type { Design, Draft } from '../types'
import { decode, encode } from '../catalog'
import { compatible } from './model'

export type Artifact = { file: string; bytes: number; sha256: string }
export type Vec = [number, number, number]
export type Display = Artifact & {
  h: number
  quarter: boolean
  shape: Vec
  origin: Vec
  factors: number[]
  maxError: number
  forces?: Artifact
  samples: number[][]
}
export type Kind = 'profile' | 'width' | 'center' | 'offset'
export type Sensor = {
  case: string
  s: number
  r: number | null
  kind: Kind
  observed: number
  cfd: number | null
  jet: number | null
}
type ErrorData = { n: number; mae: number; rmse: number; bias: number; max: number }
export type Setup = {
  id: string
  name: string
  massKg: number
  diameterM: number
  diagonalM: number
  inducedMS: number
  cant: 'flat' | 'in' | 'out'
}
type Run = {
  shape: Vec
  pressureCells: number
  copies: number
  steps: number
  meanDivMax: number
  impulseErrorMax: number
  endMeanRelativeL2: number
  netFluxMax: number
  t: number
  diskSpeed: number
}
type Grid = {
  per_length: number
  radius: number
  upstream: number
  depth: number
  quarter: boolean
}
type Solver = { time: number; mean: number; viscosity: number; upwind: number; safety: number }
type Experiment = {
  mesh: Grid
  settings: Solver
  run: Run
  points: Sensor[]
  models: {
    id: string
    equivalentDensity: number
    axis3MS: number
    errors: Record<Kind, Record<'cfd' | 'jet', ErrorData | null>>
  }[]
}
export type ResponseKind = 'mechanical' | 'thermal' | 'combined'
export type ResponseValue = {
  maxDispMm: number
  maxMisesMPa: number
  misesP99MPa: number
  minJ: number
  relative: number
}
export type Pack = {
  state: string
  previous: Trial | null
  selected: Trial | null
  initial: Trial | null
  trials: Trial[]
  limitC: number
  trace?: number[][]
  response?: Record<ResponseKind, ResponseValue>
}
export type Comparison = {
  mesh: Grid
  settings: Solver
  balance: {
    density: number
    speedMS: number
    weightN: number
    requiredN: number
    diskPowerW: number
    idealPowerW: number
    dragN: number
    dragFraction: number
    resistance: number
    lateralN: number[]
    slipRmsMS: number
    dissipatedW: number
  }
  power: {
    baselineW: number
    adjustedW: number
    assumedLossW: number
    referenceFM: number
    driveEfficiency: number
  }
  flow: Run
  packs: Record<Format, Pack>
}
export type Body = Comparison & {
  id: string
  design: Design
  nodes: number
  elements: number
  plan: { length: number; diameter: number; mass: number; coaxial: boolean }
  tetraSHA256: string
  display: Display
}
export type Data = {
  schema: 'aero-hover-wake/1'
  primary: string
  sensitivityCase: string
  sensitivity: Record<string, Comparison>
  reference: { source: string; cases: Setup[] }
  laboratory: Record<string, { display: Display; versions: Record<string, Experiment> }>
  frames: Record<string, Body>
}

export type Mode = 'flow' | 'profiles' | 'structure' | 'grids' | 'live'
export type Quantity = 'speed' | 'down' | 'pressure'
export type Selection = {
  mode: Mode
  jet: string
  design: string
  body: boolean
  top: boolean
  spatial: boolean
  quantity: Quantity
  kind: Kind
  cell: Format
  load: ResponseKind
  station: number
  x: number
  y: number
  long: boolean
  young: number
  alpha: number
  plastic: boolean
  yieldMpa: number
  input?: Draft
  invalid?: boolean
  resolution: number
  viscosity: number
  penalty: number
}
export type Update = (change: Partial<Selection>) => void

const requested = new URLSearchParams(location.search)
export const active = () => new URLSearchParams(location.search).get('study') === 'wake'
export function initial(): Selection {
  const q = active() ? requested : new URLSearchParams()
  const one = <A extends string>(name: string, items: A[]) => {
    const v = q.get(name) as A
    return items.includes(v) ? v : items[0]
  }
  const coord = (key: string, start: number, lo: number, hi: number) => {
    const value = Number(q.get(key))
    return q.get(key) && Number.isFinite(value) && value >= lo && value <= hi ? value : start
  }
  const mode = one('wake', ['flow', 'profiles', 'structure', 'grids', 'live'])
  let input: Draft | undefined
  let invalid = false
  if (mode === 'live' && q.has('draft')) {
    try {
      const source = decode(q.get('draft')!)
      if (source.snapshot || !compatible(source.d)) throw Error()
      input = { id: source.id, name: source.name, paint: source.paint, d: source.d }
    } catch {
      invalid = true
    }
  }
  const design = one('design', ['w79963777', ...reference.references.map((r) => r.id)])
  return {
    mode,
    input,
    invalid,
    resolution: Number(one('n', ['6', '4', '8', '12'])),
    viscosity: Number(one('nu', ['0.015', '0.0075', '0.03'])),
    penalty: Number(one('resist', ['60', '30', '120'])),
    jet: one('jet', ['matrice300', 'offboard1', 'offboard2', 'kolibri']),
    design,
    body: q.get('air') === '1',
    top: q.get('slice') === 'top',
    spatial: q.get('slice') === 'three',
    quantity: one('quantity', ['speed', 'down', 'pressure']),
    kind: one('measure', ['profile', 'center', 'width', 'offset']),
    cell: one('cell', ['compact', 'standard']),
    load: one('force', ['combined', 'mechanical', 'thermal']),
    station: coord('station', 3, 0, 4),
    x: coord('x', 0.35, -1.65, 1.65),
    y: coord('y', 0, -1.65, 1.65),
    long: q.get('far') === '1',
    young: coord('young', 70, 1, 220),
    alpha: coord('alpha', 23, 1, 60),
    plastic: q.get('plastic') === '1',
    yieldMpa: coord('yieldMpa', 1, 0.1, 500),
  }
}
export function link(c: Selection) {
  const u = new URL(location.href)
  const lang = u.searchParams.get('lang')
  u.search = ''
  const q = u.searchParams
  q.set('study', 'wake')
  if (lang) q.set('lang', lang)
  q.set('wake', c.mode)
  if (c.mode === 'structure' || c.mode === 'live' || (c.mode === 'flow' && c.body))
    q.set('design', c.design)
  else q.set('jet', c.jet)
  if (c.mode === 'live') {
    if (c.input) q.set('draft', encode(c.input))
    q.set('n', String(c.resolution))
    q.set('nu', String(c.viscosity))
    q.set('resist', String(c.penalty))
  }
  if (c.mode === 'structure' || c.mode === 'live') {
    q.set('cell', c.cell)
    q.set('force', c.load)
    if (c.young !== 70) q.set('young', String(c.young))
    if (c.alpha !== 23) q.set('alpha', String(c.alpha))
    if (c.plastic) {
      q.set('plastic', '1')
      q.set('yieldMpa', String(c.yieldMpa))
    }
  }
  if (c.mode === 'profiles') {
    q.set('measure', c.kind)
    if (c.long) q.set('far', '1')
  }
  if (c.mode === 'flow' || c.mode === 'live') {
    if (c.body) q.set('air', '1')
    if (c.spatial) q.set('slice', 'three')
    else if (c.top) q.set('slice', 'top')
    q.set('quantity', c.quantity)
    for (const k of ['x', 'y', 'station'] as const) q.set(k, String(c[k]))
  }
  return u
}
export const group = (key: string) => (key === 'offboard2' ? 'offboard1' : key)

export async function download(spec: Artifact, signal: AbortSignal) {
  const res = await fetch('./wake/' + spec.file + '?v=' + spec.sha256.slice(0, 12), { signal })
  if (!res.ok) throw Error('fetch')
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength !== spec.bytes) throw Error('length')
  const sha = await crypto.subtle.digest('SHA-256', bytes)
  const text = Array.from(new Uint8Array(sha), (b) => b.toString(16).padStart(2, '0')).join('')
  if (text !== spec.sha256) throw Error('sha')
  return bytes
}
const file = { ...manifest, file: 'wake.json' }
export function useBytes(spec?: Artifact) {
  const [result, set] = useState<{ id: string; bytes?: ArrayBuffer; error?: boolean }>()
  const [n, reload] = useState(0)
  useEffect(() => {
    if (!spec) return
    const ctl = new AbortController()
    void download(spec, ctl.signal)
      .then((bytes) => {
        if (!ctl.signal.aborted) set({ id: spec.sha256, bytes })
      })
      .catch(() => {
        if (!ctl.signal.aborted) set({ id: spec.sha256, error: true })
      })
    return () => ctl.abort()
  }, [spec, n])
  const visible = result?.id === spec?.sha256 ? result : undefined
  return {
    ...visible,
    retry() {
      set(undefined)
      reload(n + 1)
    },
  }
}
export const dataset = file
export const scale = (s: Setup, kind: Kind) =>
  kind === 'profile' || kind === 'center' ? s.inducedMS : s.diagonalM
export const unit = (kind: Kind) => (kind === 'profile' || kind === 'center' ? 'm/s' : 'm')
export const short = (value: number) => Number(value.toFixed(2))
export const papers = (d: Data, c: Selection) => {
  const s = d.reference.cases.find((a) => a.id === c.jet)!
  const { display, versions } = d.laboratory[group(s.id)]
  const details = versions[c.long ? 'long8' : 'n16'] ?? versions.n16
  const model = details.models.find((a) => a.id === s.id)!
  const extract = (kind: Kind) => details.points.filter((p) => p.case === s.id && p.kind === kind)
  return { s, display, versions, model, details, extract }
}
