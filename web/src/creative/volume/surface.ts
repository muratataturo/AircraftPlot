import { surfaces } from '../../generated/loft'
import type { Design } from '../types'
import type { Mesh, Stats } from './inputs'

export type Plot =
  | 'mesh'
  | 'temperature'
  | 'plastic'
  | 'stress'
  | 'membrane'
  | 'movement'
  | 'pressure'
  | 'friction'
  | 'yplus'
  | 'speed'
  | 'section'
export type Scene = { stats: Stats; fields: Mesh }
export type Point = [number, number, number]
export type Vertex = { p: Point; u: Point; v: number; clamp: boolean }
export type Surface = { vertices: Vertex[]; faces: number[]; cut: boolean; triangular?: boolean }
export const corner: Point[] = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
]
export const sides = [
  [0, 4, 7, 3],
  [1, 2, 6, 5],
  [0, 1, 5, 4],
  [3, 7, 6, 2],
  [0, 3, 2, 1],
  [4, 5, 6, 7],
]
export const norm = (a: Point) => Math.hypot(...a)
export const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export function gridPoint(q: number, a: Stats): Point {
  return [q % a.nx, Math.floor(q / a.nx) % a.ny, Math.floor(q / (a.nx * a.ny))]
}
export const cell = (p: Point, a: Stats) => p[0] + a.nx * (p[1] + a.ny * p[2])
export function bounds(scene: Scene) {
  const a = scene.stats,
    low = [a.nx, a.ny, a.nz] as Point,
    high = [0, 0, 0] as Point
  for (const q of scene.fields.Occupied) {
    const p = gridPoint(q, a)
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], p[k])
      high[k] = Math.max(high[k], p[k] + 1)
    }
  }
  return { low, high, mid: low.map((x, i) => (x + high[i]) / 2) as Point }
}
export const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

const triSides = [
  [1, 2, 3],
  [0, 3, 2],
  [0, 1, 3],
  [0, 2, 1],
]
export function fittedSurface(
  { fields: f, stats: a }: { fields: Omit<Mesh, 'Mask' | 'Occupied'>; stats: Stats },
  plot: Plot,
  grid: boolean,
  cut: boolean,
): Surface {
  const vertices: Vertex[] = [],
    faces: number[] = []
  const p = f.Points!,
    t = f.Tets!,
    u = f.Disp!,
    n = p.length / 3
  const val = plot === 'stress' ? f.Mises : plot === 'plastic' ? f.Plastic : undefined
  function vertex(i: number, v: number): Vertex {
    return {
      p: [(p[3 * i] - a.x0) / a.h, (p[3 * i + 1] - a.y0) / a.h, (p[3 * i + 2] - a.z0) / a.h],
      u: [u[3 * i] / a.h, u[3 * i + 1] / a.h, u[3 * i + 2] / a.h],
      v:
        plot === 'temperature'
          ? f.NodeTemp![i]
          : plot === 'movement'
            ? Math.hypot(u[3 * i], u[3 * i + 1], u[3 * i + 2]) * 1000
            : v,
      clamp: !!f.Held![i],
    }
  }
  if (plot === 'membrane' && f.SkinMises && f.Boundary) {
    const tri = f.Boundary
    const weight = new Float64Array(n),
      average = new Float64Array(n)
    if (!grid) {
      for (let i = 0; i < tri.length; i++) {
        const e = Math.floor(i / 3),
          w = f.SkinArea![e]
        weight[tri[i]] += w
        average[tri[i]] += w * f.SkinMises[e]
      }
      for (let i = 0; i < n; i++) vertices.push(vertex(i, weight[i] ? average[i] / weight[i] : 0))
      return { vertices, faces: Array.from(tri), cut: false, triangular: true }
    }
    for (let e = 0; e < f.SkinMises.length; e++) {
      if (
        cut &&
        p[tri[3 * e] * 3 + 1] + p[tri[3 * e + 1] * 3 + 1] + p[tri[3 * e + 2] * 3 + 1] < 3 * a.refY
      )
        continue
      for (let j = 0; j < 3; j++) {
        faces.push(vertices.length)
        vertices.push(vertex(tri[3 * e + j], f.SkinMises[e]))
      }
    }
    return { vertices, faces, cut, triangular: true }
  }
  if (!grid) {
    // Smooth only the display. Cell tensors exported in VTK are untouched.
    const mean = new Float64Array(n),
      weight = new Float64Array(n)
    if (val)
      for (let i = 0; i < t.length; i++) {
        const e = i >> 2,
          w = f.Volumes![e]
        mean[t[i]] += w * val[e]
        weight[t[i]] += w
      }
    for (let i = 0; i < n; i++) vertices.push(vertex(i, weight[i] ? mean[i] / weight[i] : 0))
    return { vertices, faces: Array.from(f.Boundary!), cut: false, triangular: true }
  }
  // Faces incident to exactly one retained tetrahedron form the exterior,
  // including the newly exposed section when the cut is enabled.
  const exposed = new Map<number, number>()
  for (let i = 0; i < t.length; i += 4) {
    if (
      cut &&
      p[3 * t[i] + 1] + p[3 * t[i + 1] + 1] + p[3 * t[i + 2] + 1] + p[3 * t[i + 3] + 1] < 4 * a.refY
    )
      continue
    for (let j = 0; j < 4; j++) {
      const face = triSides[j],
        x = t[i + face[0]],
        y = t[i + face[1]],
        z = t[i + face[2]]
      const lo = Math.min(x, y, z),
        hi = Math.max(x, y, z),
        mid = x + y + z - lo - hi
      const key = lo + n * (mid + n * hi)
      if (!exposed.delete(key)) exposed.set(key, i + j)
    }
  }
  for (const pos of exposed.values()) {
    const i = pos - (pos % 4)
    for (const j of triSides[pos % 4]) {
      faces.push(vertices.length)
      vertices.push(vertex(t[i + j], val ? val[pos >> 2] : 0))
    }
  }
  return { vertices, faces, cut, triangular: true }
}

/** Derive a display surface. Nodal averages and trilinear interpolation here
 * are for inspection only. Exports keep every original node and cell value. */
export function buildSurface(
  scene: Scene,
  d: Design,
  plot: Plot,
  grid: boolean,
  half: boolean,
  blades: boolean,
  triangles?: Float64Array,
): Surface {
  const a = scene.stats,
    f = scene.fields,
    off = [-1, 1, -a.nx, a.nx, -a.nx * a.ny, a.nx * a.ny]
  const offsets = corner.map((p) => cell(p, a)),
    fields = new Map<number, Vertex & { count: number }>()
  const faces: number[] = [],
    vertices: Vertex[] = []
  const lookup = new Map<number, number>()
  const cp = plot === 'pressure'
  if ((cp || plot === 'friction' || plot === 'yplus') && f.SurfaceCp && f.Triangles) {
    for (let i = 0; i < f.SurfaceCp.length; i++) {
      const j = 3 * i + Math.floor(i / 3),
        xyz = f.Triangles
      faces.push(i)
      vertices.push({
        p: [
          (xyz[j] + (f.CFDMotion?.[3 * i] ?? 0) - a.x0) / a.h,
          (xyz[j + 1] + (f.CFDMotion?.[3 * i + 1] ?? 0) - a.y0) / a.h,
          (xyz[j + 2] + (f.CFDMotion?.[3 * i + 2] ?? 0) - a.z0) / a.h,
        ],
        u: [0, 0, 0],
        v: cp ? f.SurfaceCp[i] : f.Tractions![f.Owners![i] + (plot === 'friction' ? 7 : 8)],
        clamp: false,
      })
    }
    return { vertices, faces, cut: false, triangular: true }
  }
  if (f.Tets) return fittedSurface(scene, plot, grid, half)
  const scalar =
    plot === 'temperature'
      ? f.Temperature
      : plot === 'plastic'
        ? f.Plastic
        : plot === 'stress'
          ? f.Mises
          : undefined
  const cut = grid && half
  for (let e = 0; e < a.solidCells; e++) {
    const q = f.Occupied[e]
    lookup.set(q, e)
    const id = (k: number) => f.Hex?.[8 * e + k] ?? 0
    for (let j = 0; j < 8; j++) {
      const ix = q + offsets[j]
      let node = fields.get(ix)
      if (!node) {
        const h = id(j) * 3
        const u: Point =
          f.Disp && !cp && plot !== 'temperature'
            ? [f.Disp[h] / a.h, f.Disp[h + 1] / a.h, f.Disp[h + 2] / a.h]
            : [0, 0, 0]
        node = { p: gridPoint(ix, a), u, v: 0, count: 0, clamp: !!f.Held?.[id(j)] }
        fields.set(ix, node)
      }
      if (scalar) {
        node.v += scalar[e]
        node.count++
      }
      if (plot === 'movement') node.v = norm(node.u) * a.h * 1000
    }
    if (cut && gridPoint(q, a)[1] < a.ny / 2) continue
    for (let side = 0; side < 6; side++) {
      const open = !f.Mask[q + off[side]]
      if (!open && !(cut && side === 2 && gridPoint(q, a)[1] === a.ny / 2)) continue
      const value = scalar ? scalar[e] : cp && open ? f.PressureLoad![6 * e + side] : 0
      const first = vertices.length
      for (const j of sides[side]) {
        const node = fields.get(q + offsets[j])!
        if (cp && open) {
          node.v += value
          node.count++
        }
        if (grid) vertices.push({ ...node, v: plot === 'movement' ? node.v : value })
      }
      if (grid) faces.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  if (grid) return { vertices, faces, cut }
  for (const node of fields.values()) if (node.count) node.v /= node.count
  function sample(p: Point): Vertex {
    const near = p.map(Math.floor) as Point
    let q = cell(near, a)
    if (!lookup.has(q)) {
      let best = Infinity
      for (let k = -1; k <= 1; k++)
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const v: Point = [near[0] + i, near[1] + j, near[2] + k]
            const key = cell(v, a)
            if (!lookup.has(key)) continue
            const dist =
              (p[0] - v[0] - 0.5) ** 2 + (p[1] - v[1] - 0.5) ** 2 + (p[2] - v[2] - 0.5) ** 2
            if (dist < best) {
              q = key
              best = dist
            }
          }
    }
    const loc = minus(p, gridPoint(q, a)).map((x) => clip(x, 0, 1))
    const u: Point = [0, 0, 0]
    let v = 0,
      weight = 0,
      held = 0
    for (let i = 0; i < 8; i++) {
      const node = fields.get(q + offsets[i])
      if (!node) continue
      const c = corner[i]
      let b = 1
      for (let j = 0; j < 3; j++) b *= c[j] ? loc[j] : 1 - loc[j]
      for (let j = 0; j < 3; j++) u[j] += b * node.u[j]
      if (node.clamp) held += b
      if (!cp || node.count) {
        v += b * node.v
        weight += b
      }
    }
    return {
      p,
      u,
      v: plot === 'movement' ? norm(u) * a.h * 1000 : weight ? v / weight : 0,
      clamp: held > 0.5,
    }
  }
  if (triangles) {
    for (let i = 0; i < triangles.length; i += 10)
      for (let j = i; j < i + 9; j += 3) {
        faces.push(vertices.length)
        vertices.push(
          sample([
            (triangles[j] - a.x0) / a.h,
            (triangles[j + 1] - a.y0) / a.h,
            (triangles[j + 2] - a.z0) / a.h,
          ]),
        )
      }
    return { vertices, faces, cut }
  }
  for (const [part, , , xyz, indices] of surfaces(d, true, true)) {
    if (!blades && part === 'propeller') continue
    const start = vertices.length
    for (let i = 0; i < xyz.length; i += 3) {
      const p: Point = [(xyz[i] - a.x0) / a.h, (xyz[i + 1] - a.y0) / a.h, (xyz[i + 2] - a.z0) / a.h]
      vertices.push(sample(p))
    }
    for (const j of indices) faces.push(start + j)
  }
  return { vertices, faces, cut }
}

export const colors = {
  mesh: ['#4589a0', '#70b7c4', '#9ac8d2', '#d2edf0', '#effdff'],
  temperature: ['#25468a', '#5064af', '#994795', '#e04665', '#fb8e41', '#fee279'],
  plastic: ['#336087', '#28b7bb', '#cede79', '#ffae4c', '#e75148', '#f574b5'],
  membrane: ['#274a9e', '#237fc1', '#21b5ad', '#aad474', '#f5b24e', '#d54a45'],
  stress: ['#2862ab', '#12a9cb', '#53d9b2', '#f3dc74', '#ff9747', '#ea4540'],
  movement: ['#264d9c', '#307fd2', '#05bdb8', '#9be88a', '#fbee68', '#ff7847'],
  friction: ['#183c69', '#1886b7', '#15bbb0', '#85da8b', '#f8e46c', '#fc8043'],
  yplus: ['#304a96', '#4185c7', '#40bfbe', '#b3df90', '#ffe583', '#ea694f'],
  pressure: ['#1b4ba3', '#318ee0', '#8acdf2', '#e8f1ed', '#ffcb82', '#f47641', '#d63242'],
  speed: ['#172f5d', '#355fc1', '#288ed2', '#23c8bf', '#c8ed82', '#ffe470', '#fc8744'],
  section: ['#224984', '#247cb9', '#37bed1', '#c7e3e5', '#fcd07c', '#f27147', '#ca2840'],
}
export function palette(plot: Plot) {
  const cmap = colors[plot].map((s) => [1, 3, 5].map((i) => Number.parseInt(s.slice(i, i + 2), 16)))
  const rgb = new Uint8ClampedArray(256 * 3)
  for (let i = 0; i < 256; i++) {
    const q = ((cmap.length - 1) * i) / 255,
      j = Math.min(cmap.length - 2, Math.floor(q))
    for (let k = 0; k < 3; k++)
      rgb[3 * i + k] = cmap[j][k] + (cmap[j + 1][k] - cmap[j][k]) * (q - j)
  }
  return rgb
}
export function range(scene: Scene, plot: Plot) {
  const a = scene.stats
  if ((plot === 'friction' || plot === 'yplus') && scene.fields.Tractions) {
    const a = scene.fields.Tractions
    let max = 1e-12
    for (let j = plot === 'friction' ? 7 : 8; j < a.length; j += 9) max = Math.max(a[j], max)
    return [0, max]
  }
  if (plot === 'pressure') {
    let bound = 0.01
    for (const v of scene.fields.SurfaceCp ?? scene.fields.PressureLoad!)
      bound = Math.max(bound, Math.abs(v))
    return [-bound, bound]
  }
  if (plot === 'section') {
    const p = Math.max(0.01, Math.abs(a.cpMin), Math.abs(a.cpMax))
    return [-p, p]
  }
  if (plot === 'speed') return [0, a.maxSpeedRatio]
  if (plot === 'temperature') return [a.minC, a.maxC]
  if (plot === 'plastic') return [0, a.maxPlasticPct]
  if (plot === 'membrane') return [0, a.skinMisesMPa]
  if (plot === 'stress') return [0, a.maxMisesMPa]
  if (plot === 'movement') return [0, a.maxDispMm]
  return [0, 1]
}
