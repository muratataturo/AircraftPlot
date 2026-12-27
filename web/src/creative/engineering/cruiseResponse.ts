import { evaluate } from '../../generated/kernel'
import { digest } from '../volume/euler'
import { cruise } from '../volume/prismJob'
import { localDefaults, type Surface } from '../volume/stl'
import { task } from '../volume/task'
import { viscousStudies, publishedWall } from '../volume/viscous'
import type { Result, TemperatureFrame, NodalLoad, Inputs, EventData } from '../volume/inputs'
import type { Source, Output, Options } from './flightHeat'

const close = (a: number, b: number) => Number.isFinite(a) && Math.abs(a - b) <= 1e-10 * Math.abs(b)
const state = (source: Source) => {
  const d = source.d
  return { ...cruise(d), q: 0.5 * evaluate(d).rho * d.speed ** 2 }
}
export function matches(source: Source, data: Output) {
  const c = state(source)
  return viscousStudies.filter(
    (s) =>
      s.tetraSHA256 === data.hash &&
      c.wing &&
      close(s.mach, c.mach) &&
      close(s.q, c.q) &&
      close(s.re, c.reynolds),
  )
}

export async function response(
  source: Source,
  data: Output,
  bc: Options,
  leg: number,
  wall: File | string | null,
  signal: AbortSignal,
  youngGpa: number,
  alphaMicro: number,
  frameIndex?: number,
  mounted?: { nodal: NodalLoad; digest: string; cold: boolean },
  hover?: { law: 'neo' | 'finiteJ2'; yieldMpa: number; hardeningGpa: number },
) {
  if (hover && (wall !== null || source.d.layout !== 'multi')) throw Error('geometry')
  if (
    mounted &&
    (wall !== null || source.d.layout !== 'multi' || data.hash !== mounted.nodal.tetraSHA256)
  )
    throw Error('geometry')
  const { d, pack, legs, s: config } = source
  const c = state(source)
  const snapshot =
    wall === null && frameIndex !== undefined
      ? data.frames[frameIndex]
      : data.frames.find(
          ({ index }) => data.trace[index].leg === leg && data.trace[index + 1]?.leg !== leg,
        )
  if (
    !snapshot ||
    !legs[leg] ||
    data.trace[snapshot.index].leg !== leg ||
    (wall !== null &&
      (!c.wing ||
        legs[leg].kind !== 'cruise' ||
        Math.abs(legs[leg].ambientC + 273.15 - c.temperature) > 0.01))
  )
    throw Error('cruise')
  const row = data.trace[snapshot.index]
  let recipe: Blob | undefined, recipeSHA256: string | undefined
  if (typeof wall === 'string') {
    const sample = matches(source, data).find((s) => s.id === wall)
    if (!sample) throw Error('geometry')
    recipe = await publishedWall(sample, signal)
    recipeSHA256 = sample.recipeSHA256
  } else if (wall) {
    recipe = wall
    if (!recipe.size || recipe.size > 16 * 1024 ** 2) throw Error('size')
    recipeSHA256 = await digest(await recipe.arrayBuffer())
  }
  const body = await task<Surface>(
    signal,
    () => new Worker(new URL('../volume/stl.worker.ts', import.meta.url), { type: 'module' }),
    {
      stl: data.stl,
      recipe,
      recipeSHA256,
      tetra: new Blob([data.request.mesh]),
      thermalMesh: wall === null ? data.hash : undefined,
      unit: 'm',
      massKg: 0,
      areaM2: data.area,
      settings: localDefaults,
    },
    (msg) => {
      const { study } = msg as { study?: Surface }
      if (!study || study.tetraSha256 !== data.hash || study.geometry.areaM2 !== data.area)
        throw Error('geometry')
      return study
    },
  )
  const p = body.pressure
  if (
    wall !== null &&
    (!p ||
      !['aero-viscous/1', 'aero-viscous-fsi/1'].includes(p.schema) ||
      p.solver !== 'SU2 RANS' ||
      !(p.logRho <= -9) ||
      !(p.logNu! <= -7) ||
      !close(p.mach, c.mach) ||
      !close(p.reynolds!, c.reynolds) ||
      !close(p.dynamicPa, c.q))
  )
    throw Error('cruise')
  // Use a fresh stress-free reference and the same location for heat and mass.
  // Keep the wall traction fixed for these static load increments.
  const s: Inputs = {
    ...localDefaults,
    ...(p
      ? {
          mode: 'coupled' as const,
          angle: p.angle,
          sideslip: p.sideslip,
          pressurePa: p.dynamicPa,
          steps: 3,
        }
      : { mode: 'solid' as const, gLoad: 0, steps: 1 }),
    pressureGrid: 'tet4',
    wallLoad: 'total',
    tolerance: 1e-8,
    law: 'neo',
    youngGpa,
    alphaMicro,
    support: 'inertia',
    payloadKg: pack.kg,
    inertiaKg: d.mass,
    payloadLayout: bc.pair ? 'pair' : 'single',
    payloadXPct: bc.x,
    payloadYPct: bc.y,
    payloadZPct: bc.z,
    payloadRadiusPct: bc.radius,
    conductivity: bc.conductivity,
    thermalLoad: 'off',
  }
  const frame: TemperatureFrame = {
    tetraSHA256: data.hash,
    referenceC: config.initialC,
    seconds: row.seconds,
    field: snapshot.field,
  }
  if (mounted || hover) {
    s.tolerance = 1e-7
    s.steps = 3
    if (hover) {
      s.law = hover.law
      s.yieldMpa = hover.yieldMpa
      s.hardeningGpa = hover.hardeningGpa
      if (s.law === 'finiteJ2') s.steps = 6
    }
  }
  const result = await task<Result>(
    signal,
    () => new Worker(new URL('../volume/volume.worker.ts', import.meta.url), { type: 'module' }),
    { surface: body, s, d, frame: mounted?.cold ? undefined : frame, nodal: mounted?.nodal },
    (msg) => {
      const m = msg as EventData
      if (m.kind === 'error') throw Error('solve')
      if (m.kind === 'done') return m.result
    },
  )
  const a = result.stats
  if (
    result.heatState !== (mounted?.cold ? 'off' : 'prescribed') ||
    result.solidState !== 'converged' ||
    !(
      a.minJ > 0 &&
      a.relative <= s.tolerance &&
      a.fixedNodes === 0 &&
      Math.max(a.frameShiftM, a.frameTwistRad) <= 1e-8 &&
      (mounted?.cold ||
        (Math.abs(a.minC - row.minC) < 1e-8 &&
          Math.abs(a.maxC - row.maxC) < 1e-8 &&
          Math.abs(a.meanC - row.meanC) < 1e-8))
    )
  )
    throw Error('solve')
  return {
    result,
    info: {
      schema: mounted
        ? 'aero-hover-response/1'
        : p
          ? 'aero-cruise-response/1'
          : 'aero-thermal-response/1',
      ...(mounted ? { nodalLoadSHA256: mounted.digest, thermal: !mounted.cold } : {}),
      leg,
      seconds: row.seconds,
      timeStep: snapshot.index,
      tetraSHA256: data.hash,
      recipeSHA256,
      referenceC: frame.referenceC,
      wall: p?.schema ?? null,
      settings: s,
      stats: {
        ...a,
        heatState: result.heatState,
        solidState: result.solidState,
        flowState: result.flowState,
      },
      increments: result.history.solid,
    },
  }
}
export type ResponseCase = Awaited<ReturnType<typeof response>>
