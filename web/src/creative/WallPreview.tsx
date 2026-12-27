import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { expand } from './volume/flowIO'
import { paintSurface, type Picker } from './volume/paint'
import { colors, type Surface } from './volume/surface'
import type { ViscousStudy } from './volume/viscous'
import type { T } from './types'

type Field = 'pressure' | 'friction' | 'yplus' | 'movement' | 'temperature'
type Heated = { id: string; preview: ViscousStudy['preview'] }
const index = { temperature: 3, pressure: 3, friction: 4, yplus: 5, movement: 6 }
const initial = { yaw: -54, pitch: 30, zoom: 1, x: 0, y: 0 }

async function readWall(s: ViscousStudy, signal: AbortSignal, heat?: Heated) {
  const source = heat ? 'thermal/' + heat.id + '.bin.gz' : s.id + '/wall.bin.gz'
  const response = await fetch('./volume/prisms/' + source, { signal })
  if (!response.ok) throw Error('Missing wall')
  const info = (heat ?? s).preview
  const data = await expand(await response.blob(), info.bytes)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') !== info.sha256)
    throw Error('Wrong study')
  return {
    points: new Float32Array(data, 0, 7 * info.points),
    faces: Array.from(new Uint32Array(data, 28 * info.points, 3 * info.triangles)),
    id: (heat ?? s).id,
  }
}
type Wall = Awaited<ReturnType<typeof readWall>>

export function WallPreview({ s, t, heat }: { s: ViscousStudy; t: T; heat?: Heated }) {
  const [field, show] = useState<Field>(heat ? 'temperature' : 'movement')
  const [wall, store] = useState<Wall>()
  const [failed, fail] = useState(false)
  const [attempt, tryAgain] = useState(0)
  const [visible, open] = useState(false)
  const [width, resize] = useState(400)
  const [camera, view] = useState(initial)
  const [probe, point] = useState<number>()
  const ref = useRef<HTMLCanvasElement>(null)
  const pick = useRef<Picker>(() => undefined)
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null)
  const names = {
    temperature: t('表面温度', 'Surface temperature'),
    pressure: t('圧力係数', 'Pressure'),
    friction: t('壁面摩擦', 'Skin friction'),
    yplus: 'y⁺',
    movement: t('変位', 'Displacement'),
  }
  const units = { temperature: '°C', pressure: 'Cp', friction: '|Cf|', yplus: 'y⁺', movement: 'mm' }
  useEffect(() => {
    const canvas = ref.current!
    const size = new ResizeObserver(() => resize(canvas.clientWidth))
    const near = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          near.disconnect()
          open(true)
        }
      },
      { rootMargin: '320px' },
    )
    size.observe(canvas)
    near.observe(canvas)
    return () => {
      size.disconnect()
      near.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!visible) return
    const abort = new AbortController()
    fail(false)
    point(undefined)
    readWall(s, abort.signal, heat)
      .then((data) => {
        if (!abort.signal.aborted) store(data)
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(true)
      })
    return () => abort.abort()
  }, [s, heat, visible, attempt])
  const ready = wall?.id === (heat ?? s).id && !failed
  const result = useMemo(() => {
    if (!ready || !wall) return
    const { points: p, faces } = wall
    const surface: Surface = { vertices: [], faces, triangular: true, cut: false }
    let peak = -Infinity,
      low = Infinity
    for (let i = 0; i < p.length; i += 7) {
      const v = p[i + index[field]]
      peak = Math.max(peak, field === 'temperature' ? v : Math.abs(v))
      low = Math.min(low, v)
      surface.vertices.push({ p: [p[i], p[i + 1], p[i + 2]], u: [0, 0, 0], v, clamp: false })
    }
    return {
      surface,
      scale: [field === 'pressure' ? -peak : field === 'temperature' ? low : 0, peak],
    }
  }, [wall, ready, field])
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext('2d')!
    const ratio = Math.min(devicePixelRatio, 2)
    c.width = Math.max(1, Math.round(width * ratio))
    c.height = Math.max(1, Math.round(c.clientHeight * ratio))
    pick.current =
      result && width > 0
        ? paintSurface(
            ctx,
            null,
            result.surface,
            field,
            camera,
            0,
            false,
            false,
            ratio,
            [],
            result.scale,
          )
        : () => undefined
  }, [result, field, camera, width])

  const fmt = (v: number) => Number(v.toPrecision(4)).toString()
  const unit = units[field]
  const instructions = t(
    'ドラッグか矢印キーで回転。表面に触れて値を確認',
    'Drag or use arrow keys to rotate. Point to sample the surface',
  )
  return (
    <>
      <div className="ex-sa-view" role="group" aria-label={t('表示する量', 'Surface field')}>
        {Object.entries(names)
          .filter(([key]) =>
            heat ? key === 'temperature' || key === 'movement' : key !== 'temperature',
          )
          .map(([key, name]) => (
            <button
              key={key}
              data-sa-view={key}
              aria-pressed={field === key}
              onClick={() => {
                point(undefined)
                show(key as Field)
              }}
            >
              {name}
            </button>
          ))}
        <button
          aria-label={t('視点を戻す', 'Reset camera')}
          onClick={() => {
            point(undefined)
            view(initial)
          }}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="ex-sa-canvas">
        <canvas
          ref={ref}
          tabIndex={0}
          title={instructions}
          aria-label={names[field] + ' · ' + unit + '. ' + instructions}
          data-wall-ready={ready ? wall?.id : undefined}
          onKeyDown={(e) => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return
            e.preventDefault()
            point(undefined)
            view({
              ...camera,
              yaw: camera.yaw + (e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0),
              pitch: camera.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
            })
          }}
          onPointerDown={(e) => {
            const c = e.currentTarget
            c.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, yaw: camera.yaw, pitch: camera.pitch }
            const r = c.getBoundingClientRect()
            point(pick.current(e.clientX - r.left, e.clientY - r.top)?.value)
          }}
          onPointerMove={(e) => {
            const start = drag.current
            if (start) {
              point(undefined)
              view({
                ...camera,
                yaw: start.yaw + (e.clientX - start.x) * 0.6,
                pitch: start.pitch - (e.clientY - start.y) * 0.6,
              })
            } else {
              const r = e.currentTarget.getBoundingClientRect()
              point(pick.current(e.clientX - r.left, e.clientY - r.top)?.value)
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') point(undefined)
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
        />
        {!ready && (
          <div role="status">
            {failed ? (
              <button onClick={() => tryAgain(attempt + 1)}>{t('再試行', 'Retry')}</button>
            ) : (
              t('壁面データの読み込み中…', 'Loading wall…')
            )}
          </div>
        )}
      </div>
      <div className="ex-sa-range">
        {result && (
          <>
            <span>{fmt(result.scale[0])}</span>
            <i
              style={{ background: 'linear-gradient(to right,' + colors[field].join(',') + ')' }}
            />
            <span>
              {fmt(result.scale[1])} {unit}
            </span>
          </>
        )}
      </div>
      <div className="ex-sa-hint">
        {probe === undefined ? instructions : fmt(probe) + ' ' + unit}
      </div>
    </>
  )
}
