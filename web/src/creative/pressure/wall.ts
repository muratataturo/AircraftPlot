import type { Profile, Settings, Side, Tap } from './model'

// Positions and surface coefficients remain coupled through the original
// solver point IDs. Each wall quad is split only for rasterization.
export type Wall = { v: Float32Array; q: Uint32Array }
export function wall(bytes: ArrayBuffer): Wall {
  const [n, m] = new Uint32Array(bytes, 0, 2)
  if (n !== m + 2 || m < 1000 || m > 30000 || 8 + 16 * (m + n) !== bytes.byteLength)
    throw new Error('mesh')
  return { v: new Float32Array(bytes, 8, n * 4), q: new Uint32Array(bytes, 8 + n * 16, m * 4) }
}
type Color = [number, number, number]
const colors: Color[] = [
  [43, 34, 111],
  [33, 95, 164],
  [48, 161, 179],
  [144, 218, 199],
  [235, 239, 214],
  [255, 187, 106],
  [201, 76, 46],
  [128, 23, 47],
]
const errors: Color[] = [
  [33, 64, 159],
  [78, 159, 211],
  [245, 247, 240],
  [240, 143, 72],
  [174, 39, 30],
]
function mix(scale: Color[], value: number): Color {
  const n = scale.length - 1,
    t = Math.min(n, Math.max(0, value * n)),
    k = Math.min(n - 1, Math.floor(t)),
    a = scale[k],
    b = scale[k + 1]
  return a.map((v, i) => Math.round(v + (t - k) * (b[i] - v))) as Color
}
export const errorColor = (e: number) => 'rgb(' + mix(errors, 0.5 + e / 1.5) + ')'
const ramp = new Uint8ClampedArray(1024 * 4)
for (let i = 0; i < 1024; i++) ramp.set([...mix(colors, i / 1023), 255], i * 4)
const rgba = new Uint32Array(ramp.buffer)
const metal = new Uint8ClampedArray(256 * 4)
for (let i = 0; i < 256; i++)
  metal.set(
    [
      ...mix(
        [
          [96, 124, 142],
          [173, 196, 209],
          [226, 238, 243],
        ],
        i / 255,
      ),
      255,
    ],
    i * 4,
  )
const shaded = new Uint32Array(metal.buffer)
// Use the wall geometry for a neutral backdrop. Keep the CP mode unlit.
function lighting(source: Wall, sign: number) {
  const { v, q } = source
  const normal = new Float32Array(v.length)
  for (let i = 0; i < q.length; i += 4) {
    const a = q[i] * 4,
      b = q[i + 1] * 4,
      c = q[i + 2] * 4,
      d = q[i + 3] * 4
    const ax = v[c] - v[a],
      ay = v[c + 1] - v[a + 1],
      az = v[c + 2] - v[a + 2]
    const bx = v[d] - v[b],
      by = v[d + 1] - v[b + 1],
      bz = v[d + 2] - v[b + 2]
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx
    for (let j = i; j < i + 4; j++) {
      const k = q[j] * 4
      normal[k] += nx
      normal[k + 1] += ny
      normal[k + 2] += nz
    }
  }
  for (let i = 0; i < v.length; i += 4) {
    const x = normal[i],
      y = normal[i + 1],
      z = normal[i + 2]
    normal[i] = Math.min(
      255,
      (255 * Math.abs(-0.53 * x + 0.27 * y + 0.8 * sign * z)) /
        Math.max(Math.hypot(x, y, z), 1e-10),
    )
  }
  return normal
}
type Project = (x: number, y: number, z: number) => [number, number, number]
export function project(
  width: number,
  height: number,
  { tilt, wing, side }: Pick<Settings, 'tilt' | 'wing' | 'side'>,
): Project {
  const beta = tilt ? 0.32 : 0,
    pitch = tilt ? 0.82 : 0
  const sign = side === 'upper' ? 1 : -1
  const dx = Math.cos(beta),
    dy = Math.sin(beta),
    cz = Math.cos(pitch),
    sz = Math.sin(pitch)
  const zoom = wing
    ? Math.min(width / 30.6, height / (tilt ? 25.5 : 24.9))
    : Math.min(width / 66, height / (tilt ? 54 : 67))
  return (x, y, z) => {
    const u = x - (wing ? 36.5 : 33.75),
      v = y - (wing ? 16.3 : 0),
      w = z - (wing ? 5.15 : 4.8)
    const a = v * dx - u * dy,
      b = u * dx + v * dy
    return [
      width * 0.5 + a * zoom,
      height * 0.5 + (b * cz - w * sz) * sign * zoom,
      (b * sz + w * cz) * sign,
    ]
  }
}
export function render(
  canvas: HTMLCanvasElement,
  source: Wall,
  state: Pick<Settings, 'tilt' | 'wing' | 'side' | 'delta'>,
) {
  const width = canvas.width,
    height = canvas.height
  const ctx = canvas.getContext('2d')!
  const proj = project(width, height, state)
  const light = state.delta ? lighting(source, state.side === 'upper' ? 1 : -1) : null
  const { v, q } = source,
    screen = new Float32Array(v.length)
  for (let i = 0; i < v.length; i += 4) {
    const [x, y, z] = proj(v[i], v[i + 1], v[i + 2])
    screen[i] = x
    screen[i + 1] = y
    screen[i + 2] = z
    screen[i + 3] = light ? light[i] : v[i + 3]
  }
  const image = ctx.createImageData(width, height)
  const dest = new Uint32Array(image.data.buffer)
  const depth = new Float32Array(width * height).fill(-Infinity)
  function triangle(i: number, j: number, k: number) {
    const x = screen[i],
      y = screen[i + 1]
    const bx = screen[j],
      by = screen[j + 1],
      cx = screen[k],
      cy = screen[k + 1]
    const x0 = Math.max(0, Math.ceil(Math.min(x, bx, cx) - 0.5))
    const x1 = Math.min(width - 1, Math.floor(Math.max(x, bx, cx) - 0.5))
    const y0 = Math.max(0, Math.ceil(Math.min(y, by, cy) - 0.5))
    const y1 = Math.min(height - 1, Math.floor(Math.max(y, by, cy) - 0.5))
    if (x0 > x1 || y0 > y1) return
    const det = (bx - x) * (cy - y) - (cx - x) * (by - y)
    if (Math.abs(det) < 1e-9) return
    const gu = (cy - y) / det,
      gv = (y - by) / det,
      hu = (x - cx) / det,
      hv = (bx - x) / det
    for (let t = y0; t <= y1; t++) {
      const r = t + 0.5 - y
      let u = (x0 + 0.5 - x) * gu + r * hu,
        w = (x0 + 0.5 - x) * gv + r * hv
      for (let s = x0; s <= x1; s++, u += gu, w += gv) {
        const b = 1 - u - w
        if (Math.min(u, w, b) < -1e-6) continue
        const pixel = t * width + s
        const z = b * screen[i + 2] + u * screen[j + 2] + w * screen[k + 2]
        if (z <= depth[pixel]) continue
        depth[pixel] = z
        if (state.delta) {
          const tone = b * screen[i + 3] + u * screen[j + 3] + w * screen[k + 3]
          dest[pixel] = shaded[Math.round(tone)]
        } else {
          const cp = b * screen[i + 3] + u * screen[j + 3] + w * screen[k + 3]
          dest[pixel] = rgba[Math.min(1023, Math.max(0, Math.round(((cp + 1.4) * 1023) / 2.2)))]
        }
      }
    }
  }
  for (let i = 0; i < q.length; i += 4) {
    const a = q[i] * 4,
      b = q[i + 1] * 4,
      c = q[i + 2] * 4,
      d = q[i + 3] * 4
    triangle(a, b, c)
    triangle(a, c, d)
  }
  ctx.putImageData(image, 0, 0)
}
export function xyz(row: Profile, y: number, side: Side, x: number): [number, number, number] {
  const trace = row[side]
  const j = Math.max(
    1,
    trace.findIndex((p) => p[0] >= x),
  )
  const [a, b] = [trace[j - 1], trace[j]]
  return [row.le + x * row.chord, y, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])]
}
export type Marker = { x: number; y: number; tap: Tap }
export function overlay(
  ctx: CanvasRenderingContext2D,
  state: Settings,
  profiles: Profile[],
  rows: Tap[][],
  spans: number[],
) {
  const { width, height } = ctx.canvas
  const proj = project(width, height, state)
  const unit = width / 680
  const markers: Marker[] = []
  const s = profiles[state.station],
    selected = rows[state.station].find((t) => t.slot === state.slot)!
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (let i = 0; i < profiles.length; i++) {
    const profile = profiles[i]
    ctx.beginPath()
    for (const [x, z] of profile[state.side]) {
      const [u, v] = proj(profile.le + x * profile.chord, spans[i], z)
      ctx.lineTo(u, v)
    }
    ctx.strokeStyle = i === state.station ? '#102841' : 'rgba(14,38,67,.37)'
    ctx.lineWidth = (i === state.station ? 2.6 : 1) * unit
    if (!state.delta && i === state.station) {
      ctx.strokeStyle = '#fff'
    }
    ctx.stroke()
    for (const tap of rows[i]) {
      if (tap.side !== state.side) continue
      const [x, y] = proj(...xyz(profile, spans[i], tap.side, tap.x))
      markers.push({ x, y, tap })
      if (!state.delta || tap.error === null) continue
      const size = (state.wing ? 3.5 : 2.65) * unit
      ctx.beginPath()
      ctx.arc(x, y, size, 0, Math.PI * 2)
      ctx.fillStyle = errorColor(tap.error)
      ctx.fill()
      ctx.strokeStyle = '#19334f'
      ctx.lineWidth = 0.7 * unit
      ctx.stroke()
    }
  }
  const [x, y] = proj(...xyz(s, spans[state.station], selected.side, selected.x))
  ctx.beginPath()
  ctx.arc(x, y, 8 * unit, 0, Math.PI * 2)
  ctx.strokeStyle = '#102035'
  ctx.lineWidth = 5 * unit
  ctx.stroke()
  ctx.strokeStyle = 'white'
  ctx.lineWidth = 2 * unit
  ctx.stroke()
  ctx.restore()
  return markers
}
