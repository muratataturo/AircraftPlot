import type { Mesh, Vec } from './model'

// Convert hierarchical DOFs to physical values at each Lagrange node.
// The dual change of basis ensures the work of applied loads is invariant.
export function physical(m: Mesh, u: Float64Array, f: Float64Array, internal: Float64Array) {
  const { edge, nn, nv, xyz, fixed, faces, ns } = m
  const points = new Float64Array(nn * 3)
  points.set(xyz)
  const moves = u.slice(),
    applied = f.slice(),
    reaction = new Float64Array(f.length)
  for (let k = 0; k < nn; k++)
    if (fixed[k])
      for (let j = 0; j < 3; j++) reaction[3 * k + j] = internal[3 * k + j] - f[3 * k + j]
  for (let k = nv; k < nn; k++)
    for (let j = 0; j < 3; j++) {
      const a = 3 * edge[2 * (k - nv)] + j,
        b = 3 * edge[2 * (k - nv) + 1] + j,
        d = 3 * k + j
      points[d] = 0.5 * (xyz[a] + xyz[b])
      moves[d] += 0.5 * (u[a] + u[b])
      applied[a] -= 0.5 * f[d]
      applied[b] -= 0.5 * f[d]
      reaction[a] -= 0.5 * reaction[d]
      reaction[b] -= 0.5 * reaction[d]
    }
  const mask = new Uint8Array(nv)
  for (let i = 0; i < faces.length; i += 6) for (let j = 0; j < 3; j++) mask[faces[i + j]] = 1
  let peakMm = 0,
    which = 0,
    n = 0
  const surface = new Float32Array(ns * 3)
  for (let k = 0; k < nn; k++) {
    const len = Math.hypot(moves[3 * k], moves[3 * k + 1], moves[3 * k + 2]) * 1e3
    if (!Number.isFinite(len)) throw Error('displacement')
    if (len > peakMm) {
      which = k
      peakMm = len
    }
    if (k < nv && mask[k]) {
      for (let j = 0; j < 3; j++) surface[n++] = moves[3 * k + j]
    }
  }
  if (n !== surface.length) throw Error('surface')
  const atM: Vec = [points[3 * which], points[3 * which + 1], points[3 * which + 2]]
  return { points, moves, applied, reaction, peakMm, atM, surface }
}

// Legacy VTK is big-endian. Midpoint ordering follows VTK_QUADRATIC_TETRA.
export function vtk(
  m: Mesh,
  fields: ReturnType<typeof physical>,
  stress?: { mean: Float64Array; peak: Float64Array; minJ: Float64Array },
) {
  const { nn, nt, cells, fixed } = m
  const buf = new ArrayBuffer(2048 + nn * 97 + nt * (stress ? 136 : 48)),
    data = new DataView(buf),
    bytes = new Uint8Array(buf)
  let pos = 0
  function line(text: string) {
    const a = new TextEncoder().encode(text + '\n')
    bytes.set(a, pos)
    pos += a.length
  }
  function block(name: string, values: Float64Array) {
    line(name)
    for (const v of values) {
      data.setFloat64(pos, v)
      pos += 8
    }
    line('')
  }
  function int(n: number) {
    data.setInt32(pos, n)
    pos += 4
  }
  line('# vtk DataFile Version 3.0')
  line('Quadratic displacements and reactions in SI')
  line('BINARY')
  line('DATASET UNSTRUCTURED_GRID')
  block('POINTS ' + nn + ' double', fields.points)
  line('CELLS ' + nt + ' ' + 11 * nt)
  for (let k = 0; k < nt; k++) {
    int(10)
    for (let j = 0; j < 10; j++) int(cells[10 * k + j])
  }
  line('')
  line('CELL_TYPES ' + nt)
  for (let i = 0; i < nt; i++) int(24)
  line('')
  line('POINT_DATA ' + nn)
  block('VECTORS displacement_m double', fields.moves)
  block('VECTORS applied_N double', fields.applied)
  block('VECTORS reaction_N double', fields.reaction)
  line('SCALARS clamped unsigned_char 1')
  line('LOOKUP_TABLE default')
  bytes.set(fixed, pos)
  pos += nn
  line('')
  if (stress) {
    line('CELL_DATA ' + nt)
    block('TENSORS mean_cauchy_MPa double', stress.mean)
    block('SCALARS peak_mises_MPa double 1\nLOOKUP_TABLE default', stress.peak)
    block('SCALARS min_det_F double 1\nLOOKUP_TABLE default', stress.minJ)
  }
  return buf.slice(0, pos)
}
