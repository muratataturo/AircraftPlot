import {
  unpack,
  type Mesh,
  type Options,
  type Request,
  type Reply,
  type Result,
  type Step,
} from './model'
import { load, integrate, type SectionKernel } from './integrate'
import { physical, vtk } from './export'

type ABI = SectionKernel & {
  reset: (mib: number) => number
  tet10_begin: (...values: number[]) => number
  tet10_step: (batch: number) => number
}
export async function solve(
  { model, wasm, settings, rows }: Request,
  post: (reply: Reply) => void,
): Promise<Result> {
  const { factor, young, rule } = settings
  if (!(factor >= 0.25 && factor <= 3 && young >= 35 && young <= 210 && [4, 14].includes(rule)))
    throw Error('parameters')
  const m = unpack(model)
  const {
    kernel: k,
    u: a,
    inside,
    f,
    history,
    stats,
    scratch,
  } = await solveMesh(m, wasm, settings, 0.3, (step) => post({ step }))
  const { cuts, stress } = integrate(k, m, a, rows, factor, scratch)
  const fields = physical(m, a, f, inside)
  return {
    settings,
    stats,
    history,
    peakMm: fields.peakMm,
    atM: fields.atM,
    surface: fields.surface,
    stress,
    cuts,
    vtk: vtk(m, fields),
  }
}

export async function solveMesh(
  m: Mesh,
  wasm: ArrayBuffer,
  { factor, young, rule }: Options,
  poisson: number,
  onStep: (update: Step) => void,
  limitMiB: 384 | 512 = 384,
) {
  if (!(
    young > 0 &&
    young <= 1000 &&
    poisson >= 0 &&
    poisson <= 0.48 &&
    factor > 0 &&
    factor <= 3 &&
    (rule === 4 || rule === 14)
  ))
    throw Error('parameters')
  const mod = await WebAssembly.instantiate(wasm, {})
  const k = mod.instance.exports as unknown as ABI
  k.reset(limitMiB)
  function reserve(size: number) {
    const p = k.reserve(size)
    if (!p) throw Error('memory')
    return p
  }
  function put(values: Uint32Array | Float64Array | Uint8Array) {
    const p = reserve(values.byteLength)
    new Uint8Array(k.memory.buffer, p, values.byteLength).set(
      new Uint8Array(values.buffer, values.byteOffset, values.byteLength),
    )
    return p
  }
  const f = load(m, factor)
  const u = reserve(f.byteLength),
    inside = reserve(f.byteLength),
    info = reserve(16 * 8)
  // A fresh module starts with zero displacement. Avoid retaining a view
  // over memory across allocations, since WebAssembly may grow its memory.
  const scratch = reserve(19 * 8)
  let code = k.tet10_begin(
    put(m.xyz),
    m.nv,
    m.nn,
    put(m.cells),
    m.nt,
    put(m.fixed),
    u,
    put(f),
    inside,
    info,
    young * 1e9,
    poisson,
    1,
    rule,
    2e-8,
    4000,
  )
  const history: Step[] = []
  for (;;) {
    if (code < 0) throw Error(String(code))
    const [
      relative,
      strainEnergyJ,
      ,
      minJ,
      maxJ,
      newton,
      iterations,
      linearResidual,
      step,
      ,
      ,
      ,
      ,
      memoryMiB,
    ] = new Float64Array(k.memory.buffer, info, 16)
    const update = {
      relative,
      strainEnergyJ,
      minJ,
      maxJ,
      newton,
      iterations,
      linearResidual,
      step,
      memoryMiB,
    }
    if (!Object.values(update).every(Number.isFinite)) throw Error('statistics')
    if (!history.length || history.at(-1)?.newton !== newton) history.push(update)
    onStep(update)
    if (!code) break
    code = k.tet10_step(12)
  }
  const stats = history.at(-1)!
  if (stats.relative > 2e-8 || stats.minJ <= 0) throw Error('convergence')
  const a = new Float64Array(k.memory.buffer, u, 3 * m.nn)
  return {
    kernel: k,
    u: a,
    inside: new Float64Array(k.memory.buffer, inside, 3 * m.nn),
    f,
    history,
    stats,
    scratch,
  }
}
