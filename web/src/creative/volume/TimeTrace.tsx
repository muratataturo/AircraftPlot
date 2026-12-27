import { useId, useMemo, type CSSProperties } from 'react'
import type { T } from '../types'

type Trace = {
  name: string
  values: number[]
}
type Props = {
  t: T
  unit: string
  endMs: number
  widthMs: number
  series: Trace[]
  cursor: number
  show: (step: number) => void
}

const number = (v: number) =>
  v === 0 ? '0' : Math.abs(v) < 0.0001 ? v.toExponential(3) : String(+v.toPrecision(5))

export function TimeTrace({ t, series, unit, endMs, widthMs, cursor, show }: Props) {
  const id = useId()
  const steps = series[0].values.length - 1
  const left = 14,
    width = 516,
    floor = 168
  const x = (i: number) => left + (width * i) / steps
  const { paths, lo, hi, y } = useMemo(() => {
    let lo = 0,
      hi = 0
    for (const { values } of series) {
      for (const v of values) {
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    const y = (v: number) => floor - ((floor - 14) * (v - lo)) / (hi - lo || 1)
    return {
      paths: series.map(
        ({ values }) =>
          'M' + values.map((v, i) => x(i).toFixed(2) + ',' + y(v).toFixed(2)).join('L'),
      ),
      lo,
      hi,
      y,
    }
  }, [series, steps])
  const active = (cursor * endMs) / steps
  const label = t('時刻', 'Time')
  const change = (svg: SVGSVGElement, x: number) => {
    const rect = svg.getBoundingClientRect()
    const pos = ((544 * (x - rect.left)) / rect.width - left) / width
    show(Math.round(Math.max(0, Math.min(1, pos)) * steps))
  }
  return (
    <div className="pu-trace">
      <div className="pu-readings" data-pulse-readings>
        {series.map((s, i) => (
          <div key={s.name}>
            <span>
              <i className={'pu-key pu-key-' + i} />
              {s.name}
            </span>
            <strong>
              {number(s.values[cursor])} {unit}
            </strong>
          </div>
        ))}
      </div>
      <div className="pu-scale">
        <span>
          {number(hi)} {unit}
        </span>
        <span>
          {t('加振区間', 'Pulse')} 0–{number(widthMs)} ms
        </span>
      </div>
      <svg
        viewBox="0 0 544 182"
        width="100%"
        aria-hidden="true"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          change(e.currentTarget, e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) change(e.currentTarget, e.clientX)
        }}
      >
        <rect x={left} y={3} width={(width * widthMs) / endMs} height={176} className="pu-window" />
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <line
            key={r}
            x1={left}
            x2={left + width}
            y1={y(lo + (hi - lo) * r)}
            y2={y(lo + (hi - lo) * r)}
            className="pu-lines"
          />
        ))}
        <line x1={left} x2={left + width} y1={y(0)} y2={y(0)} className="pu-zero" />
        {paths.map((path, i) => (
          <path key={i} d={path} className={'pu-wave pu-wave-' + i} />
        ))}
        <line x1={x(cursor)} x2={x(cursor)} y1={2} y2={179} className="pu-cursor" />
        {series.map((s, i) => (
          <circle
            key={i}
            cx={x(cursor)}
            cy={y(s.values[cursor])}
            r={4}
            className={'pu-dot pu-dot-' + i}
          />
        ))}
      </svg>
      <div className="pu-scale">
        <span>
          {number(lo)} {unit}
        </span>
        <span>0–{number(endMs)} ms</span>
      </div>
      <label htmlFor={id} className="pu-control">
        <span>
          {label} <b>{number(active)} ms</b>
        </span>
        <input
          id={id}
          data-pulse-cursor
          style={{ '--pct': (100 * cursor) / steps + '%' } as CSSProperties}
          type="range"
          min={0}
          max={steps}
          value={cursor}
          aria-valuetext={number(active) + ' ms'}
          onChange={(e) => show(e.currentTarget.valueAsNumber)}
        />
      </label>
    </div>
  )
}
