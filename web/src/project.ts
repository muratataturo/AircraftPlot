import type { Camera, Display, Vec } from './model'

export type Projection = ReturnType<typeof projection>
const deg = Math.PI / 180
export function projection(parts: Display[], cam: Camera, w: number, h: number) {
  const { yaw, pitch, zoom, panX, panY } = cam
  const x = Math.cos(yaw * deg),
    y = Math.sin(yaw * deg),
    z = Math.sin(pitch * deg),
    horizontal = Math.cos(pitch * deg)
  const eye: Vec = [x * horizontal, y * horizontal, z],
    right: Vec = [-y, x, 0],
    up: Vec = [-x * z, -y * z, horizontal]
  let left = Infinity,
    bottom = Infinity,
    r = -Infinity,
    top = -Infinity
  for (const { xyz } of parts) {
    for (let i = 0; i < xyz.length; i += 3) {
      const u = right[0] * xyz[i] + right[1] * xyz[i + 1]
      const v = up[0] * xyz[i] + up[1] * xyz[i + 1] + up[2] * xyz[i + 2]
      if (u < left) left = u
      if (u > r) r = u
      if (v < bottom) bottom = v
      if (v > top) top = v
    }
  }
  const room = Math.max(h * 0.51, h - (w < 700 ? 173 : 216))
  const scale =
    zoom *
    Math.min(
      (w * (w > 700 ? 0.8 : 0.86)) / Math.max(r - left, 0.01),
      room / Math.max(top - bottom, 0.01),
    )
  const cx = w * (0.5 + panX) - (left + r) * 0.5 * scale,
    cy = h * (0.5 + panY) + (bottom + top) * 0.5 * scale + (w < 700 ? 3 : 8)
  function screen(x: number, y: number, z: number): [number, number] {
    return [
      cx + scale * (x * right[0] + y * right[1]),
      cy - scale * (x * up[0] + y * up[1] + z * up[2]),
    ]
  }
  return { eye, right, up, scale, cx, cy, screen, w, h }
}

export function makeShadow(parts: Display[], length: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 384
  const ctx = canvas.getContext('2d')!
  const extent = length * 2.6
  const mult = canvas.width / extent
  ctx.setTransform(mult, 0, 0, mult, ((extent - length) * mult) / 2, canvas.height / 2)
  ctx.fillStyle = '#102345'
  for (const { xyz, indices, material } of parts) {
    if (['glass', 'stripe', 'rim', 'signal'].includes(material)) continue
    ctx.beginPath()
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3
      const cross =
        (xyz[b] - xyz[a]) * (xyz[c + 1] - xyz[a + 1]) -
        (xyz[b + 1] - xyz[a + 1]) * (xyz[c] - xyz[a])
      if (cross <= 0) continue
      ctx.moveTo(xyz[a], xyz[a + 1])
      ctx.lineTo(xyz[b], xyz[b + 1])
      ctx.lineTo(xyz[c], xyz[c + 1])
      ctx.closePath()
    }
    ctx.fill()
  }
  const target = document.createElement('canvas')
  target.width = target.height = canvas.width
  const blur = target.getContext('2d')!
  blur.filter = 'blur(7px)'
  blur.drawImage(canvas, 0, 0)
  return target
}

export function prepare(canvas: HTMLCanvasElement, view: Projection, dpr: number) {
  const { w, h } = view
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  return ctx
}

export function background(
  canvas: HTMLCanvasElement,
  p: Projection,
  length: number,
  dark: boolean,
  grid: boolean,
  shadow: HTMLCanvasElement | null,
  dpr: number,
) {
  const ctx = prepare(canvas, p, dpr)
  const { w, h, scale, eye, right, up, screen } = p
  const fade = Math.min(Math.abs(eye[2]) * 5, 1)
  const base = -length * (length > 15 ? 0.135 : 0.22)
  if (grid && fade > 0.02) {
    const radius = Math.max(w, h) * 0.82
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, radius)
    gradient.addColorStop(0, dark ? '#bbd3f52c' : '#7b94b834')
    gradient.addColorStop(1, dark ? '#bbd3f500' : '#8194b519')
    ctx.strokeStyle = gradient
    ctx.lineWidth = 0.85
    ctx.globalAlpha = fade
    const step = Math.pow(2, Math.round(Math.log2(48 / scale)))
    const count = Math.min(
      180,
      Math.ceil((w + h) / (step * scale * Math.max(Math.abs(eye[2]), 0.15))),
    )
    const radiusM = step * count
    const anchor = Math.round(length / 2 / step) * step
    ctx.beginPath()
    for (let i = -count; i <= count; i++) {
      ctx.moveTo(...screen(anchor + i * step, -radiusM, base))
      ctx.lineTo(...screen(anchor + i * step, radiusM, base))
      ctx.moveTo(...screen(anchor - radiusM, i * step, base))
      ctx.lineTo(...screen(anchor + radiusM, i * step, base))
    }
    ctx.stroke()
  }
  if (shadow && eye[2] > 0.01) {
    ctx.save()
    const extent = length * 2.6
    const pixel = (extent / shadow.width) * scale
    const [x, y] = screen(
      (length - extent) / 2 + length * 0.016,
      -extent / 2 + length * 0.025,
      base,
    )
    ctx.transform(right[0] * pixel, -up[0] * pixel, right[1] * pixel, -up[1] * pixel, x, y)
    ctx.globalAlpha = (dark ? 0.46 : 0.185) * fade
    ctx.drawImage(shadow, 0, 0)
    ctx.restore()
  }
  ctx.globalAlpha = 1
}

export function markings(
  canvas: HTMLCanvasElement,
  p: Projection,
  length: number,
  parts: Display[],
  dims: boolean,
  dark: boolean,
  dpr: number,
) {
  const ctx = prepare(canvas, p, dpr)
  const { screen, w, h, scale } = p
  const ink = dark ? '#d1ddf4' : '#556984'
  if (w > 630) {
    const ticks = [1, 2, 5, 10, 20, 50].map((v) => v * (length < 12 ? 0.1 : 1))
    const size = ticks.find((v) => v * scale > 48) ?? ticks.at(-1)!
    const left = 28,
      bottom = h - 24
    if (size * scale < 160) {
      ctx.strokeStyle = ink
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(left, bottom - 6)
      ctx.lineTo(left, bottom)
      ctx.lineTo(left + size * scale, bottom)
      ctx.lineTo(left + size * scale, bottom - 6)
      ctx.stroke()
      ctx.font = '500 11px "IBM Plex Mono", monospace'
      ctx.fillStyle = ink
      ctx.fillText(size + ' m', left, bottom - 13)
    }
  }
  if (!dims) return
  const color = dark ? '#99ccff' : '#2050c5'
  const labels: [number, number, number][] = []
  const dimension = (a: Vec, b: Vec, amount: number) => {
    const [ax, ay] = screen(...a),
      [bx, by] = screen(...b)
    if (Math.hypot(ax - bx, ay - by) < 28) return
    ctx.lineWidth = 1.2
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.stroke()
    ctx.setLineDash([])
    for (const [x, y] of [
      [ax, ay],
      [bx, by],
    ]) {
      ctx.beginPath()
      ctx.arc(x, y, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
    const candidates = [0.29, 0.71, 0.5, 0.17, 0.83]
    for (const f of candidates) {
      const x = ax + (bx - ax) * f,
        y = ay + (by - ay) * f
      if (x < 36 || x > w - 36 || y < 18 || y > h - 20) continue
      if (labels.some(([tx, ty]) => Math.abs(tx - x) < 72 && Math.abs(ty - y) < 28)) continue
      labels.push([x, y, amount])
      break
    }
  }
  if (parts.some((part) => part.group === 'cabin')) dimension([0, 0, 0], [length, 0, 0], length)
  const wing = parts.find((part) => part.group === 'main_wing' && part.material === 'wing')
  if (wing) {
    // Read the tip stations from the transformed mesh, including sweep and dihedral.
    let y = 0,
      x = 0,
      z = 0,
      count = 0
    for (let i = 0; i < wing.xyz.length; i += 3) {
      const station = wing.xyz[i + 1]
      if (station > y) {
        y = station
        x = 0
        z = 0
        count = 0
      }
      if (station === y) {
        x += wing.xyz[i]
        z += wing.xyz[i + 2]
        count++
      }
    }
    if (count > 0) dimension([x / count, -y, z / count], [x / count, y, z / count], y * 2)
  }
  for (const [x, y, amount] of labels) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x - 34, y - 12, 68, 24, 5)
    ctx.fill()
    ctx.font = '500 12px "IBM Plex Mono",monospace'
    ctx.textAlign = 'center'
    ctx.fillStyle = dark ? '#14223a' : 'white'
    ctx.fillText(amount.toFixed(1) + ' m', x, y + 4)
  }
}
