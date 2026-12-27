import { spectrum, type Samples } from './spectrum'
self.onmessage = (e: MessageEvent<Samples>) => {
  try {
    const result = spectrum(e.data)
    self.postMessage(result, { transfer: [result.power.buffer] })
  } catch {
    self.postMessage(null)
  }
}
