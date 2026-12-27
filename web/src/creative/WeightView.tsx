import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw, Minus, Plus } from 'lucide-react'
import { useArtifact, type Artifact } from './artifacts'
import { colors, type Point, type Surface, type Vertex } from './volume/surface'
import { paintSurface, type Camera, type Picker, type Probe } from './volume/paint'
import type { WeightPoint } from './volume/weight'
import type { T } from './types'

export type PlaneField = Artifact & { nodes: number; faces: number }
export type SurfaceKind = 'pressure' | 'movement' | 'membrane'

function view(bytes: ArrayBuffer, field: PlaneField, kind: SurfaceKind) {
  const { nodes, faces } = field
  const values = new Float32Array(bytes, 0, nodes * 7)
  const tri = new Uint32Array(bytes, nodes * 28, faces * 3)
  const stress = new Float32Array(bytes, nodes * 28 + faces * 12, faces)
  const vertices: Vertex[] = []
  const facesIndex: number[] = []
  const flat = kind === 'membrane'
  let lo = Infinity,
    hi = -Infinity
  for (let i = 0; i < (flat ? tri.length : nodes); i++) {
    const j = 7 * (flat ? tri[i] : i)
    const p: Point = [values[j], values[j + 1], values[j + 2]]
    const u: Point = [values[j + 3], values[j + 4], values[j + 5]]
    const v = flat
      ? stress[Math.floor(i / 3)]
      : kind === 'movement'
        ? 1e3 * Math.hypot(...u)
        : values[j + 6]
    vertices.push({ p, u, v, clamp: false })
    if (flat) facesIndex.push(i)
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const surf: Surface = {
    vertices,
    faces: flat ? facesIndex : Array.from(tri),
    triangular: true,
    cut: false,
  }
  return { surf, range: [lo, hi] }
}

export const initial: Camera = { yaw: -38, pitch: 33, x: 0, y: 0, zoom: 1 }

type Snapshot = { meta: PlaneField; point: WeightPoint; title: string; active: boolean }
type ViewProps = {
  t: T
  models: Snapshot[]
  kind: SurfaceKind
  gain: number
  change: (k: SurfaceKind, g: number) => void
}
type MapData = ReturnType<typeof view>
export function Scene({
  t,
  kind,
  gain,
  mesh,
  cg,
  camera,
  set,
  unit,
  label,
  field,
  point,
  scale,
  sharedFrame,
}: {
  t: T
  kind: SurfaceKind | 'temperature' | 'stress' | 'mass'
  gain: number
  mesh: boolean
  cg: boolean
  camera: Camera
  set: (cam: Camera) => void
  unit: string
  label: string
  point: Pick<WeightPoint, 'cgX' | 'cgY' | 'cgZ' | 'cgShiftM'> & { contact?: Point }
  field: MapData
  scale: number[]
  sharedFrame?: readonly Point[]
}) {
  const [hover, touch] = useState<Probe>()
  const [size, measure] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; cam: Camera } | undefined>(undefined)
  const tool = useRef<Picker | undefined>(undefined)
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const observer = new ResizeObserver(() => measure((n) => n + 1))
    observer.observe(el)
    return () => observer.disconnect()
  }, [field])
  useLayoutEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !field) return
    const ratio = Math.min(2, devicePixelRatio || 1)
    el.width = Math.max(1, Math.round(ratio * el.clientWidth))
    el.height = Math.max(1, Math.round(ratio * el.clientHeight))
    const cgMarker = (project: (v: Point) => Point) => {
      const xyz: Point = [point.cgX, point.cgY, point.cgZ]
      const a = project(xyz)
      const disc = (x: number, y: number, r: number, color: string, solid: boolean) => {
        ctx.beginPath()
        ctx.arc(x, y, r * ratio, 0, 2 * Math.PI)
        ctx.fillStyle = color
        if (solid) ctx.fill()
        ctx.strokeStyle = solid ? '#102239' : color
        ctx.lineWidth = 2 * ratio
        ctx.stroke()
      }
      if (point.contact) {
        const b = project(point.contact)
        ctx.beginPath()
        ctx.setLineDash([3 * ratio, 3 * ratio])
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 1.6 * ratio
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(b[0], b[1])
        ctx.stroke()
        ctx.setLineDash([])
        disc(b[0], b[1], 10, '#0c1a2e', false)
        disc(b[0], b[1], 8, '#8affeb', false)
      } else if (point.cgShiftM != null) {
        const b = project([point.cgX + point.cgShiftM, point.cgY, point.cgZ])
        ctx.beginPath()
        ctx.setLineDash([3 * ratio, 3 * ratio])
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 1.6 * ratio
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(b[0], b[1])
        ctx.stroke()
        ctx.setLineDash([])
        disc(b[0], b[1], 8, '#fff', false)
      }
      disc(a[0], a[1], 5, '#ffca49', true)
    }
    tool.current = paintSurface(
      ctx,
      null,
      field.surf,
      kind === 'mass' ? 'movement' : kind,
      camera,
      gain,
      mesh,
      false,
      ratio,
      [],
      scale,
      undefined,
      cg ? cgMarker : undefined,
      sharedFrame,
    )
    touch(undefined)
  }, [camera, field, point, gain, size, kind, cg, mesh, scale, sharedFrame])
  const rotate = (yaw: number, pitch: number) =>
    set({ ...camera, yaw, pitch: Math.max(-90, Math.min(90, pitch)) })
  const zoom = (factor: number) =>
    set({ ...camera, zoom: Math.max(0.65, Math.min(4, camera.zoom * factor)) })
  return (
    <div className="bal-viewer">
      <canvas
        ref={canvas}
        tabIndex={0}
        data-balance-scene={point.contact ? undefined : kind}
        data-position-scene={point.contact ? kind : undefined}
        role="img"
        aria-label={
          label + t('。矢印キーで回転、0 で初期視点。', '. Arrow keys rotate. Press 0 to reset.')
        }
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, cam: camera }
        }}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d && d.id === e.pointerId) {
            rotate(d.cam.yaw - (e.clientX - d.x) * 0.4, d.cam.pitch + (e.clientY - d.y) * 0.4)
          } else touch(tool.current?.(e.nativeEvent.offsetX, e.nativeEvent.offsetY))
        }}
        onPointerUp={(e) => touch(tool.current?.(e.nativeEvent.offsetX, e.nativeEvent.offsetY))}
        onPointerLeave={() => {
          if (!drag.current) touch(undefined)
        }}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '0', '+', '-'].includes(e.key))
            return
          e.preventDefault()
          if (e.key === '0') set(initial)
          else if (e.key === '+' || e.key === '-') zoom(e.key === '+' ? 1.2 : 1 / 1.2)
          else
            rotate(
              camera.yaw + (e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0),
              camera.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
            )
        }}
      />
      <div className="bal-camera">
        <button aria-label={t('縮小', 'Zoom out')} onClick={() => zoom(1 / 1.2)}>
          <Minus />
        </button>
        <button aria-label={t('拡大', 'Zoom in')} onClick={() => zoom(1.2)}>
          <Plus />
        </button>
        <button aria-label={t('視点を戻す', 'Reset view')} onClick={() => set(initial)}>
          <RotateCcw />
        </button>
      </div>
      <div className="bal-key">
        {hover
          ? hover.value.toPrecision(4) +
            ' ' +
            unit +
            (point.contact ? ' · x ' + hover.position[0].toFixed(3) + ' m' : '')
          : t('ドラッグで回転', 'Drag to rotate')}
      </div>
    </div>
  )
}

function useField(meta: PlaneField | undefined, kind: SurfaceKind) {
  const { bytes, error, retry } = useArtifact('balance', meta)
  const field = useMemo(
    () => (bytes && meta ? view(bytes, meta, kind) : undefined),
    [bytes, meta, kind],
  )
  return { field, error, retry }
}
export function WeightView({ t, models, kind, gain, change }: ViewProps) {
  const [mesh, edges] = useState(false)
  const [cg, marks] = useState(true)
  const [camera, set] = useState(initial)
  const unit = kind === 'movement' ? 'mm' : kind === 'pressure' ? 'Cp' : 'MPa'
  const choices: [SurfaceKind, string][] = [
    ['pressure', t('圧力係数', 'Pressure')],
    ['movement', t('変位', 'Displacement')],
    ['membrane', t('外板応力', 'Skin stress')],
  ]

  const a = useField(models[0].meta, kind)
  const b = useField(models[1]?.meta, kind)
  const c = useField(models[2]?.meta, kind)
  const multi = models.length > 1
  const views = useMemo(
    () => [a.field, b.field, c.field].slice(0, models.length),
    [a.field, b.field, c.field, models.length],
  )
  const bounds = useMemo(() => {
    if (views.some((v) => !v)) return
    const fields = views as MapData[]
    const frame = multi
      ? fields.flatMap(({ surf }) =>
          surf.vertices.map(({ p, u }): Point => [
            p[0] + gain * u[0],
            p[1] + gain * u[1],
            p[2] + gain * u[2],
          ]),
        )
      : undefined
    const scale = [
      Math.min(...fields.map((v) => v.range[0])),
      Math.max(...fields.map((v) => v.range[1])),
    ]
    return { fields, scale, frame }
  }, [views, multi, gain])
  const failed = [a, b, c].find((r) => r.error)
  if (failed)
    return (
      <button type="button" onClick={failed.retry}>
        {t('格子データを再読込', 'Retry mesh data')}
      </button>
    )
  if (!bounds)
    return (
      <div className="bal-wait" role="status">
        {t('変位と圧力の照合中…', 'Checking displacement and pressure…')}
      </div>
    )
  const { fields, scale, frame } = bounds
  const label = choices.find((row) => row[0] === kind)![1]
  return (
    <div className="bal-view">
      <div className="bal-tabs">
        {choices.map(([k, v]) => (
          <button
            type="button"
            key={k}
            data-balance-field={k}
            aria-pressed={kind === k}
            onClick={() => change(k, gain)}
          >
            {v}
          </button>
        ))}
        <button type="button" aria-pressed={mesh} onClick={() => edges(!mesh)}>
          {t('要素', 'Mesh')}
        </button>
        <button type="button" aria-pressed={cg} onClick={() => marks(!cg)}>
          {t('重心', 'CG')}
        </button>
      </div>

      <div className={multi ? 'bal-side-by-side' : undefined} data-bal-linked={multi}>
        {models.map(({ point, title, active, meta }, i) => (
          <div key={meta.file} data-bal-model={meta.file} data-active={active}>
            {multi && (
              <div className="bal-grid-head">
                <b>
                  {title} · α {point.angle.toFixed(3)}°
                </b>
                <span>
                  {t('最大', 'Peak')} {fields[i].range[1].toPrecision(4)} {unit}
                </span>
              </div>
            )}
            <Scene
              {...{ t, kind, gain, mesh, cg, camera, set, unit, point, scale }}
              label={title + ' · ' + label}
              field={fields[i]}
              sharedFrame={frame}
            />
          </div>
        ))}
      </div>
      <div className="bal-legend">
        <span>{scale[0].toPrecision(4)}</span>
        <i style={{ background: 'linear-gradient(90deg,' + colors[kind].join(',') + ')' }} />
        <span>
          {scale[1].toPrecision(4)} {unit}
        </span>
      </div>
      <div className="bal-tabs">
        <label>
          {t('変形倍率', 'Deformation')}
          <select
            data-balance-gain
            value={gain}
            onChange={(e) => change(kind, Number(e.target.value))}
          >
            {[0, 1, 5, 20, 100, 500].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t('変形前', 'Original') : n + '×'}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => set({ ...initial, yaw: 0, pitch: 90 })}>
          {t('平面', 'Top')}
        </button>
        <button type="button" onClick={() => set({ ...initial, yaw: 0, pitch: 0 })}>
          {t('側面', 'Side')}
        </button>
        <button type="button" onClick={() => set({ ...initial, yaw: 90, pitch: 0 })}>
          {t('正面', 'Front')}
        </button>
      </div>
      {cg && (
        <p>
          {t(
            '黄色は重心、白い輪は空気力を固定してピッチモーメントがゼロになる位置です。重心の移動は実寸です。',
            'Yellow marks the CG. The white ring shows zero pitch at unchanged loads. Marker separation is unscaled.',
          )}
        </p>
      )}
      <p>
        {multi
          ? t(
              '視点・色の範囲・変形倍率を共有しています。各格子で重さを支える迎角が異なります。外板は弾性膜です。',
              'All grids share the camera, color scale and deformation magnification. Each grid has its own lift-matched angle. The skin is an elastic membrane.',
            )
          : t(
              '変形倍率は表示専用です。色の範囲は格子ごとに変わります。外板は弾性膜です。',
              'Deformation is scaled for display. The color range varies by grid. The skin is an elastic membrane.',
            )}
      </p>
    </div>
  )
}
