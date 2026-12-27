export type FlowReference = {
  cellType?: string
  tetrahedra?: number
  prisms?: number
  pointType?: string
  halfDomain?: boolean
  meshUrl?: string
  meshBytes?: number
  compressed?: boolean
  velocityMS?: number
  recipeSHA256: string
  sha256: string
  surface: string
  url: string
  bytes: number
  nodes: number
  cells: number
  mach: number
  maxMach: number
  cpMin: number
  cpMax: number
  lower: number[]
  upper: number[]
  offsets: Record<string, number>
}
export type SliceSpec = Pick<
  FlowReference,
  | 'cpMin'
  | 'cpMax'
  | 'mach'
  | 'maxMach'
  | 'lower'
  | 'upper'
  | 'cellType'
  | 'halfDomain'
  | 'tetrahedra'
  | 'prisms'
  | 'velocityMS'
>
export type Flow = {
  spec: SliceSpec
  points: Float32Array | Float64Array
  cells: Uint32Array
  cp: Float32Array
  mach: Float32Array
  velocity: Float32Array
  vtk?: ArrayBuffer
}

/** Crossflow cases share a lossless VTK mesh. Stage the two streams directly
 * into their final offsets and verify the reassembled VTK before decoding.
 * Some hosts set Content-Encoding: gzip on .gz files and some do not. */
export async function expand(blob: Blob, size: number) {
  if (!Number.isInteger(size) || size < 64 || size > 192 * 1024 ** 2 || blob.size > 192 * 1024 ** 2)
    throw Error('VTK size')
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  if (magic[0] !== 31 || magic[1] !== 139) {
    if (blob.size !== size) throw Error('VTK size')
    return blob.arrayBuffer()
  }
  const reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const bytes = new Uint8Array(size)
  let cursor = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (cursor + value.length > size) throw Error('VTK size')
      bytes.set(value, cursor)
      cursor += value.length
    }
    if (cursor !== size) throw Error('VTK size')
    return bytes.buffer
  } finally {
    await reader.cancel().catch(() => {})
  }
}
export async function fetchFlow(spec: FlowReference, signal: AbortSignal) {
  const get = async (url: string) => {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('VTK')
    return response
  }
  if (spec.compressed) {
    const raw = await expand(await (await get(spec.url)).blob(), spec.bytes)
    signal.throwIfAborted()
    return readFlow(spec, raw)
  }
  if (!spec.meshUrl) return readFlow(spec, await (await get(spec.url)).arrayBuffer())
  const prefix = spec.meshBytes!
  if (!(prefix > 0 && prefix < spec.bytes)) throw new Error('VTK split')
  const bytes = new Uint8Array(spec.bytes)
  const fill = async (url: string, start: number, end: number) => {
    const part = new Uint8Array(await (await get(url)).arrayBuffer())
    if (part[0] === 31 && part[1] === 139) {
      const reader = new Blob([part])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'))
        .getReader()
      let cursor = start
      try {
        for (;;) {
          signal.throwIfAborted()
          const { done, value } = await reader.read()
          if (done) break
          if (cursor + value.length > end) throw new Error('VTK length')
          bytes.set(value, cursor)
          cursor += value.length
        }
        if (cursor !== end) throw new Error('Incomplete VTK')
      } finally {
        await reader.cancel().catch(() => {})
      }
    } else {
      if (part.length !== end - start) throw new Error('VTK part')
      bytes.set(part, start)
    }
  }
  await Promise.all([fill(spec.meshUrl, 0, prefix), fill(spec.url, prefix, spec.bytes)])
  signal.throwIfAborted()
  return readFlow(spec, bytes.buffer)
}

/** Read just the arrays in the published big-endian legacy VTK. Byte offsets
 * belong to this exact file, so check the full digest before using them. */
export async function readFlow(spec: FlowReference, data: ArrayBuffer): Promise<Flow> {
  if (data.byteLength !== spec.bytes) throw new Error('VTK size')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (spec.sha256 !== Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join(''))
    throw new Error('VTK SHA-256')
  const view = new DataView(data)
  const floats = (offset: number, width = 1) => {
    const array = new Float32Array(spec.nodes * width)
    for (let i = 0; i < array.length; i++) array[i] = view.getFloat32(offset + i * 4)
    return array
  }
  const { offsets } = spec
  const mixed = spec.cellType === 'TET4+PRISM6'
  const hex = spec.cellType === 'HEX8'
  const count = mixed ? spec.tetrahedra! : spec.cells
  if (
    mixed &&
    !(
      Number.isInteger(count) &&
      count > 0 &&
      spec.prisms! > 0 &&
      count + spec.prisms! === spec.cells &&
      spec.pointType === 'double'
    )
  )
    throw Error('Mixed volume count')
  const cells = new Uint32Array(hex ? 8 * count : 4 * count + 6 * (spec.cells - count))
  let base = offsets.cells,
    cursor = 0
  for (let i = 0; i < spec.cells; i++) {
    const width = hex ? 8 : i < count ? 4 : 6
    if (
      view.getUint32(base) !== width ||
      view.getUint32(offsets.types + i * 4) !== (hex ? 12 : i < count ? 10 : 13)
    )
      throw new Error('VTK cell type')
    for (let j = 0; j < width; j++) {
      const index = view.getUint32(base + 4 * (1 + j))
      if (index >= spec.nodes) throw new Error('VTK index')
      cells[cursor++] = index
    }
    base += 4 * (width + 1)
  }
  const points = mixed ? new Float64Array(spec.nodes * 3) : floats(offsets.points, 3)
  if (mixed)
    for (let i = 0; i < points.length; i++) points[i] = view.getFloat64(offsets.points + i * 8)
  return {
    spec,
    ...(spec.meshUrl || spec.compressed || mixed ? { vtk: data } : {}),
    cells,
    points,
    velocity: floats(offsets.Velocity, 3),
    cp: floats(offsets.Pressure_Coefficient),
    mach: floats(offsets.Mach),
  }
}
