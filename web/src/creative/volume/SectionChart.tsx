import { useMemo, useState, type CSSProperties } from 'react'
import { Download } from 'lucide-react'
import { csv } from '../../common'
import type { T } from '../types'
import type { Mesh } from './inputs'
import { cutColumns, spanCuts, type Cut } from './sections'
import './sections.css'

type Metric = 'zMm' | 'twistDeg' | 'fitRmsMm' | 'areaM2'
const number = (n: number) =>
  Math.abs(n) > 0 && (Math.abs(n) < 1e-4 || Math.abs(n) > 1e5)
    ? n.toExponential(2)
    : Number(n.toPrecision(5)).toString()
const axis = (n: number) => Number(n.toPrecision(3)).toString()

export function SectionChart({ t, cuts }: { t: T; cuts: Cut[] }) {
  const [key, measure] = useState<Metric>('zMm')
  const [index, move] = useState(30)
  const metrics: [Metric, string, string][] = [
    ['zMm', t('上向き変位', 'Vertical displacement'), 'mm'],
    ['twistDeg', t('断面の回転角', 'Section rotation'), '°'],
    ['fitRmsMm', t('剛体近似の誤差', 'Rigid fit RMS'), 'mm'],
    ['areaM2', t('初期断面積', 'Reference area'), 'm²'],
  ]
  const [, title, unit] = metrics.find((m) => m[0] === key)!
  const sides = [
    { id: 'left', name: t('左 · −y', 'Left · −y'), color: '#69e4d7' },
    { id: 'right', name: t('右 · +y', 'Right · +y'), color: '#ffbb77' },
  ].map((s) => ({
    ...s,
    rows: cuts.filter((r) => r.side === s.id).sort((a, b) => a.etaPct - b.etaPct),
  }))
  const where = sides[0].rows[index].etaPct
  const values = cuts.map((r) => r[key])
  let lo = Math.min(0, ...values),
    hi = Math.max(0, ...values)
  if (lo === hi) {
    lo = -1
    hi = 1
  }
  const x = (eta: number) => 67 + (396 * (eta - 20)) / 79,
    y = (v: number) => 21 + (151 * (hi - v)) / (hi - lo)
  return (
    <div className="section-curve" data-cut-chart>
      <div className="sc-head">
        <select
          aria-label={t('断面の表示量', 'Section quantity')}
          data-cut-metric
          value={key}
          onChange={(e) => measure(e.target.value as Metric)}
        >
          {metrics.map(([k, name, symbol]) => (
            <option key={k} value={k}>
              {name} · {symbol}
            </option>
          ))}
        </select>
        <b>η = {where}%</b>
      </div>
      <svg
        viewBox="0 0 485 207"
        role="img"
        aria-label={title + ' · ' + t('半幅に沿った左右の比較', 'Left and right vs. semispan')}
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const px = ((e.clientX - box.left) * 485) / box.width
          const rows = sides[0].rows
          move(
            rows.reduce(
              (i, r, j) => (Math.abs(x(r.etaPct) - px) < Math.abs(x(rows[i].etaPct) - px) ? j : i),
              0,
            ),
          )
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => {
          const n = lo + (i * (hi - lo)) / 4
          return (
            <g key={i}>
              <line x1="67" x2="463" y1={y(n)} y2={y(n)} stroke="#375267" />
              <text x="59" y={y(n) + 4} textAnchor="end">
                {axis(n)}
              </text>
            </g>
          )
        })}
        {[20, 40, 60, 80, 99].map((v) => (
          <text key={v} x={x(v)} y="196" textAnchor="middle">
            {v}%
          </text>
        ))}
        <line x1="67" x2="463" y1={y(0)} y2={y(0)} stroke="#87a5b6" />
        <line x1={x(where)} x2={x(where)} y1={15} y2={178} stroke="#aac6dc" strokeDasharray="3 3" />
        {sides.map((side, i) => (
          <g key={side.id}>
            <polyline
              fill="none"
              stroke={side.color}
              strokeWidth="2.6"
              strokeDasharray={i ? '7 5' : 'none'}
              points={side.rows.map((r) => x(r.etaPct) + ',' + y(r[key])).join(' ')}
            />
            <circle
              r={i ? 3.8 : 5.6}
              fill={i ? side.color : '#11283b'}
              stroke={side.color}
              strokeWidth="2.2"
              cx={x(where)}
              cy={y(side.rows[index][key])}
            />
          </g>
        ))}
      </svg>
      <label>
        <span>{t('半幅に対する位置', 'Station on semispan')}</span>
        <input
          type="range"
          data-cut-station
          style={
            {
              '--pct': 100 * (index / Math.max(1, sides[0].rows.length - 1)) + '%',
            } as CSSProperties
          }
          min="0"
          max={sides[0].rows.length - 1}
          value={index}
          step="1"
          aria-valuetext={where + '%'}
          onChange={(e) => move(e.target.valueAsNumber)}
        />
      </label>
      <div aria-live="polite" className="sc-values" data-cut-values>
        {sides.map((s) => (
          <div key={s.id} style={{ color: s.color }}>
            <span>{s.name}</span>
            <b>
              {number(s.rows[index][key])} {unit}
            </b>
          </div>
        ))}
      </div>
      <small>
        {t('右 − 左', 'Right − left')}{' '}
        <b>
          {number(sides[1].rows[index][key] - sides[0].rows[index][key])} {unit}
        </b>
      </small>
    </div>
  )
}

export function SectionPanel({
  t,
  fields,
  id,
  step,
}: {
  t: T
  fields: Mesh
  id: string
  step?: number
}) {
  const [open, show] = useState(false)
  const rows = useMemo(() => {
    if (!open) return undefined
    try {
      return spanCuts(fields)
    } catch {
      return null
    }
  }, [fields, open])
  return (
    <details
      className="vl-panel vl-evidence"
      data-sections
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary>
        {t('曲げとねじれ · 左右82断面', 'Bending and twist · 82 sections')}
        {step && ' · ' + t('段階 ', 'Step ') + step}
      </summary>
      {rows && (
        <>
          <SectionChart cuts={rows} t={t} />
          <p>
            {t(
              '現在のTET4解を初期形状のy断面で積分します。左右の端の中点から半幅の20〜99%で、切断した全ての部材を含みます。値は変形表示の倍率に依存しません。',
              'Integrals use the current TET4 solution on the original y sections. Cuts at 20–99% of each half-span from the lateral midpoint include every intersected component. Display magnification has no effect.',
            )}
          </p>
          <p>
            {t(
              '回転角は断面のx–z平面で面積重み付きの剛体回転を当てはめた値です。前縁が上がる向きが正です。誤差はその近似からのずれの二乗平均平方根です。迎角とは異なります。',
              'Section angle fits an area-weighted rigid rotation in the x–z plane, positive leading edge up. RMS measures the departure from that fit. This is a structural angle, separate from incidence.',
            )}
          </p>
          <div className="vl-downloads">
            <button
              data-cut-download
              onClick={() =>
                csv(
                  [[...cutColumns], ...rows.map((row) => cutColumns.map((k) => row[k]))],
                  id + '-sections',
                )
              }
            >
              <Download />
              {t('断面の全データ', 'All sections')} CSV
            </button>
          </div>
        </>
      )}
      {rows === null && (
        <p role="status">
          {t(
            '切断面が空、または断面の回転を決められません。',
            'Missing section area or undefined rigid fit.',
          )}
        </p>
      )}
    </details>
  )
}
