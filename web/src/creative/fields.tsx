import { useId, useState } from 'react'
import {
  limits,
  number,
  facts,
  type Field,
  type Facts,
  type Design,
  type T,
  type Controls,
} from './types'

export const fields: Record<keyof Facts, [string, string, string, number]> = {
  length: ['全長', 'Length', 'm', 2],
  span: ['翼幅', 'Span', 'm', 2],
  width: ['胴体幅', 'Body width', 'm', 2],
  area: ['主翼面積', 'Wing area', 'm²', 2],
  sweep: ['後退角', 'Sweep', '°', 1],
  dihedral: ['上反角', 'Dihedral', '°', 1],
  twist: ['翼端ねじり', 'Tip twist', '°', 1],
  taper: ['先細り比', 'Taper ratio', '', 3],
  engines: ['推進器の数', 'Propulsors', '', 0],
  rotors: ['ローター数', 'Rotors', '', 0],
  diameter: ['ローター直径', 'Rotor diameter', 'm', 3],
  attach: ['取付位置の比', 'Joint fraction', '', 3],
  gap: ['胴体間隔 / 翼幅', 'Spacing / span', '', 3],
  volume: ['ガス容積', 'Gas volume', 'm³', 2],
  mass: ['機体質量', 'Total mass', 'kg', 2],
  alt: ['高度', 'Altitude', 'm', 1],
  speed: ['真対気速度', 'True airspeed', 'm/s', 2],
  cd0: ['零揚力抗力係数', 'Zero-lift CD', '', 5],
  e: ['効率係数 e', 'Efficiency e', '', 3],
  km: ['水平飛行距離', 'Level distance', 'km', 1],
  minutes: ['ホバー時間', 'Hover time', 'min', 1],
  fm: ['ホバー効率 FM', 'Figure of merit', '', 3],
  eta: ['総合変換効率', 'Energy efficiency', '', 3],
  pack: ['電池比エネルギー', 'Specific energy', 'Wh/kg', 1],
  coverage: ['パネル被覆率', 'Cell coverage', '', 2],
  sun: ['換算日照時間', 'Peak sun hours', 'h', 2],
  solarEff: ['光電変換効率', 'Cell efficiency', '', 3],
  load: ['補機電力', 'Auxiliary load', 'W', 1],
  k: ['誘導抗力係数 k', 'Polar factor k', '', 4],
  mach: ['巡航マッハ数', 'Cruise Mach', '', 3],
  range: ['航続距離', 'Range', 'km', 1],
  height: ['高さ', 'Height', 'm', 2],
  ar: ['アスペクト比', 'Aspect ratio', '', 2],
  empty: ['空虚質量', 'Empty mass', 'kg', 1],
  gross: ['総質量', 'Gross mass', 'kg', 1],
  mtow: ['最大離陸質量', 'Max takeoff mass', 'kg', 1],
  ceiling: ['上限高度', 'Ceiling', 'm', 0],
  maximum: ['最大速度', 'Max speed', 'm/s', 2],
  stall: ['失速速度', 'Stall speed', 'm/s', 2],
  approach: ['進入速度', 'Approach speed', 'm/s', 2],
  seats: ['座席数', 'Seats', '', 0],
  cert: ['認証年', 'Certification', '', 0],
  tailSpan: ['水平尾翼幅', 'Tail span', 'm', 2],
  tailArea: ['水平尾翼面積', 'Tail area', 'm²', 2],
  tailV: ['垂直尾翼面積', 'Fin area', 'm²', 2],
  tip: ['翼端弦長', 'Tip chord', 'm', 2],
  root: ['翼根弦長', 'Root chord', 'm', 2],
  ratedKn: ['推力・1基', 'Thrust per unit', 'kN', 2],
  ratedKw: ['出力・1基', 'Power per unit', 'kW', 1],
}
export function fieldName(k: keyof Facts, t: T, layout?: Design['layout']) {
  if (k === 'rotors' && layout === 'multi') return t('投影円板数', 'Projected disks')
  if (k === 'diameter' && layout === 'blimp') return t('船体の直径', 'Hull diameter')
  if (k === 'attach' && layout === 'electric') return t('折り畳み位置', 'Hinge fraction')
  if (k === 'area' && ['box', 'bi'].includes(layout || ''))
    return t('上下翼の合計面積', 'Both wings area')
  if (k === 'speed' && !layout) return t('巡航・参照速度', 'Cruise / reference')
  return t(fields[k][0], fields[k][1])
}
export function bounds(k: Field, d: Design) {
  const [a, b] = limits[k],
    v = d[k]
  if (
    k === 'speed' ||
    k === 'length' ||
    k === 'area' ||
    k === 'span' ||
    k === 'mass' ||
    k === 'diameter' ||
    k === 'width' ||
    k === 'km' ||
    k === 'volume'
  ) {
    const u = k === 'mass' ? 0.5 : k === 'speed' ? 0.42 : 0.48,
      l = k === 'km' ? 4 : 1.65
    return [Math.max(a, v * u), Math.min(b, v * l)]
  }
  if (k === 'cd0') return [0.003, Math.min(0.15, Math.max(0.06, v * 1.6))]
  if (k === 'alt')
    return [a, Math.max(3000, Math.min(20000, Math.ceil((v * 1.35 + 1500) / 500) * 500))]
  if (k === 'engines') return [0, Math.max(8, v)]
  if (k === 'minutes') return [0.1, Math.max(30, v * 1.15)]
  return [a, b]
}
export function Slider({ k, draft, record, t, patch }: Controls & { k: Field }) {
  const [draftText, set] = useState<string | null>(null)
  const id = useId(),
    [lo, hi] = limits[k],
    v = draft.d[k]
  const [x0, x1] = bounds(k, record.base)
  const x = Math.min(v, x0),
    y = Math.max(v, x1)
  const name = fieldName(k, t, draft.d.layout),
    [, , unit, baseDigits] = fields[k]
  const digits =
    baseDigits === 0
      ? 0
      : k === 'mass' && v >= 100
        ? 1
        : (k === 'mass' && v < 10) ||
            (['length', 'width', 'diameter', 'area', 'span'].includes(k) && v < 1)
          ? Math.max(baseDigits, 4)
          : baseDigits
  const precision = Math.max(digits, baseDigits === 0 ? 0 : 4)
  const step = Math.max(
    10 ** -digits,
    10 ** Math.floor(Math.log10(Math.max(0.000001, (y - x) / 180))),
  )
  function valid(s: string) {
    const z = Number(s)
    return (
      s.trim() !== '' &&
      Number.isFinite(z) &&
      z >= lo &&
      z <= hi &&
      (baseDigits !== 0 || Number.isInteger(z))
    )
  }
  const problem = draftText !== null && !valid(draftText)
  const from =
    k === 'mass' && record.propSource && !record.upperMass ? record.gross : facts(record)[k]
  const source = typeof from === 'number' && Math.abs(from - v) < 1e-6
  const edited = record.base[k] !== v
  const label = edited
    ? t('編集済み', 'Edited')
    : source
      ? t('資料値', 'Source')
      : t('仮定・換算', 'Derived / assumed')
  return (
    <div
      className="field cr-field"
      data-field={k}
      data-kind={edited ? 'edit' : source ? 'fact' : 'estimate'}
    >
      <div className="field-line">
        <label htmlFor={id} title={label}>
          <i />
          {name}
        </label>
        <div className="number-block">
          <input
            id={id}
            value={draftText ?? String(+v.toFixed(digits))}
            type="number"
            aria-invalid={problem}
            aria-describedby={problem ? id + '-hint' : undefined}
            inputMode="decimal"
            min={lo}
            max={hi}
            step={10 ** -precision}
            onChange={(ev) => {
              const s = ev.target.value
              set(s)
              if (valid(s)) patch({ [k]: +Number(s).toFixed(precision) })
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' || ev.key === 'Escape') ev.currentTarget.blur()
            }}
            onBlur={() => set(null)}
          />
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <input
        aria-label={name + t('の調整', ' slider')}
        type="range"
        min={x}
        max={y}
        step={step}
        value={v}
        style={{ '--pct': ((v - x) * 100) / (y - x) + '%' } as React.CSSProperties}
        aria-valuetext={number(v, digits) + ' ' + unit}
        onChange={(e) => {
          set(null)
          patch({ [k]: Math.max(lo, Math.min(hi, +Number(e.target.value).toFixed(precision))) })
        }}
      />
      {problem && (
        <small role="alert" id={id + '-hint'}>
          {lo} – {hi} {unit}
          {baseDigits === 0 ? t('（整数）', ' (integer)') : ''}
        </small>
      )}
    </div>
  )
}
