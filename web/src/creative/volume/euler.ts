import meta from '../../generated/euler.json'
import type { Mechanics, Setup } from './structure'
import { volume, type Stats } from './inputs'
import { surfaceSchema, type Pressure } from './stl'
import type { Flow } from './tetSlice'

export type Body = keyof typeof meta.grids
export type Scheme = 'mirror' | 'projected' | 'limited'
export type Conditions = {
  mach: number
  angle: number
  sideslip: number
  staticPa: number
  method: Scheme
}
export type Grid = {
  key: Body | 'local'
  raw: ArrayBuffer
  hash: string
  surface: string
  points: Float32Array
  cells: Uint32Array
  faces: Uint32Array
  lower: number[]
  upper: number[]
  count: number
  area: number
  length: number
  stl?: File
  tet?: File
}
export type Frame = { fields: Float64Array; stats: Stats; history?: Stats[] }
export type Run = {
  grid: Grid
  inputs: Conditions
  frame: Frame
  elastic?: { motion: number[]; young: number; reference: string; structure: Mechanics }
}
export const pressurePa = (s: Conditions) => 0.7 * s.staticPa * s.mach ** 2
export const basePath = './examples/volume/'
const hex = (a: Uint8Array) => Array.from(a, (v) => v.toString(16).padStart(2, '0')).join('')
export const digest = async (data: ArrayBuffer) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
export async function checked(url: string, sha: string, signal?: AbortSignal) {
  const resp = await fetch(url, { signal })
  if (!resp.ok) throw new Error('Unavailable')
  const data = await resp.arrayBuffer()
  if ((await digest(data)) !== sha) throw new Error('Digest mismatch')
  return data
}
export function conditions(body: Body): Conditions {
  const { mach, angle, sideslip } = meta.grids[body]
  return { mach, angle, sideslip, staticPa: 101325, method: 'mirror' }
}
export function validConditions(s: Conditions) {
  return (
    s.mach >= 0.2 &&
    s.mach <= 0.95 &&
    s.angle >= -15 &&
    s.angle <= 15 &&
    s.sideslip >= -10 &&
    s.sideslip <= 10 &&
    s.staticPa >= 1000 &&
    s.staticPa <= 130000 &&
    meta.methods.includes(s.method)
  )
}
export async function readGrid(
  key: Body | 'local',
  files?: File[],
  signal?: AbortSignal,
): Promise<Grid> {
  const local = key === 'local'
  const input = files?.find((f) => /\.eg3$/i.test(f.name))
  const stl = files?.find((f) => /\.stl$/i.test(f.name))
  const tet = files?.find((f) => /\.tet$/i.test(f.name))
  if (
    local &&
    (!input ||
      input.size > 16 * 1024 ** 2 ||
      files?.length !== 1 + Number(!!stl) + Number(!!tet) ||
      (tet && (!stl || tet.size > 10 * 1024 ** 2)) ||
      (stl && stl.size > 32 * 1024 ** 2))
  )
    throw Error('Check input files')
  const raw = local
    ? await input!.arrayBuffer()
    : await checked(basePath + 'euler/' + key + '.eg3', meta.grids[key].sha256, signal)
  const hash = await digest(raw)
  const head = new DataView(raw)
  const n = head.getUint32(8, true),
    t = head.getUint32(12, true),
    b = head.getUint32(16, true),
    f = head.getUint32(20, true)
  const area = head.getFloat64(24, true),
    length = head.getFloat64(32, true)
  if (
    new TextDecoder().decode(new Uint8Array(raw, 0, 8)) !== 'AEROEUL1' ||
    n < 8 ||
    n > 1e5 ||
    t < 1 ||
    t > 6e5 ||
    b < 4 ||
    b > 15e4 ||
    f < 4 ||
    f >= n ||
    96 + 24 * n + 16 * t + 12 * b + 4 * f !== raw.byteLength ||
    !(area > 0 && area <= 1e7 && length > 1e-6 && length <= 1e6)
  )
    throw Error('Invalid grid')
  const surface = hex(new Uint8Array(raw, 64, 32))
  if (stl && (await digest(await stl.arrayBuffer())) !== surface) throw Error('STL mismatch')
  if (tet && hex(new Uint8Array(await tet.slice(8, 40).arrayBuffer())) !== surface)
    throw Error('TET mismatch')
  const points = Float32Array.from(new Float64Array(raw, 96, 3 * n))
  const cells = new Uint32Array(raw, 96 + 24 * n, 4 * t)
  const faces = new Uint32Array(raw, 96 + 24 * n + 16 * t, 3 * b)
  if (
    !points.every((x) => Math.abs(x) <= 1e8) ||
    !cells.every((i) => i < n) ||
    !faces.every((i) => i < n)
  )
    throw Error('Unexpected geometry')
  if (stl) {
    const wall = new DataView(await stl.arrayBuffer())
    if (wall.byteLength !== 84 + 50 * b || wall.getUint32(80, true) !== b)
      throw Error('Wrong wall mesh')
    for (let i = 0; i < faces.length; i++) {
      const offset = 96 + 50 * Math.floor(i / 3) + 12 * (i % 3)
      for (let k = 0; k < 3; k++)
        if (wall.getFloat32(offset + k * 4, true) !== points[3 * faces[i] + k])
          throw Error('Wall coordinates differ')
    }
  }
  const lower = [Infinity, Infinity, Infinity],
    upper = lower.map((v) => -v)
  for (const i of faces)
    for (let k = 0; k < 3; k++) {
      const a = points[3 * i + k]
      lower[k] = Math.min(lower[k], a)
      upper[k] = Math.max(upper[k], a)
    }
  if (!lower.every((v, i) => v < upper[i])) throw Error('Flat body')
  return {
    raw,
    key,
    stl,
    tet,
    hash,
    surface,
    points,
    cells,
    faces,
    lower,
    upper,
    area,
    length,
    count: n,
  }
}

export function asFlow(r: Run): Flow {
  const { grid, frame, inputs } = r
  const n = grid.count,
    z = frame.fields
  const velocity = new Float32Array(3 * n)
  let cpMin = 0,
    cpMax = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) velocity[3 * i + j] = z[(2 + j) * n + i]
    cpMin = Math.min(cpMin, z[i])
    cpMax = Math.max(cpMax, z[i])
  }
  return {
    spec: {
      lower: grid.lower,
      upper: grid.upper,
      cpMin,
      cpMax,
      mach: inputs.mach,
      maxMach: frame.stats.maxMach,
      velocityMS: inputs.mach,
    },
    velocity,
    cp: Float32Array.from(z.subarray(0, n)),
    mach: Float32Array.from(z.subarray(n, 2 * n)),
    points: grid.points,
    cells: grid.cells,
  }
}

export const surfaceFiles = async (g: Grid, signal?: AbortSignal) => {
  if (g.key === 'local') return { stl: g.stl, tet: g.tet }
  const item = meta.grids[g.key]
  const path = basePath + item.path + '/loads.'
  const [stl, tet] = await Promise.all([
    checked(path + 'stl', g.surface, signal),
    checked(path + 'tet', item.solid, signal),
  ])
  return { stl: new File([stl], 'loads.stl'), tet: new File([tet], 'loads.tet') }
}

export async function wallFile(r: Run, tet?: File, setup?: Setup) {
  const model = r.elastic ?? (tet ? setup : undefined)
  const { frame, grid: g, inputs: s } = r
  const a = frame.stats
  if (!a.settled || !frame.history) throw Error('Unsettled')
  const pressure: Pressure = {
    schema: r.elastic ? 'aero-displaced/1' : 'aero-pressure/1',
    motionM: r.elastic?.motion,
    solver: 'Euler 3D',
    method: ('roe-' + s.method) as Pressure['method'],
    mach: s.mach,
    angle: s.angle,
    sideslip: s.sideslip,
    dynamicPa: pressurePa(s),
    cells: a.cells,
    iterations: a.iteration,
    logRho: Math.log10(Math.max(1e-50, a.rhoRms)),
    relative: a.relative,
    massError: a.massError,
    energyError: a.energyError,
    momentumError: a.momentumError,
    pressureGap: a.pressureGap,
    cp: Array.from(g.faces, (i) => frame.fields[g.count * 6 + i]),
  }
  const record = {
    schema: surfaceSchema,
    geometry: { sha256: g.surface, unit: 'm', massKg: 0, areaM2: g.area },
    pressure,
    volume: volume({
      mode: 'coupled',
      angle: s.angle,
      sideslip: s.sideslip,
      steps: 1,
      ...model?.structure,
      youngGpa: model?.young ?? 70,
      pressurePa: pressure.dynamicPa,
      pressureGrid: tet ? 'tet4' : 'hex8',
    }),
    tetraSha256: tet ? await digest(await tet.arrayBuffer()) : undefined,
  }
  return new File([JSON.stringify(record)], 'loads.json', { type: 'application/json' })
}

export function vtk(r: Run) {
  const { grid: g, frame: f, inputs: s } = r
  const n = g.count,
    t = g.cells.length / 4,
    data = f.fields
  const parts: BlobPart[] = []
  const line = (value: string) => parts.push(value + '\n')
  function array(size: number, at: (i: number) => number, ints = false) {
    const buf = new ArrayBuffer(size * 4)
    const v = new DataView(buf)
    for (let i = 0; i < size; i++) {
      if (ints) v.setInt32(i * 4, at(i))
      else v.setFloat32(i * 4, at(i))
    }
    parts.push(buf, '\n')
  }
  line('# vtk DataFile Version 3.0')
  line('Creative Mode - Euler 3D - ' + s.method)
  line('BINARY\nDATASET UNSTRUCTURED_GRID')
  line('POINTS ' + n + ' float')
  array(n * 3, (i) => g.points[i])
  line('CELLS ' + t + ' ' + 5 * t)
  array(t * 5, (i) => (i % 5 === 0 ? 4 : g.cells[i - Math.floor(i / 5) - 1]), true)
  line('CELL_TYPES ' + t)
  array(t, () => 10, true)
  line('POINT_DATA ' + n)
  for (const [name, j] of [
    ['Cp', 0],
    ['Mach', 1],
    ['Density_ratio', 5],
    ['Wall_Cp', 6],
  ] as const) {
    line('SCALARS ' + name + ' float 1\nLOOKUP_TABLE default')
    array(n, (i) => data[j * n + i])
  }
  line('VECTORS Velocity_over_a_inf float')
  array(3 * n, (i) => data[(2 + (i % 3)) * n + Math.floor(i / 3)])
  return new Blob(parts, { type: 'application/octet-stream' })
}
