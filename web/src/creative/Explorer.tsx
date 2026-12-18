import { useMemo, useState } from 'react'
import { ArrowRight, Download, Dices, WandSparkles, ChevronLeft, ChevronRight } from 'lucide-react'
import { csv, Dialog, IconButton, query } from '../common'
import { evaluate, variations } from '../generated/kernel'
import { formatted, metricTitle, metrics, type Metric } from './metrics'
import { Mini } from './Drawing'
import { valid } from './catalog'
import {
  type T,
  type Design,
  type Draft,
  type Results,
  type Entry,
  type Field,
  isFixed,
  isRotor,
  safeCell,
  number,
  paints,
  status,
} from './types'
import { fieldName, fields } from './fields'

type Mode = 'table6' | 'grid' | 'ideas'
type Trial = {
  n: number
  d: Design
  o: Results
  paint: string
  x: number
  y: number
  front: boolean
}
type Size = 'span' | 'volume' | 'diameter'
type X = 'wingKg' | 'span' | 'diameter' | 'volume'
type Aim =
  | 'ld'
  | 'drag'
  | 'inputKwh'
  | 'diskLoad'
  | 'shaftKw'
  | 'sink'
  | 'balanceKwh'
  | 'marginKg'
  | 'wingKg'
  | 'ar'
function objectives(d: Design, mode: Mode): Aim[] {
  if (d.layout === 'blimp') return ['marginKg']
  if (d.layout === 'gyro') return ['diskLoad']
  if (!isFixed(d)) return ['shaftKw', 'inputKwh', 'diskLoad']
  const list: Aim[] = ['ld', 'drag']
  if (d.energy === 'glide') list.push('sink')
  else list.push('inputKwh')
  if (d.layout === 'solar' && d.energy === 'battery') list.unshift('balanceKwh')
  if (mode === 'table6') list.push('wingKg')
  list.push('ar')
  return list
}
function trials(
  draft: Draft,
  mode: Mode,
  seed: number,
  x: X,
  y: Aim,
  gain: boolean,
  dimension: Size,
  cap: string,
  goal: string,
) {
  const items = variations(draft.d, mode, seed)
  const result: Trial[] = []
  const chips = Object.keys(paints)
  items.forEach((p, i) => {
    const d = { ...draft.d, ...p }
    if (!valid(d)) return
    const o = evaluate(d)
    const nx = x === 'wingKg' ? o.wingKg : d[x]
    result.push({
      d,
      o,
      n: i + 1,
      x: nx ?? NaN,
      y: o[y] ?? NaN,
      paint: mode === 'ideas' ? chips[(i + seed) % chips.length] : draft.paint,
      front: false,
    })
  })
  const sign = gain ? 1 : -1
  const matches = result.filter(
    (p) =>
      (!cap || p.d[dimension] <= Number(cap)) &&
      (!goal || sign * p.y * metrics[y][3] >= sign * Number(goal)),
  )
  const validXY = matches.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  const sorted = [...validXY].sort((a, b) => a.x - b.x || sign * (b.y - a.y))
  let best = -Infinity
  const front: Trial[] = []
  for (const p of sorted) {
    if (sign * p.y > best) {
      best = sign * p.y
      front.push(p)
      p.front = true
    }
  }
  return { result, list: cap || goal ? validXY : result, validXY, front, count: items.length }
}
function val(a: Metric, n: number) {
  const f = formatted(a, n, true)
  return f.value + ' ' + f.unit
}
function exportTrials(
  r: Entry,
  items: Trial[],
  mode: Mode,
  seed: number,
  x: X,
  y: Aim,
  dimension: Size,
  cap: string,
  goal: string,
  shown: Trial[],
  gain: boolean,
) {
  const visible = new Set(shown)
  const rows = items.map((p) => {
    const row: Record<string, unknown> = {
      id: r.id,
      source: r.link,
      series: mode,
      seed: mode === 'ideas' ? seed : '',
      case: p.n,
      paint: p.paint,
      x,
      y,
      plotted: visible.has(p),
      frontier: p.front,
      limit_field: dimension,
      limit_max: cap,
      objective_unit: metrics[y][2],
      objective_min: gain ? goal : '',
      objective_max: gain ? '' : goal,
    }
    for (const [k, v] of Object.entries(p.d)) row['scenario_' + k] = v
    for (const [k, v] of Object.entries(p.o)) row['estimate_' + k] = v
    return row
  })
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
  csv(
    [keys, ...rows.map((row) => keys.map((k) => safeCell(row[k])))],
    r.id + '-' + mode + '-' + items.length,
  )
}
function initialBound(key: string) {
  const s = query.get(key)
  return query.get('show') === 'explore' && s && s.length <= 14 && /^-?\d+(?:\.\d+)?$/.test(s)
    ? s
    : ''
}
type Props = {
  t: T
  draft: Draft
  record: Entry
  apply: (p: Draft) => void
  close: () => void
  canPin: boolean
}
export default function Explorer({ t, draft, record, apply, close, canPin }: Props) {
  const d = draft.d,
    box = d.layout === 'box',
    wing = isFixed(d),
    gas = d.layout === 'blimp'
  const [mode, change] = useState<Mode>(box ? 'table6' : 'ideas')
  const [seed, setSeed] = useState(1)
  const [trial, choose] = useState<number | null>(null)
  const [metric, target] = useState<Aim | null>(null)
  const aims = objectives(d, mode)
  const y = metric && aims.includes(metric) ? metric : aims[0]
  const gain = ['ld', 'ar', 'marginKg', 'balanceKwh'].includes(y)
  const x: X =
    mode === 'table6' && y !== 'wingKg' ? 'wingKg' : gas ? 'volume' : wing ? 'span' : 'diameter'
  const dimension: Size = gas ? 'volume' : wing ? 'span' : 'diameter'
  const [cap, setCap] = useState(() => initialBound('cap')),
    [goal, setGoal] = useState(() => initialBound('goal'))
  const { list, result, validXY, front, count } = useMemo(
    () => trials(draft, mode, seed, x, y, gain, dimension, cap, goal),
    [draft, mode, seed, x, y, gain, dimension, cap, goal],
  )
  const axes =
    x === 'wingKg'
      ? metricTitle(x, t) + ' (kg)'
      : fieldName(x, t, d.layout) + ' (' + fields[x][2] + ')'
  const yLabel = metricTitle(y, t) + (metrics[y][2] ? ' (' + metrics[y][2] + ')' : '')
  const minX = Math.min(...validXY.map((p) => p.x)),
    maxX = Math.max(...validXY.map((p) => p.x))
  const minY = Math.min(...validXY.map((p) => p.y)),
    maxY = Math.max(...validXY.map((p) => p.y))
  const flatX = minX === maxX,
    flatY = minY === maxY
  const sx = (x: number) => (flatX ? 267.5 : 59 + ((x - minX) / (maxX - minX)) * 417)
  const sy = (y: number) => (flatY ? 84 : 153 - ((y - minY) / (maxY - minY)) * 138)
  const caption = (z: number, range: number) =>
    number(z, range ? Math.max(1, Math.min(6, Math.ceil(-Math.log10(range / 3)) + 1)) : 3)
  const sameInputs =
    mode === 'table6' &&
    flatY &&
    validXY.length > 1 &&
    validXY.every(
      (p) =>
        p.d.span === validXY[0].d.span &&
        p.d.area === validXY[0].d.area &&
        p.d.mass === validXY[0].d.mass,
    )
  const score = (p: Trial) =>
    Math.hypot(
      (p.x - minX) / (maxX - minX || 1),
      (gain ? maxY - p.y : p.y - minY) / (maxY - minY || 1),
    )
  const compromise = front.slice().sort((a, b) => score(a) - score(b))[0]
  const picked =
    list.find((p) => p.n === trial) ?? (mode === 'ideas' ? validXY[0] : compromise) ?? list[0]
  const index = list.indexOf(picked)
  const choices = Array.from(
    new Set(
      [
        ...(mode === 'ideas' ? [] : [front[0], compromise, front.at(-1)]),
        ...Array.from(
          { length: 8 },
          (_, i) =>
            (validXY.length ? validXY : list)[
              Math.floor((i * (validXY.length || list.length)) / 8)
            ],
        ),
      ].filter((e): e is Trial => !!e),
    ),
  ).slice(0, 5)
  const label = (p: Trial) =>
    mode === 'ideas'
      ? '#' + p.n
      : p === front[0]
        ? t('横軸が最小', 'Smallest X')
        : p === front.at(-1)
          ? gain
            ? t('最大値', 'Highest Y')
            : t('最小値', 'Lowest Y')
          : p === compromise
            ? t('両立案', 'Balanced')
            : '#' + p.n
  function nearest(e: React.PointerEvent<SVGSVGElement>) {
    if (!validXY.length) return
    const rect = e.currentTarget.getBoundingClientRect()
    const mx = ((e.clientX - rect.left) * 500) / rect.width,
      my = ((e.clientY - rect.top) * 186) / rect.height
    const distance = (p: Trial) => Math.hypot(sx(p.x) - mx, sy(p.y) - my)
    choose(validXY.reduce((a, b) => (distance(a) <= distance(b) ? a : b)).n)
  }
  const params: Field[] =
    mode === 'table6'
      ? ['span', 'area', 'mass', 'taper']
      : gas
        ? ['volume', 'length', 'diameter']
        : wing
          ? [
              'span',
              'area',
              ...(mode === 'ideas' ? ['sweep' as const, 'taper' as const] : []),
              ...(isRotor(d) ? ['diameter' as const] : []),
              ...(d.solver === 'line' ? ['twist' as const] : []),
            ]
          : ['diameter', 'rotors', 'length']
  function adopt(p: Trial) {
    const tag = mode === 'ideas' ? 'S' + seed : mode === 'table6' ? 'T6' : 'G'
    apply({
      ...draft,
      d: p.d,
      name: draft.name.slice(0, 67) + ' · ' + tag + '-' + p.n,
      paint: p.paint,
    })
  }
  return (
    <Dialog t={t} title={t('デザインを生成', 'Generate designs')} close={close}>
      <div className="cr-gen" data-mode={mode}>
        <div className="cr-gen-top">
          <div className="cr-segments">
            {(['ideas', 'grid', ...(box ? ['table6' as const] : [])] as const).map((m) => (
              <button
                key={m}
                data-series={m}
                aria-pressed={m === mode}
                onClick={() => {
                  change(m)
                  choose(null)
                  target(null)
                  setGoal('')
                }}
              >
                {m === 'ideas'
                  ? t('発想', 'Remix')
                  : m === 'grid'
                    ? t('寸法探索', 'Sweep')
                    : t('論文 表6', 'Paper · Table 6')}
              </button>
            ))}
          </div>
          {mode === 'ideas' && (
            <button
              className="cr-shuffle"
              onClick={() => {
                setSeed(seed + 1)
                choose(null)
              }}
            >
              <Dices />
              {t('再生成', 'Remix')} · {seed}
            </button>
          )}
          <IconButton
            title={t('生成案のCSV', 'All trials CSV')}
            disabled={!result.length}
            onClick={() =>
              exportTrials(record, result, mode, seed, x, y, dimension, cap, goal, validXY, gain)
            }
          >
            <Download />
          </IconButton>
        </div>
        <p className="cr-explain">
          {mode === 'table6'
            ? t(
                'Xuらの表6に従い、面積6通り×翼幅5通り×翼面荷重5通り×先細り比4通り。総質量は面積×翼面荷重で変わります。翼構造質量は式11、空力は簡易モデルで試算します。',
                'Xu et al., Table 6. Six areas × five spans × five loadings × four tapers. Mass varies with area × loading. Structural mass uses Eq. 11, aerodynamics use the point model.',
              )
            : mode === 'grid'
              ? t(
                  '総質量と飛行条件を固定し、主要寸法を±30%変えて試算します。揚力線法ではねじりも変えます。',
                  'Vary primary dimensions by ±30% at fixed mass and flight conditions. Lifting line also varies twist.',
                )
              : t(
                  '今の機体をもとに形状と色を組み替えます。総質量と飛行条件は固定です。形状の干渉や強度は未評価です。',
                  'Remix geometry and color at fixed mass and flight conditions. Interference and structural feasibility are unchecked.',
                )}
        </p>
        <div className="cr-trial-layout">
          <section>
            <div className="cr-trial-controls">
              <select
                value={y}
                onChange={(e) => {
                  target(e.target.value as Aim)
                  choose(null)
                  setGoal('')
                }}
                aria-label={t('評価指標', 'Objective')}
              >
                {aims.map((k) => (
                  <option key={k} value={k}>
                    {metricTitle(k, t, d)}
                  </option>
                ))}
              </select>
              <strong data-viable={validXY.length}>
                {validXY.length} / {count} {t('点を表示', 'plotted')}
              </strong>
            </div>
            <div className="cr-goals">
              <label>
                {fieldName(dimension, t)} ({fields[dimension][2]}) ≤
                <input
                  type="number"
                  data-goal="size"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={t('上限なし', 'No cap')}
                  value={cap}
                  onChange={(e) => {
                    setCap(e.target.value)
                    choose(null)
                  }}
                />
              </label>
              <label>
                {yLabel} {gain ? '≥' : '≤'}
                <input
                  type="number"
                  data-goal="value"
                  step="any"
                  placeholder={t('指定なし', 'Any')}
                  value={goal}
                  onChange={(e) => {
                    setGoal(e.target.value)
                    choose(null)
                  }}
                />
              </label>
              <button
                onClick={() => {
                  setCap('')
                  setGoal('')
                  choose(null)
                }}
                disabled={!cap && !goal}
              >
                {t('解除', 'Clear')}
              </button>
            </div>
            <div className="cr-scatter">
              <div className="cr-scatter-label">
                <span>{yLabel}</span>
                <span>
                  <i />
                  {t('候補の境界', 'Frontier')}
                </span>
              </div>

              {validXY.length ? (
                <svg
                  viewBox="0 0 500 186"
                  role="img"
                  preserveAspectRatio="none"
                  aria-label={axes + ' · ' + yLabel}
                  onPointerDown={nearest}
                >
                  {(flatY ? [1.5] : [0, 1, 2, 3]).map((i) => (
                    <g key={i} data-y-tick>
                      <path
                        stroke="var(--border)"
                        strokeDasharray="3 4"
                        d={'M59 ' + (15 + i * 46) + 'H476'}
                      />
                      <text x={53} y={19 + i * 46} textAnchor="end">
                        {caption(
                          (maxY - (i * (maxY - minY)) / 3) * metrics[y][3],
                          (maxY - minY) * metrics[y][3],
                        )}
                      </text>
                    </g>
                  ))}
                  {(flatX ? [1.5] : [0, 1, 2, 3]).map((i) => (
                    <text
                      key={i}
                      x={59 + 139 * i}
                      y={175}
                      textAnchor={i === 3 ? 'end' : i === 0 ? 'start' : 'middle'}
                    >
                      {caption(minX + (i * (maxX - minX)) / 3, maxX - minX)}
                    </text>
                  ))}
                  {validXY.map((p) => (
                    <circle
                      key={p.n}
                      cx={sx(p.x)}
                      cy={sy(p.y)}
                      r={validXY.length > 250 ? 2.5 : 3.3}
                      fill="var(--accent)"
                      opacity=".52"
                    />
                  ))}
                  <polyline
                    points={front.map((p) => [sx(p.x), sy(p.y)].join(',')).join(' ')}
                    fill="none"
                    stroke="#c76916"
                    strokeWidth="1.8"
                  />
                  {front.map((p) => (
                    <circle key={p.n} cx={sx(p.x)} cy={sy(p.y)} r="3.5" fill="#c76916" />
                  ))}
                  {picked && Number.isFinite(picked.x) && Number.isFinite(picked.y) && (
                    <circle
                      cx={sx(picked.x)}
                      cy={sy(picked.y)}
                      r="6"
                      strokeWidth="2.5"
                      stroke="white"
                      fill="var(--ink)"
                    />
                  )}
                </svg>
              ) : (
                <p className="cr-empty">
                  {cap || goal
                    ? t(
                        '目標を満たす点がありません。数値を変更するか解除してください。',
                        'No points meet the targets. Adjust or clear the limits.',
                      )
                    : t(
                        'この条件では表示できる点がありません。指標を変更するか飛行条件を見直してください。',
                        'No points in scope. Change the objective or flight conditions.',
                      )}
                </p>
              )}
              <small>{axes}</small>
            </div>
            {flatY && validXY.length > 1 ? (
              <p className="cr-hint" data-equal>
                {yLabel} = {caption(minY * metrics[y][3], 0)} ·{' '}
                {sameInputs
                  ? t(
                      '変わるのは先細り比だけです。式11の構造質量は変わりますが、空力モデルの入力は同じです。',
                      'Only taper differs. It affects structural mass in Eq. 11. The aerodynamic inputs are identical.',
                    )
                  : t(
                      'この条件では縦軸の試算値が同じです。別の指標で比較できます。',
                      'All trials have the same value on this axis. Try another objective.',
                    )}
              </p>
            ) : (
              <p className="cr-hint">
                {t(
                  '点を選んで形状を確認。橙は横軸を小さく、縦軸を',
                  'Select a point to preview. Orange favors smaller X and ',
                )}
                {gain ? t('大きく', 'higher') : t('小さく', 'lower')}
                {t(
                  'したとき、両面で上回る案がない候補です。',
                  ' Y. These trials are not dominated on both axes.',
                )}
              </p>
            )}
          </section>
          {!picked && (
            <section className="cr-trial-detail cr-no-trial">
              <Mini d={d} paint={draft.paint} />
              <strong>{t('編集中の案', 'Current design')}</strong>
              <p className="cr-hint">
                {t(
                  '今の条件では候補がありません。基準案はそのままです。',
                  'No matching design. Your current design is unchanged.',
                )}
              </p>
            </section>
          )}
          {picked && (
            <section className="cr-trial-detail">
              <div className="cr-switch">
                <IconButton
                  title={t('前の案', 'Previous design')}
                  onClick={() => choose(list[(index + list.length - 1) % list.length].n)}
                >
                  <ChevronLeft />
                </IconButton>
                <b>
                  #{picked.n} · {Number.isFinite(picked.y) ? val(y, picked.y) : '—'}
                </b>
                <IconButton
                  title={t('次の案', 'Next design')}
                  onClick={() => choose(list[(index + 1) % list.length].n)}
                >
                  <ChevronRight />
                </IconButton>
              </div>
              <Mini d={picked.d} paint={picked.paint} />
              <input
                aria-label={t('案を選択', 'Trial number')}
                type="range"
                min={0}
                max={list.length - 1}
                value={index}
                onChange={(e) => choose(list[+e.target.value].n)}
              />
              <div className="cr-spec-line">
                {params.map((k) => (
                  <span key={k}>
                    {fieldName(k, t, d.layout)} <b>{number(picked.d[k], fields[k][3])}</b>{' '}
                    {fields[k][2]}
                  </span>
                ))}
                {x === 'wingKg' && (
                  <span>
                    {metricTitle(x, t)} <b>{number(picked.x, 0)}</b> kg
                  </span>
                )}
              </div>
              <button className="primary" onClick={() => adopt(picked)}>
                <WandSparkles />
                {t('この案で編集', 'Edit this design')}
                <ArrowRight />
              </button>
            </section>
          )}
        </div>
        {picked && (
          <div className="cr-samples">
            {choices.map((p) => (
              <button key={p.n} onClick={() => choose(p.n)} aria-pressed={p.n === picked.n}>
                <strong>{label(p)}</strong>
                <Mini d={p.d} paint={p.paint} />
                <small>{Number.isFinite(p.y) ? val(y, p.y) : '—'}</small>
              </button>
            ))}
          </div>
        )}
        <p className="cr-hint">
          {picked && status(picked.d, picked.o, t)}{' '}
          {canPin
            ? t(
                '適用すると元の案が比較基準に残ります。',
                'The original stays pinned for comparison.',
              )
            : t(
                '基準は3件までです。元の案は「元に戻す」で確認できます。',
                'All three pins are in use. Undo restores the original.',
              )}
        </p>
      </div>
    </Dialog>
  )
}
