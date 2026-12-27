import { solve } from './solve'
import { inflate, type Request } from './model'

self.onmessage = async (e: MessageEvent<Request>) => {
  try {
    const model = await inflate(e.data.model)
    const result = await solve({ ...e.data, model }, (x) => self.postMessage(x))
    self.postMessage(
      { result },
      { transfer: [result.surface.buffer, result.stress.buffer, result.vtk] },
    )
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'unknown' })
  }
}
