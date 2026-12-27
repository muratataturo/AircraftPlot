import { useEffect, useMemo, useRef, useState } from 'react'
import type { Translator } from '../../common'
import { draw, shade, diverge, palette } from './raster'
import { format, type View, type Station, type Cut } from './model'

export function Aircraft({
  v,
  u,
  t,
  idx,
  rows,
  select,
  limit,
}: {
  v: View
  u: Float32Array
  t: Translator
  idx: number
  rows: Station[]
  select: (idx: number) => void
  limit: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const span = useRef<Float32Array | null>(null)
  const prior = useRef<
    { x: number; y: number; yaw: number; pitch: number; id: number } | undefined
  >(undefined)
  const [pose, rotate] = useState({ pitch: 30, yaw: 38, scale: 80 })
  const row = rows[idx]
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const size = () => {
      const { width, height } = c.getBoundingClientRect()
      if (!width || !height) return
      const dpr = Math.min(2, Math.max(1.3, devicePixelRatio), 2400 / width, 1400 / height)
      c.width = Math.round(width * dpr)
      c.height = Math.round(height * dpr)
      span.current = draw(c, v, u, row.yM, limit, pose)
      c.dataset.drawn = 'true'
    }
    const res = new ResizeObserver(size)
    res.observe(c)
    size()
    return () => res.disconnect()
  }, [v, u, pose, row, limit])
  const label = t('変位の大きさ', 'Displacement magnitude')
  return (
    <div className="q-air">
      <div className="q-view">
        <canvas
          style={{ width: '100%', height: 'var(--q-canvas-height,300px)' }}
          data-q-air
          ref={canvas}
          role="img"
          aria-label={label + ' · ' + t('機体全幅', 'Full span') + ' · η ' + row.eta}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            prior.current = {
              x: e.clientX,
              y: e.clientY,
              yaw: pose.yaw,
              pitch: pose.pitch,
              id: e.pointerId,
            }
          }}
          onPointerMove={(e) => {
            const p = prior.current
            if (!p || p.id !== e.pointerId) return
            const dx = e.clientX - p.x,
              dy = e.clientY - p.y
            if (Math.hypot(dx, dy) < 4) return
            rotate({
              ...pose,
              yaw: p.yaw + dx * 0.35,
              pitch: Math.min(90, Math.max(-80, p.pitch - dy * 0.35)),
            })
          }}
          onPointerCancel={() => {
            prior.current = undefined
          }}
          onPointerUp={(e) => {
            const p = prior.current
            prior.current = undefined
            if (
              !p ||
              p.id !== e.pointerId ||
              Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 4 ||
              !span.current
            )
              return
            const c = e.currentTarget,
              rc = c.getBoundingClientRect()
            const y =
              span.current[
                Math.floor(((e.clientY - rc.top) / rc.height) * c.height) * c.width +
                  Math.floor(((e.clientX - rc.left) / rc.width) * c.width)
              ]
            if (Math.abs(y) > 3.7)
              select(
                rows.reduce(
                  (best, r, i) => (Math.abs(r.yM - y) < Math.abs(rows[best].yM - y) ? i : best),
                  0,
                ),
              )
          }}
        />
        <span className="q-badge">
          {t('変形', 'Shape')} ×{pose.scale}
        </span>
        <div className="q-legend">
          <span>{label}</span>
          <i style={{ background: 'linear-gradient(90deg,' + palette.join(',') + ')' }} />
          <span>0</span>
          <span>{format(limit, 1)} mm</span>
        </div>
      </div>
      <div className="q-line">
        <div className="q-buttons">
          {[
            [38, 30, t('斜め', 'Oblique')],
            [0, 90, t('上', 'Plan')],
            [0, 0, t('正面', 'Front')],
          ].map(([y, p, label]) => (
            <button
              key={label}
              aria-pressed={pose.yaw === y && pose.pitch === p}
              onClick={() => rotate({ ...pose, yaw: +y, pitch: +p })}
            >
              {label}
            </button>
          ))}
        </div>
        <label>
          {t('変形倍率', 'Scale')}{' '}
          <select
            data-q-scale
            value={pose.scale}
            onChange={(e) => rotate({ ...pose, scale: +e.target.value })}
          >
            {[0, 1, 20, 40, 80, 160].map((x) => (
              <option key={x} value={x}>
                ×{x}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="q-note">
        {t(
          'ドラッグで回転。翼を選ぶと白線の位置で切ります。色は表面頂点の変位です。',
          'Drag to orbit. Select the wing to move the white section line. Color represents surface vertex displacement.',
        )}
      </p>
    </div>
  )
}

export function Section({
  v,
  stress,
  rows,
  idx,
  t,
  cut,
}: {
  v: View
  stress: Float32Array
  rows: Station[]
  idx: number
  t: Translator
  cut: Cut
}) {
  const [lines, set] = useState(true)
  const profile = useMemo(() => {
    const off = rows.slice(0, idx).reduce((a, r) => a + r.triangles, 0)
    const count = rows[idx].triangles
    const points = v.tiles.subarray(off * 6, (off + count) * 6)
    const xx = points.filter((_, k) => k % 2 === 0),
      zz = points.filter((_, k) => k % 2 === 1)
    const x = Math.min(...xx),
      z = Math.max(...zz),
      w = Math.max(...xx) - x,
      h = z - Math.min(...zz)
    const st = stress.subarray(off, off + count)
    const max = Math.max(...st),
      min = Math.min(...st)
    const limit = Math.max(Math.abs(max), Math.abs(min), 1)
    const sy = Math.min(2.5, (0.29 * w) / h)
    const paths = Array.from(st, (p, i) => {
      const coords = [0, 2, 4]
        .map((k) =>
          [
            ((points[6 * i + k] - x) * 500) / w,
            ((z - points[6 * i + k + 1]) * 500 * sy) / w + 75 - (h * 250 * sy) / w,
          ].join(','),
        )
        .join(' ')
      return { coords, color: shade(p, limit), p }
    })
    return { paths, limit, min, max, sy, w }
  }, [v, stress, idx, rows])
  return (
    <div className="q-section">
      <div className="q-line">
        <h3>
          σ<sub>yy</sub> <span>· {t('翼幅方向の応力', 'Spanwise stress')}</span>
        </h3>
        <label className="q-toggle">
          <input type="checkbox" checked={lines} onChange={(e) => set(e.target.checked)} />
          {t('要素境界', 'Edges')}
        </label>
      </div>
      <svg
        viewBox="-6 -8 512 170"
        role="img"
        data-q-stress
        aria-label={t('断面の応力分布', 'Stress distribution across the cut')}
      >
        {profile.paths.map((a, i) => (
          <polygon
            key={i}
            points={a.coords}
            fill={a.color}
            stroke={lines ? '#294960' : a.color}
            strokeWidth={lines ? 0.48 : 0.8}
            strokeLinejoin="round"
          >
            <title>σyy {format(a.p / 1e6, 5)} MPa</title>
          </polygon>
        ))}
      </svg>
      <div className="q-stressbar">
        <span>{t('圧縮', 'Compression')}</span>
        <span>MPa</span>
        <span>{t('引張', 'Tension')}</span>
        <i style={{ background: 'linear-gradient(90deg,' + diverge.join(',') + ')' }} />
        <b>−{format(profile.limit / 1e6, 3)}</b>
        <b>0</b>
        <b>+{format(profile.limit / 1e6, 3)}</b>
      </div>
      <p className="q-note">
        {t(
          '変形前の断面に各三角形の平均値を表示。厚さ方向',
          'Mean per triangle on the reference section. Thickness',
        )}{' '}
        ×{format(profile.sy, 1)} · {t('前縁は左', 'Leading edge at left')}
      </p>
      <div className="q-cells">
        <span>
          {t('断面積', 'Area')} <b>{format(cut.areaM2, 3)} m²</b>
        </span>
        <span>
          {t('鉛直変位の平均', 'Mean Δz')} <b>{format(cut.meanDisplacementM[2] * 1000, 3)} mm</b>
        </span>
      </div>
    </div>
  )
}
