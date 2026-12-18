import { paintColor, type Display, type Settings } from './model'
import type { Projection } from './project'

// Orthographic fallback for browsers with hardware acceleration disabled.
// The same coordinates and camera are used by both rendering paths.
export function software(
  ctx: CanvasRenderingContext2D,
  parts: Display[],
  s: Settings,
  p: Projection,
  dpr: number,
) {
  const { width: w, height: h } = ctx.canvas
  const frame = ctx.createImageData(w, h)
  const zbuffer = new Float32Array(w * h).fill(-Infinity)
  const pixel = new Uint32Array(frame.data.buffer)
  const { right, up, eye, cx, cy, scale } = p
  for (const part of parts) {
    if (s.hidden.includes(part.group)) continue
    const { xyz, indices, material } = part
    const points = new Float32Array(xyz.length)
    const color = paintColor(material, s.paint)
    const plain = ['shell', 'metal', 'rim', 'wing'].includes(material)
    const lineColor = plain ? (s.dark ? '#c1d8ee' : '#57759d') : color
    ctx.fillStyle = lineColor
    ctx.strokeStyle = lineColor
    for (let i = 0; i < xyz.length; i += 3) {
      const x = xyz[i],
        y = xyz[i + 1],
        z = xyz[i + 2]
      points[i] = dpr * (cx + scale * (right[0] * x + right[1] * y))
      points[i + 1] = dpr * (cy - scale * (up[0] * x + up[1] * y + up[2] * z))
      points[i + 2] = eye[0] * x + eye[1] * y + eye[2] * z
      if (s.mode === 'points') ctx.fillRect(points[i] / dpr, points[i + 1] / dpr, 1.5, 1.5)
    }
    if (s.mode === 'points') continue
    const rgb = parseInt(color.slice(1), 16)
    ctx.beginPath()
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3
      const x = points[a],
        y = points[a + 1],
        z = points[a + 2]
      const bx = points[b],
        by = points[b + 1],
        cx1 = points[c],
        cy1 = points[c + 1]
      if (s.mode === 'wire') {
        ctx.moveTo(x / dpr, y / dpr)
        ctx.lineTo(bx / dpr, by / dpr)
        ctx.lineTo(cx1 / dpr, cy1 / dpr)
        ctx.closePath()
        continue
      }
      const det = (bx - x) * (cy1 - y) - (by - y) * (cx1 - x)
      if (Math.abs(det) < 1e-8) continue
      const low = Math.max(0, Math.floor(Math.min(x, bx, cx1))),
        high = Math.min(w - 1, Math.ceil(Math.max(x, bx, cx1)))
      const top = Math.max(0, Math.floor(Math.min(y, by, cy1))),
        bottom = Math.min(h - 1, Math.ceil(Math.max(y, by, cy1)))
      const dx = xyz[b] - xyz[a],
        dy = xyz[b + 1] - xyz[a + 1],
        dz = xyz[b + 2] - xyz[a + 2]
      const ex = xyz[c] - xyz[a],
        ey = xyz[c + 1] - xyz[a + 1],
        ez = xyz[c + 2] - xyz[a + 2]
      const nx = dy * ez - dz * ey,
        ny = dz * ex - dx * ez,
        nz = dx * ey - dy * ex
      const light =
        0.62 +
        0.4 *
          Math.max(
            0,
            ((-0.45 * nx - 0.36 * ny + 0.81 * nz) * (det < 0 ? 1 : -1)) /
              (Math.hypot(nx, ny, nz) || 1),
          )
      const r = Math.min(255, (rgb >> 16) * light),
        g = Math.min(255, ((rgb >> 8) & 255) * light),
        bl = Math.min(255, (rgb & 255) * light)
      const packed = 0xff000000 | (bl << 16) | (g << 8) | r
      for (let j = top; j <= bottom; j++) {
        for (let k = low; k <= high; k++) {
          const u = ((k + 0.5 - x) * (cy1 - y) - (j + 0.5 - y) * (cx1 - x)) / det
          const v = ((j + 0.5 - y) * (bx - x) - (k + 0.5 - x) * (by - y)) / det
          if (u < 0 || v < 0 || u + v > 1) continue
          const depth = z + u * (points[b + 2] - z) + v * (points[c + 2] - z)
          const index = j * w + k
          if (depth > zbuffer[index]) {
            zbuffer[index] = depth
            pixel[index] = packed
          }
        }
      }
    }
    if (s.mode === 'wire') {
      ctx.lineWidth = 0.7
      ctx.stroke()
    }
  }
  if (s.mode === 'solid') ctx.putImageData(frame, 0, 0)
}
