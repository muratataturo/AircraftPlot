import type { Sample, Simulation, Pole } from './motionData'

export type Criterion = 'roots' | 'damped'
export type Search = Pick<
  Simulation,
  'status' | 'loPa' | 'hiPa' | 'modeLo' | 'modeHi' | 'tolerancePa' | 'agreement'
> & {
  damping: number
  pressures: number[]
}
export type Scan = {
  sparMm: number
  samples: (Sample & { damped: Pole[] })[]
  search: Record<Criterion, Search>
}
export type Pressure = {
  angle: number
  density: number
  configuration: 'TE'
  gauges: Scan[]
  tableSHA256: string
}

// Use the lower endpoint, with no interpolation across a sign change.
// Also reject unresolved or growing roots at any intervening station,
// including those added for the other damping ratio.
export function threshold(scan: Scan, key: Criterion) {
  const s = scan.search[key]
  const limit =
    s.status === 'bracketed' ? s.loPa : s.status === 'no_crossing' ? s.pressures.at(-1) : null
  if (limit == null || !scan.samples.some((r) => r.qPa === limit)) return null
  for (const row of scan.samples) {
    if (row.qPa <= limit && (row[key].length !== 3 || !row[key].every((p) => p && p.growth < 0)))
      return null
  }
  return limit
}
