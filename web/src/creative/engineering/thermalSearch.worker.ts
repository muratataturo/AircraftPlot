import { pack_trial } from '../../generated/engineering'
import type { Candidate } from './types'
import { cycleInput, splits } from './cycleInput'
import { openKernel } from './cycleKernel'
import { columns } from './flightFields'
import type { Options, Source } from './flightHeat'

export type SearchRequest = {
  source: Source
  grids: Record<number, ArrayBuffer>
  samples: number[][]
  variants: Pick<Candidate, 'series' | 'minParallel' | 'maxParallel'>[]
  input: Options
  limit: number
  margin: number
}
export type Attempt = {
  resolution: number
  film: number
  maxStepS: number
  startupSubsteps?: number
  series: number
  parallel: number
  cells: number
  kg: number
  liters: number
  lossKwh: number
  endSoc: number
  contactW: number
  sizingPeakC: number
  peakCellC: number
  peakTimeS: number
  endCellC: number
  imbalanceJ: number
  targetC: number
}
export type SearchState = 'incomplete' | 'ok' | 'infeasible'
export type Response =
  | { trials: Attempt[] }
  | { outcome: SearchState }
  | { issue: number }
  | { active: number; sample: number }
const worker = self as unknown as {
  onmessage: (e: MessageEvent<SearchRequest>) => void
  postMessage: (v: Response) => void
}

// Merge the ordered feasible ranges without storing all possible counts.
// Once electrical constraints are checked, equal counts have identical losses
// and thermal parameters here. Use the lower series count to break a tie.
function* combinations(options: SearchRequest['variants']) {
  const rows = options
    .map((r) => ({ s: r.series, p: r.minParallel, last: r.maxParallel }))
    .sort((a, b) => a.s - b.s)
  while (true) {
    let n = Infinity
    for (const r of rows) if (r.p <= r.last) n = Math.min(n, r.s * r.p)
    if (!Number.isFinite(n)) return
    let yielded = false
    for (const r of rows) {
      if (r.p > r.last || r.s * r.p !== n) continue
      if (!yielded) yield [r.s, r.p, n]
      yielded = true
      ++r.p
    }
  }
}

async function search({
  source,
  grids,
  samples,
  variants,
  input,
  limit,
  margin,
}: SearchRequest): Promise<SearchState> {
  const kernels: Record<number, Awaited<ReturnType<typeof openKernel>>> = {}
  if (samples.length !== 1 && samples.length !== 12) throw -1
  for (const [n] of samples) if (!kernels[n]) kernels[n] = await openKernel(grids[n])
  const { s, d, legs } = source
  const cell = columns.indexOf('cellC'),
    time = columns.indexOf('seconds'),
    imbalance = columns.indexOf('imbalanceJ')
  const targetC = s.maxCellC - margin
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 5000 ||
    !Number.isFinite(targetC) ||
    margin < 0
  )
    throw -1
  let tried = 0
  for (const [series, parallel, cells] of combinations(variants)) {
    if (tried === limit) return 'incomplete'
    const pack = pack_trial(legs, s, series, parallel, true)
    if (
      pack.state !== 'ok' ||
      pack.cells !== cells ||
      pack.kg > s.budgetKg + 1e-9 ||
      pack.liters > s.budgetL + 1e-9
    )
      throw -1
    if (pack.kg >= d.mass) break
    const trials: Attempt[] = []
    for (const [resolution, film, dt, perCell] of samples) {
      if (samples.length > 1) worker.postMessage({ active: tried + 1, sample: trials.length + 1 })
      const contactW = perCell * cells
      const { plan, parameters, startup } = cycleInput(
        { ...source, pack },
        { ...input, resolution, film, dt, contactW },
      )
      const { call, state } = kernels[resolution](parameters)
      let peakCellC = state[cell],
        peakTimeS = state[time],
        imbalanceJ = 0
      for (const [n, dt, heat, ambient] of plan) {
        const early = splits(n, startup)
        for (let j = 0; j < n; ++j) {
          const parts = early[j] ?? 1
          for (let sub = 0; sub < parts; sub++) {
            call('cycle_step', dt / parts, heat, ambient)
            if (state[cell] > peakCellC) {
              peakCellC = state[cell]
              peakTimeS = state[time]
            }
            imbalanceJ = Math.max(imbalanceJ, Math.abs(state[imbalance]))
          }
        }
      }
      if (!Number.isFinite(peakCellC) || !(imbalanceJ <= 0.001 + 1e-7 * pack.lossKwh * 3.6e6))
        throw -16
      const row = {
        resolution,
        film,
        maxStepS: dt,
        ...(startup > 1 ? { startupSubsteps: startup } : {}),
        series,
        parallel,
        cells,
        kg: pack.kg,
        liters: pack.liters,
        lossKwh: pack.lossKwh,
        endSoc: pack.endSoc,
        contactW,
        sizingPeakC: pack.peakC,
        peakCellC,
        peakTimeS,
        endCellC: state[cell],
        imbalanceJ,
        targetC,
      }
      trials.push(row)
      // Reject as soon as one scenario fails. Only a complete set can pass.
      if (peakCellC > targetC) break
    }
    worker.postMessage({ trials })
    ++tried
    if (trials.length === samples.length && trials.every((v) => v.peakCellC <= targetC)) return 'ok'
  }
  return 'infeasible'
}

worker.onmessage = async ({ data }) => {
  try {
    const outcome = await search(data)
    worker.postMessage({ outcome })
  } catch (e) {
    worker.postMessage({ issue: typeof e === 'number' ? e : -1 })
  }
}
