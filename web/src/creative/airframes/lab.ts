import type { Linear } from './fromFour'
import type { Bounds, Plane, Slice } from './planes'
import type { Step, Vec, View } from '../quadratic/model'

export type Surface = Pick<View, 'xyz' | 'panels' | 'u4' | 'u10'>
export type Analysis = {
  rule: 4 | 14
  gap: number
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
  | { input: Linear; wasm: ArrayBuffer; young: number; poisson: number; rule: 4 | 14 }
  | { query: Plane; id: number }
export type Reply =
  | { step: Step }
  | { analysis: Analysis }
  | { id: number; slice: Slice }
  | { error: string; id?: number }
