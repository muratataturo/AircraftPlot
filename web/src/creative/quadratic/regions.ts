// Connected patches in a 2D preview. Coordinates are the same rounded
// material edge intersections on either side of an element boundary.
// This groups display triangles only and never changes an integral.
export function regions(x: Float32Array, count: number) {
  const parent = Int32Array.from({ length: count }, (_, i) => i)
  const seen = new Map<string, number>()
  function root(i: number) {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 6; k += 2) {
      const key = x[6 * i + k] + ',' + x[6 * i + k + 1]
      const linked = seen.get(key)
      if (linked === undefined) seen.set(key, i)
      else parent[root(i)] = root(linked)
    }
  const items = new Map<number, number[]>()
  for (let i = 0; i < count; i++) {
    const id = root(i)
    if (!items.has(id)) items.set(id, [])
    items.get(id)!.push(i)
  }
  const groups = [...items.values()].map((ids) => {
    let low = Infinity,
      area = 0
    for (const i of ids) {
      const k = 6 * i
      low = Math.min(low, x[k], x[k + 2], x[k + 4])
      area +=
        0.5 *
        Math.abs(
          (x[k + 2] - x[k]) * (x[k + 5] - x[k + 1]) - (x[k + 4] - x[k]) * (x[k + 3] - x[k + 1]),
        )
    }
    return { low, ids, area }
  })
  return groups.filter((g) => g.area > 0).sort((a, b) => a.low - b.low)
}
