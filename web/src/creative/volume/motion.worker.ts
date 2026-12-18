import { extend } from './motion'
self.onmessage = ({ data }: { data: { raw: ArrayBuffer; wall: Float64Array } }) => {
  try {
    const { raw, wall } = data
    const [n, t, b, f] = new Uint32Array(raw, 8, 4)
    const xyz = new Float64Array(raw, 96, 3 * n)
    const cells = new Uint32Array(raw, 96 + 24 * n, 4 * t)
    const faces = new Uint32Array(raw, 96 + 24 * n + 16 * t, 3 * b)
    const far = new Uint32Array(raw, 96 + 24 * n + 16 * t + 12 * b, f)
    const motion = extend(xyz, cells, faces, far, wall)
    const w = self as unknown as { postMessage: (value: unknown, list: Transferable[]) => void }
    w.postMessage(motion, [motion.coords.buffer])
  } catch {
    self.postMessage({ error: true })
  }
}
