import type { Linear } from './fromFour'
import type { Bounds, Plane, Slice } from './planes'
import type { Step, Vec, View } from '../quadratic/model'

export type Surface = Pick<View, 'xyz' | 'panels' | 'u4' | 'u10'>
export type Analysis = {
  rule: 4 | 14
  gap: number
  elements: number
  finer?: { peakMm: number; mismatch: number; stats: Step }
  bounds: Bounds
  peakMm: number
  atM: Vec
  maximum: number
  history: Step[]
  nodes: number
  clamped: number
  view: Surface
  vtk: ArrayBuffer
}

export type Job =
  | {
      input: Linear
      refined: boolean
      wasm: ArrayBuffer
      young: number
      poisson: number
      rule: 4 | 14
    }
  | { query: Plane; id: number }
export type Reply =
  | { step: Step; reference?: boolean }
  | { analysis: Analysis }
  | { id: number; slice: Slice }
  | { error: string; id?: number }
