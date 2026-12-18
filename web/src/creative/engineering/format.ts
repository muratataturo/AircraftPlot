import type { T } from '../types'
import type { Leg, Module, Analysis, Study, Config } from './types'
import { csv, download } from '../../common'
import { scenario } from '../metrics'
import type { Draft, Entry } from '../types'

export const labels: Record<Module, [string, string]> = {
  mission: ['飛行条件', 'Mission'],
  thermal: ['熱解析', 'Thermal'],
  restraint: ['熱応力', 'Thermal stress'],
  structure: ['構造解析', 'Structure'],
  plasticity: ['弾塑性', 'Plasticity'],
  battery: ['電池最適化', 'Battery sizing'],
}
export const short: Record<Module, [string, string]> = {
  mission: ['条件', 'Duty'],
  thermal: ['熱', 'Heat'],
  restraint: ['熱応力', 'Stress'],
  structure: ['構造', 'Wing'],
  plasticity: ['弾塑性', 'Yield'],
  battery: ['電池', 'Pack'],
}
const kinds: Record<Leg['kind'], [string, string]> = {
  hoverOut: ['離陸ホバー', 'Departure hover'],
  hoverIn: ['着陸ホバー', 'Arrival hover'],
  cruise: ['巡航', 'Cruise'],
  manual: ['指定区間', 'Custom'],
  cooldown: ['地上放冷', 'Cooldown'],
}
export function legLabel(k: Leg['kind'], t: T, i: number) {
  return t(...kinds[k]) + (k === 'manual' ? ' ' + (i + 1) : '')
}
export const fmt = (x: number | null | undefined, digits = 2) => {
  if (x == null || !Number.isFinite(x)) return '—'
  const v = Math.abs(x)
  if (v < 1e-11) return '0'
  if (v >= 1e8 || v < 0.0001) return x.toExponential(2)
  return x.toLocaleString('en-US', {
    maximumFractionDigits:
      digits === 0 ? 0 : v < 0.01 ? Math.max(5, digits) : v < 1 ? Math.max(3, digits) : digits,
  })
}
export const units = (x: number | null | undefined, unit: string, digits = 2) =>
  fmt(x, digits) + (unit && x != null ? ' ' + unit : '')

export const messages: Record<string, [string, string]> = {
  thermalRange: [
    '自由熱ひずみがモデルの計算範囲（±5%）を超えました。線膨張係数と温度を確認してください。',
    'Free thermal strain exceeds the ±5% model range. Check expansion and temperature.',
  ],
  domain: [
    '飛行条件が動力モデルの範囲外です。速度・高度を調整するか区間を指定してください。',
    'Outside the power model. Adjust speed or altitude, or enter a duty cycle.',
  ],
  unpowered: [
    '滑空の推進動力は設定されていません。電動化を選ぶか区間を指定してください。',
    'The unpowered design has no propulsion input. Choose a conversion or custom duty cycle.',
  ],
  empty: ['電力を消費する区間を指定してください。', 'Enter a segment with positive power demand.'],
  noWing: [
    'この形式には固定翼の梁モデルを適用できません。材料試験は弾塑性タブから実行できます。',
    'This configuration has no supported fixed wing. The material test remains available under Plasticity.',
  ],
  section: [
    '板厚が断面寸法に対して大きすぎます。桁の幅と高さの半分未満にしてください。',
    'The wall thickness must be less than half both the width and depth.',
  ],
  pod: ['左右の集中質量の合計が機体質量を超えています。', 'Point masses exceed gross mass.'],
  singular: [
    '剛性行列を解けません。寸法と材料を見直してください。',
    'Stiffness solution failed. Check geometry and material.',
  ],
  fuel: [
    '現在の推進源は電池ではありません。「仮想の電動化」で同じ飛行条件に必要な電池を試算できます。',
    'This aircraft uses a different energy source. Choose an electric conversion to estimate a hypothetical pack.',
  ],
  cell: [
    '計算用の開回路電圧を満充電の電圧以下にしてください。',
    'Model open-circuit voltage cannot exceed the full-charge voltage.',
  ],
  bus: [
    '上下の電圧制約を満たす直列数がありません。電圧範囲を見直してください。',
    'No series count fits the voltage window. Check both bus limits.',
  ],
  infeasible: [
    '探索範囲で全条件を満たす電池はありません。',
    'No pack in the search range meets every constraint.',
  ],
  mode: [
    '質量反復には機体連動の動力と質量最小化が必要です。',
    'Mass iteration requires aircraft-linked power and the mass objective.',
  ],
  fixed: ['電池除く質量の範囲を確認してください。', 'Check the non-pack mass.'],
  limit: [
    '反復回数または機体質量が上限を超えました。解は確定していません。',
    'Mass or iteration limit reached. No converged solution.',
  ],
  cycle: [
    '電池の候補が循環し、総質量が収束しませんでした。',
    'The discrete iteration cycled without a fixed mass.',
  ],
  cutoff: [
    'ひずみ上限までに釣り合う曲げモーメントを得られず、計算を停止しました。',
    'Moment equilibrium could not be reached within the strain limit. The section analysis stopped.',
  ],
}
export function reason(state: string, t: T) {
  return t(...(messages[state] ?? (['計算できません。', 'Unavailable.'] as [string, string])))
}

export function exportStudy(
  draft: Draft,
  record: Entry,
  input: Study,
  analysis: Analysis & { settings: Config },
) {
  const data = { ...scenario(draft, record), engineering: input, analysis }
  download(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    draft.id + '-engineering.json',
  )
}
export function exportRows(id: string, result: Analysis) {
  const tables = [
    ['mission', 'mission.legs'],
    ['thermal', 'thermal.trace'],
    ['cooling', 'thermal.cooling'],
    ['restraint', 'restraint.trace'],
    ['structure', 'structure.trace'],
    ['coupon', 'plasticity.coupon.trace'],
    ['section', 'plasticity.section.trace'],
    ['residual', 'plasticity.section.residual'],
    ['candidates', 'battery.candidates'],
    ['pack', 'battery.best.trace'],
    ['resize', 'resize.trace'],
  ]
  const rows: Record<string, number | string>[] = []
  for (const [table, path] of tables) {
    let value: unknown = result
    for (const k of path.split('.')) value = (value as Record<string, unknown> | undefined)?.[k]
    if (!Array.isArray(value)) continue
    for (const [index, row] of value.entries()) {
      const data: Record<string, number | string> = { table, index }
      for (const [key, n] of Object.entries(row))
        if (typeof n === 'number' || typeof n === 'string') data[key] = n
      rows.push(data)
    }
  }
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))))
  csv([keys, ...rows.map((row) => keys.map((k) => row[k] ?? ''))], id + '-engineering')
}
