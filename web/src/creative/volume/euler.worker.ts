import binary from '../../generated/roe.wasm?url'
import meta from '../../generated/euler.json'
import type { Stats } from './inputs'
import type { Conditions } from './euler'

type Solver = WebAssembly.Exports & {
  memory: WebAssembly.Memory
  input: (bytes: number) => number
  setup: () => number
  metrics: () => number
  start: (x: number, y: number, z: number, method: number) => number
  advance: (count: number) => number
  fields: () => number
}
const w = self as unknown as { postMessage: (data: unknown, list?: Transferable[]) => void }
self.onmessage = async ({ data }: { data: { raw: ArrayBuffer; inputs: Conditions } }) => {
  try {
    const response = await fetch(binary)
    if (!response.ok) throw 5
    const bytes = await response.arrayBuffer()
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if (Array.from(hash, (v) => v.toString(16).padStart(2, '0')).join('') !== meta.kernelSHA256)
      throw 5
    const wasm = (await WebAssembly.instantiate(bytes)).instance.exports as Solver
    const { raw, inputs: s } = data
    const offset = wasm.input(raw.byteLength)
    if (!offset) throw 2
    new Uint8Array(wasm.memory.buffer, offset, raw.byteLength).set(new Uint8Array(raw))
    const check = (code: number) => {
      if (code) throw code
    }
    check(wasm.setup())
    const a = (s.angle * Math.PI) / 180,
      b = (s.sideslip * Math.PI) / 180
    check(
      wasm.start(
        s.mach * Math.cos(a) * Math.cos(b),
        s.mach * Math.sin(b),
        s.mach * Math.sin(a) * Math.cos(b),
        meta.methods.indexOf(s.method),
      ),
    )
    const history: Stats[] = []
    const row = new Float64Array(wasm.memory.buffer, wasm.metrics(), meta.columns.length)
    let last = 0
    for (let i = 1; i <= meta.cap; i++) {
      check(wasm.advance(1))
      if (!row.every(Number.isFinite)) throw 4
      const stats = Object.fromEntries(meta.columns.map((k, j) => [k, row[j]]))
      history.push(stats)
      const ended = stats.settled || i === meta.cap
      const now = performance.now()
      if (i === 1 || ended || now - last > 650) {
        last = now
        const start = wasm.fields()
        if (!start) throw 4
        const fields = new Float64Array(wasm.memory.buffer, start, stats.nodes * 7).slice()
        w.postMessage({ frame: { stats, fields, history: ended ? history : undefined } }, [
          fields.buffer,
        ])
      }
      if (ended) break
    }
  } catch (err) {
    w.postMessage({ code: typeof err === 'number' ? err : 5 })
  }
}
