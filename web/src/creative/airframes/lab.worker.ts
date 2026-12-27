import { physical, vtk } from '../quadratic/export'
import { solveMesh } from '../quadratic/solve'
import type { Mesh } from '../quadratic/model'
import { refine, reference } from './refine'
import { lift } from './fromFour'
import { Element, cellFields } from './fields'
import { bounds, plane } from './planes'
import type { Job, Reply, Analysis, Surface } from './lab'

function send(message: Reply, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer })
}

// Four triangles per face show all real midpoint values. The quadratic
// stress calculation always uses the volume, independently of this preview.
function preview(m: Mesh, fields: ReturnType<typeof physical>, four: Float64Array): Surface {
  const mask = new Int32Array(m.nn).fill(-1)
  let n = 0
  for (const j of m.faces) if (mask[j] === -1) mask[j] = n++
  const xyz = new Float32Array(n * 3),
    u4 = new Float32Array(n * 3),
    u10 = new Float32Array(n * 3)
  for (let i = 0; i < m.nn; i++)
    if (mask[i] >= 0) {
      for (let j = 0; j < 3; j++) {
        const k = mask[i] * 3 + j
        xyz[k] = fields.points[3 * i + j]
        u10[k] = fields.moves[3 * i + j]
        const a = 2 * (i - m.nv)
        u4[k] =
          i < m.nv ? four[3 * i + j] : 0.5 * (four[3 * m.edge[a] + j] + four[3 * m.edge[a + 1] + j])
      }
    }
  const panels = new Uint32Array(12 * m.nf)
  const ids = [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5]
  for (let t = 0; t < m.nf; t++)
    for (let k = 0; k < 12; k++) panels[12 * t + k] = mask[m.faces[t * 6 + ids[k]]]
  return { xyz, panels, u4, u10 }
}

let state: { m: Mesh; base: Element; solution: Element } | undefined

async function calculate(data: Extract<Job, { input: unknown }>) {
  const { input, wasm, young, poisson, rule } = data
  const { m: original, gap } = lift(input)
  const split = data.refined ? refine(original) : undefined
  const m = split?.mesh ?? original
  const base = split
    ? await reference(m, wasm, young, poisson, (step) => send({ step, reference: true }))
    : undefined
  const linear = base?.disp ?? input.Disp
  const { u, f, inside, history, stats } = await solveMesh(
    m,
    wasm,
    { young, factor: 1, rule },
    poisson,
    (step) => send({ step }),
    split ? 512 : 384,
  )
  const fields = physical(m, u, f, inside)
  // Copy out of WebAssembly so a single plane query only retains the mesh
  // and two displacement fields, not a second copy of the entire solver.
  const solution = new Element(young, poisson, u.slice())
  const stress = cellFields(m, solution, rule)
  if (Math.abs(stress.minimum - stats.minJ) > 1e-8) throw Error('recovery')
  const view = preview(m, fields, linear)
  const file = vtk(m, fields, stress)
  const analysis: Analysis = {
    rule,
    gap,
    elements: m.nt,
    finer:
      base && split
        ? { peakMm: base.peakMm, stats: base.stats, mismatch: split.mismatch }
        : undefined,
    view,
    history,
    peakMm: fields.peakMm,
    atM: fields.atM,
    maximum: stress.maximum,
    nodes: m.nn,
    clamped: m.fixed.reduce((a, b) => a + b, 0),
    bounds: bounds(m),
    vtk: file,
  }
  const four = new Float64Array(3 * m.nn)
  four.set(linear)
  state = { m, base: new Element(young, poisson, four), solution }
  send({ analysis }, [file, view.xyz.buffer, view.panels.buffer, view.u4.buffer, view.u10.buffer])
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    if ('input' in data) await calculate(data)
    else {
      if (!state) throw Error('solution')
      const { m, base, solution } = state
      const slice = plane(m, base, solution, data.query)
      send({ slice, id: data.id }, [slice.tiles.buffer, slice.s4.buffer, slice.s10.buffer])
    }
  } catch (e) {
    send({
      error: e instanceof Error ? e.message : 'failed',
      id: 'id' in data ? data.id : undefined,
    })
  }
}
