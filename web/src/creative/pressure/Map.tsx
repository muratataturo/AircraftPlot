import { useEffect, useMemo, useRef } from 'react'
import { useArtifact } from '../artifacts'
import type { Translator } from '../../common'
import type { Settings, Sample, Tap, Study, Select } from './model'
import { slotFor, percent } from './model'
import { overlay, wall, render, type Marker } from './wall'
type Props = {
  data: Study
  c: Sample
  t: Translator
  rows: Tap[][]
  state: Settings
  choose: Select
}

export function WallView({ data, c, t, rows, state, choose }: Props) {
  const { bytes, error, retry } = useArtifact('pressure', c.wall)
  const raw = useMemo(() => (bytes ? wall(bytes) : null), [bytes])
  const layer = useRef<HTMLCanvasElement>(null)
  const marks = useRef<Marker[]>([])
  const view = useRef<HTMLCanvasElement>(null)
  const { tilt, wing, side, delta } = state
  useEffect(() => {
    const canvas = view.current
    if (!canvas || !raw) return
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const r = Math.min(2.3, Math.max(1.25, devicePixelRatio))
      canvas.width = Math.round(rect.width * r)
      canvas.height = Math.round(rect.height * r)
      render(canvas, raw, { tilt, wing, side, delta })
      canvas.dataset.cpReady = 'true'
    }
    const observer = new ResizeObserver(resize)
    resize()
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [tilt, wing, side, delta, raw])
  useEffect(() => {
    const canvas = layer.current
    if (!canvas || !raw) return
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const r = Math.min(2.3, Math.max(1.25, devicePixelRatio))
      canvas.width = Math.round(rect.width * r)
      canvas.height = Math.round(rect.height * r)
      const g = canvas.getContext('2d')!
      marks.current = overlay(
        g,
        state,
        c.profiles,
        rows,
        data.layout.map((r) => r.y),
      )
    }
    const observer = new ResizeObserver(resize)
    resize()
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [state, c, data, rows, raw])
  const station = data.layout[state.station]
  return (
    <div className="cp-card cp-map">
      <div className="cp-label">
        <h3>{t('翼面の圧力', 'Surface pressure')}</h3>
        <div className="cp-pills">
          {(['upper', 'lower'] as const).map((s) => (
            <button
              key={s}
              data-cp-side={s}
              aria-pressed={side === s}
              onClick={() => choose({ side: s })}
            >
              {s === 'upper' ? t('上面', 'Upper') : t('下面', 'Lower')}
            </button>
          ))}
        </div>
      </div>
      <div className="cp-bar">
        <div className="cp-pills">
          <button data-cp-errors onClick={() => choose({ delta: true })} aria-pressed={delta}>
            {t('測点の差', 'Tap error')}
          </button>
          <button data-cp-wall onClick={() => choose({ delta: false })} aria-pressed={!delta}>
            {t('計算した圧力', 'CFD pressure')}
          </button>
        </div>
        <button data-cp-area aria-pressed={!wing} onClick={() => choose({ wing: !wing })}>
          {t('全機', 'Full span')}
        </button>
        <button data-cp-tilt aria-pressed={tilt} onClick={() => choose({ tilt: !tilt })}>
          {t('斜視', 'Oblique')}
        </button>
      </div>
      <div className="cp-viewport" data-wing={wing}>
        {raw ? (
          <>
            <canvas
              data-cp-surface
              ref={view}
              role="img"
              aria-label={
                (delta
                  ? t('圧力差を表示する3D格子', '3D mesh with pressure differences')
                  : t('圧力係数の3D分布', '3D pressure coefficient field')) +
                ' · ' +
                c.level +
                ' · η ' +
                station.eta
              }
            />
            <canvas
              data-cp-overlay
              ref={layer}
              aria-hidden="true"
              onClick={(event) => {
                const canvas = event.currentTarget
                const rect = canvas.getBoundingClientRect()
                const x = ((event.clientX - rect.left) * canvas.width) / rect.width,
                  y = ((event.clientY - rect.top) * canvas.height) / rect.height
                let best = Infinity,
                  hit: Tap | undefined
                for (const p of marks.current) {
                  const r = Math.hypot(x - p.x, y - p.y)
                  if (r < best) {
                    best = r
                    hit = p.tap
                  }
                }
                if (hit && best < (32 * canvas.width) / rect.width) choose(slotFor(hit))
              }}
            />
          </>
        ) : error ? (
          <button data-cp-retry onClick={retry}>
            {t('3Dの圧力を再読込', 'Reload 3D pressure')}
          </button>
        ) : (
          <p role="status">{t('翼面の照合中…', 'Checking the wall mesh…')}</p>
        )}
        <b className="cp-stamp">η {station.eta.toFixed(3)}</b>
        <span className="cp-axis">
          {tilt ? (side === 'upper' ? '↙' : '↖') : side === 'upper' ? '↓' : '↑'} {t('流れ', 'Flow')}
        </span>
      </div>
      <div className="cp-key">
        <span>{delta ? 'ΔCp' : 'Cp'}</span>
        <span>{delta ? '≤ −0.75' : '−1.4'}</span>
        <i data-difference={delta} />
        <span>{delta ? '≥ +0.75' : '+0.8'}</span>
      </div>
      <p>
        {delta
          ? t(
              '丸印の色は計算値から風洞の値を引いた差です。測点間の値は推定しません。',
              'Each dot shows CFD minus tunnel Cp. No errors are inferred between taps.',
            )
          : t(
              '壁面の計算値です。上下を切り替えても色の範囲は同じです。',
              'Solver wall values on a fixed scale for both surfaces.',
            )}
      </p>
      <div className="cp-span">
        {data.layout.map((r, index) => (
          <button
            key={r.eta}
            aria-pressed={state.station === index}
            data-cp-station={r.eta.toFixed(3)}
            onClick={() => choose({ station: index })}
          >
            {percent(r.eta)}
          </button>
        ))}
      </div>
      <small>
        {t(
          '半翼幅に対する位置。測点の座標は公表図の値を使用。',
          'Position along the semispan. Cuts use published tap coordinates.',
        )}
      </small>
    </div>
  )
}
