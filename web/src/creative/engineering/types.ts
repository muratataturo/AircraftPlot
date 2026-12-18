import type meta from '../../generated/study.json'
import type { Design, Draft, Entry, T } from '../types'

export type Field = keyof typeof meta.fields
export type Choice = keyof typeof meta.choices
export type Config = Record<Field, number> & Record<Choice, string>
export type Module = 'mission' | 'thermal' | 'restraint' | 'structure' | 'plasticity' | 'battery'
export type Segment = { minutes: number; powerKw: number; ambientC: number }
export type Study = { schema: 'aero-study/1'; settings: Partial<Config>; segments: Segment[] }
export type Leg = Segment & { kind: 'hoverOut' | 'hoverIn' | 'cruise' | 'manual' | 'cooldown' }
export type Data = Record<string, number>
type Issue = {
  state:
    | 'domain'
    | 'unpowered'
    | 'empty'
    | 'noWing'
    | 'section'
    | 'pod'
    | 'singular'
    | 'fuel'
    | 'cell'
    | 'bus'
    | 'fixed'
    | 'mode'
    | 'limit'
    | 'cycle'
    | 'thermalRange'
  maxWallMm?: number
}
export type Mission = {
  state: 'ok'
  energyKwh: number
  peakKw: number
  minutes: number
  legs: Leg[]
  battery: boolean
  profile: string
}
export type Thermal = {
  state: 'ok'
  peakC: number
  peakMinute: number
  peakCaseC: number
  endC: number
  marginC: number
  generatedKwh: number
  storedKwh: number
  rejectedKwh: number
  trace: Data[]
  stages: Data[]
  cooling: Data[]
}
export type Restraint = {
  state: 'ok'
  peakMpa: number
  peakIndex: number
  endMpa: number
  plasticPct: number
  accumulatedPct: number
  trace: Data[]
}
export type Beam = {
  state: 'ok'
  trace: Data[]
  panelCount: number
  halfSpanM: number
  chordM: number
  rootAreaM2: number
  rootIM4: number
  liftKn: number
  beamKg: number
  shearKn: number
  rootKnm: number
  peakMpa: number
  critical: number
  tipMm: number
  tipPct: number
  utilization: number
  criticalWidthM: number
  criticalHeightM: number
  criticalWallM: number
  strainEnergyJ: number
  slenderness: number
  excessMass: boolean
}
type SectionBase = { targetKnm: number; yieldKnm: number; stationM: number; trace: Data[] }
export type Section = SectionBase &
  (
    | { state: 'cutoff'; lastKnm: number; failedKnm: number }
    | {
        state: 'ok'
        residual: Data[]
        peakPct: number
        peakMpa: number
        yieldedPct: number
        residualCurvature: number
        residualMpa: number
        equilibriumErrorKnm: number
      }
  )
export type Coupon = {
  yieldPct: number
  peakMpa: number
  residualPct: number
  accumPct: number
  dissipatedKjm3: number
  trace: Data[]
}
export type Pack = {
  state: 'ok'
  series: number
  parallel: number
  cells: number
  kg: number
  liters: number
  nominalKwh: number
  lossKwh: number
  minBusV: number
  fullBusV: number
  peakA: number
  peakRate: number
  endSoc: number
  peakC: number
  endC: number
  trace: Data[]
}
export type Candidate = Pack & { minParallel: number; maxParallel: number }
export type Search = {
  first: number
  last: number
  space: number
  checks: number
  feasible: number
  rejected: Data
  candidates: Candidate[]
  minimum: Pack | null
} & ({ state: 'infeasible' } | { state: 'ok'; best: Pack; usableWhKg: number })
export type Resize = { trace: Data[] } & (
  | Issue
  | { state: 'infeasible' }
  | {
      state: 'ok'
      design: Design
      overrides: Partial<Config>
      grossKg: number
      deltaKg: number
      packKg: number
      energyKwh: number
      series: number
      parallel: number
      endSoc: number
      peakCellC: number
      peakCoreC: number
      peakMpa: number | null
      tipMm: number | null
    }
)
export type Analysis = {
  mission: Mission | Issue
  thermal: Thermal | Issue
  restraint: Restraint | Issue
  structure: Beam | Issue
  plasticity: { coupon: Coupon; section: Section | Issue }
  battery: Search | Issue
  resize?: Resize
}
export type ViewProps = {
  draft: Draft
  record: Entry
  t: T
  input: Study
  settings: Config
  result: Analysis
  update: (changes: Partial<Config>, segments?: Segment[]) => void
  go: (view: Module) => void
  adopt: () => void
}
