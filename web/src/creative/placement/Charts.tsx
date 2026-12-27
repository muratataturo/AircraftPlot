import { useState, type CSSProperties } from 'react'
import { trace } from './files'
import type { T } from '../types'
import type { Case } from './model'
import { accepted } from './model'

export const fmt = (n: number, digits = 5) =>
  n.toLocaleString('en-US', { maximumSignificantDigits: digits })
export const signed = (n: number, digits = 4) => (n > 0 ? '+' : '') + fmt(n, digits)
const tri = (top: number, bottom: number) => [top, (top + bottom) / 2, bottom]

export function BalanceChart({
  item: r,
  t,
  index,
  change,
}: {
  item: Case
  t: T
  index: number
  change: (x: number) => void
}) {
  const points = r.positions
  const { front, rear, moment_tolerance } = r.target.controls
  const target = r.target.weightN * r.target.lengthM * moment_tolerance
  const hi = Math.max(0, ...points.map((p) => p.pitchCgNm))
  const lo = Math.min(0, ...points.map((p) => p.pitchCgNm))
  const h = Math.max(hi - lo, 1e-6)
  const x = (v: number) => 60 + (356 * (v - front)) / (rear - front)
  const y = (v: number) => 24 + (110 * (hi - v)) / h
  const p = points[index]
  const ordered = points.filter((a) => a.index !== index).concat([p])
  const ticks = hi === lo ? [0] : tri(hi, lo)
  const title = t('重心まわりのモーメント', 'Moment about the CG')
  return (
    <div className="pl-chart pl-moment">
      <div className="pl-heading">
        <h3>{title}</h3>
        <b>{signed(p.pitchCgNm, 5)} N·m</b>
      </div>
      <svg
        viewBox="0 0 438 174"
        role="img"
        aria-label={
          title +
          t(
            '。機体前方からの指定位置ごとに表示。下の表で試行を切り替えられます。',
            ' by station. Select any trial below.',
          )
        }
      >
        <text x={8} y={12}>
          kN·m
        </text>
        {ticks.map((v) => (
          <g key={v}>
            <path className="pl-rule" d={'M60 ' + y(v) + 'H416'} />
            <text x={51} y={y(v) + 4} textAnchor="end">
              {+(v / 1000).toPrecision(3)}
            </text>
          </g>
        ))}
        {[front, (front + rear) * 0.5, rear].map((v, i) => (
          <text key={i} textAnchor="middle" x={x(v)} y={154}>
            {+v.toFixed(2)}%
          </text>
        ))}
        <line className="pl-zero" x1={60} x2={416} y1={y(0)} y2={y(0)} />
        <path
          d={'M' + x(p.stationPct) + ' ' + y(p.pitchCgNm) + ' V140'}
          stroke="#08766d"
          strokeDasharray="3 4"
          fill="none"
        />
        {points.length > 1 && (
          <polyline
            points={[...points]
              .sort((a, b) => a.stationPct - b.stationPct)
              .map((p) => x(p.stationPct) + ',' + y(p.pitchCgNm))
              .join(' ')}
            stroke="#7a98a4"
            strokeDasharray="4 4"
            fill="none"
          />
        )}
        {ordered.map((row) => (
          <g key={row.index} onClick={() => change(row.index)} className="pl-dot">
            <title>
              {row.stationPct.toFixed(3)}% · {signed(row.pitchCgNm)} N·m
            </title>
            <circle cx={x(row.stationPct)} cy={y(row.pitchCgNm)} r={12} fill="transparent" />
            <circle
              cx={x(row.stationPct)}
              cy={y(row.pitchCgNm)}
              r={index === row.index ? 6 : 4}
              fill={index === row.index ? '#006963' : '#557485'}
              stroke="white"
              strokeWidth="1.4"
            />
            {accepted(r, row.index) && (
              <circle
                cx={x(row.stationPct)}
                cy={y(row.pitchCgNm)}
                r={9}
                stroke="#006963"
                strokeWidth="1.5"
                fill="none"
              />
            )}
          </g>
        ))}
        <text x={238} y={171} textAnchor="middle">
          {t('指定位置（前 → 後）', 'Station · nose to tail')}
        </text>
      </svg>
      <div className="pl-trials">
        <div className="pl-row pl-sub">
          <span>#</span>
          <span>{t('指定位置', 'Station')}</span>
          <span>{t('迎角', 'Angle')}</span>
          <span>{t('モーメント', 'Moment')} N·m</span>
        </div>
        {points.map((q) => (
          <button
            key={q.index}
            className="pl-row"
            data-place-trial={q.index}
            aria-pressed={q.index === index}
            onClick={() => change(q.index)}
          >
            <span>
              {q.index + 1}
              {accepted(r, q.index) ? ' ✓' : ''}
            </span>
            <span>{q.stationPct.toFixed(3)}%</span>
            <span>{q.angle.toFixed(4)}°</span>
            <span>{signed(q.pitchCgNm, 5)}</span>
          </button>
        ))}
      </div>
      <p>
        {t(
          '指定位置は機体形状の前端が0%、後端が100%。許容範囲は',
          'Stations run from nose (0%) to tail (100%). Tolerance',
        )}{' '}
        ±{fmt(target, 4)} N·m{t('です。', '.')}
      </p>
    </div>
  )
}

export function HeatChart({ item: r, index, t }: { item: Case; index: number; t: T }) {
  const traceRows = r.records[index].heat
  const secs = r.positions[index].thermalSeconds
  const atCruise = traceRows.findIndex((row) => Math.abs(row[0] - secs) < 1e-6)
  const [sample, seek] = useState(atCruise)
  const step = Math.max(0, Math.min(traceRows.length - 1, sample))
  const row = traceRows[step]
  const lines: [
    [number, string, string],
    [number, string, string],
    [number, string, string],
    [number, string, string],
  ] = [
    [1, t('電池', 'Cells'), '#ae4910'],
    [2, t('接触部', 'Contact'), '#006f65'],
    [3, t('機体平均', 'Solid mean'), '#2c5ab1'],
    [6, t('外気', 'Ambient'), '#5f7080'],
  ]
  let hi = -Infinity,
    lo = Infinity
  for (const row of traceRows) {
    hi = Math.max(hi, row[1], row[2], row[3], row[6])
    lo = Math.min(lo, row[1], row[2], row[3], row[6])
  }
  hi = Math.ceil(hi + 0.1)
  lo = Math.floor(lo - 0.1)
  const end = traceRows.at(-1)![0]
  const x = (s: number) => 42 + (384 * s) / end
  const y = (c: number) => 28 + (110 * (hi - c)) / (hi - lo)
  const peak = traceRows.reduce((best, p, j) => (p[1] > traceRows[best][1] ? j : best), 0)
  const title = t('飛行中と着陸後の温度', 'In-flight and post-flight temperatures')
  return (
    <div className="pl-chart pl-heat">
      <div className="pl-heading">
        <h3>{title}</h3>
        <b>{(row[0] / 60).toFixed(2)} min</b>
      </div>
      <svg viewBox="0 0 455 167" role="img" aria-label={title}>
        <text x={7} y={14}>
          °C
        </text>
        {tri(hi, lo).map((v) => (
          <g key={v}>
            <path className="pl-rule" d={'M42 ' + y(v) + 'H426'} />
            <text textAnchor="end" x={33} y={y(v) + 4}>
              {v}
            </text>
          </g>
        ))}
        {tri(end, 0).map((v) => (
          <text key={v} textAnchor={v === end ? 'end' : 'middle'} x={x(v)} y={156}>
            {+(v / 60).toFixed(1)}
          </text>
        ))}
        <text x={454} textAnchor="end" y={156}>
          min
        </text>
        <line x1={x(secs)} x2={x(secs)} y1={19} y2={139} className="pl-zero" />
        <text x={x(secs)} y={13} textAnchor={secs / end > 0.83 ? 'end' : 'middle'}>
          {t('巡航終了', 'End cruise')}
        </text>
        {lines.map(([j, , color]) => (
          <polyline
            key={j}
            points={traceRows.map((p) => x(p[0]) + ',' + y(p[j])).join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={j === 1 ? 2.4 : 1.7}
            strokeDasharray={j === 6 ? '4 4' : undefined}
          />
        ))}
        <line x1={x(row[0])} x2={x(row[0])} y1={22} y2={140} stroke="#122f47" strokeWidth="1.5" />
        {lines.map(([j, , color]) => (
          <circle
            key={j}
            cx={x(row[0])}
            cy={y(row[j])}
            r={3.8}
            fill={color}
            stroke="white"
            strokeWidth="1.3"
          />
        ))}
      </svg>
      <input
        type="range"
        data-place-time
        style={
          {
            '--pct': (100 * step) / (traceRows.length - 1) + '%',
            '--track': '#c6d8dd',
          } as CSSProperties
        }
        min={0}
        max={traceRows.length - 1}
        value={step}
        onChange={(e) => seek(+e.target.value)}
        aria-label={t('温度履歴の時刻', 'Thermal history time')}
        aria-valuetext={(row[0] / 60).toFixed(2) + ' min'}
      />
      <div className="pl-readings" data-place-readings>
        {lines.map(([j, label, color]) => (
          <div key={j}>
            <span>
              <i style={{ background: color }} />
              {label}
            </span>
            <b>{row[j].toFixed(2)}°C</b>
          </div>
        ))}
      </div>
      <div className="pl-controls">
        <button data-place-peak onClick={() => seek(peak)}>
          {t('電池最高温度', 'Cell peak')}
        </button>
        <button data-place-end onClick={() => seek(atCruise)}>
          {t('巡航終了', 'End cruise')}
        </button>
        <button data-place-heat onClick={() => trace(r, index)}>
          {t('温度履歴 CSV', 'History CSV')}
        </button>
      </div>
      <p>
        {t('発熱', 'Heat input')} {(row[7] / 1000).toFixed(3)} kW ·{' '}
        {t('機体の最低 / 最高', 'Solid min / max')} {row[4].toFixed(2)} / {row[5].toFixed(2)}°C
        <br />
        {t(
          '時刻を動かしても、上の3D表示は巡航終了時の状態です。',
          'The 3D fields stay at the end of cruise as you move the time slider.',
        )}
      </p>
    </div>
  )
}
