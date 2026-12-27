/** Small symmetric M and K matrices in the fixed, mass-normalized V15 basis. */
export type Matrix = Float64Array
export const N = 20
export const square = N * N
const zero = () => new Float64Array(square)

function cholesky(m: Matrix) {
  const l = zero(),
    inverse = zero()
  for (let i = 0; i < N; i++) {
    for (let j = 0; j <= i; j++) {
      let a = m[i * N + j]
      for (let p = 0; p < j; p++) a -= l[i * N + p] * l[j * N + p]
      if (j === i && !(a > 0)) throw Error('Mass matrix is not positive definite')
      l[i * N + j] = j === i ? Math.sqrt(a) : a / l[j * N + j]
    }
    for (let j = 0; j <= i; j++) {
      let a = Number(i === j)
      for (let p = j; p < i; p++) a -= l[i * N + p] * inverse[p * N + j]
      inverse[i * N + j] = a / l[i * N + i]
    }
  }
  return { l, inverse }
}

function product(a: Matrix, b: Matrix, transpose = false) {
  const y = zero()
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++)
      for (let p = 0; p < N; p++)
        y[i * N + j] += a[i * N + p] * b[transpose ? j * N + p : p * N + j]
  return y
}

// Cyclic Jacobi rotations produce the orthonormal eigenvectors of L^-1 K L^-T.
function diagonalize(a: Matrix) {
  const vectors = zero()
  for (let i = 0; i < N; i++) vectors[i * N + i] = 1
  const rotate = (v: Matrix, r: number, p: number, q: number, c: number, s: number) => {
    const x = v[r * N + p],
      y = v[r * N + q]
    v[r * N + p] = c * x - s * y
    v[r * N + q] = s * x + c * y
  }
  for (let step = 0; step < 40; step++) {
    let changed = false
    for (let p = 0; p < N - 1; p++)
      for (let q = p + 1; q < N; q++) {
        const h = a[p * N + q],
          d1 = a[p * N + p],
          d2 = a[q * N + q]
        if (Math.abs(h) < 1e-13 * Math.sqrt(Math.abs(d1 * d2))) continue
        changed = true
        const theta = (d2 - d1) / (2 * h)
        const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.hypot(theta, 1))
        const c = 1 / Math.hypot(1, t),
          s = t * c
        for (let r = 0; r < N; r++) {
          rotate(vectors, r, p, q, c, s)
          if (r === p || r === q) continue
          rotate(a, r, p, q, c, s)
          a[p * N + r] = a[r * N + p]
          a[q * N + r] = a[r * N + q]
        }
        a[p * N + p] = d1 - t * h
        a[q * N + q] = d2 + t * h
        a[p * N + q] = a[q * N + p] = 0
      }
    if (!changed) {
      const omega = Array.from({ length: N }, (_, i) => Math.sqrt(a[i * N + i]))
      if (!omega.every((v) => v > 0)) throw Error('Non-positive structural eigenvalue')
      return { omega, vectors }
    }
  }
  throw Error('Modal solve failed')
}

export function properties(m: Matrix, k: Matrix, zeta: number) {
  const { l, inverse } = cholesky(m)
  const { omega, vectors } = diagonalize(product(product(inverse, k), inverse, true))
  // C = 2 zeta M Phi diag(omega) Phi^T M where M Phi = L V.
  const v = product(l, vectors)
  const c = product(
    v.map((a, i) => a * 2 * zeta * omega[i % N]),
    v,
    true,
  )
  return { c, firstHz: Math.min(...omega) / (2 * Math.PI) }
}
