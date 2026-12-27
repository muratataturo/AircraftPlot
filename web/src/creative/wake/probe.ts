import type { Display, Vec } from './data'

const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v))

function scalar(
  a: Int16Array | Float64Array,
  start: number,
  nx: number,
  ny: number,
  nz: number,
  x: number,
  y: number,
  s: number,
) {
  x = clamp(x, nx)
  y = clamp(y, ny)
  s = clamp(s, nz)
  const i = Math.min(nx - 2, Math.floor(x)),
    j = Math.min(ny - 2, Math.floor(y)),
    k = Math.min(nz - 2, Math.floor(s))
  const fx = x - i,
    fy = y - j,
    fz = s - k
  const l = start + (i * ny + j) * nz + k,
    step = ny * nz
  const mix = (p: number) => a[p] + fz * (a[p + 1] - a[p])
  return (
    (1 - fx) * ((1 - fy) * mix(l) + fy * mix(l + nz)) +
    fx * ((1 - fy) * mix(l + step) + fy * mix(l + step + nz))
  )
}

export function volumes(
  b: ArrayBuffer | Float64Array,
  d: Pick<Display, 'shape' | 'origin' | 'h' | 'factors' | 'quarter'>,
  speed: number,
  density: number,
) {
  const [nx, ny, nz] = d.shape
  const [x0, y0, z0] = d.origin
  const q = d.factors
  const a = b instanceof Float64Array ? b : new Int16Array(b)
  const startV = (nx + 1) * ny * nz
  const startW = startV + nx * (ny + 1) * nz
  const startP = startW + nx * ny * (nz + 1)
  if (a.length !== startP + nx * ny * nz) throw Error('grid length')
  return (x: number, y: number, s: number) => {
    const i = ((d.quarter ? Math.abs(x) : x) - x0) / d.h
    const j = ((d.quarter ? Math.abs(y) : y) - y0) / d.h
    const k = (s - z0) / d.h
    const u =
      scalar(a, 0, nx + 1, ny, nz, i, j - 0.5, k - 0.5) *
      q[0] *
      speed *
      (d.quarter ? Math.sign(x) : 1)
    const v =
      scalar(a, startV, nx, ny + 1, nz, i - 0.5, j, k - 0.5) *
      q[1] *
      speed *
      (d.quarter ? Math.sign(y) : 1)
    const w = scalar(a, startW, nx, ny, nz + 1, i - 0.5, j - 0.5, k) * q[2] * speed
    const p =
      scalar(a, startP, nx, ny, nz, i - 0.5, j - 0.5, k - 0.5) * q[3] * speed * speed * density
    return { u, v, down: w, pressure: p, speed: Math.sqrt(u * u + v * v + w * w) }
  }
}
export type Sampler = ReturnType<typeof volumes>
export const range = 1.65
export const low = -0.5
export const high = 4
export const point = (top: boolean, x: number, s: number, fx: number, fy: number): Vec => [
  top ? range * (1 - 2 * fy) : x,
  range * (2 * fx - 1),
  top ? s : low + (high - low) * fy,
]
export const forward = (a: number) => (a / range + 1) / 2
export const vertical = (a: number) => (a - low) / (high - low)
export const palette = ['#172d54', '#22548b', '#0a889d', '#32c7b7', '#d7ee89', '#ffc570', '#f46051']
const colors = palette.map((v) => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)))
const rgb = Array.from({ length: 256 }, (_, i) => {
  const k = (i / 255) * (colors.length - 1)
  const n = Math.min(colors.length - 2, Math.floor(k))
  return colors[n].map((r, j) => Math.round(r + (k - n) * (colors[n + 1][j] - r)))
})

const cssColors = rgb.map((c) => 'rgb(' + c.join(',') + ')')
export function shade(value: number, min: number, max: number) {
  return cssColors[clamp(Math.round(((value - min) * 255) / (max - min)), 256)]
}

export function raster(
  canvas: HTMLCanvasElement,
  sample: Sampler,
  top: boolean,
  x: number,
  s: number,
  field: 'speed' | 'down' | 'pressure',
  min: number,
  max: number,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = canvas
  const image = ctx.createImageData(w, h)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const at = point(top, x, s, (i + 0.5) / w, (j + 0.5) / h)
      const value = sample(...at)[field]
      const color = rgb[clamp(Math.round(((value - min) * 255) / (max - min)), 256)]
      const o = 4 * (j * w + i)
      for (let k = 0; k < 3; k++) image.data[o + k] = color[k]
      image.data[o + 3] = 255
    }
  ctx.putImageData(image, 0, 0)
  ctx.lineWidth = 1.45
  ctx.lineCap = 'round'
  for (let j = 1; j < h / 23; j++) {
    for (let i = 1; i < 16; i++) {
      const px = (i * w) / 16,
        py = j * 23
      const p = sample(...point(top, x, s, px / w, py / h))
      const dx = p.v,
        dy = top ? -p.u : p.down
      const norm = Math.hypot(dx, dy)
      if (norm < 0.035 * Math.max(0.01, p.speed)) continue
      const l = Math.min(15, 4 + (12 * norm) / Math.max(0.1, Math.abs(p.speed) + 1))
      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(Math.atan2(dy, dx))
      ctx.strokeStyle =
        (p[field] - min) / (max - min) > 0.48 ? 'rgba(7,28,47,.72)' : 'rgba(220,252,255,.7)'
      ctx.beginPath()
      ctx.moveTo(-l / 2, 0)
      ctx.lineTo(l / 2, 0)
      ctx.lineTo(l / 2 - 3, -2)
      ctx.moveTo(l / 2, 0)
      ctx.lineTo(l / 2 - 3, 2)
      ctx.stroke()
      ctx.restore()
    }
  }
}
