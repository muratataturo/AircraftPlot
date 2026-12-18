import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, ScanLine, Camera as CameraIcon } from 'lucide-react'
import type { Design, T } from '../types'
import { download } from '../../common'
import { buildSurface, clip, colors, range, type Plot, type Scene } from './surface'
import {
  paintSurface,
  paintSlice,
  sectionIndex,
  type Camera,
  type Picker,
  type Probe,
} from './paint'
import type { Inputs } from './inputs'
import { streamlines } from './streams'

export const fmt = (n: number, digits = 3) => {
  if (!Number.isFinite(n)) return '—'
  if (n === 0) return '0'
  const v = Math.abs(n)
  if (v >= 1e7 || v < 0.001) return n.toExponential(2)
  return n.toLocaleString('en-US', {
    maximumFractionDigits: v < 0.1 ? Math.max(5, digits) : digits,
  })
}
const initial: Camera = { yaw: -56, pitch: 27, zoom: 1, x: 0, y: 0 }
const units = {
  mesh: '',
  temperature: '°C',
  plastic: '%',
  stress: 'MPa',
  movement: 'mm',
  pressure: 'Cp',
  section: 'Cp',
  speed: '|u| / U',
}
const label: Record<Plot, [string, string]> = {
  temperature: ['定常温度', 'Temperature'],
  plastic: ['相当塑性ひずみ', 'Plastic strain'],
  mesh: ['全機格子', 'Airframe grid'],
  stress: ['相当応力', 'von Mises'],
  movement: ['変位', 'Displacement'],
  pressure: ['表面圧力', 'Surface pressure'],
  speed: ['流速断面', 'Speed slice'],
  section: ['圧力断面', 'Pressure slice'],
}
export function Figure({
  scene,
  d,
  settings,
  t,
  id,
  triangles,
}: {
  triangles?: Float64Array
  scene: Scene
  d: Design
  settings: Inputs
  t: T
  id: string
}) {
  const { stats, fields } = scene
  const available: Plot[] = []
  if (fields.Temperature) available.push('temperature')
  if (fields.Plastic) available.push('plastic')
  if (fields.Disp) available.push('stress', 'movement')
  if (fields.SurfaceCp) available.push('pressure')
  if (fields.Flow) available.push('pressure', 'speed', 'section')
  if (!available.length) available.push('mesh')
  const [focus, select] = useState<Plot>(() => {
    const requested = new URLSearchParams(window.location.search).get('plot') as Plot
    return available.includes(requested)
      ? requested
      : fields.Temperature
        ? 'temperature'
        : fields.Plastic
          ? 'plastic'
          : fields.Disp
            ? 'stress'
            : fields.Flow
              ? 'speed'
              : 'mesh'
  })
  const plot = available.includes(focus) ? focus : available[0]
  const solid = plot === 'plastic' || plot === 'stress' || plot === 'movement'
  const section = plot === 'speed' || plot === 'section'
  const [camera, move] = useState(initial)
  const [grid, showGrid] = useState(false)
  const [left, half] = useState(false)
  const [hold, showHold] = useState(false)
  const [streams, trace] = useState(true)
  const lines = useMemo(
    () => (fields.Flow && streams && plot === 'pressure' ? streamlines(scene) : []),
    [scene, streams, plot],
  )
  const [exaggerated, magnify] = useState(true)
  const [plane, orient] = useState(0),
    [percent, position] = useState(50),
    [arrows, showArrows] = useState(true)
  const [probe, point] = useState<Probe>()
  const [size, resize] = useState<[number, number, number]>([640, 360, 1])
  const gridOnly = (triangles?.length ?? 0) > 300000
  const mesh = grid || gridOnly || plot === 'mesh'
  const ref = useRef<HTMLCanvasElement>(null)
  const pick = useRef<Picker>(() => undefined)
  const drag = useRef<{ px: number; py: number; pan: boolean; camera: Camera } | null>(null)
  const surf = useMemo(
    () =>
      section
        ? null
        : buildSurface(scene, d, plot, mesh, left, settings.blades === 'fixed', triangles),
    [scene, d, plot, mesh, left, section, settings.blades, triangles],
  )
  const [lo, hi] = useMemo(() => range(scene, plot), [scene, plot])
  const slice = useMemo(() => sectionIndex(scene, plane, percent), [scene, plane, percent])
  const unit = units[plot]
  const factor =
    solid && exaggerated
      ? clip(
          Math.round((0.06 * stats.extent * 1000) / Math.max(stats.maxDispMm, 1e-12)),
          1,
          1000000,
        )
      : 1
  const zoom = (r: number) => move((v) => ({ ...v, zoom: clip(v.zoom * r, 0.38, 6) }))
  const reset = () => {
    move(initial)
    point(undefined)
  }
  useEffect(() => {
    const canvas = ref.current!
    const listener = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      if (width > 1 && height > 1)
        resize([width, height, Math.min(2, Math.max(1.6, window.devicePixelRatio || 1))])
    })
    listener.observe(canvas)
    return () => listener.disconnect()
  }, [])
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext('2d')
    if (!ctx) return
    let active = true
    const h = requestAnimationFrame(() => {
      if (!active) return
      const [w, h, r] = size
      c.width = Math.max(1, Math.round(w * r))
      c.height = Math.max(1, Math.round(h * r))
      pick.current = surf
        ? paintSurface(ctx, scene, surf, plot, camera, factor, mesh, hold && solid, r, lines)
        : paintSlice(ctx, scene, plot, plane, percent, camera, arrows, r)
      c.dataset.drawn = plot
    })
    return () => {
      active = false
      cancelAnimationFrame(h)
    }
  }, [scene, plot, camera, plane, percent, arrows, size, factor, surf, mesh, hold, solid, lines])
  const describe = (x: number, y: number) => {
    const rect = ref.current!.getBoundingClientRect()
    point(pick.current(x - rect.x, y - rect.y))
  }
  const png = () => {
    const c = ref.current!,
      out = document.createElement('canvas')
    out.width = c.width
    out.height = c.height + 130
    const ctx = out.getContext('2d')!
    ctx.fillStyle = '#102135'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(c, 0, 54)
    ctx.fillStyle = '#edf6fe'
    ctx.font = 'bold 18px system-ui'
    ctx.fillText(
      id +
        '  /  ' +
        label[plot][1] +
        '   ·   N=' +
        settings.resolution +
        (solid ? '  ·  displacement ×' + factor : ''),
      20,
      32,
    )
    const grad = ctx.createLinearGradient(20, 0, c.width - 20, 0)
    colors[plot].forEach((color, i) => grad.addColorStop(i / (colors[plot].length - 1), color))
    ctx.fillStyle = grad
    ctx.fillRect(20, c.height + 60, c.width - 40, 10)
    ctx.fillStyle = '#edf6fe'
    ctx.font = '15px system-ui'
    ctx.fillText(fmt(lo) + ' ' + unit, 20, c.height + 96)
    ctx.textAlign = 'right'
    ctx.fillText(fmt(hi) + ' ' + unit, c.width - 20, c.height + 96)
    out.toBlob((blob) => {
      if (blob) download(blob, id + '-' + plot + '.png')
    })
  }
  return (
    <div className="vl-figure" data-plot={plot}>
      <div className="vl-fig-head">
        <div className="vl-plot-tabs" role="group" aria-label={t('表示量', 'Field')}>
          {available.map((k) => (
            <button
              key={k}
              type="button"
              data-plot-tab={k}
              aria-pressed={plot === k}
              onClick={() => {
                select(k)
                reset()
              }}
            >
              {t(...label[k])}
            </button>
          ))}
        </div>
        <div className="vl-fig-tools">
          <button
            title={t('縮小', 'Zoom out')}
            aria-label={t('縮小', 'Zoom out')}
            onClick={() => zoom(0.8)}
          >
            <Minus />
          </button>
          <button
            title={t('拡大', 'Zoom in')}
            aria-label={t('拡大', 'Zoom in')}
            onClick={() => zoom(1.25)}
          >
            <Plus />
          </button>
          <button
            title={t('視点を戻す', 'Reset view')}
            aria-label={t('視点を戻す', 'Reset view')}
            onClick={reset}
          >
            <RotateCcw />
          </button>
          {plot !== 'mesh' && (
            <button
              title={t('画像で保存', 'Export PNG')}
              aria-label={t('画像で保存', 'Export PNG')}
              onClick={png}
            >
              <CameraIcon />
            </button>
          )}
        </div>
      </div>
      <div className="vl-view">
        <canvas
          ref={ref}
          role="img"
          tabIndex={0}
          aria-label={
            t(...label[plot]) +
            ' · ' +
            (section
              ? t('矢印キーで断面を移動', 'Change slice with arrow keys')
              : t('矢印キーで回転', 'Rotate with arrow keys'))
          }
          onKeyDown={(e) => {
            const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
              dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
            if (dx || dy) {
              e.preventDefault()
              if (section) position((n) => clip(n + dx + dy, 0, 100))
              else
                move((v) => ({
                  ...v,
                  yaw: v.yaw + dx * 10,
                  pitch: clip(v.pitch + dy * 10, -90, 90),
                }))
            }
            if (e.key === 'Home') reset()
            if (e.key === '+' || e.key === '=') zoom(1.25)
            if (e.key === '-') zoom(0.8)
          }}
          onPointerDown={(e) => {
            drag.current = { px: e.clientX, py: e.clientY, camera, pan: section || e.shiftKey }
            e.currentTarget.setPointerCapture(e.pointerId)
            describe(e.clientX, e.clientY)
          }}
          onPointerMove={(e) => {
            const init = drag.current
            if (!init) {
              describe(e.clientX, e.clientY)
              return
            }
            const dx = e.clientX - init.px,
              dy = e.clientY - init.py,
              m = init.camera
            if (Math.hypot(dx, dy) > 3) point(undefined)
            move(
              init.pan
                ? {
                    ...m,
                    x: clip(m.x + dx / size[0], -0.75, 0.75),
                    y: clip(m.y + dy / size[1], -0.75, 0.75),
                  }
                : { ...m, yaw: m.yaw + dx * 0.55, pitch: clip(m.pitch + dy * 0.55, -90, 90) },
            )
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerLeave={() => {
            if (!drag.current) point(undefined)
          }}
        />
        {probe && plot !== 'mesh' && (
          <div className="vl-probe">
            <b>{probe.solid ? t('固体', 'Solid') : fmt(probe.value, 5) + ' ' + unit}</b> ·{' '}
            {probe.position.map((x) => fmt(x, 2)).join(', ')} m
          </div>
        )}
        <span className="vl-mark">
          {section
            ? slice.axis + ' = ' + fmt(slice.metres) + ' m'
            : fields.SurfaceCp && plot === 'pressure'
              ? t('SU2の圧力', 'SU2 pressure')
              : mesh
                ? t('計算格子', 'Solution grid')
                : fields.Tets
                  ? t('四面体の表面', 'TET4 surface')
                  : t('外形に補間', 'Interpolated skin')}
          {fields.Flow &&
            plot === 'pressure' &&
            streams &&
            ' · ' + lines.length + ' ' + t('流線', 'lines')}
        </span>
      </div>
      {plot !== 'mesh' && (
        <div className="vl-bar">
          <b>{fmt(lo)}</b>
          <span style={{ background: 'linear-gradient(90deg,' + colors[plot].join(',') + ')' }} />
          <b>
            {fmt(hi)} {unit}
          </b>
        </div>
      )}
      {section ? (
        <div className="vl-draw-tools">
          <select
            aria-label={t('断面の向き', 'Plane')}
            value={plane}
            onChange={(e) => {
              orient(+e.target.value)
              reset()
            }}
          >
            <option value={0}>XZ · {t('側面', 'Side')}</option>
            <option value={1}>XY · {t('上面', 'Plan')}</option>
            <option value={2}>YZ · {t('正面', 'Front')}</option>
          </select>
          <input
            type="range"
            aria-label={t('断面の位置', 'Slice position')}
            min={0}
            max={100}
            value={percent}
            onChange={(e) => {
              position(+e.target.value)
              point(undefined)
            }}
          />
          <button aria-pressed={arrows} onClick={() => showArrows(!arrows)}>
            {t('速度ベクトル', 'Vectors')}
          </button>
        </div>
      ) : (
        <div className="vl-draw-tools">
          <button
            aria-pressed={mesh}
            data-display-grid
            disabled={gridOnly || plot === 'mesh'}
            onClick={() => {
              showGrid(!grid)
              point(undefined)
            }}
          >
            <ScanLine />
            {t('要素', 'Elements')}
          </button>
          {fields.Flow && plot === 'pressure' && (
            <button data-streams aria-pressed={streams} onClick={() => trace(!streams)}>
              {t('3D流線', 'Streamlines')}
            </button>
          )}
          {mesh && !(fields.SurfaceCp && plot === 'pressure') && (
            <button aria-pressed={left} onClick={() => half(!left)}>
              {t('半断面', 'Half cut')}
            </button>
          )}
          {solid && (
            <>
              <button aria-pressed={hold} onClick={() => showHold(!hold)}>
                {t('支持部', 'Supports')}
              </button>
              <button aria-pressed={exaggerated} onClick={() => magnify(!exaggerated)}>
                {t('変位', 'Deform')} ×{fmt(factor)}
              </button>
            </>
          )}
          <button className="vl-cam" onClick={() => move({ ...initial, yaw: 0, pitch: 90 })}>
            {t('上', 'Top')}
          </button>
          <button onClick={() => move({ ...initial, yaw: 0, pitch: 0 })}>{t('横', 'Side')}</button>
          <button onClick={() => move({ ...initial, yaw: -90, pitch: 0 })}>
            {t('前', 'Front')}
          </button>
        </div>
      )}
    </div>
  )
}
