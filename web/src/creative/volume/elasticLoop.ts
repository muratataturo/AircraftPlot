import { task } from './task'
import {
  digest,
  pressurePa,
  surfaceFiles,
  wallFile,
  type Frame,
  type Grid,
  type Run,
} from './euler'
import type { EventData, Inputs, Result, TemperatureFrame } from './inputs'
import { localDefaults, type Surface } from './stl'
import { validMechanics, type Mechanics } from './structure'
import type { Motion, Quality } from './motion'

export type Stage = {
  iteration: number
  cl: number
  cd: number
  cmy: number
  inner: number
  maxDispMm: number
  maxMisesMPa: number
  gapMm: number
  relativeL2: number
  deltaCL: number | null
  deltaCD: number | null
  deltaCMy: number | null
  forceError: number
  minJ: number
  settled: boolean
  skinMassKg?: number
  skinMisesMPa?: number
  inertialMassKg?: number
  coreMassKg?: number
  payloadKg?: number
  cgX?: number
  cgY?: number
  cgZ?: number
  accelX?: number
  accelY?: number
  accelZ?: number
  alphaX?: number
  alphaY?: number
  alphaZ?: number
  frameShiftM?: number
  frameTwistRad?: number
  balanceN?: number
  balanceNm?: number
  gridSHA256: string
} & Quality
export type Phase = 'flow' | 'solid' | 'motion'
export type Update = { phase: Phase; index: number; run?: Run; stage?: Stage }
type Reporter = (event: Update) => void

const coords = (grid: Grid) => new Float64Array(grid.raw, 96, grid.count * 3)

// Each face references the original structural mesh, even when the fluid
// mesh has moved. The STL rounds to float32. Include the offset in the
// updated area vector so the loads use the CFD coordinates exactly.
function moved(run: Run, base: Grid, young: number, structure: Mechanics): Run {
  const xyz = coords(run.grid)
  const ids = new Set(base.faces)
  const motion: number[] = []
  for (const i of ids)
    for (let k = 0; k < 3; k++) motion.push(xyz[3 * i + k] - base.points[3 * i + k])
  return { ...run, elastic: { motion, young, reference: base.hash, structure } }
}

function audit(
  base: Grid,
  r: Run,
  solid: Result,
  quality: Quality,
  iteration: number,
  relax: number,
  previous?: Stage,
) {
  const { Boundary: idx, Points: pts, Disp: u, Load: loads } = solid.fields
  if (
    !idx ||
    !pts ||
    !u ||
    !loads ||
    idx.length !== base.faces.length ||
    solid.solidState !== 'converged'
  )
    throw Error('Solid')
  const ref = coords(base),
    current = coords(r.grid)
  const ids = new Int32Array(base.count).fill(-1),
    wall = new Float64Array(base.count * 3)
  const actual = new Set<number>()
  const pole = new Float64Array(base.raw, 40, 3)
  const a = r.frame.stats
  let max = 0,
    error = 0,
    scale = 0,
    fx = 0,
    fy = 0,
    fz = 0,
    mx = 0,
    my = 0,
    mz = 0
  for (let p = 0; p < idx.length; p++) {
    const i = base.faces[p],
      v = idx[p]
    if (ids[i] !== -1) {
      if (ids[i] !== v) throw Error('Interface mismatch')
      continue
    }
    if (v < 0 || 3 * v + 2 >= pts.length || actual.has(v)) throw Error('Invalid interface')
    actual.add(v)
    ids[i] = v
    let sq = 0
    for (let k = 0; k < 3; k++) {
      const j = 3 * i + k
      if (Math.abs(pts[3 * v + k] - base.points[j]) > 1e-9) throw Error('Unmatched coordinates')
      const applied = current[j] - ref[j],
        update = u[3 * v + k]
      sq += (update - applied) ** 2
      scale += update ** 2
      wall[j] = applied + relax * (update - applied)
    }
    max = Math.max(max, sq)
    error += sq
    const x = current[3 * i] - pole[0],
      y = current[3 * i + 1] - pole[1],
      z = current[3 * i + 2] - pole[2]
    const X = loads[3 * v],
      Y = loads[3 * v + 1],
      Z = loads[3 * v + 2]
    fx += X
    fy += Y
    fz += Z
    mx += y * Z - z * Y
    my += z * X - x * Z
    mz += x * Y - y * X
  }
  const qS = pressurePa(r.inputs) * base.area,
    L = base.length
  const forceError = Math.max(
    Math.abs(fx / qS - a.forceX),
    Math.abs(fy / qS - a.forceY),
    Math.abs(fz / qS - a.forceZ),
    Math.abs(mx / (qS * L) - a.cmx),
    Math.abs(my / (qS * L) - a.cmy),
    Math.abs(mz / (qS * L) - a.cmz),
  )
  if (!(forceError <= 1e-9)) throw Error('Force transfer')
  const deltaCL = previous ? Math.abs(a.cl - previous.cl) : null,
    deltaCD = previous ? Math.abs(a.cd - previous.cd) : null,
    deltaCMy = previous ? Math.abs(a.cmy - previous.cmy) : null
  const gapMm = Math.sqrt(max) * 1e3,
    relativeL2 = Math.sqrt(error) / Math.max(1e-14, Math.sqrt(scale))
  const settled =
    gapMm <= 0.05 &&
    relativeL2 <= 1e-4 &&
    Math.max(deltaCL ?? Infinity, deltaCD ?? Infinity, deltaCMy ?? Infinity) <= 1e-5
  const stage: Stage = {
    iteration,
    cl: a.cl,
    cd: a.cd,
    cmy: a.cmy,
    inner: a.iteration,
    gapMm,
    relativeL2,
    deltaCL,
    deltaCD,
    deltaCMy,
    forceError,
    maxDispMm: solid.stats.maxDispMm,
    maxMisesMPa: solid.stats.maxMisesMPa,
    minJ: solid.stats.minJ,
    gridSHA256: r.grid.hash,
    ...quality,
    settled,
  }
  const stats = solid.stats
  if (solid.settings.support === 'inertia') {
    if (stats.fixedNodes || Math.max(stats.frameShiftM, stats.frameTwistRad) > 1e-8)
      throw Error('Free frame')
    for (const name of [
      'inertialMassKg',
      'coreMassKg',
      'payloadKg',
      'cgX',
      'cgY',
      'cgZ',
      'accelX',
      'accelY',
      'accelZ',
      'alphaX',
      'alphaY',
      'alphaZ',
      'frameShiftM',
      'frameTwistRad',
      'balanceN',
      'balanceNm',
    ] as const)
      stage[name] = stats[name]
  }
  if (solid.settings.skinThicknessMm) {
    stage.skinMisesMPa = stats.skinMisesMPa
    stage.skinMassKg = stats.skinMassKg
  }
  return { wall, stage }
}

export async function freshFlow(
  grid: Grid,
  inputs: Run['inputs'],
  signal: AbortSignal,
  progress: (inner: number, run: Run) => void,
): Promise<Run> {
  const frame = await task<Frame>(
    signal,
    () => new Worker(new URL('./euler.worker.ts', import.meta.url), { type: 'module' }),
    { raw: grid.raw, inputs },
    (reply) => {
      const { frame } = reply as { frame?: Frame }
      if (!frame) throw Error('Flow')
      if (frame.history) {
        if (!frame.stats.settled) throw Error('Flow not settled')
        return frame
      }
      progress(frame.stats.iteration, { grid, frame, inputs })
    },
  )
  return { grid, inputs, frame }
}

/** The sparse structural solver renumbers nodes. Tetrahedra retain their
 * order and local vertices. Recover solver-to-input IDs, require a bijection,
 * then independently compare coordinates before using a nodal array. */
export function referenceOrder(solid: Result, raw: ArrayBuffer) {
  const { Tets: cells, Points: points } = solid.fields
  if (!cells || !points) throw Error('Tetrahedron data')
  const n = points.length / 3
  const original = new Float64Array(raw, 56, n * 3)
  const ids = new Int32Array(raw, 56 + 24 * n, cells.length)
  const order = new Int32Array(n).fill(-1)
  for (let i = 0; i < ids.length; i++) {
    const j = cells[i]
    if (j < 0 || j >= n || ids[i] < 0 || ids[i] >= n || (order[j] !== -1 && order[j] !== ids[i]))
      throw Error('Topology')
    order[j] = ids[i]
  }
  if (
    order.includes(-1) ||
    new Set(order).size !== n ||
    !points.every((x, i) => Math.abs(x - original[3 * order[Math.floor(i / 3)] + (i % 3)]) < 1e-9)
  )
    throw Error('TET node map')
  return order
}

/** Frozen reference-mesh temperatures for every outer iteration of this trial. */
export type ThermalLoad = {
  frame: TemperatureFrame
  alphaMicro: number
  conductivity: number
  retain?: (r: Result) => void
}

export async function couple(
  first: Run,
  young: number,
  relax: number,
  signal: AbortSignal,
  report: Reporter,
  structure: Mechanics,
  thermal?: ThermalLoad,
) {
  if (
    !validMechanics(structure) ||
    !first.frame.stats.settled ||
    !first.frame.history ||
    first.elastic ||
    !(young >= 0.001 && young <= 1000) ||
    !(relax > 0 && relax <= 1)
  )
    throw Error('Inputs')
  const base = first.grid
  const { stl, tet } = await surfaceFiles(base, signal)
  if (!stl || !tet) throw Error('Matching STL and TET required')
  const reference = thermal ? await tet.arrayBuffer() : undefined
  let quality: Quality = { minFluidJ: 1, maxFluidJ: 1, harmonicResidual: 0, harmonicSteps: 0 }
  let previous: Stage | undefined
  let r = moved(first, base, young, structure)
  for (let index = 0; index <= 10; index++) {
    report({ phase: 'solid', index })
    const recipe = await wallFile(r, tet)
    type Study = Surface & { settings: Inputs }
    const study = await task(
      signal,
      () => new Worker(new URL('./stl.worker.ts', import.meta.url), { type: 'module' }),
      { stl, recipe, tetra: tet, unit: 'm', areaM2: base.area, massKg: 0, settings: localDefaults },
      (reply) => {
        const { study } = reply as { study?: Study }
        if (!study) throw Error('Surface read')
        return study
      },
    )
    const solid = await task<Result>(
      signal,
      () => new Worker(new URL('./volume.worker.ts', import.meta.url), { type: 'module' }),
      {
        surface: study,
        frame: thermal?.frame,
        s: thermal
          ? {
              ...study.settings,
              alphaMicro: thermal.alphaMicro,
              conductivity: thermal.conductivity,
            }
          : study.settings,
      },
      (reply) => {
        const data = reply as EventData
        if (data.kind === 'error')
          throw Error(
            data.code === -17
              ? 'Payload region'
              : data.code === -18
                ? 'Mass budget'
                : 'Solid solve',
          )
        if (data.kind === 'done') return data.result
      },
    )
    const { wall, stage } = audit(base, r, solid, quality, index, relax, previous)
    report({ phase: 'solid', index, stage })
    if (thermal) {
      const t = solid.fields.NodeTemp,
        order = referenceOrder(solid, reference!)
      if (
        solid.heatState !== 'prescribed' ||
        !t ||
        t.length !== thermal.frame.field.length ||
        !t.every((x, i) => Math.abs(x - thermal.frame.field[order[i]]) <= 1e-8)
      )
        throw Error('Temperature transfer')
    }
    if (stage.settled) {
      thermal?.retain?.(solid)
      return r
    }
    if (index === 10) throw Error('Outer limit')
    previous = stage
    report({ phase: 'motion', index })
    const update = await task<Motion>(
      signal,
      () => new Worker(new URL('./motion.worker.ts', import.meta.url), { type: 'module' }),
      { raw: base.raw, wall },
      (reply) => {
        const value = reply as Motion
        if (!value.coords || !value.quality) throw Error('Invalid motion')
        return value
      },
    )
    quality = update.quality
    const raw = base.raw.slice(0)
    new Float64Array(raw, 96, base.count * 3).set(update.coords)
    const grid = { ...base, points: Float32Array.from(update.coords), raw, hash: await digest(raw) }
    report({ phase: 'flow', index: index + 1 })
    const run = await freshFlow(grid, first.inputs, signal, (_, run) =>
      report({ phase: 'flow', index: index + 1, run }),
    )
    r = moved(run, base, young, structure)
  }
  throw Error('Outer limit')
}
