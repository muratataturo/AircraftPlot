import type { Quantity, Vec } from './data'
import { low, high, range, type Sampler } from './probe'

export type Vertex = { pos: Vec } & Pick<ReturnType<Sampler>, Quantity>
export type Line = Vertex[]
type Vector = (p: Vec) => Vec | undefined

const inside = ([x, y, s]: Vec) =>
  Math.abs(x) <= range && Math.abs(y) <= range && s >= low && s <= high
const move = (p: Vec, v: Vec, ds: number): Vec => [
  p[0] + ds * v[0],
  p[1] + ds * v[1],
  p[2] + ds * v[2],
]

// Arc length in motor diagonals. Speed affects the tangent only through direction.
// Terminate at the display window or a stagnation point, never extrapolate.
function integrate(start: Vec, tangent: Vector, ds: number, maxDistance: number) {
  const out: Vec[] = []
  const limit = Math.ceil(maxDistance / Math.abs(ds))
  let p = start
  for (let i = 0; i < limit; i++) {
    const k1 = tangent(p)
    if (!k1) break
    const k2 = tangent(move(p, k1, ds / 2))
    if (!k2) break
    const k3 = tangent(move(p, k2, ds / 2))
    if (!k3) break
    const k4 = tangent(move(p, k3, ds))
    if (!k4) break
    const v = (j: number) => (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]) / 6
    const next = move(p, [v(0), v(1), v(2)], ds)
    if (!inside(next)) break
    out.push(next)
    p = next
  }
  return out
}

export function trace(sample: Sampler, seed: Vec, scale: number, step = 0.025) {
  if (!inside(seed) || !(scale > 0) || !(step > 0)) return []
  const tangent = (p: Vec): Vec | undefined => {
    if (!inside(p)) return
    const { u, v, down, speed } = sample(...p)
    if (speed < 0.003 * scale || !Number.isFinite(speed)) return
    return [u / speed, v / speed, down / speed]
  }
  const up = integrate(seed, tangent, -step, 6)
  const down = integrate(seed, tangent, step, 6)
  return [...up.reverse(), seed, ...down].map((pos) => ({ pos, ...sample(...pos) }))
}

export const hubs: Vec[] = [-1, 1].flatMap((x) =>
  [-1, 1].map((y): Vec => [x / Math.sqrt(8), y / Math.sqrt(8), 0]),
)

export function fromDisks(sample: Sampler, radius: number, scale: number): Line[] {
  return hubs.flatMap(([x, y]) => {
    const lines = [trace(sample, [x, y, 0], scale)]
    for (const [n, r] of [
      [4, 0.41],
      [8, 0.79],
    ]) {
      for (let j = 0; j < n; j++) {
        const a = (Math.PI * 2 * (j + 0.5)) / n
        lines.push(
          trace(sample, [x + radius * r * Math.cos(a), y + radius * r * Math.sin(a), 0], scale),
        )
      }
    }
    return lines
  })
}
