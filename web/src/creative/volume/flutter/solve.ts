/** Track a single neutral solution in the reduced 20-mode V15 wing space. */
import study from '../../../generated/flutter.json' with { type: 'json' }
import { N, square, properties, type Matrix } from './matrix'

export type Inputs = [number, number, number, number]
type Pair = [number, number]
const base = study.analysis.neutral[0]
const rate = (2 * study.model.velocityMps) / study.model.chordM
const { k: knots, weights, reference } = study.design
const n2 = 2 * N
export const standard: Inputs = [1, 1, 1, 0]
export const lower: Inputs = [0.9, 0.9, 0.9, 0]
export const upper: Inputs = [1.1, 1.1, 1.1, 0.02]

function structural(data: Matrix, x: Inputs) {
  if (x.length !== 4 || !x.every((v, i) => v >= lower[i] && v <= upper[i]))
    throw Error('Design is outside the computed region')
  const k = new Float64Array(square),
    m = new Float64Array(square)
  for (let j = 0; j < N; j++) {
    const f = study.structure.modes[j].frequencyHz
    k[j * N + j] = (2 * Math.PI * f) ** 2
    m[j * N + j] = 1
  }
  for (let family = 0; family < 2; family++)
    for (let degree = 1; degree <= 4; degree++) {
      const f = (10 * (x[family] - 1)) ** degree
      const start = (4 * family + degree - 1) * 2 * square
      for (let p = 0; p < square; p++) {
        k[p] += f * data[start + p]
        m[p] += f * data[start + square + p]
      }
    }
  for (let p = 0; p < square; p++) m[p] += (x[2] - 1) * data[16 * square + p]
  const massKg = weights.slice(1).reduce((s, w, i) => s + w * (x[i] - 1), weights[0])
  return { k, m, massKg, ...properties(m, k, x[3]) }
}

// The values and derivatives come from the full cubic spline, including its
// outer knots. This form reproduces it over the exported interval.
function generalized(data: Matrix, k: number, out: Matrix) {
  if (!(k >= knots[0] && k <= knots[knots.length - 1])) throw Error('Missing frequency data')
  let i = 0
  while (i + 2 < knots.length && k > knots[i + 1]) i++
  const h = knots[i + 1] - knots[i],
    t = (k - knots[i]) / h
  const a = (1 + 2 * t) * (1 - t) ** 2,
    b = t * t * (3 - 2 * t),
    c = h * t * (1 - t) ** 2,
    d = h * t * t * (t - 1)
  const size = 2 * square
  const p = 17 * square + size * i,
    q = p + size * knots.length
  for (let j = 0; j < size; j++)
    out[j] = a * data[p + j] + b * data[p + size + j] + c * data[q + j] + d * data[q + size + j]
}

/** Pin the first coordinate, eliminate the other rows, and test the unused
 * complex equation. The same displacement is available for visualization. */
function eliminate(a: Matrix, u: Matrix): Pair {
  for (let j = 1; j < N; j++) {
    let pivot = j,
      big = 0
    for (let i = j; i < N; i++) {
      const p = i * n2 + 2 * j
      const norm = a[p] ** 2 + a[p + 1] ** 2
      if (norm > big) {
        pivot = i
        big = norm
      }
    }
    if (!(big > 1e-20)) throw Error('Singular modal submatrix')
    const row = j * n2
    if (pivot !== j)
      for (let t = 0; t < n2; t++) {
        const c = a[row + t]
        a[row + t] = a[pivot * n2 + t]
        a[pivot * n2 + t] = c
      }
    const r = a[row + 2 * j] / big,
      s = -a[row + 2 * j + 1] / big
    for (let i = j + 1; i < N; i++) {
      const start = i * n2,
        x = a[start + 2 * j],
        y = a[start + 2 * j + 1]
      const re = x * r - y * s,
        im = x * s + y * r
      for (let t = 0; t < n2; t += 2) {
        if (t > 0 && t <= 2 * j) continue
        const f = a[row + t],
          g = a[row + t + 1]
        a[start + t] -= re * f - im * g
        a[start + t + 1] -= re * g + im * f
      }
    }
  }
  u[0] = 1
  u[1] = 0
  for (let i = N - 1; i >= 0; i--) {
    const row = i * n2
    let re = a[row],
      im = a[row + 1]
    for (let j = 2 * (i + 1); j < n2; j += 2) {
      const f = a[row + j],
        g = a[row + j + 1]
      re += f * u[j] - g * u[j + 1]
      im += f * u[j + 1] + g * u[j]
    }
    if (i === 0) return [re, im]
    const p = a[row + 2 * i],
      q = a[row + 2 * i + 1],
      d = p * p + q * q
    u[2 * i] = -(p * re + q * im) / d
    u[2 * i + 1] = (q * re - p * im) / d
  }
  throw Error('Incomplete solve')
}

const det = (a: Pair, b: Pair) => a[0] * b[1] - a[1] * b[0]
const diff = (a: Pair, b: Pair, h: number): Pair => [
  (a[0] - b[0]) / (2 * h),
  (a[1] - b[1]) / (2 * h),
]

export function solve(data: Matrix, inputs: Inputs) {
  if (data.length !== (17 + 4 * knots.length) * square) throw Error('Invalid design matrices')
  const body = structural(data, inputs)
  const work = new Float64Array(2 * square),
    u = new Float64Array(n2)
  function evaluate(p: number, k: number, sigma = 0) {
    const w = k * rate,
      q = base.pressurePa * p
    generalized(data, k, work)
    for (let i = 0; i < square; i++) {
      const g = work[2 * i],
        h = work[2 * i + 1]
      work[2 * i] =
        body.k[i] +
        (sigma ** 2 - w ** 2) * body.m[i] +
        sigma * body.c[i] -
        q * (g + (sigma / w) * h)
      work[2 * i + 1] = w * body.c[i] + 2 * sigma * w * body.m[i] - q * h
    }
    return eliminate(work, u)
  }
  let p = 1,
    k = base.k,
    iterations = 0
  const delta = 1e-6
  const partials = () =>
    [
      diff(evaluate(p + delta, k), evaluate(p - delta, k), delta),
      diff(evaluate(p, k + delta), evaluate(p, k - delta), delta),
    ] as const
  for (; iterations < 18; iterations++) {
    const r = evaluate(p, k),
      norm = Math.hypot(...r)
    if (norm < 1e-8) break
    const [a, b] = partials()
    const jac = det(a, b)
    if (!(Math.abs(jac) > 1e-7)) throw Error('Singular neutral derivative')
    const dp = -det(r, b) / jac,
      dk = -det(a, r) / jac
    let accepted = false
    for (let scale = 1; scale >= 1 / 128; scale /= 2) {
      const q = p + scale * dp,
        l = k + scale * dk
      if (q < 0.5 || q > 1.6 || l < 0.3 || l > 0.56 || Math.hypot(...evaluate(q, l)) >= norm)
        continue
      p = q
      k = l
      accepted = true
      break
    }
    if (!accepted) throw Error('Unable to retain the branch')
  }
  const [dq, dk] = partials()
  const ds = diff(evaluate(p, k, delta), evaluate(p, k, -delta), delta)
  const slope = -det(dq, dk) / det(ds, dk) / base.pressurePa
  const residual = Math.hypot(...evaluate(p, k)) / (k * rate) ** 2
  const norm = Math.hypot(...u)
  let re = 0,
    im = 0
  for (let i = 0; i < N; i++) {
    const [a, b] = reference[i]
    re += a * u[2 * i] + b * u[2 * i + 1]
    im += a * u[2 * i + 1] - b * u[2 * i]
  }
  const mac = (re * re + im * im) / (norm * norm)
  if (!(iterations < 18 && residual < 1e-9 && mac > 0.8 && slope > 0 && Number.isFinite(slope)))
    throw Error('No reliable local crossing')
  const pressurePa = p * base.pressurePa
  return {
    iterations,
    mac: Math.min(mac, 1),
    slope,
    residual,
    k,
    pressurePa,
    frequencyHz: (k * rate) / (2 * Math.PI),
    firstHz: body.firstHz,
    massKg: body.massKg,
    u: u.map((a) => a / norm),
  }
}

export type Onset = ReturnType<typeof solve>
