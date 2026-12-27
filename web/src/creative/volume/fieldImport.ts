import { digest } from './euler'
import { expand, readFlow, type Flow, type FlowReference } from './flowIO'
import { wallMotion, type Surface } from './stl'

export type LocalField = Flow & { spec: FlowReference; vtk: ArrayBuffer }

// No URLs are followed. Reconstruct the expected layout here instead of
// accepting arbitrary offsets and types from a sidecar file.
function layout(raw: ArrayBuffer, spec: FlowReference, display: boolean) {
  let cursor = 0
  const line = (s: string) => {
    const bytes = new TextEncoder().encode(s + '\n')
    const view = new Uint8Array(raw, cursor, bytes.length)
    if (!view.every((x, i) => x === bytes[i])) throw Error('Invalid VTK header')
    cursor += bytes.length
  }
  const array = (key: string, n: number) => {
    if (spec.offsets[key] !== cursor) throw Error('Invalid field offset')
    cursor += n
    line('')
  }
  const { nodes, cells, prisms, tetrahedra } = spec
  line('# vtk DataFile Version 3.0')
  line('Creative Mode - external SU2 RANS volume - illustrative only')
  line('BINARY\nDATASET UNSTRUCTURED_GRID')
  line('POINTS ' + nodes + ' double')
  array('points', nodes * 24)
  const slots = 5 * tetrahedra! + 7 * prisms!
  line('CELLS ' + cells + ' ' + slots)
  array('cells', slots * 4)
  line('CELL_TYPES ' + cells)
  array('types', cells * 4)
  line('POINT_DATA ' + nodes)
  for (const field of [
    'Mach',
    'Pressure_Coefficient',
    'Pressure',
    'Density',
    'Temperature',
    'Energy',
    'Velocity',
    'Momentum',
    'Laminar_Viscosity',
    'Eddy_Viscosity',
  ]) {
    if (display && !['Mach', 'Pressure_Coefficient', 'Velocity'].includes(field)) continue
    const vector = field === 'Velocity' || field === 'Momentum'
    line(
      vector
        ? 'VECTORS ' + field + ' float'
        : 'SCALARS ' + field + ' float 1\nLOOKUP_TABLE default',
    )
    array(field, nodes * (vector ? 12 : 4))
  }
  if (cursor !== raw.byteLength) throw Error('Unexpected VTK tail')
}

function verify(flow: Flow, study: Surface) {
  const { points, cells, cp, mach, velocity, spec } = flow
  const { triangles, pressure: p } = study
  const nt = spec.tetrahedra!
  const nface = triangles.length / 10
  if (
    !p ||
    !p.normalViscous ||
    spec.prisms! % nface ||
    spec.prisms! < nface * 2 ||
    spec.prisms! > nface * 32
  )
    throw Error('Invalid layer count')
  if (
    !points.every((x) => Math.abs(x) <= 1e6) ||
    !cp.every(Number.isFinite) ||
    !mach.every((x) => x >= 0 && x <= 100) ||
    !velocity.every(Number.isFinite)
  )
    throw Error('Non-finite flow')
  let maxMach = 0,
    min = Infinity,
    max = -Infinity
  for (let j = 0; j < cp.length; j++) {
    maxMach = Math.max(maxMach, mach[j])
    min = Math.min(min, cp[j])
    max = Math.max(max, cp[j])
  }
  if (maxMach !== spec.maxMach || min !== spec.cpMin || max !== spec.cpMax)
    throw Error('Field range differs')
  const motion = p.motionM ? wallMotion(triangles, p.motionM) : undefined
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  const order = [0, 2, 1]
  for (let i = 0; i < nface * 3; i++) {
    const face = Math.floor(i / 3)
    const j = cells[nt * 4 + face * 6 + order[i % 3]]
    if (Math.abs(cp[j] - p.cp[i]) > 2e-6 * (1 + Math.abs(p.cp[i]))) throw Error('Wall Cp mismatch')
    for (let k = 0; k < 3; k++) {
      const value = points[j * 3 + k]
      const position = triangles[3 * i + face + k] + (motion?.[3 * i + k] ?? 0)
      if (Math.abs(value - position) > 1e-9 || velocity[j * 3 + k] !== 0)
        throw Error('Wall positions or velocities differ')
      low[k] = Math.min(low[k], value)
      high[k] = Math.max(high[k], value)
    }
  }
  if (!low.every((v, i) => high[i] > v && v === spec.lower[i] && high[i] === spec.upper[i]))
    throw Error('Invalid wall bounds')
}

export async function importField(
  index: Blob,
  file: Blob,
  recipe: Blob,
  study: Surface,
): Promise<LocalField> {
  if (index.size > 16384 || !study.tetra || !study.pressure?.normalViscous)
    throw Error('A matching viscous wall is required')
  const a = JSON.parse(await index.text())
  const p = study.pressure
  if (
    a.cellType !== 'TET4+PRISM6' ||
    a.pointType !== 'double' ||
    a.halfDomain !== false ||
    !Number.isInteger(a.nodes) ||
    a.nodes < 4 ||
    a.nodes > 1e6 ||
    a.cells !== p.cells ||
    a.cells > 2e6 ||
    !Number.isInteger(a.tetrahedra) ||
    !Number.isInteger(a.prisms) ||
    a.tetrahedra <= 0 ||
    a.prisms <= 0 ||
    a.tetrahedra + a.prisms !== a.cells ||
    a.surface !== study.geometry.sha256 ||
    a.recipeSHA256 !== (await digest(await recipe.arrayBuffer())) ||
    a.mach !== p.mach ||
    !(a.velocityMS > 1 && a.velocityMS < 1e4) ||
    ![a.lower, a.upper].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))
  )
    throw Error('The field does not match this recipe')
  const spec: FlowReference = { ...a, meshUrl: undefined, compressed: true, url: '' }
  const raw = await expand(file, spec.bytes)
  layout(raw, spec, a.display === true)
  const flow = await readFlow(spec, raw)
  verify(flow, study)
  return { ...flow, spec, vtk: raw }
}
