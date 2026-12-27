import type { Mesh } from '../quadratic/model'
import { ends } from './fromFour'

const zeros = (n: number) => new Float64Array(n)

// Rows are the cross products of the other two rows in cyclic order.
function cofactor(a: Float64Array, b: Float64Array) {
  for (let i = 0; i < 9; i += 3) {
    const j = (i + 3) % 9,
      k = (i + 6) % 9
    b[i] = a[j + 1] * a[k + 2] - a[j + 2] * a[k + 1]
    b[i + 1] = a[j + 2] * a[k] - a[j] * a[k + 2]
    b[i + 2] = a[j] * a[k + 1] - a[j + 1] * a[k]
  }
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

// Physical stress recovery, independent of the assembly code in WASM.
// Coordinates are affine. Edge unknowns are displacement excesses.
export class Element {
  readonly g = zeros(12)
  readonly d = zeros(30)
  readonly P = zeros(9)
  readonly sigma = zeros(9)
  readonly position = zeros(3)
  readonly move = zeros(3)
  private readonly x = zeros(12)
  private readonly grad = zeros(30)
  private readonly F = zeros(9)
  private readonly cof = zeros(9)
  private readonly mu: number
  private readonly lambda: number
  readonly u: Float64Array

  constructor(youngGPa: number, poisson: number, u: Float64Array) {
    this.u = u
    this.mu = (0.5 * youngGPa * 1e9) / (1 + poisson)
    this.lambda = (2 * this.mu * poisson) / (1 - 2 * poisson)
  }

  prepare(m: Mesh, e: number) {
    const { cells, xyz } = m
    const { F, cof, g, d, x, u } = this
    for (let i = 0; i < 10; i++) {
      const j = 3 * cells[10 * e + i]
      for (let k = 0; k < 3; k++) {
        if (i < 4) x[3 * i + k] = xyz[j + k]
        d[3 * i + k] = j < u.length ? u[j + k] : 0
      }
    }
    for (let i = 0; i < 9; i++) F[i] = x[3 + i] - x[i % 3]
    const det = cofactor(F, cof)
    if (!(det > 0)) throw Error('orientation')
    for (let i = 0; i < 9; i++) g[3 + i] = cof[i] / det
    for (let k = 0; k < 3; k++) g[k] = -g[3 + k] - g[6 + k] - g[9 + k]
    this.grad.set(g)
  }

  evaluate(l: ArrayLike<number>, withPosition = false) {
    const { g, grad, F, cof, x, d, move, position, P, sigma, mu, lambda } = this
    if (withPosition) {
      move.fill(0)
      position.fill(0)
      for (let i = 0; i < 4; i++)
        for (let k = 0; k < 3; k++) {
          position[k] += l[i] * x[3 * i + k]
          move[k] += l[i] * d[3 * i + k]
        }
    }
    for (let i = 0; i < 6; i++) {
      const a = ends[i][0],
        b = ends[i][1]
      for (let k = 0; k < 3; k++) {
        const j = 12 + 3 * i + k
        grad[j] = 4 * (l[a] * g[3 * b + k] + l[b] * g[3 * a + k])
        if (withPosition) move[k] += 4 * l[a] * l[b] * d[j]
      }
    }
    for (let i = 0; i < 3; i++) {
      if (withPosition) position[i] += move[i]
      for (let j = 0; j < 3; j++) {
        let sum = 0
        for (let a = 0; a < 30; a += 3) sum += d[a + i] * grad[a + j]
        F[3 * i + j] = sum + Number(i === j)
      }
    }
    const det = cofactor(F, cof)
    if (!(det > 0 && Number.isFinite(det))) throw Error('jacobian')
    // P = mu F + (lambda log J - mu) F^-T.
    const pressure = (lambda * Math.log(det) - mu) / det
    for (let i = 0; i < 9; i++) P[i] = mu * F[i] + pressure * cof[i]
    for (let i = 0; i < 9; i += 3)
      for (let j = 0; j < 9; j += 3) {
        sigma[i + j / 3] = (P[i] * F[j] + P[i + 1] * F[j + 1] + P[i + 2] * F[j + 2]) / det
      }
    return det
  }
}

function volumeRule(n: 4 | 14) {
  const samples: { point: number[]; weight: number }[] = []
  function group(a: number, w: number) {
    for (let i = 0; i < 4; i++) {
      const point = [a, a, a, a]
      point[i] = 1 - 3 * a
      samples.push({ point, weight: w })
    }
  }
  if (n === 4) group((5 - Math.sqrt(5)) / 20, 0.25)
  else {
    group(0.3108859192633006, 0.1126879257180162)
    group(0.09273525031089123, 0.07349304311636195)
    for (const [a, b] of ends) {
      const v = 0.45449629587435035
      const point = [v, v, v, v]
      point[a] = point[b] = 0.5 - v
      samples.push({ point, weight: 0.04254602077708147 })
    }
  }
  return samples
}

export function cellFields(m: Mesh, element: Element, rule: 4 | 14) {
  const mean = zeros(m.nt * 9),
    peak = zeros(m.nt),
    minJ = zeros(m.nt).fill(Infinity)
  const samples = volumeRule(rule)
  const s = element.sigma
  let maximum = 0,
    minimum = Infinity
  for (let e = 0; e < m.nt; e++) {
    element.prepare(m, e)
    for (const { point, weight } of samples) {
      minJ[e] = Math.min(minJ[e], element.evaluate(point))
      for (let i = 0; i < 9; i++) mean[9 * e + i] += s[i] * weight * 1e-6
      const vm =
        Math.sqrt(
          ((s[0] - s[4]) ** 2 + (s[4] - s[8]) ** 2 + (s[8] - s[0]) ** 2) * 0.5 +
            3 * (s[1] ** 2 + s[2] ** 2 + s[5] ** 2),
        ) * 1e-6
      peak[e] = Math.max(peak[e], vm)
    }
    maximum = Math.max(maximum, peak[e])
    minimum = Math.min(minimum, minJ[e])
  }
  if (!Number.isFinite(maximum)) throw Error('stress')
  return { mean, peak, minJ, maximum, minimum }
}
