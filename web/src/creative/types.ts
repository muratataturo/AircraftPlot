import config from '../generated/creative.json'
import type { Translator } from '../common'

export type Field = keyof typeof config.limits
export type Layout = keyof typeof config.profiles
export type Energy = 'battery' | 'glide' | 'hydrogen' | 'fuel'
export type Design = Record<Field, number> & {
  layout: Layout
  energy: Energy
  solver: 'polar' | 'line'
  drive: 'fan' | 'prop' | 'none' | 'rotor'
}
export type Results = {
  rho: number
  sound: number
  wing: boolean
  rotary: boolean
  fly: boolean
  hover: boolean
  outOfLine?: boolean
  ar?: number
  mach?: number
  q?: number
  loading?: number
  cl?: number
  cd?: number
  lineE?: number
  effectiveE?: number
  rootAlpha?: number
  d0?: number
  di?: number
  drag?: number
  ld?: number
  bestSpeed?: number
  lowPowerSpeed?: number
  disk?: number
  diskLoad?: number
  shaftKw?: number
  idealKw?: number
  usefulKw?: number
  inputKw?: number
  inputKwh?: number
  sink?: number
  glideKm?: number
  storeKg?: number
  buoyantKg?: number
  marginKg?: number
  wingKg?: number | null
  panelAr?: number
  hoverKw?: number
  hoverKwh?: number
  cruiseKwh?: number
  pvKwh?: number
  dailyKwh?: number
  balanceKwh?: number
  gateSpan?: number
}
export type Origin = keyof typeof config.files | 'studies' | 'new'
export type Grade = 'studies' | 'new' | 'partial' | 'geometry' | 'loaded' | 'cruise'
export type Facts = Partial<
  Record<
    | Field
    | 'k'
    | 'mtow'
    | 'gross'
    | 'empty'
    | 'cert'
    | 'mach'
    | 'ar'
    | 'range'
    | 'ceiling'
    | 'seats'
    | 'maximum'
    | 'stall'
    | 'approach'
    | 'height'
    | 'tailSpan'
    | 'tailV'
    | 'tailArea'
    | 'tip'
    | 'root'
    | 'ratedKw'
    | 'ratedKn',
    number
  >
>
export type Entry = Facts & {
  snapshot?: 'v1.8'
  propSource?: string
  energyWh?: number
  hoverMin?: number
  upperMass?: boolean
  id: string
  origin: Origin
  grade: Grade
  layout: Layout
  name: string
  ja?: string
  variant?: string
  omitted?: string
  year?: number
  polar?: string
  plant?: string
  code?: string
  row?: number
  sheet?: string
  col?: number
  rev?: number
  check?: Partial<Record<keyof Results, number>>
  author?: string
  where?: string
  link: string
  source?: Facts
  ref?: string
  note?: string[]
  try?: string[]
  pair?: Partial<Design>
  base: Design
  search: string
}
export type Draft = {
  snapshot?: 'v1.8'
  volume?: import('./volume/inputs').Volume
  engineering?: import('./engineering/types').Study
  inspiration?: string
  id: string
  name: string
  d: Design
  paint: string
}
export type View = {
  mode: 'solid' | 'wire' | 'points'
  explode: boolean
  grid: boolean
  dims: boolean
  dark: boolean
  hidden: string[]
  cam: { yaw: number; pitch: number; zoom: number; panX: number; panY: number }
}
export type StageProps = {
  draft: Draft
  t: Translator
  view: View
  setView: (v: Partial<View>) => void
  full: boolean
  expand: () => void
}
export type Point = { draft: Draft; record: Entry }
export type Action = { label: string; icon: React.ReactNode; run: () => void }
export type T = Translator
export type Controls = { draft: Draft; record: Entry; t: T; patch: (x: Partial<Design>) => void }
export const profiles = config.profiles
export const limits = config.limits
export const defaultView: View = {
  mode: 'solid',
  explode: false,
  grid: true,
  dims: false,
  dark: false,
  hidden: [],
  cam: { yaw: -129, pitch: 26, panX: 0, panY: 0, zoom: 1 },
}
export const paints = {
  blue: '#164fde',
  teal: '#007d7c',
  orange: '#e45419',
  rose: '#bd204e',
  slate: '#273851',
}
export const defaultId = 'box'
export const shapeName = (key: Layout, t: T) => t(profiles[key].ja, profiles[key].en)
export const originName = (r: Entry) =>
  r.origin === 'world'
    ? r.propSource
      ? 'DJI'
      : 'Wikipedia'
    : r.origin === 'fast'
      ? 'FAST'
      : r.origin === 'openap'
        ? 'OpenAP'
        : r.origin === 'haw'
          ? 'HAW'
          : r.origin === 'faa'
            ? 'FAA'
            : r.origin === 'new'
              ? 'Creative'
              : r.author
export const facts = (r: Entry): Facts => r.source || r
export const isFixed = (d: Design) =>
  !['helo', 'tandem', 'multi', 'gyro', 'blimp'].includes(d.layout)
export const isRotor = (d: Design) =>
  ['helo', 'tandem', 'multi', 'gyro', 'tilt', 'lift'].includes(d.layout)
export const freeGlide = (d: Design) => isFixed(d) && !isRotor(d)
export const canLine = (d: Design) =>
  ['light', 'high', 'prop', 'sail', 'solar', 'electric', 'dep', 'brace'].includes(d.layout)
export const number = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString('en-US', { maximumFractionDigits: digits })
export const safeCell = (v: unknown) =>
  typeof v === 'string' && /^[\s]*[-+=@]/.test(v)
    ? "'" + v
    : typeof v === 'number'
      ? Math.round(v * 1e7) / 1e7
      : String(v ?? '')
export function status(d: Design, o: Results, t: T) {
  if (d.layout === 'gyro')
    return t(
      'オートジャイロは円板荷重のみを表示します。',
      'Autogyro estimates are limited to disk loading.',
    )
  if (d.layout === 'blimp')
    return t(
      '同温・同圧のヘリウムを仮定した静浮力です。',
      'Static lift assumes helium at ambient temperature and pressure.',
    )
  if (o.outOfLine)
    return t(
      '揚力線理論の対象外です。直線翼・M ≤ 0.5、AR 4〜40、|後退角| ≤ 15°、CL ≤ 1.5で比較してください。',
      'Lifting line needs a straight wing, M ≤ 0.5, AR 4–40, |sweep| ≤ 15° and CL ≤ 1.5.',
    )
  if (o.wing && !o.fly)
    return (
      t('巡航試算の範囲外です。', 'Outside the cruise model. ') +
      ((o.mach ?? 0) > 0.9 ? 'M > 0.90' : (o.cl ?? 0) > 2.5 ? 'CL > 2.5' : 'AR < 0.35 / AR > 85')
    )
  if (o.storeKg != null && o.storeKg > d.mass)
    return t(
      '必要な電池・燃料が機体質量を超えます。条件を見直してください。',
      'Required energy storage exceeds total mass. Revisit this scenario.',
    )
  if ((o.cl ?? 0) > 1.4)
    return t(
      '高い揚力係数です。失速の判定は含みません。',
      'High lift coefficient. Stall is not modeled.',
    )
  if ((o.mach ?? 0) > 0.7)
    return t(
      '高亜音速での概算です。造波抗力は含みません。',
      'High subsonic approximation. Wave drag is omitted.',
    )
  if (o.rotary)
    return t(
      '有効円板の重なり、干渉、遷移はモデルに含みません。',
      'Disk overlap, rotor interference and transition are omitted.',
    )
  return t(
    '定常水平飛行の概算です。失速や運用限界は考慮しません。',
    'Steady level flight estimate. Stall and operational limits are omitted.',
  )
}
