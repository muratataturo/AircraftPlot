import type { Modes } from './modes'
import { tetFile } from '../engineering/flightHeat'
import { digest } from './euler'
import { publishedWall, type ViscousStudy } from './viscous'

export type Drive = {
  widthMs: number
  endMs: number
  height: number
  damping: number
  count: number
}
export type Patch = {
  center: [number, number, number]
  radius: number
  newtons: number
  axis: number
}
export type Reference = {
  force: Float64Array
  patch?: Patch
  sha256?: string
  component?: 'pressure' | 'total'
}
type Pair = [number, number]
export type PointSample = {
  timeS: number
  load: number
  rmsM: number
  probeZM: number
  kineticJ: number
  elasticJ: number
  q: number[]
  velocity: number[]
}
export type Transient = {
  frames: PointSample[]
  probe: number
  amplitude: number
  peak: number
  drive: Drive
  force: Reference
  generalizedN: number[]
  resolutionOK: boolean
}
export function coords(out: Modes) {
  const m = out.summary
  const xyz = new Float64Array(out.mesh, 56, 3 * m.nodes)
  const triangles = new Uint32Array(out.mesh, 56 + 24 * m.nodes + 16 * m.solidCells, 3 * m.faces)
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  let probe = 0
  for (let j = 0; j < xyz.length; j++) {
    const k = j % 3
    if (k === 1 && xyz[j] > hi[1]) probe = (j - 1) / 3
    lo[k] = Math.min(lo[k], xyz[j])
    hi[k] = Math.max(hi[k], xyz[j])
  }
  const span = hi.map((a, k) => a - lo[k])
  return { xyz, triangles, lo, span, length: Math.max(...span), probe }
}

export function surfacePatch(out: Modes, patch: Patch): Reference {
  const { xyz, triangles, lo, span, length } = coords(out)
  const { center, radius, axis, newtons } = patch
  const n = out.summary.nodes
  const weights = new Float64Array(n)
  const force = new Float64Array(3 * n)
  for (let t = 0; t < triangles.length; t += 3) {
    const a = 3 * triangles[t],
      b = 3 * triangles[t + 1],
      c = 3 * triangles[t + 2]
    const x = xyz[b] - xyz[a],
      y = xyz[b + 1] - xyz[a + 1],
      z = xyz[b + 2] - xyz[a + 2]
    const u = xyz[c] - xyz[a],
      v = xyz[c + 1] - xyz[a + 1],
      w = xyz[c + 2] - xyz[a + 2]
    const area = Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 6
    for (let k = 0; k < 3; k++) weights[triangles[t + k]] += area
  }
  const at = center.map((c, k) => lo[k] + span[k] * (k === 1 ? (1 + c) / 2 : c))
  let sum = 0
  for (let i = 0; i < n; i++) {
    let d2 = 0
    for (let k = 0; k < 3; k++) d2 += ((xyz[3 * i + k] - at[k]) / (radius * length)) ** 2
    weights[i] *= Math.max(0, 1 - d2) ** 2
    sum += weights[i]
  }
  if (!(sum > 0)) throw Error('empty')
  for (let i = 0; i < n; i++) force[3 * i + axis] = (newtons * weights[i]) / sum
  return { force, patch }
}

export async function wallLoad(
  out: Modes,
  source: ViscousStudy | File,
  pressure: boolean,
  signal: AbortSignal,
): Promise<Reference> {
  const local = source instanceof File
  const blob = local ? source : await publishedWall(source, signal)
  if (blob.size > 16 * 1024 ** 2) throw Error('size')
  const bytes = await blob.arrayBuffer()
  const sha256 = await digest(bytes)
  signal.throwIfAborted()
  if (!local && source.recipeSHA256 !== sha256) throw Error('hash')
  const recipe = JSON.parse(new TextDecoder().decode(bytes))
  const p = recipe.pressure
  if (
    recipe.schema !== 'aero-surface/1' ||
    recipe.tetraSha256 !== out.summary.tetraSHA256 ||
    p?.schema !== 'aero-viscous/1' ||
    p.solver !== 'SU2 RANS' ||
    p.domain !== 'full' ||
    !Number.isFinite(p.dynamicPa) ||
    p.dynamicPa < 0.01 ||
    p.dynamicPa > 1e6
  )
    throw Error('mismatch')
  const { triangles } = coords(out)
  const force = new Float64Array(3 * out.summary.nodes)
  const seen = new Uint8Array(out.summary.nodes)
  const vec = p.vectors,
    normal = p.normalViscous
  if (
    !Array.isArray(vec) ||
    !Array.isArray(normal) ||
    vec.length !== normal.length * 3 ||
    !vec.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6) ||
    !normal.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)
  )
    throw Error('tractions')
  let at = 0
  triangles.forEach((node, j) => {
    if (seen[node]) return
    if (vec[at] !== j) throw Error('order')
    for (let k = 0; k < 3; k++)
      force[3 * node + k] =
        (vec[at + 1 + k] + (pressure ? 0 : vec[at + 4 + k] + normal[at / 3 + k])) * p.dynamicPa
    at += 9
    seen[node] = 1
  })
  if (at !== vec.length) throw Error('traction size')
  return { force, sha256, component: pressure ? 'pressure' : 'total' }
}

// Integral of exp((-sigma+i*wd)*(t-s))*exp(i*w*s) ds from 0 to t.
// The value at a resonant pole is its continuous limit.
function kernel(w: number, wd: number, sigma: number, t: number): Pair {
  const a = -sigma * t,
    b = (wd - w) * t,
    den = a * a + b * b
  const c = Math.cos(w * t),
    s = Math.sin(w * t)
  if (den === 0) return [t * c, t * s]
  const re = Math.expm1(a) * Math.cos(b) - 2 * Math.sin(b / 2) ** 2,
    im = Math.exp(a) * Math.sin(b)
  const u = (t * (a * re + b * im)) / den,
    v = (t * (a * im - b * re)) / den
  return [u * c - v * s, u * s + v * c]
}

export function coordinate(
  omega: number,
  sigma: number,
  accel: number,
  t: number,
  width: number,
): Pair {
  const wd = Math.sqrt(omega ** 2 - sigma ** 2)
  const active = Math.min(t, width),
    w = (2 * Math.PI) / width
  const d = kernel(0, wd, sigma, active)
  const p = kernel(w, wd, sigma, active),
    n = kernel(-w, wd, sigma, active)
  const real = d[0] / 2 - (p[0] + n[0]) / 4,
    imag = d[1] / 2 - (p[1] + n[1]) / 4
  const tail = t - active,
    decay = accel * Math.exp(-sigma * tail)
  const c = decay * Math.cos(wd * tail),
    s = decay * Math.sin(wd * tail)
  const q = (real * s + imag * c) / wd
  return [q, real * c - imag * s - sigma * q]
}

export function transient(out: Modes, force: Reference, drive: Drive): Transient {
  const m = out.summary,
    { probe } = coords(out)
  const { height, damping, count } = drive
  const end = drive.endMs / 1000,
    width = drive.widthMs / 1000
  if (!(
    width >= 1e-7 &&
    end >= width &&
    end <= 1000 &&
    Math.abs(height) > 0 &&
    Math.abs(height) <= 20 &&
    damping >= 0 &&
    damping <= 0.5 &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= m.modes.length
  ))
    throw Error('range')
  const selected = m.modes.slice(0, count)
  const omega = selected.map((r) => 2 * Math.PI * r.hz)
  const sigma = damping * omega[0]
  const stride = m.nodes * 3
  const generalizedN = omega.map((_, j) => {
    let sum = 0
    for (let i = 0; i < stride; i++) sum += force.force[i] * out.vectors[j * stride + i]
    return sum
  })
  const wanted = Math.ceil(Math.max(1 / width, selected[count - 1].hz) * end * 32)
  const steps = Math.max(1920, Math.min(8192, wanted))
  if (wanted > 2 * steps) throw Error('undersampled')
  const frames: PointSample[] = []
  let peak = 0
  for (let i = 0; i <= steps; i++) {
    const timeS = (i * end) / steps
    const q: number[] = [],
      velocity: number[] = []
    let kineticJ = 0,
      elasticJ = 0,
      probeZM = 0
    for (let k = 0; k < count; k++) {
      const [u, v] = coordinate(
        omega[k],
        sigma,
        (generalizedN[k] * height) / m.grossKg,
        timeS,
        width,
      )
      q.push(u)
      velocity.push(v)
      kineticJ += (m.grossKg / 2) * v * v
      elasticJ += (m.grossKg / 2) * (u * omega[k]) ** 2
      probeZM += u * out.vectors[stride * k + 3 * probe + 2]
    }
    const rmsM = Math.hypot(...q)
    const load = timeS < width ? height * Math.sin((Math.PI * timeS) / width) ** 2 : 0
    frames.push({ timeS, load, rmsM, probeZM, kineticJ, elasticJ, q, velocity })
    if (rmsM > frames[peak].rmsM) peak = i
  }
  const amplitude = frames[peak].rmsM
  if (!(amplitude > 0 && Number.isFinite(amplitude))) throw Error('empty')
  return {
    drive,
    force,
    frames,
    probe,
    peak,
    amplitude,
    generalizedN,
    resolutionOK: wanted <= steps,
  }
}

export function combine(out: Modes, q: number[]) {
  const vec = new Float64Array(3 * out.summary.nodes)
  for (let j = 0; j < q.length; j++)
    for (let i = 0; i < vec.length; i++) vec[i] += q[j] * out.vectors[j * vec.length + i]
  return vec
}
export function dynamicVtk(out: Modes, r: Transient, step: number) {
  const now = r.frames[step]
  const { n, text, doubles, finish } = tetFile(
    out.mesh,
    'Modal response at ' + now.timeS + ' s [SI]',
  )
  text('POINT_DATA ' + n)
  text('VECTORS displacement_m double')
  doubles(combine(out, now.q))
  text('VECTORS velocity_m_per_s double')
  doubles(combine(out, now.velocity))
  text('VECTORS applied_N double')
  doubles(r.force.force.map((v) => v * now.load))
  return finish()
}
export function dynamicCsv(r: Transient) {
  const keys = ['timeS', 'load', 'rmsM', 'probeZM', 'kineticJ', 'elasticJ'] as const
  const suffix = ['q', 'v'].flatMap((k) =>
    r.generalizedN.map((_, i) => k + (i + 1) + (k === 'q' ? 'M' : 'Mps')),
  )
  const data = r.frames.map((row, i) =>
    [i, ...keys.map((k) => row[k]), ...row.q, ...row.velocity].join(','),
  )
  return new Blob([['step', ...keys, ...suffix].join(',') + '\n' + data.join('\n') + '\n'], {
    type: 'text/csv;charset=utf-8',
  })
}
