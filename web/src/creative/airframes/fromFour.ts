import type { Mesh as VolumeMesh } from '../volume/inputs'
import type { Mesh } from '../quadratic/model'
import { load } from '../quadratic/integrate'

export type Linear = Required<
  Pick<VolumeMesh, 'Points' | 'Tets' | 'Boundary' | 'Held' | 'Load' | 'Disp'>
>

export const ends = [
  [0, 1],
  [1, 2],
  [2, 0],
  [0, 3],
  [1, 3],
  [2, 3],
] as const

// Use a unique ordered edge for every pair of original vertices. The
// 55,000 vertex limit keeps the integer key below 2^32, even on the diagonal.
export function topology({
  Points: xyz,
  Tets: t,
  Boundary: b,
  Held: held,
  Load: f,
  Disp: u,
}: Linear) {
  const nv = held.length,
    nt = t.length / 4,
    nf = b.length / 3
  if (
    nv < 4 ||
    nv > 55000 ||
    nt < 1 ||
    nt > 250000 ||
    !Number.isInteger(nt) ||
    !Number.isInteger(nf) ||
    nf < 1 ||
    nf > 4 * nt ||
    [xyz, u, f].some((a) => a.length !== nv * 3 || !a.every(Number.isFinite)) ||
    !held.every((v) => v === 0 || v === 1) ||
    !t.every((x) => x >= 0 && x < nv) ||
    !b.every((x) => x >= 0 && x < nv)
  )
    throw Error('geometry')
  const key = (i: number, j: number) => (i < j ? i * nv + j : j * nv + i)
  const sorted = new Uint32Array(nt * 6)
  for (let e = 0; e < nt; e++)
    for (let j = 0; j < 6; j++) {
      const [a, c] = ends[j]
      sorted[6 * e + j] = key(t[4 * e + a], t[4 * e + c])
    }
  sorted.sort()
  let n = 0
  for (let i = 0; i < sorted.length; i++)
    if (!n || sorted[i] !== sorted[n - 1]) sorted[n++] = sorted[i]
  const nn = nv + n
  if (nn > 500000) throw Error('budget')
  const index = (i: number, j: number) => {
    const k = key(i, j)
    let lo = 0,
      hi = n
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (sorted[mid] < k) lo = mid + 1
      else hi = mid
    }
    if (i === j || lo === n || sorted[lo] !== k) throw Error('edge')
    return nv + lo
  }
  const edge = new Uint32Array(n * 2),
    fixed = new Uint8Array(nn)
  fixed.set(held)
  for (let i = 0; i < n; i++) {
    const a = Math.floor(sorted[i] / nv),
      c = sorted[i] % nv
    edge[2 * i] = a
    edge[2 * i + 1] = c
    fixed[nv + i] = held[a] & held[c]
  }
  const cells = new Uint32Array(nt * 10),
    faces = new Uint32Array(nf * 6),
    used = new Uint8Array(nv)
  for (let e = 0; e < nt; e++) {
    for (let i = 0; i < 4; i++) cells[10 * e + i] = t[4 * e + i]
    for (let j = 0; j < 6; j++) {
      const [a, c] = ends[j]
      cells[e * 10 + 4 + j] = index(t[4 * e + a], t[4 * e + c])
    }
  }
  let ns = 0
  for (let e = 0; e < nf; e++)
    for (let i = 0; i < 3; i++) {
      const a = b[e * 3 + i],
        c = b[e * 3 + ((i + 1) % 3)]
      faces[e * 6 + i] = a
      faces[e * 6 + i + 3] = index(a, c)
      if (!used[a]) {
        used[a] = 1
        ns++
      }
    }
  return {
    xyz: xyz.slice(),
    nv,
    nn,
    nt,
    nf,
    ns,
    nc: 0,
    edge,
    cells,
    faces,
    fixed,
    tiles: new Float64Array(0),
    parent: new Uint32Array(0),
  }
}

type Skeleton = ReturnType<typeof topology>
// The mass system is continuous across shared vertices. One triangle adds
// A/12 times (I + 1 1ᵀ). Its row-sum preconditioned spectrum is in [1/4,1].
// Recover all three components separately, including loads on held vertices.
function traction(m: Skeleton, loads: Float64Array) {
  const { xyz, faces, nv, nf } = m
  const weights = new Float64Array(nf),
    diag = new Float64Array(nv)
  for (let t = 0; t < nf; t++) {
    const i = 6 * t,
      a = 3 * faces[i],
      b = 3 * faces[i + 1],
      c = 3 * faces[i + 2]
    const x = xyz[b] - xyz[a],
      y = xyz[b + 1] - xyz[a + 1],
      z = xyz[b + 2] - xyz[a + 2]
    const X = xyz[c] - xyz[a],
      Y = xyz[c + 1] - xyz[a + 1],
      Z = xyz[c + 2] - xyz[a + 2]
    const w = Math.hypot(y * Z - z * Y, z * X - x * Z, x * Y - y * X) / 24
    if (!(w > 0)) throw Error('face')
    weights[t] = w
    for (let j = 0; j < 3; j++) diag[faces[i + j]] += 4 * w
  }
  const out = new Float64Array(9 * nf)
  for (let d = 0; d < 3; d++) {
    const x = new Float64Array(nv),
      p = new Float64Array(nv),
      r = new Float64Array(nv),
      ap = new Float64Array(nv)
    let rho = 0
    for (let i = 0; i < nv; i++) {
      r[i] = loads[i * 3 + d]
      if (!diag[i] && r[i] !== 0) throw Error('body')
      if (diag[i]) p[i] = r[i] / diag[i]
      rho += p[i] * r[i]
    }
    const goal = rho * 1e-27
    for (let k = 0; k < 60 && rho > goal; k++) {
      ap.fill(0)
      for (let t = 0; t < nf; t++) {
        const i = 6 * t,
          a = faces[i],
          b = faces[i + 1],
          c = faces[i + 2]
        const w = weights[t],
          sum = p[a] + p[b] + p[c]
        ap[a] += w * (p[a] + sum)
        ap[b] += w * (p[b] + sum)
        ap[c] += w * (p[c] + sum)
      }
      let curvature = 0
      for (let i = 0; i < nv; i++) curvature += p[i] * ap[i]
      if (!(curvature > 0)) throw Error('projection')
      const alpha = rho / curvature
      let next = 0
      for (let i = 0; i < nv; i++)
        if (diag[i]) {
          x[i] += alpha * p[i]
          r[i] -= alpha * ap[i]
          next += (r[i] * r[i]) / diag[i]
        }
      for (let i = 0; i < nv; i++) if (diag[i]) p[i] = r[i] / diag[i] + (next / rho) * p[i]
      rho = next
    }
    if (!(rho <= goal)) throw Error('projection')
    for (let t = 0; t < nf; t++) {
      const i = t * 6,
        sum = x[faces[i]] + x[faces[i + 1]] + x[faces[i + 2]]
      for (let j = 0; j < 3; j++) out[t * 9 + 3 * j + d] = weights[t] * (x[faces[i + j]] + sum)
    }
  }
  return out
}

export function lift(input: Linear) {
  const top = topology(input)
  const m: Mesh = { ...top, corners: traction(top, input.Load) }
  const f = load(m, 1)
  let gap = 0,
    scale = 0
  for (let i = 0; i < input.Load.length; i++) {
    gap = Math.max(gap, Math.abs(f[i] - input.Load[i]))
    scale = Math.max(scale, Math.abs(input.Load[i]))
  }
  if (!(scale > 0 && gap <= 1e-9 + 1e-11 * scale)) throw Error('projection')
  return { m, gap }
}
