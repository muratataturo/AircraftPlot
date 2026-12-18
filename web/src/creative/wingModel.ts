import catalog from '../generated/volume-wingbox.json'

export type Load = keyof typeof catalog
export type Response = keyof typeof catalog.gvw
export type Field = 'displacement' | 'component' | 'energy' | 'shell' | 'beam'
export const members = [
  'skin',
  'spars',
  'ribs',
  'webs',
  'other',
  'stringers',
  'ribCaps',
  'stiffeners',
] as const
export const parts = [
  '#83a5cc',
  '#5ecbd6',
  '#fbbd61',
  '#7db593',
  '#c8acfd',
  '#fff1ae',
  '#ff8d74',
  '#80eaeb',
]
export const spectrum = [
  '#3971c9',
  '#1198dc',
  '#16c6c2',
  '#79d794',
  '#f7da65',
  '#fc9755',
  '#ec4b46',
]
export const diverging = ['#3584ff', '#65c8ff', '#e0eef3', '#ffbe65', '#f54e43']
export const source = (load: Load, law: Response) => './volume/wingbox/' + load + '-' + law + '.vtk'
export type Meta = (typeof catalog)['gvw']['nonlinear']
export function range(field: Field, info: Meta) {
  switch (field) {
    case 'shell':
      return { limit: info.p99Shell, unit: 'MPa' }
    case 'beam':
      return { limit: info.p99Beam, unit: 'MPa' }
    case 'energy':
      return { limit: info.p99Energy, unit: 'J' }
    default:
      return { limit: info.maxDispM * 1000, unit: 'mm' }
  }
}

export async function readWing(load: Load, law: Response, signal: AbortSignal) {
  const response = await fetch(source(load, law), { signal })
  const meta = catalog[load][law]
  if (!response.ok) throw Error('Wingbox unavailable')
  const data = await response.arrayBuffer()
  if (data.byteLength !== meta.bytes) throw Error('Wrong length')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (meta.sha256 !== Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join(''))
    throw Error('Invalid VTK digest')
  signal.throwIfAborted()
  // The build has validated the legacy VTK records and published their byte offsets.
  const v = new DataView(data),
    size = meta.elements,
    o = meta.offsets
  const floats = (at: number, n: number = size) =>
    Float64Array.from({ length: n }, (_, i) => v.getFloat64(at + i * 8))
  const ints = (at: number, n: number = size) =>
    Int32Array.from({ length: n }, (_, i) => v.getInt32(at + i * 4))
  const x = floats(o.points, 3 * meta.points),
    u = floats(o.displacement_m, 3 * meta.points)
  const group = ints(o.category),
    cells = ints(o.cells, meta.indices),
    at = new Int32Array(size)
  const magnitude = Float64Array.from(
    { length: meta.points },
    (_, i) => 1000 * Math.hypot(u[i * 3], u[i * 3 + 1], u[i * 3 + 2]),
  )
  const displacement = new Float64Array(size)
  // Retain the boundary of each skin for the undeformed outline.
  const rim = new Map<number, [number, number]>()
  for (let i = 0, j = 0; i < size; i++) {
    at[i] = j
    const n = cells[j++]
    for (let k = 0; k < n; k++) {
      const a = cells[j + k]
      displacement[i] += magnitude[a] / n
      if (group[i] === 0) {
        const b = cells[j + ((k + 1) % n)],
          key = Math.min(a, b) * meta.points + Math.max(a, b)
        if (!rim.delete(key)) rim.set(key, [a, b])
      }
    }
    j += n
  }
  return {
    meta,
    x,
    u,
    cells,
    at,
    group,
    rim: Array.from(rim.values()),
    eid: ints(o.eid),
    prop: ints(o.prop),
    displacement,
    energy: floats(o.energy_J),
    shell: floats(o.shell_mean_membrane_equivalent_MPa),
    beam: floats(o.beam_axial_MPa),
  }
}
export type Wing = Awaited<ReturnType<typeof readWing>>
