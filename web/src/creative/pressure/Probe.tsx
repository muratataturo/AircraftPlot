import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Translator } from '../../common'
import {
  fmt,
  percent,
  signed,
  slotFor,
  worst,
  type Settings,
  type Sample,
  type Tap,
  type Select,
  type Side,
} from './model'
const x = (s: number) => 51 + 464 * s
const y = (p: number) => 20 + (p + 1.4) * 112
const color = { upper: '#08625f', lower: '#84451f' }
const rule = [-1.4, -1, -0.5, 0, 0.5, 1]
const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1]
const cases: Side[] = ['upper', 'lower']
export function Probe({
  c,
  t,
  row,
  other,
  state,
  choose,
}: {
  c: Sample
  t: Translator
  row: Tap[]
  other: number | null
  state: Settings
  choose: Select
}) {
  const section = c.profiles[state.station]
  const selected = row.find((p) => p.slot === state.slot)!
  const current = x(selected.x)
  const bySide = row.filter((p) => p.side === state.side).sort((a, b) => a.x - b.x)
  const pos = bySide.indexOf(selected)
  const reference = c[state.match]
  const label = (s: Side) => (s === 'upper' ? t('上面', 'Upper') : t('下面', 'Lower'))
  const status =
    selected.mean === null
      ? t('測定欠損', 'Tunnel data missing')
      : selected.cp === null
        ? t('端点は集計外', 'Edge excluded')
        : null
  const overview = reference.byStation[state.station]
  const draw = (p: Tap) => {
    if (p.mean === null) return null
    const a = x(p.x),
      b = y(p.mean),
      v = p.values as number[]
    const other = state.side !== p.side
    return (
      <g key={p.slot} opacity={other ? 0.5 : 1}>
        <line
          x1={a}
          x2={a}
          y1={y(Math.min(...v))}
          y2={y(Math.max(...v))}
          stroke="#132f48"
          strokeWidth="2.7"
        />
        {p.side === 'upper' ? (
          <circle cx={a} cy={b} r="4" fill="#fff" stroke={color.upper} strokeWidth="2.1" />
        ) : (
          <rect
            x={a - 3.6}
            y={b - 3.6}
            width="7.2"
            height="7.2"
            fill="white"
            stroke={color.lower}
            strokeWidth="2.1"
          />
        )}
      </g>
    )
  }
  return (
    <div className="cp-card">
      <div className="cp-label">
        <h3>{t('翼弦に沿った圧力', 'Chordwise pressure')}</h3>
        <button data-cp-peak onClick={() => choose(slotFor(worst(row)))}>
          {t('断面の最大差', 'Largest gap here')}
        </button>
      </div>
      <div className="cp-chart-key">
        <span className="cp-upper">● {label('upper')}</span>
        <span className="cp-lower">■ {label('lower')}</span>
        <span>
          {t('線はCFD、点は', 'Lines = CFD, markers = ')}
          {state.facility === 'ames' ? 'Ames' : 'NTF'}
        </span>
        {other !== null && (
          <span className="cp-counterpart">
            ◇ {state.facility === 'ames' ? 'NTF' : 'Ames'} {t('選択点', 'at tap')}
          </span>
        )}
      </div>
      <svg
        viewBox="0 0 539 339"
        className="cp-plot"
        data-cp-plot
        role="img"
        aria-label={t(
          '上と下の翼面に沿った圧力係数。上方向が負。',
          'Pressure coefficients on both surfaces. Negative values plot upward.',
        )}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const u = ((e.clientX - box.left) * 539) / box.width
          const v = ((e.clientY - box.top) * 339) / box.height
          let best = Infinity,
            hit: Tap | undefined
          for (const p of row) {
            const gap = Math.hypot(u - x(p.x), v - y(p.mean ?? p.cp ?? 0))
            if (gap < best) {
              best = gap
              hit = p
            }
          }
          if (hit && best <= 42) choose(slotFor(hit))
        }}
      >
        <text x="62" y="14">
          Cp
        </text>
        {state.strips && (
          <rect
            data-cp-window
            x={x(state.start / 100)}
            width={x(state.end / 100) - x(state.start / 100)}
            y={20}
            height={269}
            fill="#e7f6f2"
          />
        )}
        {rule.map((p) => (
          <g key={p}>
            <text x="41" y={y(p) + 5} textAnchor="end">
              {p.toFixed(1)}
            </text>
            <line x1="51" x2="515" y1={y(p)} y2={y(p)} stroke={p === 0 ? '#78919a' : '#dde6eb'} />
          </g>
        ))}
        {ticks.map((s) => (
          <g key={s}>
            <text x={x(s)} y="311" textAnchor="middle">
              {s.toFixed(1)}
            </text>
            <line x1={x(s)} x2={x(s)} y1="20" y2="289" stroke="#dde6eb" />
          </g>
        ))}
        <text x="283" y="334" textAnchor="middle">
          x/c
        </text>
        <line
          stroke="#394f64"
          strokeDasharray="3 3"
          strokeWidth="1.6"
          x1={current}
          x2={current}
          y1="20"
          y2="289"
        />
        {cases.map((s) => (
          <polyline
            key={s}
            fill="none"
            stroke={color[s]}
            strokeDasharray={s === 'lower' ? '8 3' : undefined}
            strokeWidth={state.side === s ? 3.2 : 2.1}
            strokeLinejoin="round"
            points={section[s].map(([a, , p]) => x(a) + ',' + y(p)).join(' ')}
          />
        ))}
        {selected.error !== null && (
          <line
            stroke="#a63b23"
            strokeWidth="4"
            x1={current}
            x2={current}
            y1={y(selected.cp!)}
            y2={y(selected.mean!)}
          />
        )}
        {row.map(draw)}
        {other !== null && (
          <path
            data-cp-counterpart
            d={'M' + current + ',' + y(other) + ' m0,-7 l7,7 -7,7 -7,-7 Z'}
            stroke="#694395"
            fill="none"
            strokeWidth="2.5"
          />
        )}
        {selected.cp !== null && (
          <circle
            cx={current}
            cy={y(selected.cp)}
            fill={color[state.side]}
            stroke="white"
            strokeWidth="1.5"
            r="5.5"
          />
        )}
        {selected.mean !== null && (
          <circle
            cx={current}
            cy={y(selected.mean)}
            r="9"
            stroke="#142838"
            strokeWidth="2.5"
            fill="none"
          />
        )}
      </svg>
      <div className="cp-tap">
        <button
          aria-label={t('前縁に近い測点', 'Tap toward leading edge')}
          disabled={pos < 1}
          onClick={() => choose(slotFor(bySide[pos - 1]))}
        >
          <ChevronLeft />
        </button>
        <select
          data-cp-tap
          value={state.slot}
          onChange={(e) => choose(slotFor(row.find((p) => p.slot === Number(e.target.value))!))}
          aria-label={t('翼の測点', 'Wing pressure tap')}
        >
          {cases.map((s) => (
            <optgroup key={s} label={label(s)}>
              {row
                .filter((p) => p.side === s)
                .sort((a, b) => a.x - b.x)
                .map((p) => (
                  <option key={p.slot} value={p.slot}>
                    {label(s)} · x/c {p.x.toFixed(2)}
                    {p.mean === null ? t(' 欠測', ' missing') : ''}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <button
          aria-label={t('後縁に近い測点', 'Tap toward trailing edge')}
          disabled={pos === bySide.length - 1}
          onClick={() => choose(slotFor(bySide[pos + 1]))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="cp-probe" aria-live="polite" aria-atomic="true">
        <div>
          <small>CFD · Cp</small>
          <b data-cp-solver>{fmt(selected.cp)}</b>
        </div>
        <div>
          <small>{state.facility === 'ames' ? 'Ames' : 'NTF'} · Cp</small>
          <b data-cp-mean>{fmt(selected.mean)}</b>
        </div>
        <div>
          <small>{t('差', 'Gap')} · ΔCp</small>
          <b data-cp-diff>{signed(selected.error)}</b>
        </div>
      </div>
      <p data-cp-repeats>
        {status ??
          t('試験別の値', 'Runs') +
            ' · ' +
            selected.values.map((v, i) => reference.weights[i].run + '  ' + fmt(v)).join(' / ')}
      </p>
      <small>
        {t('断面の平均絶対誤差', 'Section MAE')} {fmt(overview.mae)} · {overview.n}
        {t('点', ' taps')} · x/c {percent(selected.x)}
      </small>
    </div>
  )
}
