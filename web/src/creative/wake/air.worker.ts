import binary from '../../generated/actuator.wasm?url'
import { geometry, nodes, transfer, type AirRequest, type Reply } from './model'

type Kernel = {
  memory: WebAssembly.Memory
  coordinates: () => number
  start: (...args: number[]) => number
  run: (n: number) => number
  stats: () => number
  field: (k: number) => number
}
const worker = self as unknown as {
  onmessage: (e: MessageEvent<AirRequest>) => void
  postMessage: (reply: Reply, transfer?: Transferable[]) => void
}
worker.onmessage = async ({ data: { d, settings, mesh } }) => {
  try {
    const g = geometry(d)
    const { resolution: n, viscosity, penalty } = settings
    if (![4, 6, 8, 12].includes(n)) throw Error('grid')
    const points = nodes(mesh, g)
    const res = await fetch(binary)
    if (!res.ok) throw Error('wasm')
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {})
    const api = instance.exports as unknown as Kernel
    const time = 18,
      mean = 3
    // Python rounds the half-way case 1.75 * 6 to the nearest even integer.
    const side = n === 6 ? 10 : Math.round(1.75 * n),
      up = 1.5 * n,
      depth = 4.5 * n
    new Float64Array(api.memory.buffer, api.coordinates(), points.length).set(points)
    const status = api.start(
      n,
      side,
      up,
      depth,
      g.ratio,
      viscosity,
      0.15,
      0.62,
      time,
      mean,
      0.5,
      penalty,
      points.length / 4,
    )
    if (status !== 0) throw Error(status === -3 ? 'bounds' : 'grid')
    const summaryView = new Float64Array(api.memory.buffer, api.stats(), 22)
    const history: number[][] = []
    for (;;) {
      const code = api.run(20)
      if (code < 0) throw Error('flow')
      const values = Array.from(summaryView)
      history.push([
        values[0],
        values[1],
        values[2],
        values[12],
        values[13],
        values[14],
        values[5],
        values[7],
      ])
      if (code === 1) break
      worker.postMessage({ progress: history.at(-1)! })
    }
    const summary = Array.from(summaryView)
    if (
      !summary.every(Number.isFinite) ||
      Math.abs(summary[0] - time) > 1e-9 ||
      Math.max(...summary.slice(5, 8), summary[21]) > 1e-8
    )
      throw Error('flow')
    const read = (key: number, len: number) =>
      new Float64Array(api.memory.buffer, api.field(key), len)
    const reaction = read(4, (points.length * 3) / 4)
    const { power, balance, load } = transfer(points, g, reaction, summary, d)
    const w = side * 2,
      z = up + depth
    const sizes = [(w + 1) * w * z, w * (w + 1) * z, w * w * (z + 1), w * w * z]
    const volume = new Float64Array(sizes.reduce((x, y) => x + y))
    let offset = 0
    sizes.forEach((size, k) => {
      volume.set(read(k, size), offset)
      offset += size
    })
    worker.postMessage(
      {
        result: {
          g,
          power,
          balance,
          load,
          volume,
          summary,
          shape: [w, w, z],
          origin: [-side / n, -side / n, -up / n],
          h: 1 / n,
          time,
          mean,
          history,
        },
      },
      [volume.buffer, load.buffer],
    )
  } catch (e) {
    worker.postMessage({ error: e instanceof Error ? e.message : 'geometry' })
  }
}
