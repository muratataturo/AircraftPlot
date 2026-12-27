import { useEffect, useMemo, useRef, useState } from 'react'
import type { Translator } from '../../common'
import { regions } from './regions'
import { draw, shade, diverge, palette } from './raster'
import { format, type View, type Station, type Cut } from './model'

type Mark = Pick<Station, 'eta' | 'yM'> | { axis: 'x' | 'y' | 'z'; stationM: number }
const position = (row: Mark) => ('yM' in row ? row.yM : row.stationM)

export function Aircraft({
  v,
  u,
  t,
  idx,
  rows,
  select,
  limit,
  difference,
}: {
  v: Pick<View, 'xyz' | 'panels'>
  u: Float32Array
  t: Translator
  idx: number
  rows: Mark[]
  select: (idx: number, coordinate: number) => void
  limit: number
  difference?: Float32Array
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const span = useRef<Float32Array | null>(null)
  const prior = useRef<
    { x: number; y: number; yaw: number; pitch: number; id: number } | undefined
  >(undefined)
  const [pose, rotate] = useState({ pitch: 30, yaw: 38, scale: 80 })
  const row = rows[idx]
  const axis = 'axis' in row ? row.axis : 'y'
  const generic = 'axis' in row
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const size = () => {
      const { width, height } = c.getBoundingClientRect()
      if (!width || !height) return
      const dpr = Math.min(2, Math.max(1.3, devicePixelRatio), 2400 / width, 1400 / height)
      c.width = Math.round(width * dpr)
      c.height = Math.round(height * dpr)
      span.current = draw(c, v, u, position(row), limit, pose, 'xyz'.indexOf(axis), difference)
      c.dataset.drawn = 'true'
    }
    const res = new ResizeObserver(size)
    res.observe(c)
    size()
    return () => res.disconnect()
  }, [v, u, pose, row, limit, axis, difference])
  const label = difference
    ? t('変位ベクトルの差', 'Displacement change')
    : t('変位の大きさ', 'Displacement magnitude')
  return (
    <div className="q-air">
      <div className="q-view">
        <canvas
          style={{ width: '100%', height: 'var(--q-canvas-height,300px)' }}
          data-q-air
          ref={canvas}
          role="img"
          aria-label={
            label +
            ' · ' +
            t('機体全幅', 'Full span') +
            ('eta' in row
              ? ' · η ' + row.eta
              : ' · ' + axis + ' = ' + format(row.stationM, 3) + ' m')
          }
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
            if (Number.isFinite(y) && (generic || Math.abs(y) > 3.7))
              select(
                rows.reduce(
                  (best, r, i) =>
                    'axis' in r && r.axis !== axis
                      ? best
                      : Math.abs(position(r) - y) < Math.abs(position(rows[best]) - y)
                        ? i
                        : best,
                  idx,
                ),
                y,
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
          <span>{format(limit, limit < 1 ? 3 : 1)} mm</span>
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
        {generic
          ? t(
              'ドラッグで回転。機体を押して断面を移動します。白線が切断位置です。',
              'Drag to rotate. Pick the airframe to move the white section line.',
            )
          : t(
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
  other,
  rows,
  idx,
  t,
  cut,
}: {
  v: { tiles: Float32Array }
  stress: Float32Array
  other?: Float32Array
  rows: { triangles: number; axis?: 'x' | 'y' | 'z' }[]
  idx: number
  t: Translator
  cut: Cut
}) {
  const axis = rows[idx].axis
  const normal = axis ?? 'y'
  const [lines, set] = useState(true)
  const [region, pick] = useState(-1)
  const [equal, scale] = useState(false)
  const profile = useMemo(() => {
    const off = rows.slice(0, idx).reduce((a, r) => a + r.triangles, 0)
    const count = rows[idx].triangles
    const points = v.tiles.subarray(off * 6, (off + count) * 6)
    const groups = axis ? regions(points, count) : []
    const active = groups.length > 1 && region < groups.length ? region : -1
    const ids = groups[active]?.ids ?? Array.from({ length: count }, (_, i) => i)
    let x = Infinity,
      z = -Infinity,
      right = -Infinity,
      bottom = Infinity,
      limit = 1
    for (const i of ids) {
      for (let j = 0; j < 6; j += 2) {
        x = Math.min(x, points[6 * i + j])
        right = Math.max(right, points[6 * i + j])
        z = Math.max(z, points[6 * i + j + 1])
        bottom = Math.min(bottom, points[6 * i + j + 1])
      }
      limit = Math.max(limit, Math.abs(stress[i + off]), other ? Math.abs(other[i + off]) : 0)
    }
    const w = Math.max(right - x, 1e-10),
      h = Math.max(z - bottom, 1e-10)
    const sy = equal ? 1 : Math.min(axis ? 5 : 2.5, (0.29 * w) / h)
    const zoom = Math.min(500 / w, 145 / (h * sy))
    const paths = ids.map((i) => {
      const p = stress[i + off]
      const coords = [0, 2, 4]
        .map((k) =>
          [
            250 + (points[6 * i + k] - x - w / 2) * zoom,
            75 + (z - points[6 * i + k + 1] - h / 2) * zoom * sy,
          ].join(','),
        )
        .join(' ')
      return { coords, color: shade(p, limit), p }
    })
    return { paths, limit, sy, groups, active }
  }, [v, stress, idx, rows, other, axis, region, equal])
  return (
    <div className="q-section">
      <div className="q-line">
        <h3>
          σ<sub>{normal + normal}</sub>{' '}
          <span>
            · {axis ? t('垂直応力', 'Normal stress') : t('翼幅方向の応力', 'Spanwise stress')}
          </span>
        </h3>
        <label className="q-toggle">
          <input type="checkbox" checked={lines} onChange={(e) => set(e.target.checked)} />
          {t('要素境界', 'Edges')}
        </label>
      </div>
      {axis && (
        <div className="q-line af-zoom">
          {profile.groups.length > 1 && (
            <select
              data-af-region
              aria-label={t('断面を拡大', 'Enlarge a region')}
              value={profile.active}
              onChange={(e) => pick(+e.target.value)}
            >
              <option value={-1}>{t('断面全体', 'Entire section')}</option>
              {profile.groups.map((s, i) => (
                <option key={i} value={i}>
                  {t('部分', 'Part')} {i + 1} · {format(s.area, 4)} m²
                </option>
              ))}
            </select>
          )}
          <label className="q-toggle">
            <input type="checkbox" checked={equal} onChange={(e) => scale(e.target.checked)} />
            {t('縦横 1:1', 'True aspect')}
          </label>
        </div>
      )}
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
            <title>
              σ{normal + normal} {format(a.p / 1e6, 5)} MPa
            </title>
          </polygon>
        ))}
      </svg>
      <div className="q-stressbar">
        <span>{t('圧縮', 'Compression')}</span>
        <span>MPa</span>
        <span>{t('引張', 'Tension')}</span>
        <i style={{ background: 'linear-gradient(90deg,' + diverge.join(',') + ')' }} />
        <b>−{format(profile.limit / 1e6, profile.limit < 1000 ? 6 : 3)}</b>
        <b>0</b>
        <b>+{format(profile.limit / 1e6, profile.limit < 1000 ? 6 : 3)}</b>
      </div>
      <p className="q-note">
        {t(
          '変形前の断面に各三角形の平均値を表示。縦の縮尺',
          'Mean per triangle on the reference section. Vertical scale',
        )}{' '}
        ×{format(profile.sy, axis ? 2 : 1)} ·{' '}
        {axis
          ? axis === 'x'
            ? 'y → · z ↑'
            : axis === 'y'
              ? 'x → · z ↑'
              : 'x → · y ↑'
          : t('前縁は左', 'Leading edge at left')}
      </p>
      {profile.active >= 0 && (
        <p className="q-note">
          {t(
            '拡大したのは応力図だけです。面積、平均変位、荷重は全断面の値です。',
            'Zoom applies only to the stress image. Area, displacement and loads include all parts.',
          )}
        </p>
      )}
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
