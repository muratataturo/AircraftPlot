import type { Request, Source, Options } from './flightHeat'

// Subdivide the first interval at each leg change, then allow steps to grow
// by at most a factor of two. All original reporting instants remain present.
export function splits(count: number, startup: number) {
  const early: number[] = []
  while (early.length < count && startup > 1) {
    early.push(startup)
    startup = Math.ceil(startup / 2)
  }
  return early
}
export function totalSteps(plan: number[][], startup: number) {
  return plan.reduce(
    (n, [count]) => n + count + splits(count, startup).reduce((a, v) => a + v - 1, 0),
    0,
  )
}
export function cycleInput(source: Source, bc: Options): Omit<Request, 'mesh'> {
  const { s, d, legs, pack } = source
  const active = (s.cellGrams * pack.cells) / 1000
  const cells = Math.abs(active - pack.kg) <= 1e-12 * pack.kg ? pack.kg : active
  const parameters = [
    d.mass,
    pack.kg,
    cells,
    s.specificHeat,
    s.cellCp,
    bc.contactW,
    bc.film,
    bc.conductivity,
    s.initialC,
    Number(bc.pair),
    bc.x / 100,
    bc.y / 100,
    bc.z / 100,
    bc.radius / 100,
  ]
  const plan = legs.map((leg, i) => {
    const seconds = leg.minutes * 60
    const count = Math.ceil(seconds / bc.dt)
    const item = pack.trace.find((row) => row.leg === i)
    if (!item || count < 1) throw -1
    return [count, seconds / count, item.lossKw * 1000, leg.ambientC]
  })
  const loss = plan.reduce((a, [n, dt, q]) => a + (n * dt * q) / 3.6e6, 0)
  if (
    !Number.isFinite(loss) ||
    Math.abs(loss - pack.lossKwh) > 1e-9 * Math.max(1, loss) ||
    !(bc.dt >= 0.01 && bc.dt <= 60) ||
    !parameters.every(Number.isFinite)
  )
    throw -1
  const startup = bc.startup
  if (!Number.isInteger(startup) || startup < 1 || startup > 128) throw -1
  if (totalSteps(plan, startup) > 20000 || plan.length > 128) throw -13
  return { parameters, plan, dt: bc.dt, startup }
}
