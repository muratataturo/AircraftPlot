import { bounds, cell, norm, type Scene, type Point } from './surface'

/** Frozen velocity field at the last step, in lattice coordinates.
 * These are spatial streamlines, not time histories of fluid particles. */
export function streamlines(s: Scene) {
  const a = s.stats,
    f = s.fields.Flow!,
    mask = s.fields.Mask,
    { low, high, mid } = bounds(s)
  const shape = [a.nx, a.ny, a.nz]
  const ixy = a.nx * a.ny
  function velocity(p: Point): Point | undefined {
    if (p.some((x, i) => x < 0.5 || x >= shape[i] - 0.5)) return
    if (mask[cell([Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])], a)]) return
    const [x, y, z] = p
    const i = Math.floor(x - 0.5),
      j = Math.floor(y - 0.5),
      k = Math.floor(z - 0.5)
    const X = x - i - 0.5,
      Y = y - j - 0.5,
      Z = z - k - 0.5
    const v: Point = [0, 0, 0]
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const w = (dx ? X : 1 - X) * (dy ? Y : 1 - Y) * (dz ? Z : 1 - Z)
          const q = 4 * (i + dx + a.nx * (j + dy) + ixy * (k + dz))
          v[0] += w * f[q]
          v[1] += w * f[q + 1]
          v[2] += w * f[q + 2]
        }
    const length = norm(v)
    if (length < 0.012) return
    return [v[0] / length, v[1] / length, v[2] / length]
  }
  const advance = (p: Point, v: Point, dt: number): Point => [
    p[0] + v[0] * dt,
    p[1] + v[1] * dt,
    p[2] + v[2] * dt,
  ]
  const lines: Point[][] = []
  const count = 13
  const rowWidth = Math.max(4, high[2] - low[2])
  // Account for freestream pitch and yaw during the approach.
  const first = Math.max(0.65, low[0] - (0.24 * a.extent) / a.h)
  const offset = (mid[0] - first) / Math.max(0.5, f[0])
  for (let iy = 0; iy < count; iy++)
    for (const z of [-0.54, 0, 0.54]) {
      const y = mid[1] + (iy / (count - 1) - 0.5) * (high[1] - low[1]) * 1.08
      let p: Point = [first, y - offset * f[1], mid[2] + rowWidth * z - offset * f[2]]
      const line: Point[] = [p]
      // Normalized midpoint rule with a maximum step of 0.4 cell.
      for (let n = 0; n < 5 * shape[0] && p[0] < high[0] + (0.38 * a.extent) / a.h; n++) {
        const v = velocity(p)
        if (!v) break
        const next = velocity(advance(p, v, 0.2))
        if (!next) break
        const q = advance(p, next, 0.4)
        if (!velocity(q)) break
        line.push(q)
        p = q
      }
      if (line.length > 3) lines.push(line)
    }
  return lines
}
