import { checkedVolume, type Inputs } from './inputs'
import meta from '../../generated/volume.json'

export type Unit = keyof typeof scale
export const scale = { m: 1, mm: 0.001, cm: 0.01, in: 0.0254, ft: 0.3048 }
export type Geometry = { unit: Unit; areaM2: number; massKg: number; sha256: string }
export type Pressure = {
  schema: 'aero-pressure/1'
  solver: 'SU2 Euler'
  method?: 'roe-muscl'
  mach: number
  angle: number
  sideslip: number
  dynamicPa: number
  logRho: number
  iterations: number
  cells: number
  cp: number[]
}
export type Surface = {
  triangles: Float64Array
  geometry: Geometry
  pressure?: Pressure
  tetra?: ArrayBuffer
  tetraSha256?: string
}
export const crmCases = {
  crm: { mach: 0.35, muscl: false },
  crm85: { mach: 0.85, muscl: false },
  crm35m: { mach: 0.35, muscl: true },
  crm85m: { mach: 0.85, muscl: true },
} as const
export type CRM = keyof typeof crmCases
export const isCRM = (key?: string | null): key is CRM => !!key && Object.hasOwn(crmCases, key)
export type Demo = 'stl' | 'su2' | CRM
export type LocalStudy = Surface & { name: string; settings: Inputs; demo?: Demo }
export type SurfaceFields = Pick<Geometry, 'unit' | 'massKg' | 'areaM2'>
export type SurfaceControls = {
  local?: LocalStudy
  attach: (files?: File[], demo?: Demo) => void
  leave: () => void
  update: (changes: Partial<SurfaceFields>) => void
}
export const localDefaults = {
  ...meta.defaults,
  mode: 'coupled',
  load: 'upper',
  source: 'all',
  blades: 'omit',
} as Inputs
export function rescale(local: LocalStudy, changes: Partial<SurfaceFields>): LocalStudy {
  const geometry = { ...local.geometry, ...changes }
  let triangles = local.triangles
  if (local.geometry.unit !== geometry.unit) {
    const from = scale[local.geometry.unit],
      to = scale[geometry.unit]
    triangles = triangles.map((x, i) => (i % 10 === 9 ? x : Math.fround(x / from) * to))
  }
  return { ...local, geometry, triangles }
}
export type Request = {
  stl: Blob
  recipe?: Blob
  recipeSHA256?: string
  tetra?: Blob
  unit: Unit
  massKg: number
  areaM2: number
  settings: Inputs
}
export const surfaceSchema = 'aero-surface/1'

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((k) => k.toString(16).padStart(2, '0')).join('')
const digest = async (bytes: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', bytes))
function checkedPressure(p: Pressure, n: number) {
  const valid = (x: number, lo: number, hi: number) => Number.isFinite(x) && x >= lo && x <= hi
  if (
    p?.schema !== 'aero-pressure/1' ||
    p.solver !== 'SU2 Euler' ||
    (Object.hasOwn(p, 'method') && p.method !== 'roe-muscl') ||
    Object.keys(p).length !== (p.method ? 11 : 10) ||
    !valid(p.mach, 0.01, 2) ||
    !valid(p.angle, -20, 20) ||
    !valid(p.sideslip, -15, 15) ||
    !valid(p.dynamicPa, 0.01, 1e6) ||
    !valid(p.logRho, -50, 6) ||
    !valid(p.iterations, 1, 1e6) ||
    !Number.isInteger(p.iterations) ||
    !valid(p.cells, 1, 1e9) ||
    !Number.isInteger(p.cells) ||
    !Array.isArray(p.cp) ||
    p.cp.length !== n ||
    !p.cp.every((x) => valid(x, -100, 100))
  )
    throw 25
  return p
}
export function meshCounts(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const n = view.getUint32(40, true),
    e = view.getUint32(44, true),
    f = view.getUint32(48, true)
  if (
    n < 4 ||
    n > 55000 ||
    e < 1 ||
    e > 260000 ||
    view.getUint32(52, true) !== 1 ||
    buffer.byteLength !== 56 + 24 * n + 16 * e + 12 * f
  )
    throw 24
  return { n, e, f }
}
export async function readSurface(
  request: Request,
  parse: (bytes: ArrayBuffer, scale: number) => Float64Array,
): Promise<Surface & { settings: Inputs }> {
  const { stl, recipe } = request
  if (!stl.size || stl.size > 32 * 1024 ** 2 || (recipe && recipe.size > 16 * 1024 ** 2)) throw 17
  const bytes = await stl.arrayBuffer()
  const sha256 = await digest(bytes)
  let pressure: Pressure | undefined, expectedMesh: string | undefined
  let { areaM2, massKg, unit } = request
  let settings: Inputs = { ...request.settings, blades: 'omit', source: 'all', load: 'upper' }
  if (recipe) {
    if (request.recipeSHA256 && (await digest(await recipe.arrayBuffer())) !== request.recipeSHA256)
      throw 25
    const data = JSON.parse(await recipe.text())
    if (
      !data ||
      data.schema !== surfaceSchema ||
      !data.geometry ||
      Object.keys(data.geometry).sort().join() !== 'areaM2,massKg,sha256,unit'
    )
      throw 20
    if (data.geometry.sha256 !== sha256) throw 21
    ;({ unit, areaM2, massKg } = data.geometry)
    pressure = data.pressure
    expectedMesh = data.tetraSha256
    settings = { ...meta.defaults, ...checkedVolume(data.volume).settings } as Inputs
    if (
      settings.load === 'wing' ||
      settings.blades === 'fixed' ||
      !['all', 'body'].includes(settings.source)
    )
      throw 20
  }
  if (
    typeof unit !== 'string' ||
    !Object.hasOwn(scale, unit) ||
    ![areaM2, massKg].every((x) => Number.isFinite(x) && x >= 0 && x <= 1e7)
  )
    throw 20
  const triangles = parse(bytes, scale[unit])
  let tetra: ArrayBuffer | undefined, tetraSha256: string | undefined
  if (pressure !== undefined) {
    checkedPressure(pressure, (triangles.length / 10) * 3)
    if (unit !== 'm' || areaM2 <= 0) throw 25
    if (settings.mode === 'coupled')
      settings = { ...settings, angle: pressure.angle, sideslip: pressure.sideslip }
  }
  if (request.tetra) {
    if (!pressure || request.tetra.size < 56 || request.tetra.size > 10 * 1024 ** 2) throw 24
    tetra = await request.tetra.arrayBuffer()
    tetraSha256 = await digest(tetra)
    if (
      new TextDecoder().decode(tetra.slice(0, 8)) !== 'AEROTET1' ||
      hex(tetra.slice(8, 40)) !== sha256 ||
      meshCounts(tetra).f !== triangles.length / 10 ||
      (expectedMesh !== undefined && expectedMesh !== tetraSha256)
    )
      throw 24
  } else if (settings.mode === 'coupled' && settings.pressureGrid === 'tet4') throw 24
  return {
    triangles,
    geometry: { unit, areaM2, massKg, sha256 },
    pressure,
    tetra,
    tetraSha256,
    settings,
  }
}
