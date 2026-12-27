import {
  bounds,
  clip,
  gridPoint,
  minus,
  palette,
  range,
  type Plot,
  type Point,
  type Scene,
  type Surface,
} from './surface'

export type Camera = { yaw: number; pitch: number; zoom: number; x: number; y: number }
export type Probe = { value: number; position: Point; solid?: boolean }
export type Picker = (x: number, y: number) => Probe | undefined
const origin = (p: Point, s: Scene) =>
  p.map((v, i) => v * s.stats.h + [s.stats.x0, s.stats.y0, s.stats.z0][i]) as Point

/** Software depth buffer so the same fields are available without WebGL.
 * Coordinates are in cell units. The horizontal axis on a side view is x. */
export function paintSurface(
  ctx: CanvasRenderingContext2D,
  scene: Scene | null,
  surf: Surface,
  plot: Plot,
  cam: Camera,
  gain: number,
  grid: boolean,
  held: boolean,
  ratio: number,
  lines: Point[][],
  scaleRange?: number[],
  // For motion studies, fit the undeformed shape once with space for both extrema.
  referencePadding?: number,
  overlay?: (project: (v: Point) => Point) => void,
  // A common set of world coordinates keeps adjacent views at the same scale.
  sharedFrame?: readonly Point[],
): Picker {
  const { width: w, height: h } = ctx.canvas
  // Gallery walls are already in metres and supply their own scale.
  if (!scene && !scaleRange) throw Error('Missing scale for surface in metres')
  const mid: Point = scene ? bounds(scene).mid : [0, 0, 0]
  const a = (cam.yaw * Math.PI) / 180,
    p = (cam.pitch * Math.PI) / 180
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cp = Math.cos(p),
    sp = Math.sin(p)
  const rotate = (x: number, y: number, z: number): Point => [
    ca * x + sa * y,
    (sa * x - ca * y) * sp - cp * z,
    (sa * x - ca * y) * cp + sp * z,
  ]
  const vertices = surf.vertices.map((v) => {
    const d = minus(v.p, mid)
    return rotate(d[0] + gain * v.u[0], d[1] + gain * v.u[1], d[2] + gain * v.u[2])
  })
  let xmin = Infinity,
    xmax = -Infinity,
    ymin = Infinity,
    ymax = -Infinity
  const pad = referencePadding ?? 0
  const frame = sharedFrame
    ? sharedFrame.map((r) => rotate(...minus(r, mid)))
    : referencePadding === undefined
      ? vertices
      : surf.vertices.map((v) => rotate(...minus(v.p, mid)))
  for (const [x, y] of frame) {
    xmin = Math.min(xmin, x - pad)
    xmax = Math.max(xmax, x + pad)
    ymin = Math.min(ymin, y - pad)
    ymax = Math.max(ymax, y + pad)
  }
  const scale =
    cam.zoom *
    Math.min((0.875 * w) / Math.max(0.1, xmax - xmin), (0.846 * h) / Math.max(0.1, ymax - ymin))
  const x0 = w * (0.5 + cam.x) - (scale * (xmin + xmax)) / 2,
    y0 = h * (0.5 + cam.y) - (scale * (ymin + ymax)) / 2
  for (const v of vertices) {
    v[0] = x0 + scale * v[0]
    v[1] = y0 + scale * v[1]
    v[2] *= scale
  }
  const pixels = ctx.createImageData(w, h),
    image = pixels.data
  const depth = new Float32Array(w * h).fill(-Infinity),
    field = new Float32Array(w * h)
  const [lo, hi] = scaleRange ?? range(scene!, plot),
    colors = palette(plot)
  const faces = surf.faces,
    nodes = surf.vertices
  for (let k = 0; k < faces.length; k += 3) {
    const i = faces[k],
      j = faces[k + 1],
      l = faces[k + 2]
    const v = vertices[i],
      u = vertices[j],
      t = vertices[l]
    const dx = u[0] - v[0],
      dy = u[1] - v[1],
      dz = u[2] - v[2]
    const ex = t[0] - v[0],
      ey = t[1] - v[1],
      ez = t[2] - v[2]
    const det = dx * ey - ex * dy
    if (Math.abs(det) < 1e-7) continue
    const left = Math.max(0, Math.floor(Math.min(v[0], u[0], t[0]))),
      right = Math.min(w - 1, Math.ceil(Math.max(v[0], u[0], t[0])))
    const top = Math.max(0, Math.floor(Math.min(v[1], u[1], t[1]))),
      bottom = Math.min(h - 1, Math.ceil(Math.max(v[1], u[1], t[1])))
    const nx = dy * ez - dz * ey,
      ny = dz * ex - dx * ez
    const light =
      ((-0.28 * nx - 0.56 * ny + 0.73 * det) * Math.sign(det)) / (Math.hypot(nx, ny, det) || 1)
    const shade = 0.72 + 0.31 * clip(light, 0, 1)
    const edgeScale = (ratio * 0.65) / (Math.abs(det) + 1e-10)
    const bEdge = Math.hypot(ex, ey) * edgeScale,
      cEdge = Math.hypot(dx, dy) * edgeScale,
      aEdge = Math.hypot(dx - ex, dy - ey) * edgeScale
    const first = k % 6 === 0
    const fixed = held && (nodes[i].clamp || nodes[j].clamp || nodes[l].clamp)
    for (let y = top; y <= bottom; y++) {
      const ry = y + 0.5 - v[1]
      for (let x = left; x <= right; x++) {
        const rx = x + 0.5 - v[0]
        const b = (rx * ey - ry * ex) / det,
          c = (ry * dx - rx * dy) / det,
          a = 1 - b - c
        if (b < -1e-8 || c < -1e-8 || a < -1e-8) continue
        const at = y * w + x,
          z = v[2] + b * dz + c * ez
        if (z <= depth[at]) continue
        depth[at] = z
        const value = a * nodes[i].v + b * nodes[j].v + c * nodes[l].v
        field[at] = value
        const m = plot === 'mesh' ? 0.6 : (value - lo) / Math.max(hi - lo, 1e-20)
        const color = 3 * clip(Math.round(255 * m), 0, 255)
        // Suppress the display diagonal of a quadrilateral.
        const edge =
          grid &&
          (a < aEdge || (surf.triangular ? c < cEdge || b < bEdge : first ? c < cEdge : b < bEdge))
        const s = edge ? shade * 0.52 : shade
        const support =
          fixed &&
          a * Number(nodes[i].clamp) + b * Number(nodes[j].clamp) + c * Number(nodes[l].clamp) > 0.5
        const offset = 4 * at
        image[offset] = s * (support ? 255 : colors[color])
        image[offset + 1] = s * (support ? 137 : colors[color + 1])
        image[offset + 2] = s * (support ? 217 : colors[color + 2])
        image[offset + 3] = 255
      }
    }
  }
  ctx.putImageData(pixels, 0, 0)
  if (lines.length || overlay) {
    ctx.save()
    ctx.lineWidth = 0.95 * ratio
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#b0f1ef8c'
    const screen = (v: Point): Point => {
      const t = rotate(...minus(v, mid))
      return [t[0] * scale + x0, t[1] * scale + y0, t[2] * scale]
    }
    overlay?.(screen)
    for (const line of lines) {
      let prev = screen(line[0])
      ctx.beginPath()
      for (let i = 1; i < line.length; i++) {
        const v = screen(line[i]),
          x = (prev[0] + v[0]) / 2,
          y = (prev[1] + v[1]) / 2
        const z = depth[Math.floor(y) * w + Math.floor(x)]
        if (x >= 0 && x < w && y >= 0 && y < h && (prev[2] + v[2]) / 2 >= z) {
          ctx.moveTo(prev[0], prev[1])
          ctx.lineTo(v[0], v[1])
          if (i === Math.round(0.28 * line.length) || i === Math.round(0.78 * line.length)) {
            const dx = v[0] - prev[0],
              dy = v[1] - prev[1],
              s = (4 * ratio) / Math.max(1, Math.hypot(dx, dy))
            ctx.lineTo(v[0] - s * (dx - 0.45 * dy), v[1] - s * (dy + 0.45 * dx))
            ctx.moveTo(v[0], v[1])
            ctx.lineTo(v[0] - s * (dx + 0.45 * dy), v[1] - s * (dy - 0.45 * dx))
          }
        }
        prev = v
      }
      ctx.stroke()
    }
    ctx.restore()
  }
  const startX = 36 * ratio,
    startY = h - 35 * ratio
  ctx.save()
  ctx.lineWidth = 1.4 * ratio
  ctx.font = '600 ' + 10 * ratio + 'px system-ui'
  for (let i = 0; i < 3; i++) {
    const d = rotate(Number(i === 0), Number(i === 1), Number(i === 2))
    ctx.strokeStyle = ctx.fillStyle = ['#fbae90', '#76e2b6', '#96caff'][i]
    ctx.beginPath()
    ctx.moveTo(startX, startY)
    ctx.lineTo(startX + 19 * ratio * d[0], startY + 19 * ratio * d[1])
    ctx.stroke()
    ctx.fillText('XYZ'[i], startX + (27 * d[0] - 3) * ratio, startY + (27 * d[1] + 3) * ratio)
  }
  const metres = scale / (scene?.stats.h ?? 1)
  const power = 10 ** Math.floor(Math.log10((60 * ratio) / metres))
  const length = [5, 2, 1].find((c) => power * c * metres < 80 * ratio)! * power
  const bx = w - 18 * ratio,
    by = h - 18 * ratio
  ctx.strokeStyle = ctx.fillStyle = '#cbdae4'
  ctx.textAlign = 'right'
  ctx.beginPath()
  ctx.moveTo(bx, by - 4 * ratio)
  ctx.lineTo(bx, by)
  ctx.lineTo(bx - length * metres, by)
  ctx.lineTo(bx - length * metres, by - 4 * ratio)
  ctx.stroke()
  ctx.fillText(Number(length.toPrecision(3)) + ' m', bx, by - 8 * ratio)
  ctx.restore()
  return (x, y) => {
    const k = Math.floor(y * ratio) * w + Math.floor(x * ratio)
    if (!Number.isFinite(depth[k])) return
    const u = (x * ratio - x0) / scale,
      v = (y * ratio - y0) / scale,
      t = depth[k] / scale
    const forward = v * sp + t * cp
    const q: Point = [
      mid[0] + u * ca + forward * sa,
      mid[1] + u * sa - forward * ca,
      mid[2] - v * cp + t * sp,
    ]
    return { value: field[k], position: scene ? origin(q, scene) : q }
  }
}

export const planes = [
  [0, 2, 1],
  [0, 1, 2],
  [1, 2, 0],
]
export function sectionIndex(scene: Scene, plane: number, position: number) {
  const a = scene.stats
  const [, , k] = planes[plane]
  const { low, high } = bounds(scene)
  const n = [a.nx, a.ny, a.nz][k]
  const idx = clip(Math.floor(low[k] + (position * (high[k] - low[k])) / 100), 0, n - 1)
  return { idx, metres: [a.x0, a.y0, a.z0][k] + (idx + 0.5) * a.h, axis: 'xyz'[k] }
}

/** The image is sampled on the cell centres. Arrows show only the
 * in-plane component. Colour uses the full three-component velocity. */
export function paintSlice(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  plot: Plot,
  plane: number,
  position: number,
  cam: Camera,
  arrows: boolean,
  ratio: number,
): Picker {
  const { width: w, height: h } = ctx.canvas
  const { stats: a, fields: f } = scene
  const { idx } = sectionIndex(scene, plane, position)
  const [u, v, k] = planes[plane],
    shape = [a.nx, a.ny, a.nz],
    stride = [1, a.nx, a.nx * a.ny]
  const width = shape[u],
    height = shape[v]
  const scale = cam.zoom * Math.min((0.96 * w) / width, (0.9 * h) / height)
  const ox = w * (0.5 + cam.x) - (width * scale) / 2,
    oy = h * (0.5 + cam.y) + (height * scale) / 2
  const field = f.Flow!,
    paletteRGB = palette(plot),
    [lo, hi] = range(scene, plot)
  const at = (i: number, j: number) => stride[u] * i + stride[v] * j + stride[k] * idx
  const value = (q: number) =>
    plot === 'speed'
      ? Math.hypot(field[4 * q], field[4 * q + 1], field[4 * q + 2])
      : field[4 * q + 3]
  const layer = document.createElement('canvas')
  layer.width = width
  layer.height = height
  const local = layer.getContext('2d')!,
    pixels = local.createImageData(width, height)
  ctx.clearRect(0, 0, w, h)
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const q = at(i, j),
        pix = ((height - 1 - j) * width + i) * 4
      const key = 3 * clip(Math.round((255 * (value(q) - lo)) / (hi - lo || 1)), 0, 255)
      for (let l = 0; l < 3; l++)
        pixels.data[pix + l] = f.Mask[q] ? [14, 30, 49][l] : paletteRGB[key + l]
      pixels.data[pix + 3] = 255
    }
  local.putImageData(pixels, 0, 0)
  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(layer, ox, oy - height * scale, width * scale, height * scale)
  if (arrows) {
    const skip = Math.max(1, Math.ceil((20 * ratio) / scale))
    ctx.strokeStyle = plot === 'speed' ? '#042c49af' : '#0c2d43b8'
    ctx.lineWidth = 1.1 * ratio
    ctx.lineCap = 'round'
    for (let j = Math.floor(skip / 2); j < height; j += skip)
      for (let i = Math.floor(skip / 2); i < width; i += skip) {
        const q = at(i, j)
        if (f.Mask[q]) continue
        const vx = field[q * 4 + u],
          vy = -field[q * 4 + v],
          n = Math.hypot(vx, vy)
        if (n < 0.025) continue
        const x = ox + scale * (i + 0.5),
          y = oy - scale * (j + 0.5),
          len = Math.min(n, 1.5) * Math.min(scale * skip * 0.53, 15 * ratio)
        const dx = (vx / n) * len,
          dy = (vy / n) * len
        ctx.beginPath()
        ctx.moveTo(x - dx / 2, y - dy / 2)
        ctx.lineTo(x + dx / 2, y + dy / 2)
        ctx.lineTo(x + dx * 0.22 - dy * 0.18, y + dy * 0.22 + dx * 0.18)
        ctx.moveTo(x + dx / 2, y + dy / 2)
        ctx.lineTo(x + dx * 0.22 + dy * 0.18, y + dy * 0.22 - dx * 0.18)
        ctx.stroke()
      }
  }
  ctx.restore()
  return (x, y) => {
    const i = Math.floor((x * ratio - ox) / scale),
      j = Math.floor((oy - y * ratio) / scale)
    if (i < 0 || j < 0 || i >= width || j >= height) return
    const q = at(i, j)
    const p = gridPoint(q, a).map((c) => c + 0.5) as Point
    return { value: value(q), position: origin(p, scene), solid: !!f.Mask[q] }
  }
}
