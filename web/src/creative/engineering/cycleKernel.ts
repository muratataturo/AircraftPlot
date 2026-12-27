import binary from '../../generated/volume.wasm?url'
import meta from '../../generated/volume.json'
import { meshCounts } from '../volume/stl'
import { columns } from './flightFields'
type Kernel = WebAssembly.Exports & { memory: WebAssembly.Memory } & Record<
    string,
    (...arg: number[]) => number
  >

export async function openKernel(mesh: ArrayBuffer) {
  const { n, e, f } = meshCounts(mesh)
  const r = await fetch(binary)
  if (!r.ok) throw -1
  const module = await WebAssembly.compile(await r.arrayBuffer())
  return function initialize(parameters: number[]) {
    // A candidate needs fresh static variables, solver workspace and linear memory.
    // Compile the code once and use independent module instances as in Python.
    const wasm = new WebAssembly.Instance(module, {}).exports as Kernel
    const head = wasm.reset(192)
    function call(name: string, ...args: number[]) {
      const code = wasm[name](...args)
      if (code < 0) throw code
    }
    const start = wasm.reserve(mesh.byteLength)
    if (!start) throw -2
    new Uint8Array(wasm.memory.buffer, start, mesh.byteLength).set(new Uint8Array(mesh))
    const xyz = start + 56,
      ids = xyz + 24 * n
    call('cycle_mesh', xyz, n, ids, e, ids + 16 * e, f)
    call('cycle_init', ...parameters)
    const info = new Float64Array(wasm.memory.buffer, head, meta.values.length)
    const field = (k: string) =>
      new Float64Array(wasm.memory.buffer, info[meta.values.indexOf(k)], n)
    const state = new Float64Array(wasm.memory.buffer, wasm.cycle_status(), columns.length)
    return { call, field, state }
  }
}
