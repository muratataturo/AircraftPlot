import { lazy, Suspense, useLayoutEffect, useState, useRef, useMemo } from 'react'
import { ArrowLeftRight, ChartNoAxesCombined, ChevronRight, Download, X } from 'lucide-react'
import { csv, IconButton, clamp } from '../common'
import { evaluate } from '../generated/kernel'
import {
  type Entry,
  type Draft,
  type T,
  type Design,
  type Results,
  type Field,
  type Controls,
  isFixed,
  isRotor,
  number,
  limits,
  status,
  safeCell,
} from './types'
import {
  allMetrics,
  formatted,
  metricTitle,
  metrics,
  saveCases,
  selected,
  type Metric,
} from './metrics'
import { bounds, fieldName, fields } from './fields'
import { Mini } from './Drawing'
import { Sizing } from './Sizing'
import { Benchmarks } from './Inspector'

function Delta({ value, base }: { value?: number | null; base?: number | null }) {
  if (value == null || base == null || Math.abs(base) < 1e-11) return null
  const p = ((value - base) / Math.abs(base)) * 100
  if (Math.abs(p) > 10000) return null
  return (
    <small className="cr-delta" data-changed={Math.abs(p) > 0.049}>
      {p > 0.049 ? '+' : ''}
      {number(p, 1)}%
    </small>
  )
}
function KeyValue({ k, o }: { k: Metric; o: Results }) {
  const f = formatted(k, o[k])
  return (
    <span>
      <b>{f.value}</b> <small>{f.unit}</small>
    </span>
  )
}
export function Summary({
  draft,
  pin,
  t,
  compare,
}: {
  draft: Draft
  pin?: Draft
  t: T
  compare: () => void
}) {
  const d = draft.d,
    o = evaluate(d),
    r = pin ? evaluate(pin.d) : null
  return (
    <section className="cr-summary" data-status={o.fly ? 'fly' : o.hover ? 'hover' : 'other'}>
      <div className="cr-summary-head">
        <span>
          <ChartNoAxesCombined />
          {t('性能試算', 'Estimates')}
        </span>
        {pin && (
          <button onClick={compare}>
            {t('基準', 'vs')} <strong>{pin.name}</strong>
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="cr-numbers">
        {selected(d, o).map((k) => (
          <div key={k} data-metric={k}>
            <label>{metricTitle(k, t, d)}</label>
            <KeyValue k={k} o={o} />
            {r && (
              <Delta
                value={o[k]}
                base={k === 'storeKg' && d.energy !== pin?.d.energy ? null : r[k]}
              />
            )}
          </div>
        ))}
      </div>
      <p
        className="cr-disclaimer"
        data-caution={!!((o.wing && !o.fly) || (o.storeKg && o.storeKg > d.mass))}
      >
        {status(d, o, t)}
      </p>
      {d.layout === 'box' && o.wingKg == null && (
        <p className="cr-disclaimer" data-caution="true">
          {t('翼構造質量は式11の適用範囲外です。', 'Wing mass is outside the Eq. 11 domain.')}
        </p>
      )}
    </section>
  )
}
function axes(d: Design): Field[] {
  if (d.layout === 'blimp') return ['alt', 'volume', 'mass']
  if (d.layout === 'gyro') return ['diameter', 'mass']
  if (!isFixed(d))
    return [
      'diameter',
      'mass',
      'alt',
      'fm',
      'minutes',
      ...(d.energy === 'battery' ? ['pack' as const] : []),
    ]
  return [
    ...(d.layout === 'box'
      ? ['span' as const, 'area' as const, 'speed' as const]
      : ['speed' as const, 'span' as const, 'area' as const]),
    'alt',
    'mass',
    'cd0',
    'e',
    'taper',
    ...(d.solver === 'line' ? ['twist' as const] : []),
    ...(isRotor(d) ? ['diameter' as const, 'minutes' as const] : []),
    ...(d.energy === 'battery' ? ['pack' as const] : []),
    ...(d.layout === 'solar' ? ['sun' as const] : []),
  ]
}
export function Performance({ draft, record, patch, t, pin }: Controls & { pin?: Draft }) {
  const d = draft.d,
    o = evaluate(d)
  const [xaxis, setX] = useState<Field | null>(null),
    [yaxis, setY] = useState<Metric | null>(null)
  const options = axes(d)
  const x = xaxis && options.includes(xaxis) ? xaxis : options[0]
  const base = pin?.d
  let [low, high] = bounds(x, record.base)
  if (x === 'span' && d.layout === 'box') {
    low = 20.15
    high = 27.95
  }
  if (x === 'area' && d.layout === 'box') {
    low = 55
    high = 67
  }
  low = Math.min(low, d[x])
  high = Math.max(high, d[x])
  const samples = useMemo(
    () =>
      Array.from({ length: 81 }, (_, i) => {
        const v = low + ((high - low) * i) / 80
        return {
          v,
          a: evaluate({ ...d, [x]: v }),
          b: base && axes(base).includes(x) ? evaluate({ ...base, [x]: v }) : undefined,
        }
      }),
    [low, high, base, d, x],
  )
  const m = allMetrics.filter((k) => samples.some((row) => row.a[k] != null))
  const y =
    yaxis && m.includes(yaxis)
      ? yaxis
      : d.layout === 'box' && m.includes('wingKg')
        ? 'wingKg'
        : (selected(d, o).find((k) => m.includes(k)) ?? m[0])
  const [, , unit, scale] = metrics[y]
  const showBase = samples.some((p) => p.b?.[y] != null)
  const values = samples.flatMap((p) =>
    [p.a[y], p.b?.[y]].filter((n): n is number => typeof n === 'number'),
  )
  const max = Math.max(...values),
    min = Math.min(...values),
    buffer = Math.max((max - min) * 0.12, Math.abs(max) * 0.02, 0.000001)
  const bottom = min - buffer,
    top = max + buffer
  const ref = useRef<HTMLDivElement>(null)
  const [width, set] = useState(580)
  useLayoutEffect(() => {
    const node = ref.current!
    const ro = new ResizeObserver(() => {
      if (node.clientWidth) set(Math.max(245, node.clientWidth))
    })
    ro.observe(node)
    return () => ro.disconnect()
  }, [])
  const left = 62,
    right = width - 19,
    height = 206,
    inner = 156
  const sx = (v: number) => left + ((right - left) * (v - low)) / (high - low)
  const sy = (n: number) => 16 + ((top - n) * inner) / (top - bottom)
  function line(target: 'a' | 'b') {
    let path = '',
      visible = false
    for (const s of samples) {
      const v = s[target]?.[y]
      if (v == null) {
        visible = false
        continue
      }
      path += (visible ? 'L' : 'M') + sx(s.v).toFixed(2) + ',' + sy(v).toFixed(2)
      visible = true
    }
    return path
  }
  const [, , u, digits] = fields[x]
  const change = (v: number) =>
    patch({ [x]: +clamp(v, ...(limits[x] as [number, number])).toFixed(Math.min(6, digits + 1)) })
  const at = (clientX: number) =>
    change(
      low +
        clamp((clientX - ref.current!.getBoundingClientRect().left - left) / (right - left), 0, 1) *
          (high - low),
    )
  const one = o[y]
  function exportChart() {
    csv(
      [
        ['scenario_' + x, 'estimate_' + y, 'comparison_' + y],
        ...samples.map((p) => [p.v, safeCell(p.a[y]), safeCell(p.b?.[y])]),
      ],
      draft.id + '-' + x + '-' + y,
    )
  }
  const axislabel = (n: number) =>
    Math.abs(n) > 9999 || (Math.abs(n) > 0 && Math.abs(n) < 0.001)
      ? n.toExponential(1)
      : number(n, Math.abs(n) < 1 ? 4 : 2)
  return (
    <div className="cr-perf">
      <div className="cr-chart-top">
        <h3>{t('条件と性能', 'Sensitivity')}</h3>
        <IconButton title={t('グラフのCSV', 'Chart CSV')} onClick={exportChart}>
          <Download />
        </IconButton>
      </div>
      <div className="cr-chart-options">
        <select
          aria-label={t('横軸', 'X axis')}
          value={x}
          onChange={(e) => setX(e.target.value as Field)}
        >
          {options.map((k) => (
            <option value={k} key={k}>
              {fieldName(k, t, d.layout)} {fields[k][2]}
            </option>
          ))}
        </select>
        <ChevronRight />
        <select
          aria-label={t('縦軸', 'Y axis')}
          value={y}
          onChange={(e) => setY(e.target.value as Metric)}
        >
          {m.map((k) => (
            <option value={k} key={k}>
              {metricTitle(k, t, d)} {metrics[k][2]}
            </option>
          ))}
        </select>
      </div>
      <div className="cr-chart-caption">
        <span>
          <i />
          {t('編集中', 'Current')}
        </span>
        {showBase && (
          <span>
            <i />
            {t('基準', 'Pinned')}
          </span>
        )}
        <b>
          {number(d[x], digits + 1)} {u} · {one == null ? '—' : axislabel(one * scale)} {unit}
        </b>
      </div>
      <div
        ref={ref}
        className="cr-plot"
        role="slider"
        tabIndex={0}
        aria-label={fieldName(x, t)}
        aria-valuemin={low}
        aria-valuemax={high}
        aria-valuenow={d[x]}
        aria-valuetext={number(d[x], digits + 1) + ' ' + u}
        onKeyDown={(e) => {
          const step = (high - low) / 80
          const value = (
            {
              Home: low,
              End: high,
              ArrowLeft: d[x] - step,
              ArrowDown: d[x] - step,
              ArrowRight: d[x] + step,
              ArrowUp: d[x] + step,
            } as Record<string, number>
          )[e.key]
          if (value != null) {
            e.preventDefault()
            change(clamp(value, low, high))
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          at(e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e.clientX)
        }}
      >
        <svg viewBox={'0 0 ' + width + ' ' + height} aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <path
                d={'M' + left + ' ' + (16 + (i * inner) / 4) + 'H' + right}
                stroke="var(--border)"
                strokeDasharray="3 4"
              />
              <text x={left - 8} y={20 + (i * inner) / 4} textAnchor="end">
                {axislabel((top - (i * (top - bottom)) / 4) * scale)}
              </text>
              {(width >= 400 || i % 2 === 0) && (
                <text
                  x={left + (i * (right - left)) / 4}
                  y={195}
                  textAnchor={i === 4 ? 'end' : i === 0 ? 'start' : 'middle'}
                >
                  {axislabel(low + ((high - low) * i) / 4)}
                </text>
              )}
            </g>
          ))}
          {showBase && (
            <path
              d={line('b')}
              stroke="#cd7a21"
              strokeDasharray="5 4"
              strokeWidth="2.1"
              fill="none"
            />
          )}
          <path
            d={line('a')}
            stroke="var(--accent)"
            fill="none"
            strokeWidth="2.7"
            strokeLinejoin="round"
          />
          <path
            d={'M' + sx(d[x]) + ' 10V' + (inner + 17)}
            stroke="var(--accent)"
            strokeDasharray="3 3"
          />
          {one != null && (
            <circle
              cx={sx(d[x])}
              cy={sy(one)}
              r="5"
              stroke="#fff"
              strokeWidth="2.5"
              fill="var(--accent)"
            />
          )}
        </svg>
      </div>
      <p className="cr-hint">
        {t(
          'グラフ上でドラッグするか矢印キーで入力を変更。範囲外は空白です。同じ条件の線は重なります。',
          'Drag or use arrow keys to edit. Gaps are out of scope. Equal sweeps overlap.',
        )}
      </p>
      {o.bestSpeed != null && o.bestSpeed <= Math.min(limits.speed[1], 0.9 * o.sound) && (
        <button className="cr-subtle" onClick={() => patch({ speed: +o.bestSpeed!.toFixed(5) })}>
          {t('最小抗力速度を試す', 'Try minimum drag speed')} {number(o.bestSpeed)} m/s
          <ChevronRight />
        </button>
      )}
      <Benchmarks r={record} t={t} d={d} />
      {!['blimp', 'gyro'].includes(d.layout) && d.energy !== 'glide' && (
        <Sizing key={draft.id + d.energy} t={t} draft={draft} record={record} patch={patch} />
      )}
      <dl className="cr-details">
        {allMetrics
          .filter((k) => o[k] != null)
          .map((k) => (
            <div key={k}>
              <dt>{metricTitle(k, t, d)}</dt>
              <dd>
                <KeyValue k={k} o={o} />
              </dd>
            </div>
          ))}
      </dl>
    </div>
  )
}

const EngineeringRows = lazy(() => import('./engineering/CompareRows'))
type Comparison = {
  t: T
  draft: Draft
  pins: Draft[]
  remove: (i: number) => void
  exchange: (i: number) => void
  lookup: Map<string, Entry>
}
export function Compare({ t, draft, pins, remove, exchange, lookup }: Comparison) {
  const [same, setSame] = useState(false)
  const current = draft.d
  const rows = [
    draft,
    ...pins.map((p) =>
      same
        ? {
            ...p,
            d: {
              ...p.d,
              alt: current.alt,
              speed: current.speed,
              km: current.km,
              minutes: current.minutes,
            },
          }
        : p,
    ),
  ]
  const estimates = rows.map((p) => evaluate(p.d))
  const k: Field[] = [
    'mass',
    'alt',
    'speed',
    'km',
    'minutes',
    'span',
    'area',
    'length',
    'diameter',
    'rotors',
    'volume',
    'cd0',
    'e',
    'taper',
    'twist',
    'eta',
    'pack',
    'fm',
    'sun',
    'coverage',
    'solarEff',
    'load',
    'attach',
    'gap',
    'width',
    'engines',
    'sweep',
    'dihedral',
  ]
  function show(d: Design, f: Field) {
    if (
      ['km', 'eta', 'pack'].includes(f) &&
      (d.energy === 'glide' || d.layout === 'blimp' || d.layout === 'gyro')
    )
      return false
    if (f === 'pack') return d.energy === 'battery'
    if (f === 'diameter') return isRotor(d) || d.layout === 'blimp'
    if (['minutes', 'fm', 'rotors'].includes(f))
      return isRotor(d) && (d.layout !== 'gyro' || f === 'rotors')
    if (f === 'volume') return d.layout === 'blimp'
    if (['load', 'coverage', 'sun', 'solarEff'].includes(f)) return d.layout === 'solar'
    if (f === 'attach') return ['truss', 'electric', 'brace'].includes(d.layout)
    if (f === 'gap') return ['twin', 'twinboom'].includes(d.layout)
    if (['alt', 'mass', 'length', 'width', 'eta', 'engines'].includes(f)) return true
    return isFixed(d)
  }
  const outputs = allMetrics.filter((key) => estimates.some((o) => o[key] != null))
  return (
    <div className="cr-compare">
      <div className="cr-chart-top">
        <h3>{t('設計の比較', 'Compare designs')}</h3>
        <IconButton
          title={t('比較結果のCSV', 'Comparison CSV')}
          onClick={() => saveCases(rows, lookup)}
        >
          <Download />
        </IconButton>
      </div>
      <p className="cr-hint">
        {!pins.length
          ? t(
              '基準に追加して、別の機体を選ぶか設計を変更すると差を比較できます。',
              'Pin this design, then select another or change an input to see the difference.',
            )
          : t(
              '差は最初の基準に対する比率です。矢印で編集中の案と入れ替えます。',
              'Changes are relative to the first pin. Use the arrows to swap a pin with your design.',
            )}
      </p>
      <label className="cr-check">
        <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
        {t(
          '比較表内で高度・速度・距離・ホバー時間を揃える',
          'Match altitude, speed, distance and hover time in this table',
        )}
      </label>
      <div className="cr-cmp-table">
        <table>
          <thead>
            <tr>
              <th>{t('指標', 'Metric')}</th>
              {rows.map((p, i) => (
                <th key={i}>
                  <div>
                    <em>{i ? t('基準 ', 'Pin ') + i : t('編集中', 'Current')}</em>
                    {i > 0 && (
                      <>
                        <IconButton
                          title={t('編集中と入れ替え ', 'Swap ') + i}
                          onClick={() => exchange(i - 1)}
                        >
                          <ArrowLeftRight />
                        </IconButton>
                        <IconButton
                          title={t('基準を外す ', 'Unpin ') + i}
                          onClick={() => remove(i - 1)}
                        >
                          <X />
                        </IconButton>
                      </>
                    )}
                  </div>
                  <Mini d={p.d} paint={p.paint} />
                  <strong>{p.name}</strong>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>{t('試算範囲', 'Model')}</th>
              {estimates.map((o, i) => (
                <td key={i}>
                  {o.fly
                    ? o.hover
                      ? t('複合', 'Mixed')
                      : t('定常飛行', 'Cruise')
                    : o.wing
                      ? t('巡航対象外', 'No cruise')
                      : o.hover
                        ? t('ホバー', 'Hover')
                        : rows[i].d.layout === 'gyro'
                          ? t('円板', 'Disk')
                          : t('静浮力', 'Static lift')}
                </td>
              ))}
            </tr>
            {outputs.map((key) => (
              <tr key={key} data-compare={key}>
                <th>{metricTitle(key, t)}</th>
                {estimates.map((o, i) => (
                  <td key={i}>
                    <KeyValue k={key} o={o} />
                    {i !== 1 && (
                      <Delta
                        value={o[key]}
                        base={
                          key === 'storeKg' && pins[0]?.d.energy !== rows[i].d.energy
                            ? null
                            : estimates[1]?.[key]
                        }
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
            <Suspense fallback={null}>
              <EngineeringRows drafts={rows} t={t} />
            </Suspense>
            <tr>
              <th colSpan={rows.length + 1} className="cr-divider">
                {t('入力条件', 'Inputs')}
              </th>
            </tr>
            <tr>
              <th>{t('モデル', 'Solver')}</th>
              {rows.map((p, i) => (
                <td key={i}>{isFixed(p.d) ? p.d.solver : '—'}</td>
              ))}
            </tr>
            <tr>
              <th>{t('動力源', 'Energy')}</th>
              {rows.map((p, i) => (
                <td key={i}>{['blimp', 'gyro'].includes(p.d.layout) ? '—' : p.d.energy}</td>
              ))}
            </tr>
            {k
              .filter((f) => rows.some((p) => show(p.d, f)))
              .map((f) => (
                <tr key={f}>
                  <th>
                    {fieldName(f, t)} <small>{fields[f][2]}</small>
                  </th>
                  {rows.map((p, i) => (
                    <td key={i}>{show(p.d, f) ? number(p.d[f], fields[f][3] + 1) : '—'}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
