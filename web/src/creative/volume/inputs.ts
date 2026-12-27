import meta from '../../generated/volume.json'
import type { Draft } from '../types'

export type Field = keyof typeof meta.fields
export type Mode = 'solid' | 'flow' | 'coupled' | 'heat'
export type Inputs = Record<Field, number> & {
  mode: Mode
  law: 'neo' | 'linear' | 'j2' | 'finiteJ2'
  cycle: 'hold' | 'unload'
  source: 'all' | 'body' | 'wing' | 'motor'
  heatApply: 'stress' | 'temperature'
  thermalLoad: 'off' | 'uniform' | 'station'
  load: 'upper' | 'wing'
  support: 'clamp' | 'inertia'
  payloadLayout: 'single' | 'pair'
  blades: 'omit' | 'fixed'
  pressureGrid: 'hex8' | 'tet4'
  wallLoad: 'total' | 'pressure' | 'shear'
}
export const hasPlastic = (s: Inputs) => s.law === 'j2' || s.law === 'finiteJ2'
export const largeStrain = (s: Inputs) => s.law === 'neo' || s.law === 'finiteJ2'
export const hasSolid = (s: Inputs) =>
  s.mode === 'solid' || s.mode === 'coupled' || (s.mode === 'heat' && s.heatApply === 'stress')
export const hasFlow = (s: Inputs) => s.mode === 'flow' || s.mode === 'coupled'
export type Volume = { schema: 'aero-volume/1'; settings: Partial<Inputs> }
export const volume = (settings: Partial<Inputs>): Volume => ({
  schema: 'aero-volume/1',
  settings,
})
export const cases = meta.examples as Record<string, Partial<Inputs>>
export const defaults = (draft: Draft): Inputs => {
  const from = draft.engineering?.settings
  return {
    ...meta.defaults,
    ...(from?.youngGpa != null ? { youngGpa: from.youngGpa } : {}),
    ...(from?.gLoad != null ? { gLoad: from.gLoad } : {}),
    ...(from?.yieldMpa != null ? { yieldMpa: from.yieldMpa } : {}),
    ...(from?.hardeningGpa != null ? { hardeningGpa: from.hardeningGpa } : {}),
    ...(from?.alphaMicro != null ? { alphaMicro: from.alphaMicro } : {}),
    ...draft.volume?.settings,
  } as Inputs
}
export function checkedVolume(x: unknown): Volume {
  const a = x as Partial<Volume>
  if (
    !a ||
    a.schema !== meta.schema ||
    Object.keys(a).length !== 2 ||
    !a.settings ||
    Array.isArray(a.settings) ||
    typeof a.settings !== 'object'
  )
    throw Error('volume')
  for (const [k, v] of Object.entries(a.settings)) {
    if (Object.hasOwn(meta.fields, k)) {
      const [, lo, hi] = meta.fields[k as Field]
      if (
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        v < lo ||
        v > hi ||
        (meta.integer.includes(k) && !Number.isInteger(v))
      )
        throw Error(k)
    } else if (
      typeof v !== 'string' ||
      !Object.hasOwn(meta.choices, k) ||
      !meta.choices[k as keyof typeof meta.choices].includes(v)
    )
      throw Error(k)
  }
  return a as Volume
}
export function fromLink(id: string, q: URLSearchParams): Volume | undefined {
  const preset =
    id === 'evlift' && q.get('case') === 'heat'
      ? cases.heat
      : id === 'box' && q.get('case') === 'finite'
        ? cases.finite
        : id === 'box' && q.get('case') === 'plastic'
          ? cases.plastic
          : q.get('case') === id && Object.hasOwn(cases, id)
            ? cases[id]
            : undefined
  const mode = q.get('mode')
  if (!preset && !mode) return
  const settings = { ...preset }
  const load = Number(q.get('cycleLoad'))
  if (
    id === 'box' &&
    preset &&
    ['plastic', 'finite'].includes(q.get('case') ?? '') &&
    [2, 3, 4, 6].includes(load)
  ) {
    settings.gLoad = load
    settings.steps = 8
  }
  if (mode && meta.choices.mode.includes(mode)) settings.mode = mode as Mode
  return volume(settings)
}
export const webLimit = (s: Inputs) =>
  (Object.keys(meta.fields) as Field[]).find((k) => s[k] > meta.fields[k][3])
export const stepsFor = (s: Inputs) =>
  meta.interval * Math.ceil((s.lengths * s.resolution) / (meta.speed * meta.interval))
export const signature = (s: Inputs) =>
  JSON.stringify(Object.keys(meta.defaults).map((k) => s[k as keyof Inputs]))
export const flowKeys = meta.flowColumns
export const heatKeys = meta.heatColumns
export const solidKeys = meta.solidColumns
export type Stats = Record<string, number>
export type Trace = { flow: Stats[]; heat: Stats[]; solid: Stats[] }
export type Mesh = {
  Mask: Uint8Array
  Occupied: Int32Array
  SurfaceCp?: Float64Array
  CFDMotion?: Float64Array
  Tractions?: Float64Array
  NormalViscous?: Float64Array
  Owners?: Uint32Array
  Triangles?: Float64Array
  Tets?: Int32Array
  Boundary?: Int32Array
  Volumes?: Float64Array
  Flow?: Float32Array
  FaceCp?: Float64Array
  PressureLoad?: Float64Array
  Temperature?: Float64Array
  NodeTemp?: Float64Array
  FaceHeat?: Float64Array
  HeatFlux?: Float64Array
  HeatSource?: Float64Array
  Cooling?: Float64Array
  Hex?: Int32Array
  Points?: Float64Array
  Disp?: Float64Array
  Inertia?: Float64Array
  NodalMass?: Float64Array
  Payload?: Float64Array
  Stress?: Float64Array
  Held?: Uint8Array
  Mises?: Float64Array
  SkinMises?: Float64Array
  SkinStress?: Float64Array
  SkinArea?: Float64Array
  SkinStretch?: Float64Array
  Plastic?: Float64Array
  J?: Float64Array
  Load?: Float64Array
  Reaction?: Float64Array
}
export type Summary = {
  settings: Inputs
  stats: Stats
  heatState: 'off' | 'converged' | 'prescribed'
  solidState: 'off' | 'converged'
  flowState: 'off' | 'snapshot' | 'settled' | 'external'
}
export type NodalLoad = {
  tetraSHA256: string
  field: Float64Array
}
export type TemperatureFrame = {
  tetraSHA256: string
  referenceC: number
  seconds: number
  field: Float64Array
}
export type SolidStep = {
  stats: Stats
  fields: Pick<Mesh, 'Disp' | 'Mises' | 'Plastic' | 'SkinMises'>
}
export type Result = Summary & {
  history: Trace
  fields: Mesh
  sections: Stats[]
  path?: SolidStep[]
}
export type EventData =
  | { kind: 'preview'; stats: Stats; fields: Mesh }
  | { kind: 'progress'; stage: 'heat' | 'flow' | 'solid'; stats: Stats }
  | { kind: 'done'; result: Result }
  | { kind: 'error'; code: number; message: string; stats?: Stats }
