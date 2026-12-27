import type { Artifact } from '../artifacts'
import type { T } from '../types'
import type { State, Change, Side, Vec } from './data'

export type Props = { app: string; t: T; c: State; set: Change }
export type Shape = { real: Vec[]; imag: Vec[] }
export type Pole = { hz: number; growth: number; residual: number; shape?: Shape } | null
export type Sample = { qPa: number; speedMps: number; tipRatio: number; cl: number; roots: Pole[] }
export type Settings = 'roots' | 'fewer' | 'lowerGrid' | 'long' | 'damped'
export type Simulation = {
  status: string
  samples: Sample[]
  tolerancePa: number
  loPa?: number
  hiPa?: number
  modeLo?: number
  modeHi?: number
  centersM?: Vec[]
  agreement?: number
  checks?: Record<Settings, Pole[]>
}
type Peak = { peakHz: number; binHz: number; channels: number; n: number }
export type Test = {
  run: number
  angle: number
  side: Side
  columnF: Side
  timesS: [number, number][]
  bySensor: { qPa: number }[]
  referenceS: number
  speedMps: number
  alphaDeg: number
  qPa: number
  qStdPa: number
  camera: Peak | null
  strain: Peak | null
  annotatedRelativeQ: number
  publishedRelativeQ: number
  publishedBend: number
}
export type Match = {
  test: Test
  simulation: Simulation
  deltaPa?: number
  differencePct?: number
}
type Score = { mac: number; cleanMac: number; hz: number; growthPerS: number } | null
export type Phasors = ([number, number] | null)[]
export type Clip = {
  shapes: { measured: Phasors; modes: (Phasors | null)[] }
  frameCount: number
  rateHz: number
  field: Artifact
  meanSpeedMps: number
  meanDeg: number
  extentDeg: [number, number]
  peakHz: number
  binHz: number
  spectrumDeg: number[]
  repeatedEdges: number[]
  meanXYZM: Vec[]
  referenceXYZM: Vec[]
  markerIndex: number[]
  distanceM: number[]
  amplitudeMm: number[]
  phaseDeg: number[]
  gvtMac: number[]
  gvtCleanMac: number[]
  scores: Score[]
  baseState: { angleDeg: number; qPa: number; tipRatio: number }
  assumedDensity: boolean
  synchronized?: {
    run: number
    frame0: number
    time0S: number
    time1S: number
    qPa: number
    alphaDeg: number
    rawSpeedMps: number
    conversionDensity: number
    maxCameraDifferenceM: number
  }
}
export type Records = { clip: Clip; flutter: Match[] }
export type WithRecords = Props & { data: Records }
export function frame(values: Float32Array, index: number) {
  const i = index * 99
  return {
    angle: values[i + 1],
    speed: values[i],
    geometric: values[i + 2],
    xyz: Array.from({ length: 32 }, (_, k) => {
      const p = i + 3 + 3 * k
      return [values[p], values[p + 1], values[p + 2]] as Vec
    }),
  }
}
export function modalPose(centers: Vec[], shape: Shape, theta: number) {
  const co = 0.014 * Math.cos(theta),
    si = 0.014 * Math.sin(theta)
  return centers.map(
    (v, i) => v.map((x, j) => x + co * shape.real[i][j] - si * shape.imag[i][j]) as Vec,
  )
}
export function dominant(roots: Pole[]) {
  if (!roots.every(Boolean)) return null
  return roots.reduce((a, b) => (a!.growth > b!.growth ? a : b))
}
export const inOrder = (n: number) => Array.from({ length: n }, (_, k) => k)
