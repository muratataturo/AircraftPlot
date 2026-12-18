// Static mesh motion. All updates are relative to the same undeformed volume.
// Symmetric P1 stiffness and a Jacobi-preconditioned conjugate-gradient solve
// for each coordinate. No geometry is sent to a server.
export type Quality = {
  minFluidJ: number
  maxFluidJ: number
  harmonicResidual: number
  harmonicSteps: number
}
export type Motion = { coords: Float64Array; quality: Quality }

function determinant(x: Float64Array, ids: Uint32Array, k: number, g?: Float64Array) {
  const a = 3 * ids[k],
    b = 3 * ids[k + 1],
    c = 3 * ids[k + 2],
    d = 3 * ids[k + 3]
  const u = x[b] - x[a],
    v = x[b + 1] - x[a + 1],
    w = x[b + 2] - x[a + 2]
  const p = x[c] - x[a],
    q = x[c + 1] - x[a + 1],
    r = x[c + 2] - x[a + 2]
  const i = x[d] - x[a],
    j = x[d + 1] - x[a + 1],
    l = x[d + 2] - x[a + 2]
  const A = q * l - r * j,
    B = r * i - p * l,
    C = p * j - q * i
  if (g) {
    g[3] = A
    g[4] = B
    g[5] = C
    g[6] = j * w - l * v
    g[7] = l * u - i * w
    g[8] = i * v - j * u
    g[9] = v * r - w * q
    g[10] = w * p - u * r
    g[11] = u * q - v * p
    for (let h = 0; h < 3; h++) g[h] = -g[h + 3] - g[h + 6] - g[h + 9]
  }
  return u * A + v * B + w * C
}

export function extend(
  x: Float64Array,
  t: Uint32Array,
  faces: Uint32Array,
  far: Uint32Array,
  wall: Float64Array,
): Motion {
  const n = x.length / 3
  if (wall.length !== x.length || !wall.every(Number.isFinite)) throw Error('Invalid motion')
  const fixed = new Uint8Array(n)
  for (const k of faces) fixed[k] = 1
  for (const k of far) {
    if (fixed[k]) throw Error('Ambiguous boundary')
    fixed[k] = 2
  }
  const diagonal = new Float64Array(n)
  const values = new Float64Array((t.length / 4) * 6)
  const cell = new Float64Array(t.length / 4)
  const g = new Float64Array(12)
  let off = 0
  for (let k = 0; k < t.length; k += 4) {
    const d = determinant(x, t, k, g)
    if (!(d > 0)) throw Error('Nonpositive reference volume')
    cell[k / 4] = d
    // g stores unnormalised gradients. The extra d^-0.67 emphasizes
    // small elements in the volume adjacent to the aircraft.
    const factor = Math.pow(d, 1 - 0.67) / (6 * d * d)
    for (let i = 0; i < 4; i++) {
      const a = t[k + i]
      const gx = g[3 * i],
        gy = g[3 * i + 1],
        gz = g[3 * i + 2]
      diagonal[a] += factor * (gx * gx + gy * gy + gz * gz)
      for (let j = i + 1; j < 4; j++)
        values[off++] = factor * (gx * g[3 * j] + gy * g[3 * j + 1] + gz * g[3 * j + 2])
    }
  }
  // K is symmetric and every row sums to zero. Assemble K * vector
  // directly from six off-diagonal entries per element.
  const product = new Float64Array(n)
  function multiply(vector: Float64Array) {
    product.fill(0)
    for (let k = 0, b = 0; k < t.length; k += 4, b += 6) {
      const a = t[k],
        i = t[k + 1],
        j = t[k + 2],
        h = t[k + 3]
      const ai = values[b] * (vector[i] - vector[a]),
        aj = values[b + 1] * (vector[j] - vector[a])
      const ah = values[b + 2] * (vector[h] - vector[a]),
        ij = values[b + 3] * (vector[j] - vector[i])
      const ih = values[b + 4] * (vector[h] - vector[i]),
        jh = values[b + 5] * (vector[h] - vector[j])
      product[a] += ai + aj + ah
      product[i] += -ai + ij + ih
      product[j] += -aj - ij + jh
      product[h] += -ah - ih - jh
    }
  }
  const coords = x.slice()
  let harmonicResidual = 0,
    harmonicSteps = 0
  const p = new Float64Array(n),
    r = new Float64Array(n),
    u = new Float64Array(n)
  for (let axis = 0; axis < 3; axis++) {
    for (let i = 0; i < n; i++) u[i] = fixed[i] === 1 ? wall[3 * i + axis] : 0
    multiply(u)
    let norm = 0,
      gamma = 0
    for (let i = 0; i < n; i++) {
      if (!(diagonal[i] > 0)) throw Error('Isolated node')
      r[i] = fixed[i] ? 0 : -product[i]
      norm += r[i] * r[i]
      p[i] = r[i] / diagonal[i]
      gamma += r[i] * p[i]
    }
    let error = norm,
      iter = 0
    while (error > Math.max(1e-30, norm * 1e-20) && iter < 2000) {
      multiply(p)
      let dot = 0
      for (let i = 0; i < n; i++) dot += product[i] * p[i]
      if (!(dot > 0)) throw Error('Indefinite mesh stiffness')
      const step = gamma / dot
      let next = 0
      error = 0
      for (let i = 0; i < n; i++)
        if (!fixed[i]) {
          u[i] += step * p[i]
          r[i] -= step * product[i]
          error += r[i] * r[i]
          next += (r[i] * r[i]) / diagonal[i]
        }
      const ratio = next / gamma
      for (let i = 0; i < n; i++) p[i] = r[i] / diagonal[i] + ratio * p[i]
      gamma = next
      iter++
    }
    multiply(u)
    error = 0
    for (let i = 0; i < n; i++) {
      if (!fixed[i]) error += product[i] * product[i]
      coords[3 * i + axis] += u[i]
    }
    const residual = Math.sqrt(error) / Math.max(1e-5, Math.sqrt(norm))
    if (!(residual <= 2e-9) || iter >= 2000) throw Error('Unsettled harmonic mesh motion')
    harmonicResidual = Math.max(harmonicResidual, residual)
    harmonicSteps = Math.max(harmonicSteps, iter)
  }
  let minFluidJ = Infinity,
    maxFluidJ = 0
  for (let i = 0; i < cell.length; i++) {
    const j = determinant(coords, t, 4 * i) / cell[i]
    if (!(j >= 0.2 && j <= 5)) throw Error('Fluid volume out of range')
    minFluidJ = Math.min(minFluidJ, j)
    maxFluidJ = Math.max(maxFluidJ, j)
  }
  return { coords, quality: { minFluidJ, maxFluidJ, harmonicResidual, harmonicSteps } }
}
