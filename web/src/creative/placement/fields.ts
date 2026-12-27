import { download } from '../../common'
import type { Geometry, Shape, Values, Quantity } from './model'
import { fittedSurface, type Plot } from '../volume/surface'

export function coordinates(bytes: ArrayBuffer, g: Geometry): Shape {
  const { nodes: n, elements: m, faces: f } = g
  if (bytes.byteLength !== 12 * n + 16 * m + 12 * f) throw Error('Geometry')
  return {
    nodes: n,
    elements: m,
    faces: f,
    xyz: Float64Array.from(new Float32Array(bytes, 0, 3 * n)),
    tets: new Int32Array(bytes, 12 * n, 4 * m),
    boundary: new Int32Array(bytes, 12 * n + 16 * m, 3 * f),
  }
}

export function loadValues(bytes: ArrayBuffer, g: Geometry): Values {
  const { nodes: n, elements: m, faces: f } = g
  if (bytes.byteLength !== 24 * n + 4 * m + 4 * f) throw Error('Field size')
  const raw = new Float32Array(bytes)
  const displacement = new Float64Array(3 * n),
    temperature = new Float64Array(n),
    pressure = new Float64Array(n),
    mass = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) displacement[3 * i + j] = raw[6 * i + j]
    temperature[i] = raw[6 * i + 3]
    pressure[i] = raw[6 * i + 4]
    mass[i] = raw[6 * i + 5]
  }
  return {
    displacement,
    temperature,
    pressure,
    mass,
    stress: Float64Array.from(raw.subarray(6 * n, 6 * n + m)),
    membrane: Float64Array.from(raw.subarray(6 * n + m)),
  }
}

export function display(shape: Shape, data: Values, kind: Quantity, half: boolean) {
  const { nodes, xyz, tets, boundary } = shape
  const field = {
    Points: xyz,
    Tets: tets,
    Boundary: boundary,
    Disp: data.displacement,
    Held: new Uint8Array(nodes),
    Mises: data.stress,
    SkinMises: data.membrane,
    NodeTemp: kind === 'mass' ? data.mass : kind === 'pressure' ? data.pressure : data.temperature,
  }
  // Use the solver's renumbered nodes for the full TET4 cut. Pressure and
  // membrane stress exist only on the original exterior faces.
  const plot: Plot = kind === 'mass' || kind === 'pressure' ? 'temperature' : kind
  const surf = fittedSurface(
    { fields: field, stats: { x0: 0, y0: 0, z0: 0, h: 1, refY: 0 } },
    plot,
    true,
    half && kind !== 'pressure',
  )
  let low = Infinity,
    high = -Infinity
  for (const { v } of surf.vertices) {
    low = Math.min(low, v)
    high = Math.max(high, v)
  }
  if (kind === 'pressure') {
    const extent = Math.max(Math.abs(low), Math.abs(high), 1e-6)
    return { surf, range: [-extent, extent] }
  }
  if (kind !== 'temperature') low = 0
  if (!(high > low)) {
    low -= 0.5
    high += 0.5
  }
  return { surf, range: [low, high] }
}

/** Preserve cell scalars. Pressure coefficients belong to wall nodes only. */
export function vtk(shape: Shape, data: Values, wall: boolean) {
  const { xyz, nodes: n, boundary, tets } = shape
  const ids = wall ? boundary : tets,
    width = wall ? 3 : 4,
    m = ids.length / width
  const rows = [
    '# vtk DataFile Version 3.0',
    'Battery station | reference coordinates | m',
    'ASCII',
    'DATASET UNSTRUCTURED_GRID',
    'POINTS ' + n + ' double',
  ]
  const vec = (v: Float64Array) => {
    for (let i = 0; i < 3 * n; i += 3) rows.push([v[i], v[i + 1], v[i + 2]].join(' '))
  }
  const scalar = (name: string, v: Float64Array) => {
    rows.push('SCALARS ' + name + ' double 1', 'LOOKUP_TABLE default')
    for (const x of v) rows.push(String(x))
  }
  vec(xyz)
  rows.push('CELLS ' + m + ' ' + (ids.length + m))
  for (let i = 0; i < ids.length; i += width)
    rows.push(width + ' ' + ids.subarray(i, i + width).join(' '))
  rows.push('CELL_TYPES ' + m)
  for (let i = 0; i < m; i++) rows.push(wall ? '5' : '10')
  rows.push('POINT_DATA ' + n, 'VECTORS displacement_m double')
  vec(data.displacement)
  scalar('nodal_temperature_C', data.temperature)
  scalar('payload_mass_kg', data.mass)
  if (wall) {
    const onWall = new Float64Array(n)
    for (const i of boundary) onWall[i] = 1
    scalar('wall_node', onWall)
    scalar('external_Cp_on_wall', data.pressure)
  }
  rows.push('CELL_DATA ' + m)
  if (wall) scalar('membrane_von_Mises_MPa', data.membrane)
  else scalar('peak_von_Mises_MPa', data.stress)
  return new Blob([rows.join('\n') + '\n'], { type: 'application/octet-stream' })
}
export function exportFields(label: string, shape: Shape, data: Values, wall: boolean) {
  download(vtk(shape, data, wall), label + (wall ? '-skin' : '-solid') + '.vtk')
}
