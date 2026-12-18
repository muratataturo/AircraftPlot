import refs from '../../generated/volume-fields.json' with { type: 'json' }
import { planes, type Camera, type Picker } from './paint'
import { clip, palette, type Point } from './surface'
import type { Demo } from './stl'

export type FlowReference = (typeof refs)[keyof typeof refs] & {
  cellType?: string
  halfDomain?: boolean
  meshUrl?: string
  meshBytes?: number
  velocityMS?: number
}
export const flowReference = (demo?: Demo): FlowReference | undefined =>
  demo && demo !== 'stl' ? (refs as Record<string, FlowReference>)[demo] : undefined
type SliceSpec = Pick<
  FlowReference,
  | 'cpMin'
  | 'cpMax'
  | 'mach'
  | 'maxMach'
  | 'lower'
  | 'upper'
  | 'cellType'
  | 'halfDomain'
  | 'velocityMS'
>
export type Flow = {
  spec: SliceSpec
  points: Float32Array
  cells: Uint32Array
  cp: Float32Array
  mach: Float32Array
  velocity: Float32Array
  vtk?: ArrayBuffer
}

/** Crossflow cases share a lossless VTK mesh. Stage the two streams directly
 * into their final offsets and verify the reassembled VTK before decoding.
 * Some hosts set Content-Encoding: gzip on .gz files and some do not. */
export async function fetchFlow(spec: FlowReference, signal: AbortSignal) {
  const get = async (url: string) => {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('VTK')
    return response
  }
  if (!spec.meshUrl) return readFlow(spec, await (await get(spec.url)).arrayBuffer())
  const prefix = spec.meshBytes!
  if (!(prefix > 0 && prefix < spec.bytes)) throw new Error('VTK split')
  const bytes = new Uint8Array(spec.bytes)
  const fill = async (url: string, start: number, end: number) => {
    const part = new Uint8Array(await (await get(url)).arrayBuffer())
    if (part[0] === 31 && part[1] === 139) {
      const reader = new Blob([part])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'))
        .getReader()
      let cursor = start
      try {
        for (;;) {
          signal.throwIfAborted()
          const { done, value } = await reader.read()
          if (done) break
          if (cursor + value.length > end) throw new Error('VTK length')
          bytes.set(value, cursor)
          cursor += value.length
        }
        if (cursor !== end) throw new Error('Incomplete VTK')
      } finally {
        await reader.cancel().catch(() => {})
      }
    } else {
      if (part.length !== end - start) throw new Error('VTK part')
      bytes.set(part, start)
    }
  }
  await Promise.all([fill(spec.meshUrl, 0, prefix), fill(spec.url, prefix, spec.bytes)])
  signal.throwIfAborted()
  return readFlow(spec, bytes.buffer)
}

/** Read just the arrays in the published big-endian legacy VTK. Byte offsets
 * belong to this exact file, so check the full digest before using them. */
export async function readFlow(spec: FlowReference, data: ArrayBuffer): Promise<Flow> {
  if (data.byteLength !== spec.bytes) throw new Error('VTK size')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (spec.sha256 !== Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join(''))
    throw new Error('VTK SHA-256')
  const view = new DataView(data)
  const floats = (offset: number, width = 1) => {
    const array = new Float32Array(spec.nodes * width)
    for (let i = 0; i < array.length; i++) array[i] = view.getFloat32(offset + i * 4)
    return array
  }
  const { offsets } = spec
  const width = spec.cellType === 'HEX8' ? 8 : 4
  const cells = new Uint32Array(width * spec.cells)
  for (let i = 0; i < spec.cells; i++) {
    const base = offsets.cells + i * (width + 1) * 4
    if (
      view.getUint32(base) !== width ||
      view.getUint32(offsets.types + i * 4) !== (width === 8 ? 12 : 10)
    )
      throw new Error('VTK cell type')
    for (let j = 0; j < width; j++) {
      const index = view.getUint32(base + 4 * (1 + j))
      if (index >= spec.nodes) throw new Error('VTK index')
      cells[width * i + j] = index
    }
  }
  return {
    spec,
    ...(spec.meshUrl ? { vtk: data } : {}),
    cells,
    points: floats(offsets.points, 3),
    velocity: floats(offsets.Velocity, 3),
    cp: floats(offsets.Pressure_Coefficient),
    mach: floats(offsets.Mach),
  }
}

export function tetRange(spec: SliceSpec, speed: boolean, contrast = false) {
  if (contrast) return speed ? [spec.mach * 0.82, spec.mach * 1.18] : [-0.35, 0.35]
  const bound = Math.max(Math.abs(spec.cpMin), Math.abs(spec.cpMax))
  return speed ? [0, spec.maxMach] : [-bound, bound]
}

export function tetPlane(spec: SliceSpec, plane: number, percent: number) {
  const k = planes[plane][2]
  return {
    axis: 'xyz'[k],
    // Symmetric limits must place 50% exactly on the mirror plane.
    metres: ((100 - percent) * spec.lower[k] + percent * spec.upper[k]) / 100,
  }
}

type Vertex = { x: number; y: number; value: number; u: number; v: number }
const edges = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
]

const hexEdges = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
]

/** Linear interpolation in each tetrahedron. For HEX8, intersect the 12 actual
 * edges and interpolate over the triangulated section polygon for display.
 * The scalar at a probe and the color at that pixel use the same interpolant. */
export function paintTetSlice(
  ctx: CanvasRenderingContext2D,
  flow: Flow,
  speed: boolean,
  plane: number,
  percent: number,
  cam: Camera,
  arrows: boolean,
  ratio: number,
  wire: boolean,
  contrast: boolean,
  sonic = false,
): Picker {
  const { spec, cells, points, velocity } = flow
  const { lower, upper } = spec
  const [i, j, k] = planes[plane]
  const cut = tetPlane(spec, plane, percent).metres
  const { width: w, height: h } = ctx.canvas
  const scale = 0.84 * cam.zoom * Math.min(w / (upper[i] - lower[i]), h / (upper[j] - lower[j]))
  const ox = w * (0.5 + cam.x) - ((lower[i] + upper[i]) * scale) / 2
  const oy = h * (0.5 + cam.y) + ((lower[j] + upper[j]) * scale) / 2
  const scalar = speed ? flow.mach : flow.cp
  const values = new Float32Array(w * h).fill(NaN)
  const image = ctx.createImageData(w, h)
  const rgb = palette(speed ? 'speed' : 'section')
  const [lo, hi] = tetRange(spec, speed, contrast)
  const stride = Math.max(1, Math.round(25 * ratio))
  const uArrow = new Float32Array(Math.ceil(w / stride) * Math.ceil(h / stride))
  const vArrow = new Float32Array(uArrow.length)
  const mesh = wire ? new Path2D() : undefined
  const contour = speed && sonic && spec.maxMach > 1 ? new Path2D() : undefined
  function sonicLine(path: Path2D, a: Vertex, b: Vertex, c: Vertex) {
    let count = 0
    const cross = (u: Vertex, v: Vertex) => {
      if (u.value >= 1 === v.value >= 1) return
      const fraction = (1 - u.value) / (v.value - u.value)
      const x = u.x + (v.x - u.x) * fraction,
        y = u.y + (v.y - u.y) * fraction
      if (count++ === 0) path.moveTo(x, y)
      else path.lineTo(x, y)
    }
    cross(a, b)
    cross(b, c)
    cross(c, a)
  }
  function triangle(a: Vertex, b: Vertex, c: Vertex) {
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - 0.5))
    const x1 = Math.min(w - 1, Math.floor(Math.max(a.x, b.x, c.x) - 0.5))
    const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5))
    const y1 = Math.min(h - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5))
    if (x0 > x1 || y0 > y1) return
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y
    const det = bx * cy - by * cx
    if (Math.abs(det) < 1e-12) return
    if (contour) sonicLine(contour, a, b, c)
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - a.y
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - a.x
        const q = (dx * cy - dy * cx) / det,
          r = (dy * bx - dx * by) / det
        if (q < -1e-8 || r < -1e-8 || q + r > 1 + 1e-8) continue
        const p = 1 - q - r
        const pixel = x + w * y
        const s = p * a.value + q * b.value + r * c.value
        values[pixel] = s
        const color = 3 * clip(Math.round(((s - lo) * 255) / (hi - lo)), 0, 255)
        image.data[4 * pixel] = rgb[color]
        image.data[4 * pixel + 1] = rgb[color + 1]
        image.data[4 * pixel + 2] = rgb[color + 2]
        image.data[4 * pixel + 3] = 255
        if (arrows && x % stride === 0 && y % stride === 0) {
          const n = x / stride + (y / stride) * Math.ceil(w / stride)
          uArrow[n] = p * a.u + q * b.u + r * c.u
          vArrow[n] = p * a.v + q * b.v + r * c.v
        }
      }
    }
  }

  const polygon: Vertex[] = Array.from({ length: 12 }, () => ({ x: 0, y: 0, value: 0, u: 0, v: 0 }))
  if (spec.cellType === 'HEX8') {
    // Reflect coordinates and vector components only for the symmetry-plane run.
    const level = spec.halfDomain && k === 1 ? Math.abs(cut) : cut
    const onPlane: Vertex[] = []
    const draw = () => {
      const a = onPlane[0]
      for (let n = 2; n < onPlane.length; n++) triangle(a, onPlane[n - 1], onPlane[n])
      if (mesh) {
        mesh.moveTo(a.x, a.y)
        for (let n = 1; n < onPlane.length; n++) mesh.lineTo(onPlane[n].x, onPlane[n].y)
        mesh.closePath()
      }
    }
    for (let e = 0; e < cells.length; e += 8) {
      const side = points[cells[e] * 3 + k] <= level
      let m = 1
      while (m < 8 && points[cells[e + m] * 3 + k] <= level === side) m++
      if (m === 8) continue
      let cx = 0,
        cy = 0
      onPlane.length = 0
      for (const [one, two] of hexEdges) {
        const a = cells[e + one],
          b = cells[e + two],
          ca = points[3 * a + k],
          cb = points[3 * b + k]
        if (ca <= level === cb <= level) continue
        const t = (level - ca) / (cb - ca),
          s = 1 - t
        const z = polygon[onPlane.length]
        z.x = ox + scale * (s * points[3 * a + i] + t * points[3 * b + i])
        z.y = oy - scale * (s * points[3 * a + j] + t * points[3 * b + j])
        z.value = s * scalar[a] + t * scalar[b]
        z.u = s * velocity[3 * a + i] + t * velocity[3 * b + i]
        z.v = -(s * velocity[3 * a + j] + t * velocity[3 * b + j])
        cx += z.x
        cy += z.y
        onPlane.push(z)
      }
      if (onPlane.length < 3) continue
      cx /= onPlane.length
      cy /= onPlane.length
      onPlane.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx))
      draw()
      if (spec.halfDomain && k !== 1) {
        for (const z of onPlane) {
          if (i === 1) {
            z.x = 2 * ox - z.x
            z.u = -z.u
          } else {
            z.y = 2 * oy - z.y
            z.v = -z.v
          }
        }
        draw()
      }
    }
  } else
    for (let e = 0; e < cells.length; e += 4) {
      const sign = points[3 * cells[e] + k] >= cut
      if (
        sign === points[3 * cells[e + 1] + k] >= cut &&
        sign === points[3 * cells[e + 2] + k] >= cut &&
        sign === points[3 * cells[e + 3] + k] >= cut
      )
        continue
      let count = 0
      for (const [one, two] of edges) {
        const a = cells[e + one],
          b = cells[e + two],
          ca = points[3 * a + k],
          cb = points[3 * b + k]
        if (ca >= cut === cb >= cut) continue
        const t = (cut - ca) / (cb - ca),
          s = 1 - t
        const z = polygon[count++]
        z.x = ox + scale * (s * points[3 * a + i] + t * points[3 * b + i])
        z.y = oy - scale * (s * points[3 * a + j] + t * points[3 * b + j])
        z.value = s * scalar[a] + t * scalar[b]
        z.u = s * velocity[3 * a + i] + t * velocity[3 * b + i]
        z.v = -(s * velocity[3 * a + j] + t * velocity[3 * b + j])
      }
      // In lexicographic edge order, 1 and 2 are opposite on a four-edge cut.
      const [a, b, c, d] = polygon
      triangle(a, b, c)
      if (count === 4) triangle(b, c, d)
      if (mesh) {
        mesh.moveTo(a.x, a.y)
        mesh.lineTo(b.x, b.y)
        if (count === 4) mesh.lineTo(d.x, d.y)
        mesh.lineTo(c.x, c.y)
        mesh.closePath()
      }
    }
  ctx.putImageData(image, 0, 0)
  ctx.save()
  if (mesh) {
    ctx.strokeStyle = '#11223570'
    ctx.lineWidth = 0.6 * ratio
    ctx.stroke(mesh)
  }
  if (arrows) {
    ctx.strokeStyle = '#0a233caa'
    ctx.lineWidth = 1.15 * ratio
    ctx.lineCap = 'round'
    ctx.beginPath()
    const reference = spec.velocityMS ?? spec.mach * Math.sqrt(1.4 * 287.058 * 288.15)
    for (let y = stride; y < h; y += stride)
      for (let x = stride; x < w; x += stride) {
        const n = x / stride + (y / stride) * Math.ceil(w / stride)
        const u = uArrow[n],
          v = vArrow[n]
        const length = Math.hypot(u, v)
        if (length < 0.025 * reference) continue
        const gain = (0.53 * stride) / Math.max(reference, length / 1.45)
        const dx = u * gain,
          dy = v * gain
        ctx.moveTo(x - dx * 0.5, y - dy * 0.5)
        ctx.lineTo(x + dx * 0.5, y + dy * 0.5)
        ctx.lineTo(x + dx * 0.22 - dy * 0.18, y + dy * 0.22 + dx * 0.18)
        ctx.moveTo(x + dx * 0.5, y + dy * 0.5)
        ctx.lineTo(x + dx * 0.22 + dy * 0.18, y + dy * 0.22 - dx * 0.18)
      }
    ctx.stroke()
  }
  if (contour) {
    ctx.strokeStyle = '#13253c'
    ctx.lineWidth = 2.8 * ratio
    ctx.stroke(contour)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1.35 * ratio
    ctx.stroke(contour)
  }
  ctx.restore()
  return (x, y) => {
    const a = Math.floor(x * ratio),
      b = Math.floor(y * ratio)
    if (a < 0 || a >= w || b < 0 || b >= h) return
    const value = values[a + w * b]
    if (!Number.isFinite(value)) return
    const position: Point = [0, 0, 0]
    position[i] = (a + 0.5 - ox) / scale
    position[j] = (oy - b - 0.5) / scale
    position[k] = cut
    return { position, value }
  }
}
