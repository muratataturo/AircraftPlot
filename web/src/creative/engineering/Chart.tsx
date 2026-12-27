import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { T } from '../types'
import type { Data } from './types'
import { fmt } from './format'

export type Line = [key: string, title: string, color?: string]
const palette = ['var(--en-line)', 'var(--en-orange)', 'var(--en-blue)']
const pos = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export function Chart({
  t,
  rows,
  x,
  xTitle,
  yTitle,
  lines,
  limit,
  limitLabel,
  initial,
  cursor,
  onCursor,
  fromZero = false,
}: {
  t: T
  rows: Data[]
  x: string
  xTitle: string
  yTitle: string
  lines: Line[]
  limit?: number
  limitLabel?: string
  initial?: number
  cursor?: number
  onCursor?: (index: number) => void
  fromZero?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(560)
  const [focus, focusAt] = useState<number | null>(null)
  const set = onCursor ?? focusAt
  useLayoutEffect(() => {
    const el = container.current!
    const update = () => resize(Math.max(238, Math.round(el.clientWidth)))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  if (!rows.length) return null
  const values = rows.flatMap((r) => lines.map(([key]) => r[key]))
  const xs = rows.map((r) => r[x])
  const xmin = Math.min(...xs),
    xmax = Math.max(...xs)
  const ymin = Math.min(...values, limit ?? Infinity, fromZero ? 0 : Infinity)
  const ymax = Math.max(...values, limit ?? -Infinity, fromZero ? 0 : -Infinity)
  const span = ymax - ymin
  const pad = span < 1e-9 ? Math.max(1, Math.abs(ymax) * 0.07) : span * 0.11
  const min = ymin - pad,
    max = ymax + pad
  const H = width < 460 ? 208 : 238
  const left = width < 460 ? 53 : 64,
    right = width - 22,
    top = 11,
    bottom = H - 25
  const X = (n: number) =>
    left + (right - left) * (xmax === xmin ? 0.5 : (n - xmin) / (xmax - xmin))
  const Y = (n: number) => bottom - ((bottom - top) * (n - min)) / (max - min)
  const index = pos(cursor ?? focus ?? initial ?? rows.length - 1, 0, rows.length - 1)
  const row = rows[index]
  const selected = X(row[x])
  const ticks = width > 430 ? 5 : 3
  const small = (n: number) =>
    Math.abs(n) >= 1e6 ? n.toExponential(1) : fmt(n, Math.abs(n) > 100 ? 0 : 2)
  const pick = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - box.left) * width) / box.width,
      py = ((event.clientY - box.top) * H) / box.height
    let best = Infinity,
      at = 0
    rows.forEach((r, i) => {
      // Include both coordinates so load and unload branches can be probed separately.
      const dist = (X(r[x]) - px) ** 2 + Math.min(...lines.map(([k]) => (Y(r[k]) - py) ** 2))
      if (dist < best) {
        at = i
        best = dist
      }
    })
    set(at)
  }
  return (
    <div className="en-chart" ref={container}>
      <div className="en-chart-head">
        <span>{yTitle}</span>
        <span>{xTitle}</span>
      </div>
      <svg
        className="en-plot"
        role="img"
        aria-label={yTitle + ' · ' + xTitle}
        width="100%"
        height={H}
        viewBox={'0 0 ' + width + ' ' + H}
        onPointerDown={pick}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons === 1) pick(e)
        }}
      >
        {Array.from({ length: 5 }, (_, i) => {
          const value = span < 1e-9 ? max - (i * (max - min)) / 4 : ymax - (i * span) / 4
          const y = Y(value)
          return (
            <g key={i}>
              <line x1={left} y1={y} x2={right} y2={y} className="en-gridline" />
              <text x={left - 7} y={y + 4} textAnchor="end">
                {small(value)}
              </text>
            </g>
          )
        })}
        {Array.from({ length: xmax === xmin ? 1 : ticks + 1 }, (_, i) => {
          const v = xmin + ((xmax - xmin) * i) / ticks,
            px = X(v)
          return (
            <g key={i}>
              <line x1={px} y1={top} x2={px} y2={bottom} className="en-gridline" />
              <text x={px} y={H - 6} textAnchor={px === right ? 'end' : 'middle'}>
                {small(v)}
              </text>
            </g>
          )
        })}
        {min < 0 && max > 0 && (
          <line
            x1={left}
            y1={Y(0)}
            x2={right}
            y2={Y(0)}
            stroke="var(--muted)"
            strokeDasharray="3 4"
          />
        )}
        {limit != null && (
          <line
            x1={left}
            x2={right}
            y1={Y(limit)}
            y2={Y(limit)}
            stroke="var(--warn)"
            strokeDasharray="6 4"
            strokeWidth="1.6"
          />
        )}
        {lines.map(([k, , color], i) => (
          <polyline
            key={k}
            points={rows.map((r) => X(r[x]) + ',' + Y(r[k])).join(' ')}
            fill="none"
            stroke={color ?? palette[i]}
            strokeWidth={i ? 1.9 : 2.6}
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={i === 2 ? '5 4' : undefined}
          />
        ))}
        <line
          x1={selected}
          x2={selected}
          y1={top}
          y2={bottom}
          stroke="var(--muted)"
          strokeDasharray="3 3"
        />
        {lines.map(([k, , color], i) => (
          <circle
            key={k}
            cx={selected}
            cy={Y(row[k])}
            fill={color ?? palette[i]}
            stroke="var(--paper)"
            strokeWidth={1.7}
            r="4.4"
          />
        ))}
      </svg>
      <div className="en-chart-legend">
        {lines.map(([k, label, color], i) => (
          <span key={k}>
            <i style={{ background: color ?? palette[i] }} />
            {label} <b>{fmt(row[k], 4)}</b>
          </span>
        ))}
        {limit != null && (
          <span className="en-limit">
            {limitLabel ?? t('上限', 'Limit')} {fmt(limit)}
          </span>
        )}
      </div>
      <div className="en-scrub">
        <button
          type="button"
          onClick={() => set(index - 1)}
          disabled={index === 0}
          aria-label={t('前の点', 'Previous point')}
        >
          <ArrowLeft />
        </button>
        <input
          type="range"
          min={0}
          max={rows.length - 1}
          step={1}
          value={index}
          aria-label={t('グラフ上の点を選択', 'Select a point on the chart')}
          aria-valuetext={xTitle + ' ' + fmt(row[x], 5)}
          style={
            { '--pct': (index / Math.max(1, rows.length - 1)) * 100 + '%' } as React.CSSProperties
          }
          onChange={(e) => set(e.target.valueAsNumber)}
        />
        <button
          type="button"
          onClick={() => set(index + 1)}
          disabled={index >= rows.length - 1}
          aria-label={t('次の点', 'Next point')}
        >
          <ArrowRight />
        </button>
        <span>
          {xTitle} <b>{fmt(row[x], 5)}</b>
        </span>
      </div>
    </div>
  )
}
