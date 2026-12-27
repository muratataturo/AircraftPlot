import cellOptions from '../../generated/rotor-settings.json'
import { pack_trial } from '../../generated/engineering'
import { type Locale } from '../../common'
import { encode } from '../catalog'
import { draft, reference, type Format } from '../rotor'
import { compute } from '../engineering/compute'
import { defaults, run } from '../engineering/flightHeat'
import { response } from '../engineering/cruiseResponse'
import type { Study } from '../engineering/types'
import { download, type Body, type Selection } from './data'

export const profile = (
  body: Pick<Body, 'design'> & { power: Pick<Body['power'], 'adjustedW'> },
  cell: Format,
): Study => ({
  schema: 'aero-study/1',
  settings: { ...cellOptions[cell], profile: 'manual', cooldownMin: 10 },
  segments: Array.from({ length: 2 }, () => ({
    minutes: body.design.minutes / 2,
    powerKw: body.power.adjustedW / 1000,
    ambientC:
      15 - 0.0065 * Math.min(11000, (6356766 * body.design.alt) / (6356766 + body.design.alt)),
  })),
})

export function editor(body: Body, c: Selection, lang: Locale) {
  const a = reference.references.find((x) => x.id === body.id)!
  const cfg = profile(body, c.cell)
  const source = { ...draft(a, c.cell), engineering: cfg }
  const q = new URLSearchParams({
    creative: a.id,
    lang,
    show: 'engineering',
    module: 'battery',
    draft: encode(source),
  })
  const best = body.packs[c.cell].selected
  if (best) {
    q.set('stack', best.series + 'x' + best.parallel)
    q.set('sample', '0')
    q.set('flightheat', '1')
    q.set('femAt', '60')
  }
  return '../?' + q
}

type Stage = (stage: 'heat' | 'load' | 'solve', fraction?: number) => void

export async function simulate(body: Body, c: Selection, signal: AbortSignal, notify: Stage) {
  const d = body.design
  const study = profile(body, c.cell)
  const { settings: s, result } = compute(d, study)
  const best = body.packs[c.cell].selected
  if (!best || result.mission.state !== 'ok') throw Error('pack')
  const legs = result.mission.legs
  const pack = pack_trial(legs, s, best.series, best.parallel, true)
  if (pack.state !== 'ok' || Math.abs(pack.kg - best.kg) > 1e-8) throw Error('pack')
  const source = { d, s, pack, legs }
  const bc = defaults(source)
  notify('heat', 0)
  const heat = await run(source, bc, signal, (p) => notify('heat', p), 60)
  const frame = heat.frames.findIndex((f) => f.index === 60)
  const peak = Math.max(...heat.trace.map((p) => p.cellC))
  if (
    heat.hash !== body.tetraSHA256 ||
    frame < 0 ||
    heat.trace[60].seconds !== 300 ||
    !Number.isFinite(peak) ||
    Math.abs(peak - best.peakCellC) > 1e-5
  )
    throw Error('geometry')
  signal.throwIfAborted()
  let mounted
  if (c.load !== 'thermal') {
    notify('load')
    const spec = body.display.forces!
    const raw = await download(spec, signal)
    const field = new Float64Array(raw)
    if (field.length !== 3 * body.nodes) throw Error('length')
    mounted = {
      nodal: { tetraSHA256: body.tetraSHA256, field },
      digest: spec.sha256,
      cold: c.load === 'mechanical',
    }
  }
  signal.throwIfAborted()
  notify('solve')
  const material = {
    law: c.plastic ? ('finiteJ2' as const) : ('neo' as const),
    yieldMpa: c.yieldMpa,
    hardeningGpa: 1,
  }
  const out = await response(
    source,
    heat,
    bc,
    1,
    null,
    signal,
    c.young,
    c.alpha,
    frame,
    mounted,
    material,
  )
  const info = {
    ...out.info,
    design: body.id,
    cell: c.cell,
    load: c.load,
    pack: { series: pack.series, parallel: pack.parallel, kg: pack.kg },
    peakCellC: peak,
    study,
    heatSettings: bc,
    flow: body.mesh,
    balance: body.balance,
    power: body.power,
  }
  return { result: out.result, info }
}

export type Output = Pick<Awaited<ReturnType<typeof simulate>>, 'result'> & {
  info: { peakCellC: number }
}
