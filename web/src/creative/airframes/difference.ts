import type { Surface } from './lab'

// Preview connectivity is four child triangles per quadratic face, with
// vertices [A,B,C,AB,BC,CA]. Every triangle in the first preview is one
// face in the second. Evaluate the parent P2 polynomial at quarter points
// and interior midpoints, without fitting a field to screen coordinates.
const order = [0, 4, 8, 1, 5, 2]
const split = [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5]
const corner = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.5, 0.5, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5],
]
const maps = Array.from({ length: 24 }, (_, i) => {
  const a = 3 * Math.floor(i / 6),
    r = i % 6
  const [x, y, z] = [0, 1, 2].map((k) =>
    corner[r].reduce((sum, v, j) => sum + v * corner[split[a + j]][k], 0),
  )
  return {
    linear: [x, y, z],
    quadratic: [x * (2 * x - 1), y * (2 * y - 1), z * (2 * z - 1), 4 * x * y, 4 * y * z, 4 * z * x],
  }
})

export function differences(base: Surface, fine: Surface) {
  const n = fine.xyz.length / 3
  if (base.panels.length * 4 !== fine.panels.length || base.panels.length % 12)
    throw Error('nesting')
  const seen = new Uint8Array(n)
  const u4 = new Float32Array(3 * n),
    u10 = new Float32Array(3 * n)
  const ids = new Uint32Array(6)
  for (let i = 0; i < base.panels.length; i += 12) {
    for (let k = 0; k < 6; k++) ids[k] = base.panels[i + order[k]]
    for (let k = 0; k < 24; k++) {
      const a = fine.panels[4 * i + 12 * Math.floor(k / 6) + order[k % 6]]
      if (seen[a]) continue
      seen[a] = 1
      const { linear, quadratic } = maps[k]
      for (let j = 0; j < 3; j++) {
        let expected = 0,
          before4 = 0,
          before10 = 0
        for (let z = 0; z < 6; z++) {
          const p = 3 * ids[z] + j
          if (z < 3) {
            expected += linear[z] * base.xyz[p]
            before4 += linear[z] * base.u4[p]
          }
          before10 += quadratic[z] * base.u10[p]
        }
        const v = 3 * a + j
        if (!(Math.abs(fine.xyz[v] - expected) < 1e-5)) throw Error('coordinate')
        u4[v] = fine.u4[v] - before4
        u10[v] = fine.u10[v] - before10
      }
    }
  }
  if (seen.includes(0) || !u4.every(Number.isFinite) || !u10.every(Number.isFinite))
    throw Error('comparison')
  return { u4, u10 }
}
