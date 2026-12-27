import binary from '../../generated/modes.wasm?url'
import meta from '../../generated/volume.json'
import { meshCounts } from './stl'
import type { ModeRequest, ModeReply, ModeReport, ElasticMode } from './modes'

type Kernel = WebAssembly.Exports & { memory: WebAssembly.Memory } & Record<
    string,
    (...args: number[]) => number
  >
const send = (reply: ModeReply, transfer: Transferable[] = []) =>
  self.postMessage(reply, { transfer })

async function run({ mesh, opts, grossKg, hash }: ModeRequest) {
  const { n, e, f } = meshCounts(mesh)
  const { youngGPa, nu, count, payloadKg, center, radius, symmetric } = opts
  const response = await fetch(binary)
  if (!response.ok) throw -1
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {})
  const w = instance.exports as Kernel
  const header = w.reset(384)
  const stat = (name: string) =>
    new DataView(w.memory.buffer).getFloat64(header + meta.values.indexOf(name) * 8, true)
  const call = (name: string, ...args: number[]) => {
    const code = w[name](...args)
    if (code < 0) throw code
    return code
  }
  const start = w.reserve(mesh.byteLength)
  if (!start) throw -2
  new Uint8Array(w.memory.buffer, start, mesh.byteLength).set(new Uint8Array(mesh))
  const xyz = start + 56
  const ids = xyz + 24 * n
  const tolerance = 1e-6
  call('cycle_mesh', xyz, n, ids, e, ids + 16 * e, f)
  call('relief_set', grossKg, 2700, payloadKg, ...center, radius, Number(symmetric))
  call('modal_begin', count, youngGPa * 1e9, nu, tolerance, 96)
  while (call('modal_next')) send({ progress: stat('iteration') })
  const raw = new Float64Array(w.memory.buffer, w.modal_results(), 8 * count)
  const modes: ElasticMode[] = Array.from({ length: count }, (_, i) => {
    const [hz, relative, peak, x, y, z, rayleigh, ritz] = raw.subarray(8 * i, 8 * (i + 1))
    if (!(hz > 0 && Number.isFinite(hz) && relative <= tolerance && Math.abs(x + y + z - 1) < 1e-9))
      throw -19
    return { hz, relative, peak, x, y, z, rayleigh, ritz }
  })
  if (stat('fixedNodes') !== 0 || Math.abs(stat('inertialMassKg') / grossKg - 1) > 1e-10) throw -18
  const summary: ModeReport = {
    schema: 'aero-free-modes/1',
    tetraSHA256: hash,
    nodes: n,
    solidCells: e,
    faces: f,
    dofs: 3 * n,
    rigid: 6,
    fixed: 0,
    volumeM3: stat('meshVolume'),
    grossKg,
    payloadKg,
    center,
    radius,
    symmetric,
    cgM: ['cgX', 'cgY', 'cgZ'].map(stat),
    youngGPa,
    nu,
    basis: stat('iteration'),
    tolerance,
    modes,
  }
  const vectors = new Float64Array(w.memory.buffer, w.modal_vectors(), count * 3 * n).slice()
  const masses = new Float64Array(w.memory.buffer, w.modal_masses(), n).slice()
  send({ result: { mesh, summary, vectors, masses } }, [mesh, vectors.buffer, masses.buffer])
}
self.onmessage = ({ data }: MessageEvent<ModeRequest>) =>
  void run(data).catch((e: unknown) => send({ issue: typeof e === 'number' ? e : -1 }))
