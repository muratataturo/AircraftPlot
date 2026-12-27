import samples from '../../generated/viscous.json'
import { expand } from './flowIO'
import type { Layers } from './prismJob'
import type { Inputs } from './inputs'
import type { Draft, T } from '../types'
import { encode } from '../catalog'

export type ViscousKey = `sa-${string}`
type Coefficients = Record<'CL' | 'CD' | 'CSF' | 'CMx' | 'CMy' | 'CMz', number>
type Solid = Record<
  | 'meanLift'
  | 'meanDrag'
  | 'meanSide'
  | 'maxDispMm'
  | 'maxMisesMPa'
  | 'minJ'
  | 'relative'
  | 'transferN'
  | 'transferNm',
  number
>
type Step = Coefficients & {
  step: number
  iterations: number
  logRho: number
  logNu: number
  interfaceMm: number
  relativeL2: number
  appliedMm: number
  maxDispMm: number
  settled: boolean
}
type Pack = {
  cells: number
  series: number
  parallel: number
  kg: number
  peakC: number
  lossKwh: number
  endSoc: number
}
export type ViscousStudy = {
  tetraSHA256: string
  recipeSHA256: string
  recipeBytes: number
  battery?: {
    grossKg: number
    pack: Pack
    feasible: number
    space: number
    legs: Array<{
      kind: string
      minutes: number
      ambientC: number
      cellEndC: number
      lossKw: number
    }>
  }
  leg?: number
  thermal?: { minC: number; maxC: number; inputW: number; heatBalance: number }
  id: ViscousKey
  ja: string
  en: string
  geometry: string
  design: string
  draft?: Draft
  gridHash: string | null
  conditions: Layers | null
  coupled: boolean
  settings: Partial<Inputs>
  solidCells: number
  cells: number
  prisms: number
  layers: number
  iterations: number
  stages: number
  mach: number
  angle: number
  sideslip: number
  re: number
  q: number
  area: number
  mass: number | null
  velocity: number
  chord: number
  rho: number
  nu: number
  y: { min: number; median: number; p95: number; max: number }
  ca: Coefficients
  sides: { negativeY: Coefficients; positiveY: Coefficients }
  pressure: Coefficients
  shear: Coefficients
  normal: Coefficients
  parts: Record<Inputs['wallLoad'], Solid>
  verification: { errors: Record<string, number>; solidNodes: number; surfaceTriangles: number }
  preview: { points: number; triangles: number; bytes: number; sha256: string }
  coupling: Step[]
}
// The build checks the geometry, pressure, field digest and final residuals.
export const viscousCases = samples as unknown as Record<ViscousKey, ViscousStudy>
export const viscousStudies = Object.values(viscousCases).sort(
  (a, b) => Number(b.coupled) - Number(a.coupled) || a.id.localeCompare(b.id),
)
export function isViscous(key?: string | null): key is ViscousKey {
  return !!key && Object.hasOwn(viscousCases, key)
}
/** Expand only the bounded, build-verified size. The STL worker also checks the digest. */
export async function publishedWall(study: ViscousStudy, signal?: AbortSignal) {
  if (study.recipeBytes > 16 * 1024 ** 2) throw Error('Wall load size')
  const path = './examples/volume/prisms/' + study.id + '/loads.json.gz'
  const response = await fetch(path, { signal })
  if (!response.ok) throw Error('Wall loads unavailable')
  const data = await expand(await response.blob(), study.recipeBytes)
  signal?.throwIfAborted()
  return new Blob([data], { type: 'application/json' })
}
export function studyName(s: ViscousStudy, t: T) {
  return (
    t(s.ja, s.en) + (s.coupled ? ' · FSI' : '') + (s.sideslip ? ' · β ' + s.sideslip + '°' : '')
  )
}
export const modes = (t: T) =>
  [
    ['pressure', t('圧力', 'Pressure')],
    ['shear', t('圧力＋摩擦', 'Pressure + shear')],
    ['total', t('全成分', 'Total')],
  ] as const
export function labLink(s: ViscousStudy, lang: string, plot: string) {
  const params = new URLSearchParams({ creative: s.design, lang, show: 'volume', case: s.id, plot })
  if (s.draft) params.set('draft', encode(s.draft))
  return '../?' + params
}
