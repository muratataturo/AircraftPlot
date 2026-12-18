import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCcw, Minus, Plus } from 'lucide-react'
import type { T } from '../types'
import { asFlow, type Grid, type Run } from './euler'
import { colors, palette } from './surface'
import { paintTetSlice, tetPlane, tetRange } from './tetSlice'
import type { Camera, Picker, Probe } from './paint'

// Orthographic z-buffer. The wall colors and the probe use identical
// barycentric interpolation on the actual wetted triangles.
function drawBody(
  ctx: CanvasRenderingContext2D,
  g: Grid,
  cam: Camera,
  wire: boolean,
  ratio: number,
  values?: Float64Array,
): Picker {
  const { width, height } = ctx.canvas
  const count = g.count,
    px = new Float32Array(count),
    py = new Float32Array(count),
    pz = new Float32Array(count)
  const c = Math.cos(cam.yaw),
    s = Math.sin(cam.yaw),
    cp = Math.cos(cam.pitch),
    sp = Math.sin(cam.pitch)
  const origin = g.lower.map((x, i) => (x + g.upper[i]) / 2)
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  const used = new Uint8Array(count)
  for (const id of g.faces) {
    if (used[id]) continue
    used[id] = 1
    const x = g.points[3 * id] - origin[0],
      y = g.points[3 * id + 1] - origin[1],
      z = g.points[3 * id + 2] - origin[2]
    const v = s * x + c * y
    px[id] = c * x - s * y
    py[id] = -v * sp - z * cp
    pz[id] = -v * cp + z * sp
    x0 = Math.min(x0, px[id])
    x1 = Math.max(x1, px[id])
    y0 = Math.min(y0, py[id])
    y1 = Math.max(y1, py[id])
  }
  const scale = 0.77 * cam.zoom * Math.min(width / (x1 - x0), height / (y1 - y0))
  const ox = width * (0.5 + cam.x) - (scale * (x0 + x1)) / 2,
    oy = height * (0.5 + cam.y) - (scale * (y0 + y1)) / 2
  for (let i = 0; i < count; i++)
    if (used[i]) {
      px[i] = ox + scale * px[i]
      py[i] = oy + scale * py[i]
      pz[i] *= scale
    }
  const depth = new Float32Array(width * height).fill(-Infinity)
  const surface = new Float32Array(width * height)
  const img = ctx.createImageData(width, height),
    pal = palette('pressure')
  let coverage = 0
  for (let k = 0; k < g.faces.length; k += 3) {
    const a = g.faces[k],
      b = g.faces[k + 1],
      d = g.faces[k + 2]
    const ax = px[a],
      ay = py[a],
      az = pz[a],
      bx = px[b] - ax,
      by = py[b] - ay,
      bz = pz[b] - az
    const dx = px[d] - ax,
      dy = py[d] - ay,
      dz = pz[d] - az
    const det = bx * dy - by * dx
    if (Math.abs(det) < 1e-6) continue
    const lx = Math.max(0, Math.floor(ax + Math.min(0, bx, dx))),
      hx = Math.min(width - 1, Math.ceil(ax + Math.max(0, bx, dx)))
    const ly = Math.max(0, Math.floor(ay + Math.min(0, by, dy))),
      hy = Math.min(height - 1, Math.ceil(ay + Math.max(0, by, dy)))
    if (hx < lx || hy < ly) continue
    coverage += (hx - lx + 1) * (hy - ly + 1)
    if (coverage > 100 * width * height) break
    const nx = by * dz - bz * dy,
      ny = bz * dx - bx * dz
    const light = Math.max(
      0,
      ((det * 0.72 - ny * 0.62 - nx * 0.3) * Math.sign(det)) / Math.hypot(nx, ny, det),
    )
    const factor = values?.length ? 0.91 + 0.09 * light : 0.43 + 0.57 * light
    const fa = values?.[a] ?? 0,
      fb = values?.[b] ?? 0,
      fd = values?.[d] ?? 0
    const line = (0.43 * ratio) / Math.abs(det)
    const ml = line * Math.hypot(dx, dy),
      nl = line * Math.hypot(bx, by),
      ll = line * Math.hypot(bx - dx, by - dy)
    for (let y = ly; y <= hy; y++)
      for (let x = lx; x <= hx; x++) {
        const m = ((x + 0.5 - ax) * dy - (y + 0.5 - ay) * dx) / det
        const n = ((y + 0.5 - ay) * bx - (x + 0.5 - ax) * by) / det
        const l = 1 - m - n
        if (m < 0 || n < 0 || l < 0) continue
        const at = y * width + x,
          z = az + m * bz + n * dz
        if (z <= depth[at]) continue
        depth[at] = z
        surface[at] = l * fa + m * fb + n * fd
        const j = 3 * Math.max(0, Math.min(255, Math.round(127.5 * (1 + surface[at] / 1.25))))
        const f = factor * (wire && (m < ml || n < nl || l < ll) ? 0.61 : 1)
        img.data[4 * at] = (values ? pal[j] : 158) * f
        img.data[4 * at + 1] = (values ? pal[j + 1] : 220) * f
        img.data[4 * at + 2] = (values ? pal[j + 2] : 238) * f
        img.data[4 * at + 3] = 255
      }
  }
  ctx.putImageData(img, 0, 0)
  return (x, y) => {
    const i = Math.floor(x * ratio),
      j = Math.floor(y * ratio)
    if (i < 0 || j < 0 || i >= width || j >= height) return
    const at = j * width + i,
      z = depth[at] / scale
    if (!Number.isFinite(z)) return
    const u = (i + 0.5 - ox) / scale,
      v = -(j + 0.5 - oy) / scale,
      w = v * sp - z * cp
    return {
      position: [origin[0] + c * u + s * w, origin[1] - s * u + c * w, origin[2] + v * cp + z * sp],
      value: surface[at],
    }
  }
}

const initial = { yaw: -0.58, pitch: 0.67, x: 0, y: 0, zoom: 1 }
export function EulerPlot({ grid, run, t }: { grid: Grid; run?: Run; t: T }) {
  const cv = useRef<HTMLCanvasElement>(null),
    pick = useRef<Picker | undefined>(undefined)
  const drag = useRef<{ x: number; y: number; cam: Camera; pan: boolean } | undefined>(undefined)
  const [camera, move] = useState(initial)
  const [probe, setProbe] = useState<Probe>()
  const [focus, select] = useState<'body' | 'speed' | 'section'>('body')
  const [wire, mesh] = useState(false),
    [arrows, toggle] = useState(false),
    [contrast, limit] = useState(true)
  const [plane, slice] = useState(0),
    [percent, position] = useState(grid.key === 'body' ? 54 : 67)
  const plot = run ? focus : 'body',
    body = plot === 'body',
    speed = plot === 'speed'
  const flow = useMemo(() => (run && !body ? asFlow(run) : undefined), [run, body])
  const bounds = flow ? tetRange(flow.spec, speed, contrast) : [-1.25, 1.25]
  const cut = flow && tetPlane(flow.spec, plane, percent)
  const label = body
    ? run
      ? t('壁面 Cp', 'Wall Cp')
      : t('全機の外形', 'Airframe mesh')
    : speed
      ? t('マッハ数', 'Mach')
      : t('圧力係数 Cp', 'Pressure Cp')
  useEffect(() => {
    const canvas = cv.current!
    let request = 0
    function draw() {
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const ratio = Math.min(
        2,
        window.devicePixelRatio,
        Math.sqrt(1850000 / (rect.width * rect.height)),
      )
      canvas.width = Math.max(1, Math.round(rect.width * ratio))
      canvas.height = Math.max(1, Math.round(rect.height * ratio))
      const ctx = canvas.getContext('2d')!
      pick.current = flow
        ? paintTetSlice(
            ctx,
            flow,
            speed,
            plane,
            percent,
            camera,
            arrows,
            ratio,
            wire,
            contrast,
            true,
          )
        : drawBody(ctx, grid, camera, wire, ratio, run?.frame.fields.subarray(6 * grid.count))
      canvas.dataset.eulerPlot = plot
    }
    const redraw = () => {
      cancelAnimationFrame(request)
      request = requestAnimationFrame(draw)
    }
    redraw()
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(request)
    }
  }, [camera, flow, grid, run, wire, plot, plane, percent, arrows, contrast, speed])
  const zoom = (d: number) => move((m) => ({ ...m, zoom: Math.max(0.6, Math.min(8, m.zoom * d)) }))
  const reset = () => {
    move(initial)
    setProbe(undefined)
  }
  return (
    <div className="el-figure">
      <div className="el-chart-head">
        <div className="el-switch">
          {(['body', 'speed', 'section'] as const).map((k, i) => (
            <button
              type="button"
              key={k}
              data-euler-view={k}
              disabled={!run && i > 0}
              aria-pressed={k === plot}
              onClick={() => {
                select(k)
                reset()
              }}
            >
              {[t('全機', 'Airframe'), t('マッハ断面', 'Mach slice'), t('Cp断面', 'Cp slice')][i]}
            </button>
          ))}
        </div>
        <label>
          <input type="checkbox" checked={wire} onChange={(e) => mesh(e.target.checked)} />
          {t('格子', 'Grid')}
        </label>
        {!body && (
          <>
            <label>
              <input type="checkbox" checked={arrows} onChange={(e) => toggle(e.target.checked)} />
              {t('流速', 'Velocity')}
            </label>
            <label>
              <input type="checkbox" checked={contrast} onChange={(e) => limit(e.target.checked)} />
              {t('強調', 'Contrast')}
            </label>
          </>
        )}
      </div>
      <div className="el-screen">
        <canvas
          ref={cv}
          aria-label={label}
          role="img"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, cam: camera, pan: !body || e.shiftKey }
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect(),
              d = drag.current
            if (!d) {
              setProbe(pick.current?.(e.clientX - rect.left, e.clientY - rect.top))
              return
            }
            const x = e.clientX - d.x,
              y = e.clientY - d.y
            move(
              d.pan
                ? { ...d.cam, x: d.cam.x + x / rect.width, y: d.cam.y + y / rect.height }
                : { ...d.cam, yaw: d.cam.yaw + x * 0.009, pitch: d.cam.pitch - y * 0.009 },
            )
            setProbe(undefined)
          }}
          onPointerUp={(e) => {
            drag.current = undefined
            const rect = e.currentTarget.getBoundingClientRect()
            setProbe(pick.current?.(e.clientX - rect.left, e.clientY - rect.top))
          }}
          onPointerCancel={() => {
            drag.current = undefined
          }}
          onPointerLeave={() => setProbe(undefined)}
        />
        <div className="el-screen-tag">
          {label} · {run ? 'M ' + run.inputs.mach : '3D'}
          {run && !run.frame.history ? ' · ' + t('反復中', 'iterating') : ''}
        </div>
        <div className="el-zoom">
          <button type="button" onClick={() => zoom(1.35)} aria-label={t('拡大', 'Zoom in')}>
            <Plus />
          </button>
          <button type="button" onClick={() => zoom(1 / 1.35)} aria-label={t('縮小', 'Zoom out')}>
            <Minus />
          </button>
          <button type="button" onClick={reset} aria-label={t('表示をリセット', 'Reset camera')}>
            <RotateCcw />
          </button>
        </div>
        {run && (
          <div className="el-scale">
            {bounds[0].toFixed(2)}
            <i
              style={{
                background:
                  'linear-gradient(to right,' + colors[body ? 'pressure' : plot].join(',') + ')',
              }}
            />
            {bounds[1].toFixed(2)}
          </div>
        )}
      </div>
      {!body && cut && (
        <div className="el-cut">
          <select
            aria-label={t('断面方向', 'Plane')}
            value={plane}
            onChange={(e) => {
              slice(+e.target.value)
              position(50)
              reset()
            }}
          >
            <option value="0">XZ</option>
            <option value="1">XY</option>
            <option value="2">YZ</option>
          </select>
          <input
            type="range"
            aria-label={t('断面位置', 'Position')}
            value={percent}
            min="0"
            max="100"
            step=".25"
            onChange={(e) => {
              position(+e.target.value)
              setProbe(undefined)
            }}
          />
          <output>
            {cut.axis} {cut.metres.toFixed(2)} m
          </output>
        </div>
      )}
      <div className="el-legend">
        {probe ? (
          <span>
            {probe.position.map((x) => x.toFixed(2)).join(' / ')} m{' '}
            {run && ' · ' + (speed ? 'M ' : 'Cp ') + probe.value.toFixed(4)}
          </span>
        ) : (
          <span>
            {body
              ? t('ドラッグで回転、Shiftで移動', 'Drag to rotate · Shift to pan')
              : t('ドラッグで移動、指した位置の値を表示', 'Drag to pan · Point to inspect')}
          </span>
        )}
        {run && (
          <span>
            {speed && run.frame.stats.maxMach > 1
              ? t('白線 M = 1', 'White line M = 1')
              : t('凡例の範囲外は端の色', 'Colors clipped at scale limits')}
          </span>
        )}
      </div>
    </div>
  )
}
