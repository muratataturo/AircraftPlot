import type { Mesh, Vec, Cut, Station, Wrench } from './model'

type Vector = number[] | Float64Array
function cross(
  v: Vector,
  k: number,
  x: number,
  y: number,
  z: number,
  fx: number,
  fy: number,
  fz: number,
) {
  v[k] += y * fz - z * fy
  v[k + 1] += z * fx - x * fz
  v[k + 2] += x * fy - y * fx
}
export function shift(v: Vector, origin: Vec): Wrench {
  cross(v, 3, -origin[0], -origin[1], -origin[2], v[0], v[1], v[2])
  const [FxN, FyN, FzN, MxNm, MyNm, MzNm] = v
  return { FxN, FyN, FzN, MxNm, MyNm, MzNm }
}

// Assemble the original vertex loads and the quadratic virtual work terms.
// Exact for affine traction per reference triangle. The edge unknowns are
// the displacement excess above the average of the two endpoints.
export function load(m: Mesh, factor: number) {
  const { faces, corners, nf, nn } = m
  const F = new Float64Array(nn * 3)
  for (let t = 0; t < nf; t++)
    for (let i = 0; i < 3; i++) {
      const a = 3 * faces[6 * t + i],
        b = 3 * faces[6 * t + 3 + i]
      for (let j = 0; j < 3; j++) {
        const r = t * 9 + j
        const f0 = corners[r],
          f1 = corners[r + 3],
          f2 = corners[r + 6]
        F[a + j] += factor * corners[r + 3 * i]
        F[b + j] += (factor * (3 * (f0 + f1 + f2) - 4 * corners[r + 3 * ((i + 2) % 3)])) / 5
      }
    }
  return F
}

// Compute the outboard surface integral independently of the stress field.
// Whole faces need only their exact generalized forces. Split crossed faces
// in reference barycentrics and use a positive, degree-four rule on each.
export function surface(
  m: Mesh,
  u: Float64Array,
  row: Pick<Station, 'side' | 'yM'>,
  origin: Vec,
  factor: number,
  axis = 1,
) {
  const { faces, nf, xyz, corners } = m
  const sum = [0, 0, 0, 0, 0, 0]
  const arm = new Float64Array(18),
    f = new Float64Array(18)
  const dist = [0, 0, 0]
  const pos = [0, 0, 0],
    force = [0, 0, 0]
  for (let t = 0; t < nf; t++) {
    let n = 0
    for (let i = 0; i < 3; i++) {
      const d = (xyz[3 * faces[6 * t + i] + axis] - row.yM) * row.side
      dist[i] = d
      if (d > 0) n++
    }
    if (n === 0) continue
    for (let i = 0; i < 3; i++) {
      const vertex = 3 * faces[6 * t + i],
        edge = 3 * faces[6 * t + 3 + i]
      for (let j = 0; j < 3; j++) {
        const k = i * 3 + j
        arm[k] = xyz[vertex + j] + u[vertex + j]
        arm[k + 9] = u[edge + j]
        const r = 9 * t + j
        f[k] = corners[t * 9 + k]
        f[k + 9] =
          (3 * (corners[r] + corners[r + 3] + corners[r + 6]) -
            4 * corners[r + 3 * ((i + 2) % 3)]) /
          5
      }
    }
    if (n >= 2) {
      for (let d = 0; d < 3; d++) sum[d] += f[d] + f[d + 3] + f[d + 6]
      for (let i = 0; i < 18; i += 3)
        cross(sum, 3, arm[i], arm[i + 1], arm[i + 2], f[i], f[i + 1], f[i + 2])
    }
    if (n === 3) continue
    // Integrate the lone corner if it lies outboard, subtract it otherwise.
    const a = dist.findIndex((x) => x > 0 === (n === 1)),
      b = (a + 1) % 3,
      c = (a + 2) % 3
    const s = dist[a] / (dist[a] - dist[b]),
      r = dist[a] / (dist[a] - dist[c])
    const l = [0, 0, 0]
    for (let k = 0; k < 6; k++) {
      const q = k < 3 ? 0.445948490915965 : 0.091576213509771
      const w = (n === 1 ? 1 : -1) * s * r * (k < 3 ? 0.223381589678011 : 0.109951743655322)
      l[b] = (k % 3 === 1 ? 1 - 2 * q : q) * s
      l[c] = (k % 3 === 2 ? 1 - 2 * q : q) * r
      l[a] = 1 - l[b] - l[c]
      for (let d = 0; d < 3; d++) {
        let x = 0,
          h = 0
        for (let i = 0; i < 3; i++) {
          const j = 3 * i + d
          x += l[i] * (arm[j] + 4 * l[(i + 1) % 3] * arm[j + 9])
          h += (12 * l[i] - 3) * f[j]
        }
        pos[d] = x
        force[d] = w * h
        sum[d] += w * h
      }
      cross(sum, 3, pos[0], pos[1], pos[2], force[0], force[1], force[2])
    }
  }
  return shift(
    sum.map((v) => factor * v),
    origin,
  )
}

export type SectionKernel = {
  memory: WebAssembly.Memory
  reserve: (bytes: number) => number
  tet10_section: (element: number, xyz: number, out: number) => number
}
export function integrate(
  kernel: SectionKernel,
  m: Mesh,
  u: Float64Array,
  rows: Station[],
  factor: number,
  ptr: number,
) {
  const { tiles, parent } = m
  const stress = new Float32Array(m.nc)
  const coordinates = new Float64Array(kernel.memory.buffer, ptr, 9),
    output = new Float64Array(kernel.memory.buffer, ptr + 72, 10)
  let offset = 0
  const cuts: Cut[] = rows.map((row) => {
    const sum = [0, 0, 0, 0, 0, 0],
      move: Vec = [0, 0, 0],
      ctr: Vec = [0, 0, 0]
    let area = 0
    for (let k = 0; k < row.triangles; k++) {
      const i = offset++
      for (let j = 0; j < 3; j++) {
        coordinates[3 * j] = tiles[6 * i + 2 * j]
        coordinates[3 * j + 1] = row.yM
        coordinates[3 * j + 2] = tiles[6 * i + 2 * j + 1]
      }
      const [x, , z, X, , Z, A, , B] = coordinates
      const a = 0.5 * Math.abs((X - x) * (B - z) - (Z - z) * (A - x))
      if (kernel.tet10_section(parent[i], ptr, ptr + 72) !== 0) throw Error('section')
      area += a
      for (let d = 0; d < 3; d++) {
        move[d] += a * output[d]
        ctr[d] += (a * (coordinates[d] + coordinates[d + 3] + coordinates[d + 6])) / 3
      }
      for (let d = 0; d < 6; d++) sum[d] += row.side * a * output[3 + d]
      stress[i] = output[9]
    }
    if (!Number.isFinite(area) || area <= 0 || Math.abs(area - row.tet10.areaM2) > 1e-8)
      throw Error('area')
    const origin: Vec = [0, 0, 0]
    for (let d = 0; d < 3; d++) {
      move[d] /= area
      ctr[d] /= area
      origin[d] = move[d] + ctr[d]
    }
    const cut = {
      referenceM: ctr,
      originM: origin,
      meanDisplacementM: move,
      areaM2: area,
      fromPlane: shift(sum, origin),
      external: surface(m, u, row, origin, factor),
    }
    if (
      ![...Object.values(cut.external), ...Object.values(cut.fromPlane), ...origin].every(
        Number.isFinite,
      )
    )
      throw Error('traction')
    return cut
  })
  if (offset !== m.nc) throw Error('count')
  return { cuts, stress }
}
