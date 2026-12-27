import { useState, type ReactNode } from 'react'
import { Plus, RefreshCw, RotateCcw, X } from 'lucide-react'
import type { Design, Draft, T } from '../types'
import { limits, originName, isFixed, isRotor } from '../types'
import { gradeName } from '../Library'
import { fieldName, fields as aircraftFields } from '../fields'
import meta from '../../generated/study.json'
import { choices, fields, validSetting, validSegment } from './study'
import { fmt } from './format'
import type { Choice, Config, Field, Module, Segment, ViewProps } from './types'

function Numeric({
  t,
  id,
  label,
  unit,
  value,
  lo,
  hi,
  step = 0.1,
  onChange,
  integer = false,
}: {
  t: T
  id: string
  label: string
  unit: string
  value: number
  lo: number
  hi: number
  step?: number
  onChange: (x: number) => void
  integer?: boolean
}) {
  const [buffer, edit] = useState<string | null>(null)
  const valid = (s: string) =>
    s.trim() !== '' &&
    Number.isFinite(Number(s)) &&
    Number(s) >= lo &&
    Number(s) <= hi &&
    (!integer || Number.isInteger(Number(s)))
  const bad = buffer !== null && !valid(buffer)
  return (
    <div className="en-field" data-setting={id}>
      <label htmlFor={'en-' + id}>{label}</label>
      <div className="en-number">
        <input
          id={'en-' + id}
          type="number"
          min={lo}
          max={hi}
          step="any"
          value={buffer ?? value}
          aria-invalid={bad}
          onChange={(e) => {
            const text = e.target.value
            edit(text)
            if (valid(text)) onChange(Number(text))
          }}
          onBlur={() => edit(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const n = Math.max(
                lo,
                Math.min(hi, Number((value + (e.key === 'ArrowUp' ? step : -step)).toFixed(8))),
              )
              edit(null)
              onChange(n)
            }
          }}
        />
        {unit && <span>{unit}</span>}
      </div>
      {bad && (
        <small role="alert">
          {t('前の値を使用中。範囲 ', 'Using the last valid input. Range ')}
          {fmt(lo, 4)} – {fmt(hi, 4)}
          {integer ? t('（整数）', ' (integer)') : ''}
        </small>
      )}
    </div>
  )
}
function Group({
  title,
  children,
  open = false,
}: {
  title: string
  children: ReactNode
  open?: boolean
}) {
  return (
    <details className="en-group" open={open}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  )
}
function Custom({ t, input, update }: ViewProps) {
  const legs = input.segments
  const edit = (items: Segment[]) => update({}, items)
  return (
    <div className="en-manual">
      {legs.map((leg, i) => (
        <div className="en-leg" key={i}>
          <div className="en-row">
            <strong>
              {t('区間', 'Stage')} {i + 1}
            </strong>
            <button
              type="button"
              onClick={() => edit(legs.filter((_, j) => j !== i))}
              aria-label={t('区間を削除', 'Remove stage') + ' ' + (i + 1)}
            >
              <X />
            </button>
          </div>
          {(
            [
              ['minutes', t('時間', 'Duration'), 'min'],
              ['powerKw', t('入力電力', 'Electrical load'), 'kW'],
              ['ambientC', t('周囲温度', 'Ambient'), '°C'],
            ] as const
          ).map(([key, label, unit]) => (
            <Numeric
              key={key}
              id={'leg-' + i + '-' + key}
              label={label}
              t={t}
              unit={unit}
              value={leg[key]}
              lo={meta.limits[key][0]}
              hi={meta.limits[key][1]}
              onChange={(n) => edit(legs.map((a, j) => (j === i ? { ...a, [key]: n } : a)))}
            />
          ))}
        </div>
      ))}
      <button
        type="button"
        className="en-add"
        disabled={legs.length >= 32}
        onClick={() => edit([...legs, { minutes: 10, powerKw: 1, ambientC: 25 }])}
      >
        <Plus />
        {t('区間を追加', 'Add stage')} ({legs.length}/32)
      </button>
    </div>
  )
}
export function Controls(
  props: ViewProps & {
    active: Module
    changeAircraft: (d: Draft, field: string) => void
    reset: () => void
  },
) {
  const { t, draft, settings: s, input, active, update, changeAircraft, reset, result } = props
  const d = draft.d
  const number = (k: Field) => {
    const [, ja, en, unit, lo, hi, step] = fields[k]
    return (
      <Numeric
        key={k}
        id={k}
        label={t(ja, en)}
        unit={unit}
        value={s[k]}
        t={t}
        lo={lo}
        hi={hi}
        step={step}
        integer={meta.integers.includes(k)}
        onChange={(v) => {
          if (validSetting(k, v)) update({ [k]: v })
        }}
      />
    )
  }
  const select = (k: Choice) => {
    const [, ja, en, options] = choices[k]
    const change = (v: string) => {
      if (k === 'profile' && v === 'manual' && !input.segments.length) {
        const legs =
          result.mission.state === 'ok' && result.mission.battery
            ? result.mission.legs
                .filter((x) => x.kind !== 'cooldown')
                .map(({ minutes, powerKw, ambientC }) => ({
                  minutes: +minutes.toFixed(4),
                  powerKw: +powerKw.toFixed(5),
                  ambientC: +ambientC.toFixed(2),
                }))
            : []
        update(
          { profile: v },
          legs.length && legs.every(validSegment)
            ? legs
            : [{ minutes: 20, powerKw: 10, ambientC: 25 }],
        )
      } else if (k === 'profile' && v === 'drag') {
        update({ profile: 'drag', coupling: 'off' })
      } else update({ [k]: v })
    }
    return (
      <label className="en-select" data-setting={k} key={k}>
        {t(ja, en)}
        <select value={s[k]} onChange={(e) => change(e.target.value)}>
          {Object.entries(options).map(([key, label]) => (
            <option key={key} value={key}>
              {t(...label)}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const rows = (...ks: (keyof Config)[]) =>
    ks.map((k) => (Object.hasOwn(fields, k) ? number(k as Field) : select(k as Choice)))
  const aircraft = (
    ...keys: ('mass' | 'alt' | 'km' | 'speed' | 'minutes' | 'span' | 'area' | 'taper')[]
  ) =>
    keys.map((k) => (
      <Numeric
        key={k}
        id={'design-' + k}
        t={t}
        label={fieldName(k, t, d.layout)}
        unit={aircraftFields[k][2]}
        lo={limits[k][0]}
        hi={limits[k][1]}
        value={d[k]}
        step={k === 'taper' ? 0.01 : k === 'mass' || k === 'alt' ? 1 : 0.1}
        onChange={(x) => changeAircraft({ ...draft, d: { ...d, [k]: x } as Design }, k)}
      />
    ))
  const mission = active === 'mission'
  const thermal = active === 'thermal'
  const restraint = active === 'restraint'
  const structure = active === 'structure'
  const plastic = active === 'plasticity'
  const pack = active === 'battery'
  const manual = s.profile === 'manual'
  const wing = isFixed(d)
  const rotor = isRotor(d)
  const { record } = props
  return (
    <>
      <div className="en-row en-input-head">
        <h3>{t('解析条件', 'Inputs')}</h3>
        <button
          type="button"
          onClick={reset}
          className="en-reset"
          title={t('全モジュールの解析条件を初期値に戻す', 'Reset inputs across all modules')}
        >
          <RotateCcw />
          {t('全条件を戻す', 'Reset inputs')}
        </button>
      </div>
      <p className="en-note">
        {t(
          '機体に補完値を含みます。材料・熱・セルの初期値は仮定です。変更すると再計算します。',
          'Designs include assumptions. Material, thermal and cell inputs are illustrative. Changes recalculate immediately.',
        )}
      </p>
      {record.link && (
        <p className="en-origin">
          <a href={record.link} target="_blank" rel="noreferrer">
            {t('機体の出典', 'Design source')} · {originName(record) || record.id}
          </a>{' '}
          · {gradeName(record.grade, t)}
        </p>
      )}
      {(mission || pack) && select('profile')}
      {(mission || pack) &&
        (s.profile === 'electric' || s.profile === 'drag') &&
        number('electricEta')}
      {(mission || pack) && s.profile === 'drag' && (
        <>
          {number('cruiseCd')}
          <p className="en-note" data-cd-notice>
            {t(
              '同じ形状、動圧、揚力での全CDを入力します。形状や飛行条件を変えても入力CDは一定です。変更後は再計算してください。総質量は固定します。',
              'Enter total CD for the same shape, dynamic pressure and lift. This value stays fixed when you edit the design. Recompute CD after changes. Gross mass stays fixed.',
            )}
          </p>
        </>
      )}
      {mission && manual && <Custom {...props} />}
      {mission && !manual && (
        <Group open title={t('機体と区間', 'Aircraft and mission')}>
          {aircraft('mass', 'alt')}
          {rotor && aircraft('minutes')}
          {wing && aircraft('speed', 'km')}
          {number('accessoryKw')}
        </Group>
      )}
      {thermal && (
        <>
          {rows('lossPct', 'limitC', 'coolingW', 'contactW')}
          <Group open title={t('熱容量', 'Thermal mass')}>
            {rows('thermalKg', 'corePct', 'specificHeat')}
          </Group>
          <button type="button" onClick={() => props.go('mission')} className="en-add">
            <RefreshCw />
            {t('入力動力・区間を編集', 'Change power or duty')}
          </button>
        </>
      )}
      {(thermal || mission) && (
        <Group open title={t('環境と初期条件', 'Environment')}>
          {rows('initialC', 'ambientShift', 'cooldownMin')}
          {manual && (
            <p className="en-note">
              {t(
                '温度差は地上放冷のみに適用します。',
                'The offset applies only to ground cooldown.',
              )}
            </p>
          )}
        </Group>
      )}
      {restraint && (
        <>
          {rows('thermalNode', 'alphaMicro', 'restraintPct')}
          <Group open title={t('共通の材料モデル', 'Shared material law')}>
            {rows('youngGpa', 'yieldMpa', 'hardeningGpa')}
            <p className="en-note">
              {t(
                '材料の変更は翼の梁と試験片にも反映されます。',
                'Material changes also update the wing and coupon.',
              )}
            </p>
          </Group>
          <button type="button" onClick={() => props.go('thermal')} className="en-add">
            <RefreshCw />
            {t('熱解析で温度の条件を編集', 'Edit the thermal model')}
          </button>
        </>
      )}
      {structure && (
        <>
          {rows('gLoad', 'distribution', 'wallMm', 'boxWidth', 'boxHeight')}
          <Group open title={t('材料', 'Material')}>
            {rows('youngGpa', 'yieldMpa', 'density')}
          </Group>
          <Group title={t('慣性荷重と要素数', 'Inertia and mesh')}>
            {rows('selfWeight', 'podKg', 'podPct', 'elements')}
          </Group>
          <Group title={t('機体寸法と質量', 'Planform and mass')}>
            {aircraft('span', 'area', 'taper', 'mass')}
          </Group>
        </>
      )}
      {plastic && (
        <>
          {rows('momentScale', 'reversal', 'strainPct')}
          <Group open title={t('材料と解析範囲', 'Material and cutoff')}>
            {rows('youngGpa', 'yieldMpa', 'hardeningGpa', 'strainCap')}
          </Group>
          <Group title={t('梁の条件', 'Beam settings')}>
            {rows('gLoad', 'wallMm', 'distribution')}
          </Group>
        </>
      )}
      {pack && (
        <>
          {select('objective')}
          <Group open title={t('搭載条件', 'Integration')}>
            {rows('budgetKg', 'budgetL', 'reservePct', 'lowBusV', 'highBusV')}
          </Group>
          <Group open title={t('温度と冷却', 'Temperature and cooling')}>
            {rows('maxCellC', 'cellUA', 'initialC', 'cellCp')}
            {!manual && number('ambientShift')}
          </Group>
          <Group title={t('セル仕様と探索範囲', 'Cell and search limits')}>
            {rows(
              'cellAh',
              'cellV',
              'fullV',
              'cellMohm',
              'cellAmps',
              'cellGrams',
              'cellMl',
              'overheadPct',
              'maxParallel',
            )}
          </Group>
          <Group open title={t('機体と電池の連成', 'Coupled sizing')}>
            {s.profile !== 'drag' && select('coupling')}
            {s.coupling === 'on' && number('fixedKg')}
            <p className="en-note">
              {s.profile === 'drag'
                ? t(
                    '巡航CD指定時の質量反復は無効です。電池以外に残せる質量を確認してください。',
                    'Fixed CD disables mass iteration. Check the mass left for the airframe and payload.',
                  )
                : t(
                    '反復時の電池除く質量は、初期値で機体総質量の70%と仮定。乗員・搭載物を含めて入力してください。',
                    'Non-pack mass defaults to 70% of gross mass. Include payload and crew in this assumption.',
                  )}
            </p>
          </Group>
        </>
      )}
      <p className="en-note en-controls-end">
        {t(
          '機体の編集は設計にも反映されます。「全条件を戻す」は解析用の仮定だけを初期化します。',
          'Aircraft edits affect your design. Reset restores only the analysis assumptions.',
        )}
      </p>
    </>
  )
}
