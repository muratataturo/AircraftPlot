import type { Design } from '../types'
import { readGrid, type Grid } from './euler'

export const resolutions = [24, 32, 48, 64, 96] as const
export const scales = [4, 8, 16] as const
export type MeshSource = { d: Design } | { triangles: Float64Array; area: number }
export type MeshRequest = MeshSource & { resolution: number; scale: number }
export type MeshReport = {
  schema: 'aero-grid-pair/1'
  resolution: number
  referenceResolution: number
  pitchM: number
  areaM2: number
  lengthM: number
  momentCenterM: number[]
  domainScale: number
  halfWidthM: number
  fluidNodes: number
  fluidCells: number
  skinFaces: number
  farNodes: number
  solidNodes: number
  solidCells: number
  fluidVolumeM3: number
  solidVolumeM3: number
  boxVolumeM3: number
  volumeError: number
  fluidQualityMin: number
  solidQualityMin: number
  fluidQualityMean: number
  solidQualityMean: number
  leaves: number
  coarseVoxels: number
  smoothingSteps: number
  initialVolumeM3: number
  referenceVolumeM3: number
  volumeDifferencePct: number
  gridSHA256: string
  stlSHA256: string
  tetraSHA256: string
  maskSHA256: string
  referenceSHA256: string
}
export type MeshResponse =
  | { error: number }
  | { report: MeshReport; air: ArrayBuffer; solid: ArrayBuffer; wall: ArrayBuffer }

export function pairedGrid(
  request: MeshRequest,
  signal: AbortSignal,
): Promise<{ grid: Grid; report: MeshReport }> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./paired.worker.ts', import.meta.url), { type: 'module' })
    const close = () => {
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    const cancel = () => {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.onerror = () => {
      close()
      reject(5)
    }
    worker.onmessage = async ({ data }: MessageEvent<MeshResponse>) => {
      close()
      if ('error' in data) return reject(data.error)
      const { air, solid, wall, report } = data
      try {
        const grid = await readGrid(
          'local',
          [
            new File([air], 'body.eg3'),
            new File([wall], 'loads.stl'),
            new File([solid], 'loads.tet'),
          ],
          signal,
        )
        if (grid.hash !== report.gridSHA256 || grid.surface !== report.stlSHA256) throw Error()
        signal.throwIfAborted()
        resolve({ grid, report })
      } catch {
        reject(6)
      }
    }
    worker.postMessage(request)
  })
}
