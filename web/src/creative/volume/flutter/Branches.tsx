import { useMemo, type CSSProperties } from 'react'
import type { Translator } from '../../../common'
import study from '../../../generated/flutter.json'
import { ref, type Pole, psi } from './data'

type Props = {
  t: Translator
  branch: number
  point: Pole
  path: Pole[]
  field: 'hz' | 'growth'
  onChange: (branch: number, step: number, field: 'hz' | 'growth') => void
}

export function Branches({ t, branch, point, path, field, onChange }: Props) {
  const pressures = study.model.pressurePa
  const last = path.length - 1
  const stop = pressures[pressures.length - 1]
  const grow = field === 'growth'
  const unit = grow ? 's⁻¹' : 'Hz'
  const x = (pa: number) => 8 + (424 * pa) / stop
  const { lo, hi, y, curve } = useMemo(() => {
    const values = path.map((p) => p[field])
    const min = Math.min(...values),
      max = Math.max(...values)
    const margin = Math.max(0.000001, (max - min) * 0.1)
    const hi = max + margin,
      lo = grow ? min - margin : Math.max(0, min - margin)
    const y = (v: number) => 134 - (124 * (v - lo)) / (hi - lo)
    return {
      lo,
      hi,
      y,
      curve:
        'M' + path.map((p) => x(p.pressure).toFixed(2) + ',' + y(p[field]).toFixed(2)).join('L'),
    }
  }, [field, path, stop, grow])
  const show = (step: number) => onChange(branch, step, field)
  const change = (svg: SVGSVGElement, clientX: number) => {
    const r = svg.getBoundingClientRect()
    const j = Math.round(
      ((((clientX - r.left) * 440) / r.width - 8) / 424) * (pressures.length - 1),
    )
    show(Math.max(0, Math.min(last, j)))
  }
  const text = (a: number) =>
    Math.abs(a) < 1e-3 && a !== 0 ? a.toExponential(2) : String(+a.toFixed(4))
  const growth = t('増幅率', 'Growth rate'),
    frequency = t('振動数', 'Frequency')
  const critical = branch === ref.branch
  return (
    <div className="fl-path">
      <div className="fl-controls">
        <label>
          <span>{t('無風時のモード', 'Dry mode')}</span>
          <select
            data-fl-branch
            value={branch}
            onChange={(e) => onChange(+e.target.value, point.step, field)}
          >
            {study.structure.modes.map((m) => (
              <option key={m.mode} value={m.mode}>
                {m.mode} · {m.frequencyHz.toFixed(3)} Hz
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('縦軸', 'Vertical axis')}</span>
          <select
            data-fl-metric
            value={field}
            onChange={(e) =>
              onChange(branch, point.step, e.target.value === 'hz' ? 'hz' : 'growth')
            }
          >
            <option value="growth">{growth} · s⁻¹</option>
            <option value="hz">{frequency} · Hz</option>
          </select>
        </label>
      </div>
      <div className="fl-curve">
        <div className="fl-axis">
          <span>
            {text(hi)} {unit}
          </span>
          {critical && (
            <span>
              {t('境界', 'Onset')} · {psi(ref.pressurePa).toFixed(3)} psi
            </span>
          )}
        </div>
        <svg
          viewBox="0 0 440 144"
          width="100%"
          preserveAspectRatio="none"
          aria-hidden="true"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            change(e.currentTarget, e.clientX)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) change(e.currentTarget, e.clientX)
          }}
        >
          {grow && (
            <rect x={8} width={424} y={5} height={Math.max(0, y(0) - 5)} className="fl-gain" />
          )}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <path key={t} d={'M' + x(t * stop) + ' 5v134'} className="fl-guide" />
          ))}
          {grow && <path d={'M8 ' + y(0) + 'h424'} className="fl-zero" />}
          {critical && <path d={'M' + x(ref.pressurePa) + ' 5v134'} className="fl-onset" />}
          {last < pressures.length - 1 && (
            <rect
              x={x(path[last].pressure)}
              width={432 - x(path[last].pressure)}
              y={5}
              height={134}
              className="fl-missing"
            />
          )}
          <path d={curve} className="fl-series" />
          <path d={'M' + x(point.pressure) + ' 5v134'} className="fl-cursor" />
          <circle cx={x(point.pressure)} cy={y(point[field])} r="5" />
        </svg>
        <div className="fl-axis">
          <span>
            {text(lo)} {unit}
          </span>
          <span>
            {t('動圧', 'Dynamic pressure')} · 0–{psi(stop).toFixed(2)} psi
          </span>
        </div>
      </div>
      <label className="fl-range">
        <span>
          {t('動圧', 'Dynamic pressure')} · {(point.pressure / 1000).toFixed(2)} kPa{' '}
          <b>{psi(point.pressure).toFixed(3)} psi</b>
        </span>
        <input
          data-fl-step
          type="range"
          style={{ '--pct': (100 * point.step) / last + '%' } as CSSProperties}
          min={0}
          max={last}
          value={point.step}
          onChange={(e) => show(+e.target.value)}
        />
      </label>
      <div className="fl-buttons">
        <button type="button" onClick={() => onChange(ref.branch, ref.bracket[0], 'growth')}>
          {t('境界の直前', 'Before onset')}
        </button>
        <button type="button" onClick={() => onChange(ref.branch, ref.bracket[1], 'growth')}>
          {t('境界の直後', 'After onset')}
        </button>
      </div>
      <div className="fl-facts" data-fl-pole>
        <div>
          <span>{frequency}</span>
          <strong>{point.hz.toFixed(4)} Hz</strong>
        </div>
        <div data-rising={point.growth > 0}>
          <span>{growth}</span>
          <strong>
            {point.growth > 0 ? '+' : ''}
            {text(point.growth)} s⁻¹
          </strong>
        </div>
        <div>
          <span>{t('減衰比', 'Damping')}</span>
          <strong>{text(point.decay * 100)}%</strong>
        </div>
      </div>
      <p className="ex-crm-note">
        {point.growth > 0
          ? t('増幅します。', 'Amplitude grows.')
          : point.growth < 0
            ? t('減衰します。', 'Amplitude decays.')
            : t('無風で構造減衰はゼロです。', 'Zero dry damping at rest.')}{' '}
        {t(
          '図は基準設計です。3D表示では振幅を固定しています。',
          'Reference design. The animation keeps the amplitude fixed.',
        )}
      </p>
      {last < pressures.length - 1 && (
        <p className="fl-gap" data-fl-gap>
          {t('灰色の範囲では同じ解を追跡できず、', 'Tracking stopped at ')}
          {psi(path[last].pressure).toFixed(3)}{' '}
          {t('psiで線を止めました。', 'psi. No data in gray.')}
        </p>
      )}
    </div>
  )
}
