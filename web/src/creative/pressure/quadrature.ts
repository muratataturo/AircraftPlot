import type { Database, Paired, Sample, Settings, Side } from './model'

type Curve = [number, number][]
const sides: Side[] = ['upper', 'lower']
// Insert the two window boundaries, interpolating only within each branch.
// Python integrates the clipped original segments independently.
function integrate(trace: Curve, a: number, b: number) {
  const boundary = (x: number): [number, number] => {
    const j = trace.findIndex(([u]) => u >= x)
    if (j < 0 || (j === 0 && trace[j][0] !== x)) throw Error('Outside common taps')
    const [v, q] = trace[j]
    if (v === x) return [x, q]
    const [u, p] = trace[j - 1]
    return [x, p + ((x - u) / (v - u)) * (q - p)]
  }
  const points = [boundary(a), ...trace.filter(([x]) => x > a && x < b), boundary(b)]
  let sum = 0,
    gap = 0
  for (let j = 1; j < points.length; j++) {
    const [x, y] = points[j - 1],
      [u, v] = points[j]
    sum += (u - x) * (v + y) * 0.5
  }
  for (let j = 1; j < trace.length; j++) {
    const lo = trace[j - 1][0],
      hi = trace[j][0]
    if (hi > a && lo < b) gap = Math.max(gap, hi - lo)
  }
  return { sum, gap }
}

export function strips(db: Database, state: Settings, c: Sample, pair: Paired) {
  return db.layout.map(({ eta }, i) => {
    const values = pair.paired.filter((p) => p.ntf.index === i)
    const start = state.start / 100,
      end = state.end / 100
    const slices = sides.map((side) => {
      const taps = values.filter((p) => p.ntf.side === side).sort((a, b) => a.ntf.x - b.ntf.x)
      const integrateSide = (fn: (t: (typeof taps)[number]) => number) =>
        integrate(
          taps.map((p) => [p.ntf.x, fn(p)]),
          start,
          end,
        )
      return {
        cut: integrate(
          c.profiles[i][side].map(([x, , cp]) => [x, cp]),
          start,
          end,
        ),
        tapped: integrateSide((p) => p.ntf.cp!),
        ntf: integrateSide((p) => p.ntf.mean!),
        ames: integrateSide((p) => p.ames.mean!),
        count: taps.length,
        taps: taps.map((p) => p.ntf.x),
      }
    })
    const [u, l] = slices
    const difference = (key: 'cut' | 'tapped' | 'ntf' | 'ames') => l[key].sum - u[key].sum
    const cut = difference('cut'),
      tapped = difference('tapped'),
      ntf = difference('ntf'),
      ames = difference('ames')
    const row = {
      level: c.level,
      index: c.point.index,
      matched: state.match,
      eta,
      xStart: start,
      xEnd: end,
      upperCount: u.count,
      lowerCount: l.count,
      largestTapGap: Math.max(u.tapped.gap, l.tapped.gap),
      largestCutGap: Math.max(u.cut.gap, l.cut.gap),
      cutCFD: cut,
      tapCFD: tapped,
      NTF: ntf,
      Ames: ames,
      tapMinusCut: tapped - cut,
      tapMinusNTF: tapped - ntf,
      tapMinusAmes: tapped - ames,
    }
    return { row, upper: u.taps, lower: l.taps, index: i }
  })
}
