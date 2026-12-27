import type { Surface, Point, Vertex, Plot } from '../volume/surface'
import type { Field, Side } from './data'

const N = 6975,
  Q = 6710,
  T = 168,
  S = 1733,
  B = 971
const nspan = 60,
  nchord = 10
type Topology = {
  xyz: Float32Array
  quads: Float32Array
  tri: Float32Array
  bars: Float32Array
  property: Float32Array
  eid: Float32Array
}
function reader(data: ArrayBuffer) {
  let pos = 0
  return {
    part(n: number) {
      const a = new Float32Array(data, pos, n)
      pos += a.byteLength
      return a
    },
    check() {
      if (pos !== data.byteLength) throw Error('Unexpected S10 field size')
    },
  }
}
export function topology(bytes: ArrayBuffer): Topology {
  const { part, check } = reader(bytes)
  const m = {
    xyz: part(3 * N),
    quads: part(4 * Q),
    tri: part(3 * T),
    bars: part(2 * B),
    property: part(Q + T),
    eid: part(Q + T),
  }
  check()
  return m
}
const point = (a: Float32Array, i: number): Point => [a[3 * i], a[3 * i + 1], a[3 * i + 2]]
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const move = (node: Vertex, gain: number): Point => [
  node.p[0] + gain * node.u[0],
  node.p[1] + gain * node.u[1],
  node.p[2] + gain * node.u[2],
]
const vertex = (p: Point, u: Point, v: number): Vertex => ({ p, u, v, clamp: false })

export type Shape = {
  surface: Surface
  extent: number[]
  plot: Plot
  unit: string
  outline: Point[]
  nodes: Vertex[]
  grid: Vertex[]
  elements: { id: number; y: number; center: Point }[]
  rods: [number, number][]
}
export function mesh(
  m: Topology,
  data: ArrayBuffer,
  kind: Field,
  mode: number,
  upper: boolean,
  q: number,
  side: Side,
): Shape {
  const ground = mode >= 0
  const shape = kind === 'shape' || ground
  const pressure = kind === 'pressure' && !ground
  const { part, check } = reader(data)
  const block = part(3 * N * (ground ? 3 : 1))
  const displacement = ground ? block.subarray(mode * 3 * N, (mode + 1) * 3 * N) : block
  const panel = part(ground ? 0 : 3 * 671)
  const cp = part(ground ? 0 : 600)
  const strain = part(ground ? 0 : 2 * S)
  const stress = part(ground ? 0 : 2 * S)
  check()
  const surface: Surface = { vertices: [], faces: [], cut: false }
  const nodes: Vertex[] = []
  const { vertices, faces } = surface
  const magnify = ground ? 0.035 : 1
  for (let i = 0; i < N; i++) {
    const u = point(displacement, i).map((a) => a * magnify) as Point
    nodes.push(vertex(point(m.xyz, i), u, u[2] * 1000))
  }
  function polygon(ids: number[]) {
    const [a, b, c, d] = ids
    faces.push(a, b, c)
    if (d !== undefined) faces.push(a, c, d)
  }
  function flat(ids: number[], basis: Vertex[], v: number) {
    const base = vertices.length
    for (const i of ids) vertices.push({ ...basis[i], v })
    polygon(ids.map((_, i) => base + i))
  }
  const grid: Vertex[] = []
  const elements: Shape['elements'] = []
  const [xTip, yTip] = side === 'LE' ? [0.096321, 0.546761] : [0.0961916, 0.547111]
  if (!ground)
    for (let i = 0; i <= nspan; i++)
      for (let j = 0; j <= nchord; j++) {
        const p: Point = [(i / nspan) * xTip + (0.1 * j) / nchord, (i / nspan) * yTip, 0]
        grid.push(vertex(p, sub(point(panel, i * (nchord + 1) + j), p), 0))
      }
  if (pressure) {
    for (let i = 0; i < nspan; i++)
      for (let j = 0; j < nchord; j++) {
        const a = i * (nchord + 1) + j,
          b = a + nchord + 1
        flat([a, a + 1, b + 1, b], grid, q * cp[i * nchord + j])
      }
  } else {
    if (shape) vertices.push(...nodes)
    let index = 0
    for (let p = 0; p < Q + T; p++) {
      if (!shape && m.property[p] !== 100003) continue
      const ids = Array.from(
        p < Q ? m.quads.subarray(4 * p, 4 * p + 4) : m.tri.subarray(3 * (p - Q), 3 * (p - Q) + 3),
      )
      if (shape) polygon(ids)
      else {
        const k = 2 * index++ + Number(upper)
        const y = ids.reduce((s, j) => s + nodes[j].p[1], 0) / ids.length
        const center = [0, 1, 2].map(
          (k) => ids.reduce((s, j) => s + nodes[j].p[k] + nodes[j].u[k], 0) / ids.length,
        ) as Point
        elements.push({ id: m.eid[p], y, center })
        flat(ids, nodes, kind === 'axial' ? strain[k] : stress[k])
      }
    }
    if (!shape && index !== S) throw Error('Missing spar panels')
  }
  // A zero-load planform in the same physical coordinate system as the FE solution.
  const outline: Point[] = ground
    ? [
        [0, 0, 0],
        [0.1, 0, 0],
        [xTip + 0.1, yTip, 0],
        [xTip, yTip, 0],
      ]
    : [grid[0].p, grid[nchord].p, grid[grid.length - 1].p, grid[grid.length - 1 - nchord].p]
  if (!ground) for (const p of outline) vertices.push(vertex(p, [0, 0, 0], 0))
  const rods: [number, number][] = []
  for (let i = 0; i < m.bars.length; i += 2) {
    const a = m.bars[i],
      b = m.bars[i + 1]
    if (nodes[a].p[1] > 0.545 && nodes[b].p[1] > 0.545) rods.push([a, b])
  }
  let lo = 0,
    hi = 0
  for (const v of vertices) {
    lo = Math.min(lo, v.v)
    hi = Math.max(hi, v.v)
  }
  const peak = Math.max(Math.abs(lo), hi, ground ? 1 : 0.001)
  const bipolar = ground || kind === 'axial' || (lo < -0.07 * peak && hi > 0.07 * peak)
  const extent = bipolar ? [-peak, peak] : lo < -0.9 * peak ? [-peak, 0] : [0, peak]
  const plot: Plot = bipolar ? 'pressure' : shape ? 'movement' : pressure ? 'section' : 'stress'
  const unit = shape ? 'mm' : pressure ? 'Pa' : kind === 'axial' ? 'µε' : 'MPa'
  return { surface, plot, unit, extent, outline, nodes, grid, rods, elements }
}
