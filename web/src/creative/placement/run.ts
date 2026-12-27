import { next_trial } from '../../generated/incidence.js'
import { evaluate } from '../../generated/kernel'
import { valid } from '../catalog'
import { compute } from '../engineering/compute'
import { checkedStudy } from '../engineering/study'
import {
  defaults,
  run as heat,
  type HeatGrid,
  type Source,
  type Output,
} from '../engineering/flightHeat'
import { referenceOrder } from '../volume/elasticLoop'
import { pairedGrid } from '../volume/paired'
import { digest, pressurePa, validConditions } from '../volume/euler'
import { mechanics } from '../volume/structure'
import { seekWeight, gravity, type Search } from '../volume/weight'
import type { Result } from '../volume/inputs'
import type {
  Active,
  Battery,
  Case,
  Inputs,
  Local,
  Position,
  Shape,
  Station,
  Values,
} from './model'

/** Match the dynamic pressure of the mission polar to the Euler gas. */
export function prepare({ d, cfg, settings }: Inputs) {
  if (!valid(d)) throw Error('Bounds')
  if (d.energy !== 'battery' || d.solver !== 'polar' || !(d.km > 0 && d.speed > 0 && d.span > 0))
    throw Error('Mission')
  if (!(
    [24, 32, 48].includes(cfg.grid) &&
    cfg.front >= 0 &&
    cfg.rear <= 100 &&
    cfg.front < cfg.rear &&
    cfg.radius >= 1 &&
    cfg.radius <= 100 &&
    cfg.lateral >= 0 &&
    cfg.lateral <= 100 &&
    cfg.height >= 0 &&
    cfg.height <= 100 &&
    cfg.lower >= -15 &&
    cfg.upper <= 15 &&
    cfg.lower < cfg.upper &&
    cfg.stations >= 2 &&
    cfg.stations <= 16 &&
    Number.isInteger(cfg.stations) &&
    cfg.contact_scale >= 0 &&
    cfg.contact_scale <= 100 &&
    cfg.alpha_micro >= -50 &&
    cfg.alpha_micro <= 200 &&
    cfg.young_gpa >= 0.001 &&
    cfg.young_gpa <= 1000 &&
    cfg.skin_mm > 0 &&
    cfg.skin_mm <= 50 &&
    cfg.dt >= 0.01 &&
    cfg.dt <= 60 &&
    (cfg.film === 0 || cfg.film >= 0.1) &&
    cfg.film <= 5000 &&
    cfg.conductivity >= 0.01 &&
    cfg.conductivity <= 2000 &&
    cfg.lift_tolerance >= 1e-5 &&
    cfg.lift_tolerance <= 0.05 &&
    cfg.moment_tolerance >= 1e-6 &&
    cfg.moment_tolerance <= 0.01 &&
    Number.isInteger(cfg.startup) &&
    cfg.startup >= 1 &&
    cfg.startup <= 128 &&
    Number.isInteger(cfg.trials) &&
    cfg.trials >= 2 &&
    cfg.trials <= 16 &&
    Object.values(cfg).every(Number.isFinite)
  ))
    throw Error('Bounds')
  const o = evaluate(d)
  const temperature = 288.15 - 0.0065 * Math.min(11000, (6356766 * d.alt) / (6356766 + d.alt))
  const mach = d.speed / Math.sqrt(1.4 * 287.058 * temperature)
  const staticPa = (0.5 * o.rho * d.speed ** 2) / (0.7 * mach ** 2)
  const conditions = { mach, staticPa, method: 'mirror' as const, sideslip: 0, angle: cfg.lower }
  if (!o.wing || !validConditions(conditions)) throw Error('Mach')
  const input = checkedStudy({ schema: 'aero-study/1', settings, segments: [] })
  const {
    settings: s,
    result: { battery: b, mission: m },
  } = compute(d, input)
  if (b.state !== 'ok' || s.objective !== 'mass' || m.state !== 'ok' || b.best.kg >= d.mass)
    throw Error('Battery')
  const { trace, ...pack } = b.best
  const { initialC, cellGrams, cellCp, cellUA, specificHeat, maxCellC } = s
  const legs = m.legs.map((leg, index) => {
    const rows = trace.filter((p) => p.leg === index)
    const lossKw = rows[0]?.lossKw
    if (!(lossKw >= 0 && Number.isFinite(lossKw) && rows.every((p) => p.lossKw === lossKw)))
      throw Error('Mission')
    return {
      ...leg,
      index,
      lossKw,
      cellEndC: rows.at(-1)!.cellC,
      eligible:
        lossKw >= 0.001 &&
        lossKw <= 1000 &&
        leg.ambientC >= -100 &&
        leg.ambientC <= 150 &&
        pack.kg > 0 &&
        pack.kg < d.mass,
    }
  })
  const cruises = legs.filter((l) => l.kind === 'cruise')
  if (cruises.length !== 1 || Math.abs(cruises[0].ambientC + 273.15 - temperature) > 0.01)
    throw Error('Mission')
  const source: Source = { d, s, pack: b.best, legs: m.legs }
  const battery: Battery = {
    state: 'ok',
    objective: 'mass',
    grossKg: d.mass,
    feasible: b.feasible,
    space: b.space,
    thermal: { initialC, cellGrams, cellCp, cellUA, specificHeat, maxCellC },
    pack,
    legs,
  }
  return { source, battery, conditions, cruiseIndex: cruises[0].index }
}

function snapshot(result: Result, out: Output, kg: number) {
  const {
    Points: xyz,
    Boundary: boundary,
    Tets: tets,
    Disp: displacement,
    NodeTemp: temperature,
    Payload: mass,
    Mises: stress,
    SkinMises: membrane,
    SurfaceCp: cp,
  } = result.fields
  const w = out.contact,
    order = referenceOrder(result, out.request.mesh)
  if (
    !xyz ||
    !tets ||
    !boundary ||
    !displacement ||
    !temperature ||
    !mass ||
    !cp ||
    !stress ||
    !membrane ||
    mass.length !== w.length ||
    !mass.every((m, i) => Math.abs(m - w[order[i]] * kg) < 1e-8 * kg) ||
    cp.length !== boundary.length ||
    !w.every((v) => v >= 0) ||
    Math.abs(w.reduce((a, b) => a + b, 0) - 1) > 1e-8
  )
    throw Error('Contact')
  const pressure = new Float64Array(w.length)
  for (let i = 0; i < boundary.length; i++) pressure[boundary[i]] = cp[i]
  const shape: Shape = {
    nodes: mass.length,
    elements: stress.length,
    faces: membrane.length,
    xyz,
    tets,
    boundary,
  }
  const field: Values = { displacement, temperature, mass, pressure, stress, membrane }
  return { shape, field }
}

function entry(out: Output, index: number, x: number, fit: Search, item: Case, last: number) {
  const { target: t } = item
  const { seconds: thermalSeconds, cellC, minC, maxC, meanC } = out.trace[last]
  const p = fit.points.at(-1)!
  if (
    fit.state !== 'matched' ||
    fit.selected !== p.index ||
    Math.abs(p.relative) > t.controls.lift_tolerance ||
    fit.target.tetraSHA256 !== out.hash ||
    fit.target.gridSHA256 !== out.grid ||
    !fit.target.temperature ||
    !p.skinMassKg ||
    p.skinMisesMPa == null
  )
    throw Error('Transfer')
  const original = new Float64Array(out.request.mesh, 56, out.contact.length * 3)
  const center = (axis: number) =>
    out.contact.reduce((a, w, j) => a + w * original[3 * j + axis], 0)
  const peakCellC = out.trace.reduce((r, p) => Math.max(r, p.cellC), -Infinity)
  const peakSolidC = out.trace.reduce((r, p) => Math.max(r, p.maxC), -Infinity)
  const energyErrorJ = out.trace.reduce((r, p) => Math.max(r, Math.abs(p.imbalanceJ)), 0)
  if (!(energyErrorJ <= 0.001 + 1e-7 * t.battery.pack.lossKwh * 3.6e6))
    throw Error('Energy balance')
  const point: Position = {
    index,
    stationPct: x,
    contactXM: center(0),
    contactYM: center(1),
    contactZM: center(2),
    trials: fit.points.length,
    selected: p.index,
    angle: p.angle,
    cl: p.cl,
    cd: p.cd,
    liftN: p.liftN,
    deltaN: p.deltaN,
    liftRatio: p.relative,
    pressureDragN: p.pressureDragN,
    sideN: p.sideN,
    pressureWorkKw: (p.pressureDragN * t.design.speed) / 1000,
    cgX: p.cgX,
    cgZ: p.cgZ,
    cgShiftM: p.cgShiftM,
    pitchCgNm: p.pitchCgNm,
    momentRatio: p.pitchCgNm / (t.weightN * t.lengthM),
    alphaY: p.alphaY,
    maxDispMm: p.maxDispMm,
    maxMisesMPa: p.maxMisesMPa,
    skinMisesMPa: p.skinMisesMPa,
    minJ: p.minJ,
    minFluidJ: p.minFluidJ,
    peakCellC,
    peakSolidC,
    cellC,
    minC,
    maxC,
    meanC,
    marginC: t.battery.thermal.maxCellC - peakCellC,
    energyErrorJ,
    thermalSeconds,
    fieldSHA256: fit.target.temperature.fieldSHA256,
  }
  const record: Station = {
    lift: fit,
    heat: out.trace.map((s) => [
      s.seconds,
      s.cellC,
      s.contactC,
      s.meanC,
      s.minC,
      s.maxC,
      s.ambientC,
      s.inputW,
    ]),
  }
  return { point, record }
}

/** All fluid and displacement states restart at each incidence. The sole
 * reused value is a scalar guess, accepted only after a new converged run. */
export async function place(
  inputs: Inputs,
  signal: AbortSignal,
  progress: (p: Active) => void,
  publish: (result: Local) => void,
) {
  const { d, cfg, id, settings } = inputs
  const { source, battery, conditions, cruiseIndex } = prepare(inputs)
  progress({ phase: 'mesh', index: 0, station: cfg.front })
  const { grid, report } = await pairedGrid({ d, resolution: cfg.grid, scale: 8 }, signal)
  if (!grid.tet || !grid.stl) throw Error('Mesh')
  const mesh = await grid.tet.arrayBuffer()
  if ((await digest(mesh)) !== report.tetraSHA256) throw Error('Mesh')
  const prepared: HeatGrid = {
    mesh,
    d,
    resolution: cfg.grid,
    area: grid.area,
    stl: grid.stl,
    hash: report.tetraSHA256,
    grid: grid.hash,
  }
  const dynamicPa = pressurePa(conditions),
    weightN = gravity * d.mass
  const { mach, method, staticPa: static_pa, sideslip } = conditions
  const target = {
    id,
    design: d,
    settings,
    mesh: report,
    controls: cfg,
    flow: { mach, method, sideslip, static_pa },
    weightN,
    lengthM: grid.length,
    dynamicPa,
    areaM2: grid.area,
    targetCL: weightN / (grid.area * dynamicPa),
    battery,
    cruiseIndex,
  }
  let item: Case = {
    schema: 'aero-battery-position/1',
    key: 'local',
    scenario: 'local',
    target,
    positions: [],
    records: [],
    selected: null,
    state: 'sample',
    next: cfg.front,
  }
  let shape: Shape | undefined,
    values: Values[] = []
  const emit = () => publish({ item, shape, values })
  for (;;) {
    signal.throwIfAborted()
    const index = item.positions.length
    const [state, x] = next_trial(
      cfg.front,
      cfg.rear,
      cfg.moment_tolerance,
      cfg.stations,
      item.positions.map((p) => [p.stationPct, p.momentRatio]),
    )
    const hot = state === 'matched' && item.positions.at(-1)!.marginC < 0
    item = {
      ...item,
      state: hot ? 'temperature' : state,
      next: state === 'sample' ? x : null,
      selected: !hot && state === 'matched' ? index - 1 : null,
    }
    emit()
    if (state !== 'sample') return
    const active = { index, station: x }
    progress({ ...active, phase: 'heat', heat: 0 })
    const bc = {
      ...defaults(source),
      dt: cfg.dt,
      startup: cfg.startup,
      resolution: cfg.grid,
      contactW: cfg.contact_scale * source.s.cellUA * source.pack.cells,
      film: cfg.film,
      conductivity: cfg.conductivity,
      pair: cfg.lateral > 0,
      x,
      y: cfg.lateral,
      z: cfg.height,
      radius: cfg.radius,
    }
    const out = await heat(
      source,
      bc,
      signal,
      (value) => progress({ ...active, phase: 'heat', heat: value }),
      undefined,
      prepared,
    )
    signal.throwIfAborted()
    const last = out.trace.map((p) => p.leg).lastIndexOf(cruiseIndex)
    const f = out.frames.find((p) => p.index === last)
    if (last < 1 || !f || out.hash !== report.tetraSHA256 || out.grid !== report.gridSHA256)
      throw Error('Cruise frame')
    const frame = {
      referenceC: source.s.initialC,
      tetraSHA256: out.hash,
      seconds: out.trace[last].seconds,
      field: f.field,
    }
    const structure = mechanics({
      support: 'inertia',
      inertiaKg: d.mass,
      skinThicknessMm: cfg.skin_mm,
      payloadKg: battery.pack.kg,
      payloadLayout: bc.pair ? 'pair' : 'single',
      payloadXPct: x,
      payloadYPct: bc.y,
      payloadZPct: bc.z,
      payloadRadiusPct: bc.radius,
      steps: 2,
    })
    const setup = { structure, relaxation: 1, young: cfg.young_gpa }
    const bracket = {
      lower: cfg.lower,
      upper: cfg.upper,
      tolerancePct: cfg.lift_tolerance * 100,
      trials: cfg.trials,
    }
    const guess = item.positions.at(-1)?.angle
    const initial = guess != null && guess > cfg.lower && guess < cfg.upper ? guess : undefined
    let solid: Result | undefined, fit: Search | undefined
    await seekWeight(
      grid,
      conditions,
      setup,
      bracket,
      signal,
      (current) => {
        fit = current
        progress({ ...active, phase: 'lift', lift: fit })
      },
      (flow) => progress({ ...active, phase: 'lift', flow, lift: fit }),
      {
        initial,
        thermal: {
          frame,
          alphaMicro: cfg.alpha_micro,
          conductivity: cfg.conductivity,
          retain: (r) => {
            solid = r
          },
        },
      },
    )
    signal.throwIfAborted()
    if (!fit) throw Error('Flow')
    if (fit.state !== 'matched') {
      if (fit.state !== 'limit' && fit.state !== 'resolution' && fit.state !== 'unbracketed')
        throw Error('Flow')
      item = { ...item, state: `lift-${fit.state}`, next: null, failedStation: x, failedLift: fit }
      emit()
      return
    }
    if (!solid) throw Error('Solid')
    const data = snapshot(solid, out, battery.pack.kg)
    shape ??= data.shape
    const { point, record } = entry(out, index, x, fit, item, last)
    item = { ...item, positions: [...item.positions, point], records: [...item.records, record] }
    values = [...values, data.field]
  }
}
