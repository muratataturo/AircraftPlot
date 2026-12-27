import { surveyEntry } from './revision'
import { evaluate } from '../generated/kernel'
import {
  type Results,
  type Draft,
  type T,
  type Entry,
  type Design,
  number,
  facts,
  safeCell,
} from './types'
import { fields } from './fields'
import { csv, download } from '../common'
export const metrics = {
  ld: ['揚抗比', 'Lift / drag', '', 1, 2],
  drag: ['必要推力', 'Thrust required', 'kN', 0.001, 2],
  mach: ['マッハ数', 'Mach', '', 1, 3],
  ar: ['アスペクト比', 'Aspect ratio', '', 1, 2],
  panelAr: ['翼1枚のAR', 'Individual AR', '', 1, 2],
  loading: ['翼面荷重', 'Wing loading', 'kg/m²', 1, 1],
  wingKg: ['翼構造質量', 'Wing structure', 'kg', 1, 0],
  gateSpan: ['最小折り畳み幅', 'Folded width', 'm', 1, 2],
  q: ['動圧', 'Dynamic pressure', 'kPa', 0.001, 3],
  cl: ['揚力係数', 'Lift coefficient', '', 1, 3],
  cd: ['抗力係数', 'Drag coefficient', '', 1, 5],
  d0: ['零揚力抗力', 'Zero-lift drag', 'kN', 0.001, 3],
  di: ['誘導抗力', 'Induced drag', 'kN', 0.001, 3],
  effectiveE: ['実効効率 e', 'Effective e', '', 1, 3],
  lineE: ['揚力線の誘導効率', 'Span efficiency', '', 1, 4],
  rootAlpha: ['翼根の迎角', 'Root incidence', '°', 1, 2],
  usefulKw: ['推進仕事率', 'Thrust power', 'kW', 1, 1],
  inputKw: ['入力動力', 'Input power', 'kW', 1, 2],
  inputKwh: ['入力エネルギー', 'Energy input', 'kWh', 1, 2],
  storeKg: ['必要な電池・燃料', 'Energy storage', 'kg', 1, 1],
  bestSpeed: ['最小抗力速度', 'Min. drag speed', 'm/s', 1, 1],
  lowPowerSpeed: ['最小動力速度', 'Min. power speed', 'm/s', 1, 1],
  disk: ['有効円板面積', 'Disk area', 'm²', 1, 2],
  diskLoad: ['円板荷重', 'Disk loading', 'kg/m²', 1, 2],
  shaftKw: ['ホバー軸動力', 'Hover shaft power', 'kW', 1, 2],
  idealKw: ['理想誘導動力', 'Ideal induced power', 'kW', 1, 2],
  hoverKw: ['ホバー入力動力', 'Hover input', 'kW', 1, 2],
  hoverKwh: ['ホバー分', 'Hover energy', 'kWh', 1, 2],
  cruiseKwh: ['巡航分', 'Cruise energy', 'kWh', 1, 2],
  sink: ['沈下率', 'Sink rate', 'm/s', 1, 2],
  glideKm: ['無風滑空距離', 'Still-air glide', 'km', 1, 2],
  pvKwh: ['1日の発電', 'Daily solar yield', 'kWh', 1, 3],
  dailyKwh: ['1日の消費', 'Daily demand', 'kWh', 1, 3],
  balanceKwh: ['1日の収支', 'Daily balance', 'kWh', 1, 3],
  buoyantKg: ['静浮力相当', 'Net gas lift', 'kg', 1, 1],
  marginKg: ['仮定質量との差', 'Mass margin', 'kg', 1, 1],
  rho: ['空気密度', 'Air density', 'kg/m³', 1, 4],
  sound: ['音速', 'Speed of sound', 'm/s', 1, 2],
} as const
export type Metric = keyof typeof metrics
export const allMetrics = Object.keys(metrics) as Metric[]
export function selected(d: Design, o: Results): Metric[] {
  if (d.layout === 'blimp') return ['buoyantKg', 'marginKg', 'rho']
  if (d.layout === 'gyro') return ['disk', 'diskLoad', 'rho']
  if (o.hover && !o.wing) return ['shaftKw', 'diskLoad', 'storeKg', 'inputKwh']
  if (!o.fly) return ['ar', 'mach', 'cl', 'loading']
  if (o.hover) return ['ld', 'shaftKw', 'cruiseKwh', 'inputKwh']
  if (d.energy === 'glide') return ['ld', 'sink', 'glideKm', 'ar']
  if (d.layout === 'solar' && d.energy === 'battery')
    return ['balanceKwh', 'pvKwh', 'dailyKwh', 'ld']
  if (d.layout === 'box') return ['ld', 'drag', 'wingKg', 'loading']
  if (d.layout === 'truss') return ['ld', 'drag', 'gateSpan', 'ar']
  if (d.energy === 'battery' || d.energy === 'hydrogen')
    return ['ld', 'drag', 'inputKwh', 'storeKg']
  return ['ld', 'drag', 'ar', 'inputKwh']
}
export function metricTitle(k: Metric, t: T, d?: Design) {
  if (k === 'storeKg' && d)
    return d.energy === 'battery'
      ? t('必要電池質量', 'Battery mass')
      : t('必要燃料質量', 'Fuel mass')
  if (k === 'inputKw' && d && ['tilt', 'lift'].includes(d.layout))
    return t('巡航入力動力', 'Cruise input')
  return t(metrics[k][0], metrics[k][1])
}
export function formatted(k: Metric, v?: number | null, keep = false) {
  const [, , unit, scale, digits] = metrics[k]
  if (v == null) return { value: '—', unit: '' }
  const n = v * scale
  if (!keep && Math.abs(n) < 1 && unit.startsWith('k') && unit !== 'kg')
    return { value: number(n * 1000, 2), unit: unit.slice(1) }
  if (!keep && Math.abs(n) > 10000 && ['kW', 'kWh', 'kg'].includes(unit))
    return { value: number(n / 1000, 2), unit: unit === 'kg' ? 't' : 'M' + unit.slice(1) }
  return { value: number(n, Math.abs(n) < 0.1 ? Math.max(digits, 4) : digits), unit }
}
export function scenario(draft: Draft, r?: Entry) {
  if (draft.snapshot) r = surveyEntry(draft.id) ?? r
  const a = r && facts(r)
  return {
    schema: 'aero-design/1',
    id: draft.id,
    snapshot: draft.snapshot,
    name: draft.name,
    paint: draft.paint,
    inspiration: draft.inspiration,
    engineering: draft.engineering,
    volume: draft.volume,
    reference: r?.check,
    source: r?.link,
    propellerSource: r?.propSource,
    referenceWh: r?.energyWh,
    publishedHoverMin: r?.hoverMin,
    upperMass: r?.upperMass,
    origin: r?.origin,
    coverage: r?.grade,
    omitted: r?.omitted ?? '',
    variant: r?.variant ?? '',
    observations:
      a &&
      Object.fromEntries(
        Object.keys(fields).flatMap((k) => (k in a ? [[k, a[k as keyof typeof a]]] : [])),
      ),
    design: draft.d,
    metrics: evaluate(draft.d),
  }
}
export function saveJSON(draft: Draft, r: Entry) {
  download(
    new Blob([JSON.stringify(scenario(draft, r), null, 2)], { type: 'application/json' }),
    draft.id + '.json',
  )
}
export async function saveCases(drafts: Draft[], lookup: Map<string, Entry>) {
  const { summary } = await import('./engineering/compute')
  const data = drafts.map((x) => scenario(x, lookup.get(x.id)))
  const rows: Record<string, unknown>[] = data.map((a) => ({
    id: a.id,
    name: a.name,
    url: a.source,
    inspiration_doi: a.inspiration,
    origin: a.origin,
    coverage: a.coverage,
    omitted: a.omitted,
    variant: a.variant,
    ...Object.fromEntries(Object.entries(a.observations || {}).map(([k, v]) => ['source_' + k, v])),
    ...Object.fromEntries(Object.entries(a.reference || {}).map(([k, v]) => ['reported_' + k, v])),
    ...Object.fromEntries(Object.entries(a.design).map(([k, v]) => ['scenario_' + k, v])),
    ...Object.fromEntries(Object.entries(a.metrics).map(([k, v]) => ['estimate_' + k, v])),
    ...summary(a.design, a.engineering),
  }))
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))))
  csv(
    [
      keys,
      ...rows.map((row) =>
        keys.map((k) => (typeof row[k] === 'number' ? row[k] : safeCell(row[k]))),
      ),
    ],
    drafts[0].id + '-comparison',
  )
}
