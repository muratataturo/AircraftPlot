import { topology } from './fromFour'
import { load } from '../quadratic/integrate'
import { solveMesh } from '../quadratic/solve'
import type { Mesh, Step } from '../quadratic/model'

// Uniform red refinement. All modes share the same boundary split. The
// internal octahedron uses its shortest opposite-edge-midpoint diagonal.
const corner = [0, 4, 6, 7, 1, 5, 4, 8, 2, 6, 5, 9, 3, 8, 7, 9]
const core = [
  [4, 9, 5, 6, 4, 9, 6, 7, 4, 9, 7, 8, 4, 9, 8, 5],
  [5, 7, 6, 4, 5, 7, 4, 8, 5, 7, 8, 9, 5, 7, 9, 6],
  [6, 8, 4, 5, 6, 8, 5, 9, 6, 8, 9, 7, 6, 8, 7, 4],
]
const boundary = [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5]

export function refine(m: Mesh) {
  const { nv, nn, nt, nf, fixed, faces, edge, corners, cells } = m
  if (nn > 55000 || nt * 8 > 250000) throw Error('budget')
  const x = new Float64Array(3 * nn)
  x.set(m.xyz)
  for (let k = 0; k < nn - nv; k++)
    for (let d = 0; d < 3; d++)
      x[3 * (nv + k) + d] = 0.5 * (x[edge[2 * k] * 3 + d] + x[edge[2 * k + 1] * 3 + d])
  const t = new Int32Array(32 * nt)
  for (let e = 0; e < nt; e++) {
    let low = Infinity,
      which = 0
    for (let k = 0; k < 3; k++) {
      const a = 3 * cells[10 * e + core[k][0]],
        b = 3 * cells[10 * e + core[k][1]]
      const d = (x[a] - x[b]) ** 2 + (x[a + 1] - x[b + 1]) ** 2 + (x[a + 2] - x[b + 2]) ** 2
      if (d < low) {
        low = d
        which = k
      }
    }
    for (let k = 0; k < 16; k++) {
      t[e * 32 + k] = cells[10 * e + corner[k]]
      t[e * 32 + 16 + k] = cells[10 * e + core[which][k]]
    }
  }
  const b = new Int32Array(12 * nf)
  const sub = new Float64Array(36 * nf)
  const fineLoad = new Float64Array(3 * nn)
  const scaled = new Float64Array(6)
  for (let e = 0; e < nf; e++) {
    for (let k = 0; k < 12; k++) b[12 * e + k] = faces[6 * e + boundary[k]]
    for (let d = 0; d < 3; d++) {
      // scaled[k] is the inherited traction times the child area.
      const j = 9 * e + d
      const meanTerm = 0.75 * (corners[j] + corners[j + 3] + corners[j + 6])
      for (let k = 0; k < 3; k++) scaled[k] = 3 * corners[j + k * 3] - meanTerm
      for (let k = 0; k < 3; k++) scaled[k + 3] = 0.5 * (scaled[k] + scaled[(k + 1) % 3])
      for (let k = 0; k < 12; k += 3) {
        const sum = scaled[boundary[k]] + scaled[boundary[k + 1]] + scaled[boundary[k + 2]]
        for (let i = k; i < k + 3; i++) {
          const f = (scaled[boundary[i]] + sum) / 12
          sub[(12 * e + i) * 3 + d] = f
          fineLoad[3 * b[12 * e + i] + d] += f
        }
      }
    }
  }
  const top = topology({
    Points: x,
    Tets: t,
    Boundary: b,
    Held: fixed,
    Load: fineLoad,
    Disp: new Float64Array(3 * nn),
  })
  // With edge values interpolated, the restricted linear surface work
  // must reproduce every coarse P1 force, including those on the clamp.
  const coarse = load(m, 1)
  for (let k = 0; k < edge.length; k++)
    for (let d = 0; d < 3; d++) fineLoad[edge[k] * 3 + d] += 0.5 * fineLoad[3 * (nv + (k >> 1)) + d]
  let mismatch = 0,
    scale = 0
  for (let j = 0; j < 3 * nv; j++) {
    mismatch = Math.max(mismatch, Math.abs(fineLoad[j] - coarse[j]))
    scale = Math.max(scale, Math.abs(coarse[j]))
  }
  if (!(mismatch <= 1e-9 + 1e-11 * scale)) throw Error('projection')
  return { mesh: { ...top, corners: sub } as Mesh, mismatch }
}

// Fix only the hierarchical edge excesses in addition to the physical
// supports. This recovers the P1 test and trial spaces on the fine grid.
export async function reference(
  m: Mesh,
  wasm: ArrayBuffer,
  young: number,
  poisson: number,
  step: (s: Step) => void,
) {
  const fixed = m.fixed.slice()
  fixed.fill(1, m.nv)
  const { u, stats } = await solveMesh(
    { ...m, fixed },
    wasm,
    { factor: 1, young, rule: 4 },
    poisson,
    step,
    512,
  )
  const disp = u.slice(0, m.nv * 3)
  let peakMm = 0
  for (let i = 0; i < disp.length; i += 3)
    peakMm = Math.max(peakMm, 1e3 * Math.hypot(disp[i], disp[i + 1], disp[i + 2]))
  return { disp, stats, peakMm }
}
