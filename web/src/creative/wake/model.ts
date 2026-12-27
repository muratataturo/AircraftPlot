import { evaluate } from '../../generated/kernel'
import { meshCounts } from '../volume/stl'
import type { Design } from '../types'
import type { Vec } from './data'

export const compatible = (d: Design) =>
  d.layout === 'multi' && d.rotors === 4 && d.energy === 'battery' && [4, 8].includes(d.engines)

export function geometry(d: Design) {
  if (!compatible(d)) throw Error('layout')
  const r = Math.min(d.width / 2, 0.245 * d.length)
  const length = Math.max(2.94 * r + d.diameter, 1.07 * d.diameter * Math.SQRT2)
  const origin: Vec = [0.5 * d.length, 0, (d.engines === 8 ? 0.765 : 1.04) * r]
  const density = d.alt === 0 ? 1.225 : evaluate(d).rho
  return {
    length,
    origin,
    hub: 0.765 * r,
    diameter: d.diameter,
    ratio: d.diameter / length,
    density,
    weight: 9.80665 * d.mass,
  }
}

export type Geometry = ReturnType<typeof geometry>

// Use the original TET4 order for force transfer. Scatter a quarter of each
// tetrahedron's signed volume to each of its vertices.
export function nodes(mesh: ArrayBuffer, g: Geometry) {
  const { n, e } = meshCounts(mesh)
  const xyz = new Float64Array(mesh, 56, 3 * n)
  const t = new Uint32Array(mesh, 56 + 24 * n, 4 * e)
  const points = new Float64Array(4 * n)
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++)
      points[i * 4 + a] = ((xyz[i * 3 + a] - g.origin[a]) * (a === 2 ? -1 : 1)) / g.length
  }
  for (let i = 0; i < e; i++) {
    const a = 3 * t[4 * i],
      b = 3 * t[4 * i + 1],
      c = 3 * t[4 * i + 2],
      d = 3 * t[4 * i + 3]
    const bx = xyz[b] - xyz[a],
      by = xyz[b + 1] - xyz[a + 1],
      bz = xyz[b + 2] - xyz[a + 2]
    const cx = xyz[c] - xyz[a],
      cy = xyz[c + 1] - xyz[a + 1],
      cz = xyz[c + 2] - xyz[a + 2]
    const dx = xyz[d] - xyz[a],
      dy = xyz[d + 1] - xyz[a + 1],
      dz = xyz[d + 2] - xyz[a + 2]
    const w = (bx * (cy * dz - cz * dy) + by * (cz * dx - cx * dz) + bz * (cx * dy - cy * dx)) / 24
    if (!(w > 0)) throw Error('tetra')
    for (let j = 0; j < 4; j++) points[4 * t[4 * i + j] + 3] += w
  }
  for (let i = 0; i < n; i++) points[4 * i + 3] /= g.length ** 3
  return points
}

// Minimum relative entropy with prescribed thrust and both transverse
// moments. A damped Newton iteration fits the two Lagrange multipliers.
export function footprint(points: Float64Array, g: Geometry, x: number, y: number) {
  const z = (g.origin[2] - g.hub) / g.length
  const active: { id: number; u: number; v: number; prior: number }[] = []
  for (let i = 0; i < points.length; i += 4) {
    const dx = points[i] - x,
      dy = points[i + 1] - y,
      dz = points[i + 2] - z
    const distance = dx * dx + dy * dy + dz * dz
    if (distance < 0.09 ** 2)
      active.push({ id: i / 4, u: dx / 0.03, v: dy / 0.03, prior: -distance / (2 * 0.022 ** 2) })
  }
  if (active.length < 3) throw Error('mount')
  const fit = (p: number, q: number) => {
    const scores = active.map((a) => a.prior + a.u * p + a.v * q)
    let peak = -Infinity
    for (const a of scores) peak = Math.max(peak, a)
    const w = scores.map((v) => Math.exp(v - peak))
    const total = w.reduce((s, v) => s + v, 0)
    let mx = 0,
      my = 0,
      xx = 0,
      xy = 0,
      yy = 0
    active.forEach(({ u, v }, i) => {
      w[i] /= total
      mx += w[i] * u
      my += w[i] * v
      xx += w[i] * u * u
      xy += w[i] * u * v
      yy += w[i] * v * v
    })
    return {
      w,
      mx,
      my,
      xx: xx - mx * mx,
      xy: xy - mx * my,
      yy: yy - my * my,
      norm: Math.hypot(mx, my),
    }
  }
  let p = 0,
    q = 0
  for (let step = 0; step < 50; step++) {
    const f = fit(p, q)
    if (f.norm < 1e-11) return active.map((a, i) => ({ id: a.id, fraction: f.w[i] }))
    const det = f.xx * f.yy - f.xy * f.xy
    if (!(det > 1e-17)) break
    const u = (f.yy * f.mx - f.xy * f.my) / det,
      v = (f.xx * f.my - f.xy * f.mx) / det
    let a = 1
    while (a > 1e-7 && fit(p - a * u, q - a * v).norm >= f.norm) a /= 2
    if (a <= 1e-7) break
    p -= a * u
    q -= a * v
  }
  throw Error('mount')
}

export function transfer(
  points: Float64Array,
  g: Geometry,
  force: Float64Array,
  summary: number[],
  d: Design,
) {
  const total = 2 * Math.PI * g.ratio ** 2
  const loss = summary[16]
  if (!(loss > -0.2 && loss < 0.75 && Math.abs(total - summary[3]) < 1e-10)) throw Error('power')
  const required = g.weight / (1 - loss)
  const unit = required / total,
    speed = Math.sqrt(unit / g.density) / g.length
  const ideal = g.weight * speed * Math.sqrt(1 - loss)
  const disk = required * speed * summary[15]
  const add = ideal * (1 / d.fm - 1)
  const power = {
    baselineW: ideal / (d.fm * d.eta),
    assumedLossW: add,
    adjustedW: (disk + add) / d.eta,
  }
  const load = Float64Array.from(force, (a, i) => a * unit * (i % 3 === 2 ? -1 : 1))
  const signs = [-1, 1]
  for (const a of signs)
    for (const b of signs) {
      const x = a / Math.sqrt(8),
        y = b / Math.sqrt(8)
      let sum = 0,
        mx = 0,
        my = 0
      for (const { id, fraction } of footprint(points, g, x, y)) {
        load[3 * id + 2] += (required / 4) * fraction
        sum += fraction
        mx += points[4 * id] * fraction
        my += points[4 * id + 1] * fraction
      }
      if (Math.max(Math.abs(sum - 1), Math.abs(mx - x), Math.abs(my - y)) > 1e-10)
        throw Error('mount')
    }
  const net = [0, 0, 0]
  for (let i = 0; i < load.length; i++) net[i % 3] += load[i]
  const error = net[2] - g.weight
  if (!load.every(Number.isFinite) || Math.abs(error / g.weight) > 1e-10) throw Error('power')
  return {
    power,
    load,
    balance: {
      speedMS: speed,
      weightN: g.weight,
      requiredN: required,
      dragFraction: loss,
      dragN: loss * required,
      diskPowerW: disk,
      idealPowerW: ideal,
      verticalErrorN: error,
      lateralN: net.slice(0, 2),
      slipRmsMS: speed * summary[17],
      dissipatedW: unit * speed * summary[18],
    },
  }
}

export type Physics = { resolution: number; viscosity: number; penalty: number }
export type AirRequest = { d: Design; settings: Physics; mesh: ArrayBuffer }
export type AirResult = ReturnType<typeof transfer> & {
  summary: number[]
  shape: Vec
  origin: Vec
  h: number
  time: number
  mean: number
  g: Geometry
  volume: Float64Array
  history: number[][]
}
export type Reply = { error: string } | { progress: number[] } | { result: AirResult }
