import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import type { T } from '../types'
import { meshCounts } from '../volume/stl'
import { paintSurface, type Picker } from '../volume/paint'
import { colors, type Surface } from '../volume/surface'
import { fmt } from './format'
import type { Output } from './flightHeat'

const initial = { yaw: -47, pitch: 31, zoom: 1, x: 0, y: 0 }

export function FlightSurface({ data, t, index }: { data: Output; t: T; index: number }) {
  const mesh = data.request.mesh,
    { field } = data.frames[index]
  const [camera, change] = useState(initial)
  const [width, size] = useState(400)
  const [local, setLocal] = useState(false)
  const [probe, point] = useState<number>()
  const picker = useRef<Picker>(() => undefined)
  const drag = useRef<number[] | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const row = data.trace[data.frames[index].index]
  const global = useMemo(
    () => [Math.min(...data.trace.map((r) => r.minC)), Math.max(...data.trace.map((r) => r.maxC))],
    [data],
  )
  const [min, max] = local ? [row.minC, row.maxC] : global
  const lo = min === max ? min - 0.01 : min,
    hi = min === max ? max + 0.01 : max
  const topology = useMemo(() => {
    const { n, e, f } = meshCounts(mesh)
    return {
      points: new Float64Array(mesh, 56, n * 3),
      faces: Array.from(new Uint32Array(mesh, 56 + 24 * n + 16 * e, f * 3)),
    }
  }, [mesh])
  const s = useMemo(() => {
    const wall: Surface = { vertices: [], faces: topology.faces, triangular: true, cut: false }
    const p = topology.points
    for (let i = 0; i < field.length; i++) {
      wall.vertices.push({
        p: [p[3 * i], p[3 * i + 1], p[3 * i + 2]],
        u: [0, 0, 0],
        v: field[i],
        clamp: false,
      })
    }
    return wall
  }, [field, topology])
  useEffect(() => {
    const c = canvas.current!
    const watcher = new ResizeObserver(() => size(c.clientWidth))
    watcher.observe(c)
    return () => watcher.disconnect()
  }, [])
  useEffect(() => {
    if (width < 1) return
    const c = canvas.current!,
      ctx = c.getContext('2d')!
    const ratio = Math.min(devicePixelRatio, 2)
    c.width = Math.round(width * ratio)
    c.height = Math.round(c.clientHeight * ratio)
    picker.current = paintSurface(
      ctx,
      null,
      s,
      'temperature',
      camera,
      0,
      false,
      false,
      ratio,
      [],
      [lo, hi],
    )
    point(undefined)
  }, [s, width, camera, lo, hi])
  const help = t(
    '表面温度。ドラッグまたは矢印キーで回転',
    'Surface temperature. Drag or press arrows to rotate',
  )
  return (
    <div className="en-flight-surface">
      <div className="en-flight-heading">
        <strong>{fmt(row.seconds, 1)} s</strong>
        <span>
          {probe !== undefined ? fmt(probe, 3) + ' °C' : t('表面温度', 'Surface temperature')}
        </span>
        <button
          type="button"
          aria-label={t('視点を戻す', 'Reset view')}
          onClick={() => change(initial)}
        >
          <RotateCcw size={14} />
        </button>
      </div>
      <canvas
        ref={canvas}
        data-flight-map={index}
        aria-label={help}
        title={help}
        tabIndex={0}
        onKeyDown={(e) => {
          if (!['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          change({
            ...camera,
            yaw: camera.yaw + (e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0),
            pitch: Math.max(
              -88,
              Math.min(
                88,
                camera.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
              ),
            ),
          })
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = [e.clientX, e.clientY, camera.yaw, camera.pitch]
          point(picker.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
        }}
        onPointerMove={(e) => {
          if (!drag.current)
            return point(picker.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
          const [x, y, yaw, pitch] = drag.current
          change({
            ...camera,
            yaw: yaw + (e.clientX - x) * 0.55,
            pitch: Math.max(-88, Math.min(88, pitch + (e.clientY - y) * 0.55)),
          })
        }}
        onPointerLeave={() => point(undefined)}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      />
      <div className="en-flight-scale">
        <b>{fmt(lo, 2)}</b>
        <i
          style={{ background: 'linear-gradient(to right,' + colors.temperature.join(',') + ')' }}
        />
        <b>{fmt(hi, 2)} °C</b>
      </div>
      <label>
        <input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} />
        {t('この時刻の温度範囲に合わせる', 'Rescale to this instant')}
      </label>
    </div>
  )
}
