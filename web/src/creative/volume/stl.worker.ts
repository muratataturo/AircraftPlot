import { readSurface, type Request } from './stl'

const numberPattern = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]+)?$/
function* facets(bytes: ArrayBuffer): Generator<number[]> {
  const v = new DataView(bytes)
  if (bytes.byteLength >= 84 && 84 + v.getUint32(80, true) * 50 === bytes.byteLength) {
    for (let i = 84; i < bytes.byteLength; i += 50)
      yield Array.from({ length: 9 }, (_, k) => v.getFloat32(i + 12 + 4 * k, true))
    return
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  // Consume lines lazily so an unusually large file never creates many
  // thousands of token arrays simultaneously.
  const lines = text.matchAll(/[^\r\n]+/g)
  function next(): string[] {
    for (const [line] of lines) {
      if (line.trim()) return line.trim().toLowerCase().split(/\s+/)
    }
    return []
  }
  if (next()[0] !== 'solid') throw 18
  for (;;) {
    const tag = next()
    if (tag[0] === 'endsolid') {
      if (next().length) throw 18
      return
    }
    if (
      tag[0] !== 'facet' ||
      tag[1] !== 'normal' ||
      tag.length !== 5 ||
      next().join(' ') !== 'outer loop'
    )
      throw 18
    const xyz: number[] = []
    for (let i = 0; i < 3; i++) {
      const parts = next()
      if (
        parts[0] !== 'vertex' ||
        parts.length !== 4 ||
        !parts.slice(1).every((v) => numberPattern.test(v))
      )
        throw 18
      xyz.push(...parts.slice(1).map((v) => Math.fround(Number(v))))
    }
    if (next().join(' ') !== 'endloop' || next().join(' ') !== 'endfacet') throw 18
    yield xyz
  }
}

function parse(bytes: ArrayBuffer, unit: number) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  const nodes = new Map<string, number>(),
    edges = new Map<number, number>()
  const triangles = new Float64Array(Math.min(150000, Math.ceil(bytes.byteLength / 50)) * 10)
  let offset = 0
  for (const row of facets(bytes)) {
    if (offset + 10 > triangles.length) throw 17
    const ids: number[] = []
    for (let j = 0; j < 9; j += 3) {
      const p = row.slice(j, j + 3).map((x) => x * unit)
      if (p.some((x) => !(Math.abs(x) < 100000))) throw 18
      const id = p.join(',')
      if (!nodes.has(id)) nodes.set(id, nodes.size)
      ids.push(nodes.get(id)!)
      for (let k = 0; k < 3; k++) {
        triangles[offset++] = p[k]
        low[k] = Math.min(low[k], p[k])
        high[k] = Math.max(high[k], p[k])
      }
    }
    triangles[offset++] = 1
    const u = row.slice(0, 3).map((x, i) => row[i + 3] - x),
      v = row.slice(0, 3).map((x, i) => row[i + 6] - x)
    if (!u.some((x, i) => x * v[(i + 1) % 3] !== u[(i + 1) % 3] * v[i])) throw 18
    for (let i = 0; i < 3; i++) {
      const a = ids[i],
        b = ids[(i + 1) % 3]
      const key = Math.min(a, b) * 500000 + Math.max(a, b)
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  if (offset < 40 || low.some((x, i) => high[i] - x <= 1e-8)) throw 18
  for (const n of edges.values()) if (n !== 2) throw 19
  return triangles.slice(0, offset)
}
const scope = self as unknown as {
  onmessage: (event: MessageEvent<Request>) => void
  postMessage: (data: unknown, transfer?: Transferable[]) => void
}
scope.onmessage = async ({ data }) => {
  try {
    const study = await readSurface(data, parse)
    const buffers: Transferable[] = [study.triangles.buffer, ...(study.tetra ? [study.tetra] : [])]
    let flow
    if (data.fieldIndex || data.field) {
      if (!data.fieldIndex || !data.field || !data.recipe) throw 28
      try {
        const { importField } = await import('./fieldImport')
        flow = await importField(data.fieldIndex, data.field, data.recipe, study)
        buffers.push(
          flow.vtk,
          flow.points.buffer,
          flow.cells.buffer,
          flow.cp.buffer,
          flow.velocity.buffer,
          flow.mach.buffer,
        )
      } catch {
        throw 28
      }
    }
    scope.postMessage({ study: { ...study, flow } }, buffers)
  } catch (e) {
    scope.postMessage({ code: typeof e === 'number' ? e : e instanceof TypeError ? 18 : 20 })
  }
}
