import { useEffect, useMemo, useRef, useState } from 'react'
import { surfaces } from '../../generated/loft'
import type { Design, T } from '../types'
import { geometry } from './model'
import { type Vec, short, type Selection, type Update } from './data'
import { shade, type Sampler } from './probe'
import { hubs, fromDisks, trace, type Line } from './streamline'

type Camera = { turn: number; tilt: number; near: boolean }
type Props = {
  c: Selection
  sample: Sampler
  t: T
  radius: number
  scale: number
  min: number
  max: number
  d?: Design
  set: Update
}
type Segment = {
  from: Vec
  to: Vec
  third?: Vec
  color: string
  depth: number
  width: number
  alpha: number
  tip?: boolean
}
type Pin = { screen: Vec; at: Vec }

const start: Camera = { turn: -64, tilt: 29, near: false }
const w = 440,
  h = 460
const materials: Record<string, number[]> = {
  shell: [236, 245, 255],
  metal: [173, 194, 223],
  accent: [247, 192, 90],
  rim: [210, 228, 251],
  glass: [86, 126, 161],
  dark: [159, 181, 192],
  stripe: [75, 199, 193],
}
function hull(d?: Design) {
  if (!d) return []
  const { origin, length } = geometry(d)
  return surfaces(d, true)
    .filter((p) => p[0] !== 'propeller')
    .map(([, name, , xyz, tris]) => {
      const points: Vec[] = []
      for (let i = 0; i < xyz.length; i += 3)
        points.push([
          (xyz[i] - origin[0]) / length,
          xyz[i + 1] / length,
          (origin[2] - xyz[i + 2]) / length,
        ])
      return { points, tris, rgb: materials[name] || materials.shell }
    })
}

function drawing(
  canvas: HTMLCanvasElement,
  camera: Camera,
  props: Props,
  lines: Line[],
  marked: Line,
  parts: ReturnType<typeof hull>,
) {
  const { radius, c, min, max } = props
  const ctx = canvas.getContext('2d')!
  const { near } = camera
  const az = (camera.turn * Math.PI) / 180,
    el = (camera.tilt * Math.PI) / 180
  const a = Math.cos(az),
    b = Math.sin(az),
    e = Math.sin(el),
    p = Math.cos(el)
  const full = near ? 1.28 : 4
  const center = near ? 0.48 : 1.75
  const zoom = Math.min((h - 40) / ((full + 0.5) * p + 2 * Math.abs(e)), near ? 161 : 141)
  const project = ([x, y, s]: Vec): Vec => {
    const f = a * x + b * y
    return [
      w / 2 + zoom * (-b * x + a * y),
      h / 2 + zoom * (f * e + (s - center) * p),
      f * p - (s - center) * e,
    ]
  }
  const jobs: Segment[] = [],
    pins: Pin[] = []
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const path = (from: Vec, to: Vec) => {
    ctx.beginPath()
    ctx.moveTo(from[0], from[1])
    ctx.lineTo(to[0], to[1])
  }
  const segment = (
    from: Vec,
    to: Vec,
    color: string,
    width: number,
    alpha: number,
    tip = false,
  ) => {
    jobs.push({ from, to, color, width, depth: (from[2] + to[2]) / 2, alpha, tip })
  }
  const label = (text: string, x: number, y: number, color = '#cfebf4', size = 12) => {
    ctx.font = '600 ' + size + 'px "Inter Variable",system-ui'
    ctx.fillStyle = color
    ctx.fillText(text, x, y)
  }
  ctx.strokeStyle = '#588caa'
  ctx.lineWidth = 0.9
  ctx.globalAlpha = 0.36
  const r = near ? 0.78 : 1
  const top = project([0, 0, 0])
  const floor = project([0, 0, full])
  for (let j = -4; j <= 4; j++) {
    const s = (j * r) / 4
    path(project([s, -r, full]), project([s, r, full]))
    ctx.stroke()
    path(project([-r, s, full]), project([r, s, full]))
    ctx.stroke()
  }
  ctx.globalAlpha = 0.64
  ctx.setLineDash([3, 5])
  path(top, floor)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 1
  if (Math.abs(p) > 0.32) {
    const x = 25
    ctx.strokeStyle = '#7398ae'
    ctx.lineWidth = 0.8
    path([x, top[1], 0], [x, floor[1], 0])
    ctx.stroke()
    label('s/l', x - 13, top[1] - 11)
    for (let j = 0; j <= (near ? 2 : 4); j++) {
      const s = near ? j * 0.5 : j
      const y = project([0, 0, s])[1]
      path([x - 4, y, 0], [x + 4, y, 0])
      ctx.stroke()
      label(String(s), x - 21, y + 4)
    }
  }
  for (const [x, y] of hubs) {
    let prev = project([x + radius, y, 0])
    for (let i = 1; i <= 60; i++) {
      const t = (i * 2 * Math.PI) / 60
      const next = project([x + radius * Math.cos(t), y + radius * Math.sin(t), 0])
      segment(prev, next, '#fedda6', 1.65, 0.97)
      prev = next
    }
    for (let j = 0; j < 2; j++) {
      const dx = j === 0 ? radius : 0,
        dy = j === 0 ? 0 : radius
      segment(project([x - dx, y - dy, 0]), project([x + dx, y + dy, 0]), '#fff2ce', 0.9, 0.65)
    }
  }
  for (const { points, tris, rgb } of parts) {
    const v = points.map(project)
    for (let j = 0; j < tris.length; j += 3) {
      const from = v[tris[j]],
        to = v[tris[j + 1]],
        third = v[tris[j + 2]]
      const x = (to[0] - from[0]) / zoom,
        y = (to[1] - from[1]) / zoom,
        z = to[2] - from[2]
      const u = (third[0] - from[0]) / zoom,
        k = (third[1] - from[1]) / zoom,
        l = third[2] - from[2]
      const nx = y * l - z * k,
        ny = z * u - x * l,
        nz = x * k - y * u
      if (Math.abs(nz) < 1e-12) continue
      const factor =
        0.51 +
        0.51 *
          Math.max(
            0,
            ((0.79 * nz - 0.31 * nx - 0.52 * ny) * Math.sign(nz)) / Math.hypot(nx, ny, nz),
          )
      const color = 'rgb(' + rgb.map((i) => Math.floor(i * factor)).join(',') + ')'
      jobs.push({
        from,
        to,
        third,
        depth: (from[2] + to[2] + third[2]) / 3,
        alpha: 1,
        width: 0.56,
        color,
      })
    }
  }
  for (const line of lines) {
    if (!line.length) continue
    let prev = project(line[0].pos)
    for (let i = 1; i < line.length; i++) {
      const pt = line[i],
        next = project(pt.pos)
      if (pt.pos[2] <= full + 0.02) {
        if (pt.pos[2] >= 0) pins.push({ screen: next, at: pt.pos })
        const depthShade = Math.min(
          0.97,
          Math.max(0.55, 0.82 + (next[2] + (pt.pos[2] - center) * e) * 0.35),
        )
        segment(
          prev,
          next,
          shade((line[i - 1][c.quantity] + pt[c.quantity]) / 2, min, max),
          near ? 2.35 : 1.82,
          depthShade,
          i % 52 === 36,
        )
      }
      prev = next
    }
  }
  jobs.sort((a, b) => a.depth - b.depth)
  for (const { from, to, third, color, width, alpha, tip } of jobs) {
    ctx.strokeStyle = ctx.fillStyle = color
    ctx.lineWidth = width
    ctx.globalAlpha = alpha
    path(from, to)
    if (third) {
      ctx.lineTo(third[0], third[1])
      ctx.closePath()
      ctx.fill()
    }
    ctx.stroke()
    if (tip) {
      const dx = to[0] - from[0],
        dy = to[1] - from[1],
        d = Math.hypot(dx, dy)
      if (d < 0.9) continue
      const x = dx / d,
        y = dy / d
      ctx.beginPath()
      ctx.moveTo(to[0] + 4 * x, to[1] + 4 * y)
      ctx.lineTo(to[0] - 3 * x - 2.9 * y, to[1] - 3 * y + 2.9 * x)
      ctx.lineTo(to[0] - 3 * x + 2.9 * y, to[1] - 3 * y - 2.9 * x)
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1
  if (c.station <= full) {
    ctx.beginPath()
    for (const { pos } of marked) {
      if (pos[2] > full) continue
      const [x, y] = project(pos)
      ctx.lineTo(x, y)
    }
    ctx.strokeStyle = 'rgba(6,23,41,.83)'
    ctx.lineWidth = 3.6
    ctx.stroke()
    ctx.strokeStyle = '#fafcfc'
    ctx.lineWidth = 1.5
    ctx.stroke()
    const [x, y] = project([c.x, c.y, c.station])
    ctx.beginPath()
    ctx.arc(x, y, 6, 0, Math.PI * 2)
    ctx.fillStyle = '#142a40'
    ctx.fill()
    ctx.lineWidth = 2.3
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x, y, 1.6, 0, Math.PI * 2)
    ctx.fillStyle = '#fff'
    ctx.fill()
  }
  const [x, y] = project([0, 0, center])
  for (const [pos, text, color] of [
    [[1, 0, center], 'x', '#ffb896'],
    [[0, 1, center], 'y', '#98f6d9'],
    [[0, 0, center + 1], 's', '#94c9ff'],
  ] as const) {
    const q = project([...pos])
    const dx = (q[0] - x) / zoom,
      dy = (q[1] - y) / zoom
    const u = w - 45,
      v = h - 44
    if (Math.hypot(dx, dy) < 0.1) continue
    path([u, v, 0], [u + 24 * dx, v + 24 * dy, 0])
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.stroke()
    label(text, u + 34 * dx - 3, v + 34 * dy + 4, color)
  }
  return pins
}

export function Orbit(props: Props) {
  const { c, sample, t, d, scale, radius, set } = props
  const ref = useRef<HTMLCanvasElement>(null)
  const [camera, look] = useState(start)
  const pins = useRef<Pin[]>([])
  const drag = useRef<{ x: number; y: number; start: Camera; id: number; moving: boolean } | null>(
    null,
  )
  const parts = useMemo(() => hull(d), [d])
  const lines = useMemo(() => fromDisks(sample, radius, scale), [sample, radius, scale])
  const marked = useMemo(
    () => trace(sample, [c.x, c.y, c.station], scale),
    [sample, c.x, c.y, c.station, scale],
  )
  useEffect(() => {
    if (ref.current) pins.current = drawing(ref.current, camera, props, lines, marked, parts)
  }, [camera, props, parts, lines, marked])
  const rotate = (v: Camera, tx: number, ty: number) =>
    look({ ...v, turn: v.turn + tx, tilt: Math.min(90, Math.max(-80, v.tilt + ty)) })
  return (
    <>
      <canvas
        className="wk-orbit"
        data-wake-orbit={lines.length}
        width={2 * w}
        height={2 * h}
        tabIndex={0}
        ref={ref}
        role="img"
        aria-label={t(
          '4枚の円板と平均流の3D流線。矢印キーで回転、Homeで初期表示。',
          'Mean streamlines across four disks. Rotate with arrow keys, reset with Home.',
        )}
        onKeyDown={(e) => {
          const { key } = e
          if (key === 'Home') look(start)
          else if (key === 'ArrowLeft') rotate(camera, 10, 0)
          else if (key === 'ArrowRight') rotate(camera, -10, 0)
          else if (key === 'ArrowUp') rotate(camera, 0, 10)
          else if (key === 'ArrowDown') rotate(camera, 0, -10)
          else return
          e.preventDefault()
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = {
            id: e.pointerId,
            start: camera,
            x: e.clientX,
            y: e.clientY,
            moving: false,
          }
        }}
        onPointerMove={(e) => {
          const u = drag.current
          if (!u || u.id !== e.pointerId) return
          const dx = e.clientX - u.x,
            dy = e.clientY - u.y
          if (Math.hypot(dx, dy) > 4) u.moving = true
          if (u.moving) rotate(u.start, -dx * 0.64, dy * 0.52)
        }}
        onLostPointerCapture={(e) => {
          if (e.pointerId === drag.current?.id) drag.current = null
        }}
        onPointerUp={(e) => {
          const u = drag.current
          if (!u || u.id !== e.pointerId) return
          drag.current = null
          if (u.moving) return
          const b = e.currentTarget.getBoundingClientRect()
          const x = (w * (e.clientX - b.left)) / b.width,
            y = (h * (e.clientY - b.top)) / b.height
          let best: Pin | undefined,
            dist = 26
          for (const q of pins.current) {
            const a = Math.hypot(q.screen[0] - x, q.screen[1] - y)
            if (a < dist) {
              dist = a
              best = q
            }
          }
          if (best) set({ x: short(best.at[0]), y: short(best.at[1]), station: short(best.at[2]) })
        }}
      />
      <div className="ro-tabs wk-orbit-tools">
        <button onClick={() => look(start)} data-orbit-home>
          {t('初期表示', 'Reset view')}
        </button>
        <button
          aria-pressed={camera.tilt === 90}
          onClick={() => look({ ...camera, turn: 0, tilt: 90 })}
        >
          {t('真上', 'Overhead')}
        </button>
        <button
          data-orbit-near
          aria-pressed={camera.near}
          onClick={() => look({ ...camera, near: !camera.near })}
        >
          {t('円板周辺を拡大', 'Zoom on disks')}
        </button>
      </div>
      <div className="wk-guidance">
        {t(
          'ドラッグや矢印キーで回転。色のついた線を押して測定点を移動できます。白は測定点を通る平均流の流線です。',
          'Drag or use the arrow keys to rotate. Select a colored line to move the probe. White traces the mean flow through the probe.',
        )}
        {camera.near &&
          c.station > 1.28 &&
          t(' 測定点は拡大範囲外にあります。', ' Probe outside close-up.')}
      </div>
    </>
  )
}
