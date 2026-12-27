import { seeded, resultant, type SearchState } from '../../generated/incidence.js'
import {
  digest,
  pressurePa,
  surfaceFiles,
  validConditions,
  type Conditions,
  type Grid,
  type Run,
} from './euler'
import { couple, freshFlow, type Stage, type Phase, type ThermalLoad } from './elasticLoop'
import { shareSetup, type Setup } from './structure'

export type Bracket = { lower: number; upper: number; tolerancePct: number; trials: number }
export const initialBracket: Bracket = { lower: 0, upper: 10, tolerancePct: 0.2, trials: 10 }
export const gravity = 9.80665
export function validBracket(p: Bracket) {
  return (
    p.lower >= -15 &&
    p.upper <= 15 &&
    p.lower < p.upper &&
    p.tolerancePct >= 0.001 &&
    p.tolerancePct <= 5 &&
    Number.isInteger(p.trials) &&
    p.trials >= 2 &&
    p.trials <= 16
  )
}
export function loadBracket(q: URLSearchParams): Bracket | undefined {
  const values = q.getAll('balance')
  if (values.length !== 1 || values[0].length > 90) return
  const nums = values[0].split(',')
  if (nums.length !== 4 || nums.some((s) => !s.trim())) return
  const [lower, upper, tolerancePct, trials] = nums.map(Number)
  const p = { lower, upper, tolerancePct, trials }
  return validBracket(p) ? p : undefined
}
export const encodeBracket = ({ lower, upper, tolerancePct, trials }: Bracket) =>
  [lower, upper, tolerancePct, trials].join(',')
export function goal(grid: Grid, s: Conditions, kg: number) {
  const weightN = kg * gravity,
    dynamicPa = pressurePa(s),
    areaM2 = grid.area
  return { massKg: kg, weightN, dynamicPa, areaM2, targetCL: weightN / (areaM2 * dynamicPa) }
}

export type Progress = { angle: number; index: number; phase: Phase; step: number; inner?: number }
type Target = ReturnType<typeof goal> & {
  lower: number
  upper: number
  relativeTolerance: number
  maxTrials: number
  youngGpa: number
  relaxation: number
  updates: number
  structure: Setup['structure']
  flow: { mach: number; static_pa: number; sideslip: number; method: Conditions['method'] }
  lengthM: number
  originM: number[]
  gridSHA256: string
  tetraSHA256: string
  initialAngle?: number
  temperature?: {
    schema: 'aero-static-temperature/1'
    tetraSHA256: string
    fieldSHA256: string
    nodes: number
    referenceC: number
    seconds: number
    alphaMicro: number
    conductivity: number
    minC: number
    maxC: number
  }
}
export type WeightPoint = ReturnType<typeof record>
export type Search = {
  schema: 'aero-matched-equilibrium/1'
  target: Target
  state: SearchState | 'stopped' | 'failed'
  points: WeightPoint[]
  next: number | null
  selected: number | null
  failedAngle?: number
  reason?: string
}

function record(target: Target, index: number, angle: number, steps: Stage[]) {
  const first = steps[0],
    last = steps.at(-1)!
  if (steps.length < 2 || !last.settled) throw Error('Outer limit')
  for (const [i, s] of steps.entries()) {
    if (
      s.iteration !== i ||
      !(
        s.minJ > 0 &&
        s.minFluidJ > 0 &&
        s.forceError <= 1e-9 &&
        Math.abs(s.inertialMassKg! - target.massKg) <= 1e-8 * target.massKg &&
        Math.abs(s.inertialMassKg! - s.coreMassKg! - s.payloadKg! - (s.skinMassKg ?? 0)) <=
          1e-8 * target.massKg
      ) ||
      Object.values(s).some((v) => typeof v === 'number' && !Number.isFinite(v))
    )
      throw Error('Free frame')
  }
  const qS = target.dynamicPa * target.areaM2
  const liftN = last.cl * qS,
    deltaN = liftN - target.weightN
  const [, pressureDragN, sideN, pitchCgNm, cgShiftM, transmissionError] = resultant(
    qS,
    target.lengthM,
    angle,
    target.flow.sideslip,
    last.cl,
    last.cd,
    last.cmy,
    last.inertialMassKg!,
    last.accelX!,
    last.accelY!,
    last.accelZ!,
    last.cgX! - target.originM[0],
    last.cgZ! - target.originM[2],
  )
  if (!(transmissionError <= 2e-9)) throw Error('Force transfer')
  const point = {
    index,
    angle,
    initialCL: first.cl,
    initialLiftN: first.cl * qS,
    cl: last.cl,
    cd: last.cd,
    cmy: last.cmy,
    liftN,
    pressureDragN,
    sideN,
    pitchCgNm,
    cgShiftM,
    transmissionError,
    deltaN,
    relative: deltaN / target.weightN,
    updates: steps.length - 1,
    flowSteps: steps.reduce((n, s) => n + s.inner, 0),
    cgX: last.cgX!,
    cgY: last.cgY!,
    cgZ: last.cgZ!,
    alphaY: last.alphaY!,
    maxDispMm: last.maxDispMm,
    maxMisesMPa: last.maxMisesMPa,
    gapMm: last.gapMm,
    relativeL2: last.relativeL2,
    minFluidJ: last.minFluidJ,
    minJ: last.minJ,
    forceError: last.forceError,
    balanceN: last.balanceN!,
    balanceNm: last.balanceNm!,
    inertialMassKg: last.inertialMassKg!,
    coreMassKg: last.coreMassKg!,
    payloadKg: last.payloadKg!,
    skinMassKg: last.skinMassKg ?? 0,
    skinMisesMPa: last.skinMisesMPa ?? null,
  }
  if (Object.values(point).some((v) => v !== null && !Number.isFinite(v))) throw Error('Free frame')
  return point
}

export type Selection = { final: Run; base: Run; steps: Stage[] }

export async function seekWeight(
  grid: Grid,
  s: Conditions,
  setup: Setup,
  p: Bracket,
  signal: AbortSignal,
  publish: (current: Search) => void,
  progress: (active: Progress) => void,
  options: { initial?: number; thermal?: ThermalLoad } = {},
): Promise<Selection | undefined> {
  const { structure, young, relaxation } = setup
  const scale = goal(grid, s, structure.inertiaKg)
  if (
    !validBracket(p) ||
    !shareSetup(setup) ||
    !validConditions(s) ||
    structure.support !== 'inertia' ||
    !(scale.targetCL > 0 && Number.isFinite(scale.targetCL))
  )
    throw Error('Inputs')
  const { tet } = await surfaceFiles(grid, signal)
  if (!tet) throw Error('Missing tetra')
  const { lower, upper, trials } = p
  const target: Target = {
    ...scale,
    lower,
    upper,
    relativeTolerance: p.tolerancePct / 100,
    maxTrials: trials,
    youngGpa: young,
    relaxation,
    structure,
    updates: 10,
    flow: { mach: s.mach, static_pa: s.staticPa, sideslip: s.sideslip, method: s.method },
    gridSHA256: grid.hash,
    tetraSHA256: await digest(await tet.arrayBuffer()),
    originM: Array.from(new Float64Array(grid.raw, 40, 3)),
    lengthM: grid.length,
  }
  const { initial, thermal } = options
  if (initial != null) {
    if (!(initial > lower && initial < upper)) throw Error('Initial angle')
    target.initialAngle = initial
  }
  if (thermal) {
    const { tetraSHA256, referenceC, seconds, field } = thermal.frame
    if (target.tetraSHA256 !== tetraSHA256 || !field.length || !field.every(Number.isFinite))
      throw Error('Temperature grid')
    target.temperature = {
      schema: 'aero-static-temperature/1',
      tetraSHA256,
      referenceC,
      seconds,
      nodes: field.length,
      alphaMicro: thermal.alphaMicro,
      conductivity: thermal.conductivity,
      fieldSHA256: await digest(field.slice().buffer),
      minC: field.reduce((a, x) => Math.min(a, x), Infinity),
      maxC: field.reduce((a, x) => Math.max(a, x), -Infinity),
    }
  }
  const points: WeightPoint[] = []
  let best: Selection | undefined
  while (!signal.aborted) {
    const [state, angle] = seeded(
      lower,
      upper,
      target.relativeTolerance,
      trials,
      points.map((p) => [p.angle, p.relative]),
      initial ?? null,
    )
    const index = points.length
    publish({
      schema: 'aero-matched-equilibrium/1',
      target,
      points: [...points],
      state,
      selected: state === 'matched' ? index - 1 : null,
      next: state === 'sample' ? angle : null,
    })
    if (state !== 'sample') return state === 'matched' ? best : undefined
    // Only retain one deformed flow field. The next solve starts on the original mesh.
    best = undefined
    progress({ index, angle, phase: 'flow', step: 0 })
    const inputs = { ...s, angle }
    const base = await freshFlow(grid, inputs, signal, (inner) =>
      progress({ index, angle, phase: 'flow', step: 0, inner }),
    )
    const steps: Stage[] = []
    const final = await couple(
      base,
      young,
      relaxation,
      signal,
      ({ phase, index: step, run, stage }) => {
        if (stage) steps.push(stage)
        progress({ angle, index, phase, step, inner: run?.frame.stats.iteration })
      },
      structure,
      thermal,
    )
    points.push(record(target, index, angle, steps))
    best = { final, base, steps }
  }
  return undefined
}
