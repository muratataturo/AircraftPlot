import { pack_trial } from '../../generated/engineering'
import { download, type Locale } from '../../common'
import { encode } from '../catalog'
import { compute } from '../engineering/compute'
import {
  defaults,
  heatGrid,
  run,
  type HeatGrid,
  type Source,
  type Output as Heat,
} from '../engineering/flightHeat'
import type {
  Attempt,
  Response,
  SearchRequest,
  SearchState,
} from '../engineering/thermalSearch.worker'
import { response } from '../engineering/cruiseResponse'
import { digest } from '../volume/euler'
import { task } from '../volume/task'
import type { Format } from '../rotor'
import type { Design, Draft } from '../types'
import { profile } from './solve'
import { serialize } from './files'
import type { Selection } from './data'
import type { AirRequest, AirResult, Physics, Reply } from './model'

export type Study = {
  grid: HeatGrid
  d: Design
  settings: Physics
  flow: AirResult
  digest: string
}
export type History = { trial: Attempt; source: Source; heat: Heat; frame: number; step: number }
export type SelectionResult = { state: SearchState; attempts: Attempt[]; best?: History }

export function plans(s: Study, cell: Format) {
  const cfg = profile({ design: s.d, power: s.flow.power }, cell)
  cfg.settings = { ...cfg.settings, objective: 'mass', coupling: 'off' }
  return cfg
}

export async function computeAir(
  d: Design,
  settings: Physics,
  signal: AbortSignal,
  progress: (p: number[]) => void,
): Promise<Study> {
  const grid = await heatGrid(d, 24, signal)
  signal.throwIfAborted()
  const input: AirRequest = { d, settings, mesh: grid.mesh }
  const flow = await task<AirResult>(
    signal,
    () => new Worker(new URL('./air.worker.ts', import.meta.url), { type: 'module' }),
    input,
    (raw) => {
      const data = raw as Reply
      if ('progress' in data) progress(data.progress)
      else if ('error' in data) throw Error(data.error)
      else return data.result
    },
  )
  const hash = await digest(flow.load.buffer as ArrayBuffer)
  signal.throwIfAborted()
  return { d, grid, flow, digest: hash, settings }
}

export async function choose(
  s: Study,
  cell: Format,
  signal: AbortSignal,
  report: (k: string, n: number) => void,
): Promise<SelectionResult> {
  const cfg = plans(s, cell)
  const { result, settings } = compute(s.d, cfg)
  const { battery, mission } = result
  if (mission.state !== 'ok') throw Error('mission')
  if (battery.state === 'infeasible') return { state: 'infeasible', attempts: [] }
  if (battery.state !== 'ok') throw Error('mission')
  const legs = mission.legs
  const first = { d: s.d, s: settings, pack: battery.best, legs }
  const bc = defaults(first)
  const request: SearchRequest = {
    source: first,
    grids: { [bc.resolution]: s.grid.mesh },
    samples: [[bc.resolution, bc.film, bc.dt, settings.cellUA]],
    variants: battery.candidates.map(({ series, minParallel, maxParallel }) => ({
      series,
      minParallel,
      maxParallel,
    })),
    input: bc,
    margin: 0,
    limit: 5000,
  }
  const attempts: Attempt[] = []
  report('candidate', 1)
  const state = await task<SearchState>(
    signal,
    () =>
      new Worker(new URL('../engineering/thermalSearch.worker.ts', import.meta.url), {
        type: 'module',
      }),
    request,
    (raw) => {
      const item = raw as Response
      if ('issue' in item) throw Error('heat')
      if ('trials' in item) {
        attempts.push(...item.trials)
        report('candidate', attempts.length + 1)
      }
      if ('outcome' in item) return item.outcome
    },
  )
  const trial = attempts.at(-1)
  if (state !== 'ok' || !trial) return { state, attempts }
  const pack = pack_trial(legs, settings, trial.series, trial.parallel, true)
  if (pack.state !== 'ok' || pack.cells !== trial.cells) throw Error('pack')
  const source = { ...first, pack }
  const heat = await run(
    source,
    defaults(source),
    signal,
    (n) => report('temperature', n),
    undefined,
    s.grid,
  )
  const frame = heat.frames.findIndex(
    ({ index }) => heat.trace[index].leg === 1 && heat.trace[index + 1]?.leg !== 1,
  )
  if (
    frame < 0 ||
    heat.hash !== s.grid.hash ||
    Math.abs(Math.max(...heat.trace.map((v) => v.cellC)) - trial.peakCellC) > 1e-6
  )
    throw Error('heat')
  return { state, attempts, best: { trial, source, heat, frame, step: heat.frames[frame].index } }
}

export async function deform(s: Study, best: History, c: Selection, signal: AbortSignal) {
  const model = {
    law: c.plastic ? ('finiteJ2' as const) : ('neo' as const),
    yieldMpa: c.yieldMpa,
    hardeningGpa: 1,
  }
  const forces =
    c.load === 'thermal'
      ? undefined
      : {
          nodal: { tetraSHA256: s.grid.hash, field: s.flow.load },
          digest: s.digest,
          cold: c.load === 'mechanical',
        }
  const r = await response(
    best.source,
    best.heat,
    defaults(best.source),
    1,
    null,
    signal,
    c.young,
    c.alpha,
    best.frame,
    forces,
    model,
  )
  return {
    result: r.result,
    info: {
      ...r.info,
      peakCellC: best.trial.peakCellC,
      load: c.load,
      cell: c.cell,
      trial: best.trial,
      design: s.d,
      balance: s.flow.balance,
      power: s.flow.power,
      cfdSettings: s.settings,
    },
  }
}

export function passToEditor(
  draft: Draft,
  s: Study | undefined,
  best: History | undefined,
  cell: Format,
  lang: Locale,
) {
  const q = new URLSearchParams({
    creative: draft.id,
    lang,
    show: s ? 'engineering' : 'performance',
    draft: encode({ ...draft, engineering: s ? plans(s, cell) : undefined, volume: undefined }),
  })
  if (s) q.set('module', 'battery')
  if (best) {
    q.set('stack', best.trial.series + 'x' + best.trial.parallel)
    q.set('sample', '0')
    q.set('flightheat', '1')
    q.set('femAt', String(best.step))
  }
  return '../?' + q
}

export function saveSummary(draft: Draft, s: Study, c: Selection, choice?: SelectionResult) {
  const input = serialize(draft, c)
  const { power, balance, history, shape, origin, h, g, summary: r, time, mean } = s.flow
  const record = {
    ...input,
    engineering: plans(s, c.cell),
    wake: {
      ...input.wake,
      method: 'MAC · four disks + diffuse airframe',
      settings: s.settings,
      time,
      mean,
      shape,
      origin,
      h,
      geometry: g,
      steps: r[1],
      divergence: r[5],
      meanDivergence: r[21],
      netFlux: r[6],
      impulseError: r[7],
      appliedImpulse: r[8],
      bodyImpulse: r[9],
      outgoingImpulse: r[10],
      endMomentum: r[11],
      diskSpeed: r[15],
      power,
      balance,
      tetraSHA256: s.grid.hash,
      nodalLoadSHA256: s.digest,
      columns: [
        't',
        'steps',
        'dt',
        'diskSpeed',
        'dragFraction',
        'outletFraction',
        'maxDivergence',
        'maxImpulseError',
      ],
      history,
      selection: choice?.state,
      attempts: choice?.attempts,
      selected: choice?.best?.trial,
      temperatures: choice?.best?.heat.trace,
    },
  }
  download(
    new Blob([JSON.stringify(record, null, 2) + '\n'], { type: 'application/json' }),
    draft.id + '-wake.json',
  )
}

// The legacy VTK format uses x-fastest ordering with big-endian floats.
// Samples are cell centered. Rotor z is positive up in the structural model.
export function saveFlow(name: string, f: AirResult) {
  const [nx, ny, nz] = f.shape
  const h = f.h * f.g.length,
    speed = f.balance.speedMS
  const origin = [
    f.g.origin[0] + (f.origin[0] + f.h / 2) * f.g.length,
    f.g.origin[1] + (f.origin[1] + f.h / 2) * f.g.length,
    f.g.origin[2] - (f.origin[2] + (nz - 0.5) * f.h) * f.g.length,
  ]
  const n = nx * ny * nz
  const xyz = new DataView(new ArrayBuffer(n * 3 * 4)),
    p = new DataView(new ArrayBuffer(n * 4))
  const a = f.volume,
    baseV = (nx + 1) * ny * nz,
    baseW = baseV + nx * (ny + 1) * nz,
    baseP = baseW + nx * ny * (nz + 1)
  let ix = 0
  for (let k = nz - 1; k >= 0; k--)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const u = (i * ny + j) * nz + k,
          v = baseV + (i * (ny + 1) + j) * nz + k,
          w = baseW + (i * ny + j) * (nz + 1) + k
        xyz.setFloat32(ix * 12, 0.5 * (a[u] + a[u + ny * nz]) * speed)
        xyz.setFloat32(ix * 12 + 4, 0.5 * (a[v] + a[v + nz]) * speed)
        xyz.setFloat32(ix * 12 + 8, -0.5 * (a[w] + a[w + 1]) * speed)
        p.setFloat32(ix * 4, a[baseP + u] * f.g.density * speed ** 2)
        ix++
      }
  download(
    new Blob(
      [
        '# vtk DataFile Version 3.0\nHover mean, SI\nBINARY\nDATASET STRUCTURED_POINTS\n',
        'DIMENSIONS ' +
          f.shape.join(' ') +
          '\nORIGIN ' +
          origin.join(' ') +
          '\nSPACING ' +
          [h, h, h].join(' ') +
          '\n',
        'POINT_DATA ' + n + '\nVECTORS velocity_m_s float\n',
        xyz.buffer,
        '\nSCALARS gauge_Pa float 1\nLOOKUP_TABLE default\n',
        p.buffer,
        '\n',
      ],
      { type: 'application/octet-stream' },
    ),
    name + '-hover.vtk',
  )
}
