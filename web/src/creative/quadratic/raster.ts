import type { View } from './model'

export const palette = ['#284972', '#1c6fa7', '#18a7b1', '#65d6b3', '#e3ed8b', '#ffbd54', '#e75a32']
export const diverge = ['#2054a3', '#5093d4', '#bedff1', '#f4f4ed', '#f5c0a1', '#e87c50', '#b13832']

function ramp(colors: string[]) {
  const base = colors.map((c) => [1, 3, 5].map((j) => parseInt(c.slice(j, j + 2), 16)))
  return Array.from({ length: 256 }, (_, i) => {
    const x = (i * (base.length - 1)) / 255,
      j = Math.min(Math.floor(x), base.length - 2)
    return base[j].map((v, k) => Math.round(v + (base[j + 1][k] - v) * (x - j)))
  })
}
const rgb = ramp(palette),
  stress = ramp(diverge)
export function shade(v: number, limit: number) {
  const i = Math.round(Math.min(1, Math.max(0, 0.5 + (0.5 * v) / limit)) * 255)
  return 'rgb(' + stress[i].join(',') + ')'
}

type Pose = { yaw: number; pitch: number; scale: number }
export function draw(
  canvas: HTMLCanvasElement,
  view: Pick<View, 'xyz' | 'panels'>,
  u: Float32Array,
  at: number,
  umax: number,
  pose: Pose,
  axis = 1,
  colorField: Float32Array = u,
) {
  const { width: w, height: h } = canvas
  const cx = canvas.getContext('2d')!
  const pixels = cx.createImageData(w, h),
    data = pixels.data
  const depth = new Float32Array(w * h).fill(-1e9),
    span = new Float32Array(w * h).fill(NaN)
  const a = (pose.yaw * Math.PI) / 180,
    b = (pose.pitch * Math.PI) / 180
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b)
  const xyz = view.xyz,
    faces = view.panels
  const n = xyz.length / 3,
    xx = new Float32Array(n),
    yy = new Float32Array(n),
    zz = new Float32Array(n),
    color = new Float32Array(n)
  let left = 1e9,
    right = -1e9,
    top = 1e9,
    bottom = -1e9
  for (let i = 0; i < n; i++) {
    const j = 3 * i,
      x = xyz[j] + pose.scale * u[j],
      y = xyz[j + 1] + pose.scale * u[j + 1],
      z = xyz[j + 2] + pose.scale * u[j + 2]
    const chord = x * ca - y * sa
    xx[i] = y * ca + x * sa
    yy[i] = -chord * sb - z * cb
    zz[i] = -chord * cb + z * sb
    left = Math.min(left, xx[i])
    right = Math.max(right, xx[i])
    top = Math.min(top, yy[i])
    bottom = Math.max(bottom, yy[i])
    color[i] = Math.min(
      255,
      (255000 * Math.hypot(colorField[j], colorField[j + 1], colorField[j + 2])) / umax,
    )
  }
  const s = 0.92 * Math.min(w / (right - left), h / (bottom - top))
  for (let i = 0; i < n; i++) {
    xx[i] = w / 2 + s * (xx[i] - 0.5 * (left + right))
    yy[i] = h / 2 + s * (yy[i] - 0.5 * (top + bottom))
    zz[i] *= s
  }
  for (let f = 0; f < faces.length; f += 3) {
    const i = faces[f],
      j = faces[f + 1],
      k = faces[f + 2]
    const x = xx[i],
      y = yy[i],
      z = zz[i]
    const ax = xx[j] - x,
      ay = yy[j] - y,
      az = zz[j] - z,
      bx = xx[k] - x,
      by = yy[k] - y,
      bz = zz[k] - z
    const det = ax * by - bx * ay
    if (Math.abs(det) < 1e-10) continue
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz
    const light =
      0.68 + 0.32 * Math.abs((-0.26 * nx - 0.45 * ny + 0.85 * det) / Math.hypot(nx, ny, det))
    const x0 = Math.ceil(Math.min(x, xx[j], xx[k])),
      x1 = Math.floor(Math.max(x, xx[j], xx[k]))
    const y0 = Math.ceil(Math.min(y, yy[j], yy[k])),
      y1 = Math.floor(Math.max(y, yy[j], yy[k]))
    for (let r = y0; r <= y1; r++)
      for (let c = x0; c <= x1; c++) {
        const q = ((c - x) * by - (r - y) * bx) / det,
          t = (ax * (r - y) - ay * (c - x)) / det
        if (q < 0 || t < 0 || q + t > 1) continue
        const p = w * r + c,
          d = z + q * az + t * bz
        if (depth[p] >= d) continue
        depth[p] = d
        const l = 1 - q - t,
          m = 3 * i + axis
        const y0 = (span[p] = xyz[m] * l + xyz[3 * j + axis] * q + xyz[3 * k + axis] * t)
        const delta = Math.abs(y0 - at) * s
        const col =
          rgb[Math.max(0, Math.min(255, Math.round(color[i] * l + color[j] * q + color[k] * t)))]
        const stripe = delta < Math.max(1.25, w * 0.0016)
        const rim = delta < Math.max(2.2, w * 0.0035)
        const offset = 4 * p
        data[offset] = stripe ? 255 : rim ? 23 : col[0] * light
        data[offset + 1] = stripe ? 255 : rim ? 36 : col[1] * light
        data[offset + 2] = stripe ? 255 : rim ? 54 : col[2] * light
        data[offset + 3] = 255
      }
  }
  cx.putImageData(pixels, 0, 0)
  return span
}
