import type { Artifact } from '../artifacts'
import type { Design } from '../types'
import type { Config, Pack, Leg } from '../engineering/types'
import type { MeshReport } from '../volume/paired'
import type { Search, Progress } from '../volume/weight'
import type { SearchState } from '../../generated/incidence.js'

export type Controls = {
  grid: number
  front: number
  rear: number
  lateral: number
  height: number
  radius: number
  lower: number
  upper: number
  lift_tolerance: number
  moment_tolerance: number
  trials: number
  stations: number
  young_gpa: number
  skin_mm: number
  alpha_micro: number
  dt: number
  startup: number
  film: number
  conductivity: number
  contact_scale: number
}
export type Position = {
  index: number
  stationPct: number
  contactXM: number
  contactYM: number
  contactZM: number
  trials: number
  selected: number
  angle: number
  cl: number
  cd: number
  liftN: number
  deltaN: number
  liftRatio: number
  pressureDragN: number
  sideN: number
  pressureWorkKw: number
  cgX: number
  cgZ: number
  cgShiftM: number | null
  pitchCgNm: number
  momentRatio: number
  alphaY: number
  maxDispMm: number
  maxMisesMPa: number
  skinMisesMPa: number
  minJ: number
  minFluidJ: number
  peakCellC: number
  peakSolidC: number
  cellC: number
  minC: number
  maxC: number
  meanC: number
  marginC: number
  energyErrorJ: number
  thermalSeconds: number
  fieldSHA256: string
}
export type Battery = {
  state: 'ok'
  grossKg: number
  objective: 'mass'
  feasible: number
  space: number
  thermal: Pick<
    Config,
    'initialC' | 'cellGrams' | 'cellCp' | 'cellUA' | 'specificHeat' | 'maxCellC'
  >
  pack: Omit<Pack, 'trace'>
  legs: (Leg & { index: number; lossKw: number; cellEndC: number })[]
}
export type Target = {
  id: string
  design: Design
  settings: Partial<Config>
  mesh: MeshReport
  controls: Controls
  flow: { mach: number; static_pa: number; sideslip: number; method: 'mirror' }
  weightN: number
  lengthM: number
  dynamicPa: number
  areaM2: number
  targetCL: number
  battery: Battery
  cruiseIndex: number
}
export type Geometry = { nodes: number; elements: number; faces: number }
export type Shape = Geometry & { xyz: Float64Array; tets: Int32Array; boundary: Int32Array }
export type Values = {
  displacement: Float64Array
  temperature: Float64Array
  pressure: Float64Array
  mass: Float64Array
  stress: Float64Array
  membrane: Float64Array
}
export type Station = {
  lift: Search
  /** Seconds, cell, contact, mean, minimum, maximum, ambient (°C), loss in W. */
  heat: number[][]
  field?: Artifact
  checks?: {
    index: number
    angle: number
    stressRelL2: number
    pressureError: number
    forceRelL2: number
  }[]
  validation?: {
    cellErrorK: number
    solidErrorK: number
    momentGap: number
    momentBound: number
    steps: number
  }
}
export type Case = {
  key: string
  scenario: string
  schema: 'aero-battery-position/1'
  target: Target
  positions: Position[]
  selected: number | null
  state:
    | SearchState
    | 'temperature'
    | 'failed'
    | 'stopped'
    | 'lift-unbracketed'
    | 'lift-limit'
    | 'lift-resolution'
  next: number | null
  records: Station[]
  geometry?: Geometry & Artifact
  archive?: Artifact
  failedStation?: number
  failedLift?: Search
}
export type Study = {
  schema: 'aero-placement-study/1'
  cases: Case[]
  hashes: Record<string, string>
}
export type Local = { item: Case; shape?: Shape; values: Values[] }
export type Active = {
  index: number
  station: number
  phase: 'mesh' | 'heat' | 'lift'
  heat?: number
  flow?: Progress
  lift?: Search
}
export type Inputs = { id: string; d: Design; settings: Partial<Config>; cfg: Controls }
export const quantities = [
  'temperature',
  'stress',
  'movement',
  'membrane',
  'pressure',
  'mass',
] as const
export type Quantity = (typeof quantities)[number]
export const gains = [0, 1, 5, 20, 100, 500]
export const unit = (k: Quantity) =>
  ({
    temperature: '°C',
    stress: 'MPa',
    movement: 'mm',
    membrane: 'MPa',
    pressure: 'Cp',
    mass: 'kg',
  })[k]
export function previewPoint(r: Case) {
  if (r.selected !== null) return r.selected
  return r.positions.reduce(
    (j, p, i, a) => (Math.abs(p.pitchCgNm) < Math.abs(a[j].pitchCgNm) ? i : j),
    0,
  )
}
export function accepted(r: Case, i: number) {
  const p = r.positions[i]
  return (
    r.state === 'matched' &&
    r.selected === i &&
    p.marginC >= 0 &&
    Math.abs(p.liftRatio) <= r.target.controls.lift_tolerance &&
    Math.abs(p.momentRatio) <= r.target.controls.moment_tolerance
  )
}
