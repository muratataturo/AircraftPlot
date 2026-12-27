import type { Design } from '../types'
import { pairedGrid } from './paired'
import { tetFile } from '../engineering/flightHeat'

export type ModeOptions = {
  resolution: number
  count: number
  youngGPa: number
  nu: number
  payloadKg: number
  center: [number, number, number]
  radius: number
  symmetric: boolean
}
export const initialModes: ModeOptions = {
  resolution: 24,
  count: 4,
  youngGPa: 70,
  nu: 0.3,
  payloadKg: 0,
  center: [0.42, 0, 0.5],
  radius: 0.12,
  symmetric: false,
}
export type ElasticMode = {
  hz: number
  relative: number
  peak: number
  x: number
  y: number
  z: number
  rayleigh: number
  ritz: number
}
export type ModeReport = Omit<ModeOptions, 'resolution' | 'count'> & {
  schema: 'aero-free-modes/1'
  nodes: number
  faces: number
  solidCells: number
  dofs: number
  fixed: 0
  rigid: 6
  grossKg: number
  volumeM3: number
  cgM: number[]
  basis: number
  tolerance: number
  tetraSHA256: string
  modes: ElasticMode[]
}
export type ModeRequest = { mesh: ArrayBuffer; opts: ModeOptions; grossKg: number; hash: string }
export type Modes = {
  mesh: ArrayBuffer
  summary: ModeReport
  vectors: Float64Array
  masses: Float64Array
}
export type ModeReply = { progress: number } | { issue: number } | { result: Modes }

export async function solveModes(
  d: Design,
  opts: ModeOptions,
  signal: AbortSignal,
  progress: (v: number) => void,
): Promise<Modes> {
  const { grid, report } = await pairedGrid({ d, resolution: opts.resolution, scale: 8 }, signal)
  signal.throwIfAborted()
  if (!grid.tet) throw -1
  const mesh = await grid.tet.arrayBuffer()
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const w = new Worker(new URL('./modes.worker.ts', import.meta.url), { type: 'module' })
    function close() {
      w.terminate()
      signal.removeEventListener('abort', cancel)
    }
    function cancel() {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    w.onerror = () => {
      close()
      reject(-1)
    }
    w.onmessage = ({ data }: MessageEvent<ModeReply>) => {
      if ('progress' in data) return progress(data.progress)
      close()
      if ('issue' in data) reject(data.issue)
      else resolve(data.result)
    }
    const request: ModeRequest = { mesh, opts, grossKg: d.mass, hash: report.tetraSHA256 }
    w.postMessage(request, [mesh])
  })
}

export function modalVtk(out: Modes) {
  const { text, doubles, finish, n } = tetFile(out.mesh, 'Free modes, unit mass weighted RMS')
  text('POINT_DATA ' + n + '\nSCALARS nodal_mass_kg double 1\nLOOKUP_TABLE default')
  doubles(out.masses)
  out.summary.modes.forEach((v, i) => {
    text('VECTORS shape_' + (i + 1) + '_' + v.hz.toFixed(6) + '_Hz double')
    doubles(out.vectors.subarray(3 * n * i, 3 * n * (i + 1)))
  })
  return finish()
}
