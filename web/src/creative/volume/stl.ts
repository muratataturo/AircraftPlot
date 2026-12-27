import { isViscous, viscousCases, type ViscousKey } from './viscous'
import { checkedVolume, type Inputs } from './inputs'
import meta from '../../generated/volume.json'

export type Unit = keyof typeof scale
export const scale = { m: 1, mm: 0.001, cm: 0.01, in: 0.0254, ft: 0.3048 }
export type Geometry = {
  unit: Unit
  areaM2: number
  massKg: number
  sha256: string
}
export type Pressure = {
  schema:
    | 'aero-pressure/1'
    | 'aero-traction/1'
    | 'aero-displaced/1'
    | 'aero-viscous/1'
    | 'aero-viscous-fsi/1'
  normalViscous?: number[]
  motionM?: number[]
  solver: 'SU2 Euler' | 'SU2 RANS' | 'Euler 3D'
  method?: 'roe-muscl' | 'jst-sa' | 'roe-mirror' | 'roe-projected' | 'roe-limited'
  relative?: number
  massError?: number
  energyError?: number
  momentumError?: number
  pressureGap?: number
  vectors?: number[]
  domain?: 'full'
  logNu?: number
  reynolds?: number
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
  crm: { mach: 0.35, muscl: false, folder: 'crm', beta: 0 },
  crm85: { mach: 0.85, muscl: false, folder: 'crm', beta: 0 },
  crm35m: { mach: 0.35, muscl: true, folder: 'crm', beta: 0 },
  crm85m: { mach: 0.85, muscl: true, folder: 'crm', beta: 0 },
  ref85p: { mach: 0.85, muscl: true, folder: 'crm', beta: 3 },
  ref85n: { mach: 0.85, muscl: true, folder: 'crm', beta: -3 },
  fin35: { mach: 0.35, muscl: true, folder: 'vertical', beta: 0 },
  fin85: { mach: 0.85, muscl: true, folder: 'vertical', beta: 0 },
  fin85p: { mach: 0.85, muscl: true, folder: 'vertical', beta: 3 },
  fin85n: { mach: 0.85, muscl: true, folder: 'vertical', beta: -3 },
  flex85: { mach: 0.85, muscl: true, folder: 'elastic', beta: 0 },
  rans: { mach: 0.85, muscl: false, folder: 'rans', beta: 0 },
} as const
export type CRM = keyof typeof crmCases
export function transportCase(folder: string, mach: number, beta: number): CRM {
  if (folder === 'elastic') return 'flex85'
  if (folder === 'rans') return 'rans'
  if (folder === 'vertical')
    return mach === 0.35 ? 'fin35' : beta < 0 ? 'fin85n' : beta > 0 ? 'fin85p' : 'fin85'
  return mach === 0.35 ? 'crm35m' : beta < 0 ? 'ref85n' : beta > 0 ? 'ref85p' : 'crm85m'
}
type Research = CRM | 'bwb35' | ViscousKey
export const isResearch = (key?: string | null): key is Research =>
  key === 'bwb35' || isCRM(key) || isViscous(key)
export function transportInput(demo: Research, ext: string) {
  if (isViscous(demo)) {
    const geometry = viscousCases[demo].geometry
    return (ext !== 'json' && geometry ? geometry : 'prisms/' + demo) + '/loads'
  }
  if (demo === 'bwb35') return 'custom/' + (ext === 'json' ? demo : 'loads')
  const folder =
    ext === 'json' && (demo === 'ref85p' || demo === 'ref85n') ? 'lateral' : crmCases[demo].folder
  return folder + '/' + (ext === 'json' ? demo : 'loads')
}
export const isCRM = (key?: string | null): key is CRM => !!key && Object.hasOwn(crmCases, key)
export type Demo = 'stl' | 'su2' | Research
export type LocalStudy = Surface & {
  flow?: import('./fieldImport').LocalField
  name: string
  settings: Inputs
  demo?: Demo
}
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
const shared = [
  'pressureGrid',
  'pressurePa',
  'resolution',
  'wallLoad',
  'thermalLoad',
  'heatKw',
  'conductivity',
  'film',
  'alphaMicro',
  'ambientC',
  'law',
  'cycle',
  'steps',
  'tolerance',
  'youngGpa',
  'poisson',
  'support',
  'payloadLayout',
  'inertiaKg',
  'solidDensity',
  'payloadKg',
  'payloadXPct',
  'payloadYPct',
  'payloadZPct',
  'payloadRadiusPct',
  'clampPct',
  'mountPct',
  'yieldMpa',
  'hardeningGpa',
  'skinThicknessMm',
  'skinYoungGpa',
  'skinPoisson',
  'skinDensity',
] as const

// A share link can only identify a published research case and FEM controls.
// Imported geometry, fields, catalog edits and arbitrary file paths stay local.
export function researchLink(
  demo: Research,
  settings: Inputs,
  pressure: Pressure,
  lang: string,
  target?: string,
  plot?: string,
) {
  const url = target
    ? new URL('https://muratataturo.github.io/' + target + '/')
    : new URL(location.pathname, location.origin)
  url.search = new URLSearchParams({
    creative: isViscous(demo) ? viscousCases[demo].design : 'bwb',
    lang,
    show: 'volume',
    case: demo,
  }).toString()
  if (plot && plot !== 'mesh') url.searchParams.set('plot', plot === 'speed' ? 'mach' : plot)
  const initial = {
    ...meta.defaults,
    steps: demo === 'bwb35' ? 3 : 1,
    youngGpa: demo === 'bwb35' ? 0.7 : meta.defaults.youngGpa,
    pressureGrid: 'tet4',
    pressurePa: pressure.dynamicPa,
    ...(isViscous(demo) ? viscousCases[demo].settings : {}),
  }
  const edited = shared.filter((k) => settings[k] !== initial[k])
  if (edited.length)
    url.searchParams.set(
      'fem',
      JSON.stringify(Object.fromEntries(edited.map((k) => [k, settings[k]]))),
    )
  return url.href
}

export type Request = {
  stl: Blob
  fem?: string
  recipe?: Blob
  recipeSHA256?: string
  fieldIndex?: Blob
  field?: Blob
  tetra?: Blob
  thermalMesh?: string
  unit: Unit
  massKg: number
  areaM2: number
  settings: Inputs
}
export const surfaceSchema = 'aero-surface/1'

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((k) => k.toString(16).padStart(2, '0')).join('')
const digest = async (bytes: ArrayBuffer) => hex(await crypto.subtle.digest('SHA-256', bytes))
function ownerOffsets(triangles: Float64Array, rows: ArrayLike<number>, width: 3 | 9) {
  const n = (triangles.length / 10) * 3
  const owners = new Uint32Array(n)
  const ids = new Map<string, number>()
  for (let j = 0; j < n; j++) {
    const k = j * 3 + Math.floor(j / 3)
    const key = triangles[k] + ',' + triangles[k + 1] + ',' + triangles[k + 2]
    let row = ids.get(key)
    if (row === undefined) {
      row = ids.size * width
      if (width === 9 && rows[row] !== j) throw 25
      ids.set(key, row)
    }
    owners[j] = row
  }
  if (width * ids.size !== rows.length) throw 25
  return owners
}

export function tractionOwners(triangles: Float64Array, rows: ArrayLike<number>) {
  return ownerOffsets(triangles, rows, 9)
}

export function wallMotion(triangles: Float64Array, motion: number[]) {
  const owners = ownerOffsets(triangles, motion, 3)
  const values = new Float64Array(3 * owners.length)
  for (let i = 0; i < owners.length; i++) {
    for (let j = 0; j < 3; j++) values[3 * i + j] = motion[owners[i] + j]
  }
  return values
}

function checkedPressure(p: Pressure, triangles: Float64Array) {
  const n = (triangles.length / 10) * 3
  const valid = (x: number, lo: number, hi: number) => Number.isFinite(x) && x >= lo && x <= hi
  if (
    p?.schema === 'aero-traction/1' ||
    p?.schema === 'aero-viscous/1' ||
    p?.schema === 'aero-viscous-fsi/1'
  ) {
    const full = p.domain === 'full'
    const viscous = p.schema !== 'aero-traction/1'
    const moved = p.schema === 'aero-viscous-fsi/1'
    if (
      p.solver !== 'SU2 RANS' ||
      p.method !== 'jst-sa' ||
      Object.keys(p).length !== (full ? 15 : 14) + Number(viscous) + Number(moved) ||
      (viscous && !full) ||
      (full ? !valid(p.sideslip, -10, 10) : p.sideslip !== 0) ||
      !valid(p.reynolds!, 1e6, 3e7) ||
      !valid(p.logNu!, -50, 6) ||
      !Array.isArray(p.vectors) ||
      p.vectors.length > n * 9 ||
      !p.vectors.every((x, i) => valid(x, i % 9 >= 7 ? 0 : -1e6, 1e6))
    )
      throw 25
    tractionOwners(triangles, p.vectors)
    if (
      viscous &&
      (!Array.isArray(p.normalViscous) ||
        p.normalViscous.length * 3 !== p.vectors.length ||
        !p.normalViscous.every((v) => valid(v, -1e6, 1e6)))
    )
      throw 25
    if (
      moved &&
      (!Array.isArray(p.motionM) ||
        p.motionM.length * 3 !== p.vectors.length ||
        !p.motionM.every((v) => valid(v, -1e4, 1e4)))
    )
      throw 25
  } else if (p?.solver === 'Euler 3D') {
    const moved = p.schema === 'aero-displaced/1'
    if (moved) {
      if (
        !Array.isArray(p.motionM) ||
        !p.motionM.length ||
        p.motionM.length > 3 * n ||
        p.motionM.length % 3 ||
        !p.motionM.every((x) => valid(x, -1e4, 1e4))
      )
        throw 25
      ownerOffsets(triangles, p.motionM, 3)
    }
    if (
      (!moved && p.schema !== 'aero-pressure/1') ||
      !['roe-mirror', 'roe-projected', 'roe-limited'].includes(p.method ?? '') ||
      Object.keys(p).length !== (moved ? 17 : 16) ||
      !valid(p.relative!, 0, 1e-6) ||
      !valid(p.massError!, 0, 1e-5) ||
      !valid(p.energyError!, 0, 1e-5) ||
      !valid(p.momentumError!, 0, 1e-5) ||
      !valid(p.pressureGap!, 0, p.method === 'roe-projected' ? 1e6 : 0)
    )
      throw 25
  } else if (p?.schema === 'aero-displaced/1') {
    if (
      p.solver !== 'SU2 Euler' ||
      p.method !== 'roe-muscl' ||
      Object.keys(p).length !== 12 ||
      !Array.isArray(p.motionM) ||
      p.motionM.length > 3 * n ||
      !p.motionM.every((v) => valid(v, -1e4, 1e4))
    )
      throw 25
    ownerOffsets(triangles, p.motionM, 3)
  } else if (
    p?.schema !== 'aero-pressure/1' ||
    p.solver !== 'SU2 Euler' ||
    (Object.hasOwn(p, 'method') && p.method !== 'roe-muscl') ||
    Object.keys(p).length !== (p.method ? 11 : 10)
  )
    throw 25
  if (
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
  let settings: Inputs = {
    ...request.settings,
    blades: 'omit',
    source: 'all',
    load: 'upper',
  }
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
    settings = {
      ...meta.defaults,
      ...checkedVolume(data.volume).settings,
    } as Inputs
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
  if (request.fem) {
    try {
      if (!pressure || !request.recipeSHA256 || request.fem.length > 1024) throw 20
      const patch = JSON.parse(request.fem)
      if (!Object.keys(patch).every((k) => shared.some((field) => field === k))) throw 20
      settings = {
        ...settings,
        ...checkedVolume({ schema: meta.schema, settings: patch }).settings,
      }
    } catch {
      throw 20
    }
  }
  const triangles = parse(bytes, scale[unit])
  let tetra: ArrayBuffer | undefined, tetraSha256: string | undefined
  if (pressure !== undefined) {
    checkedPressure(pressure, triangles)
    if (unit !== 'm' || areaM2 <= 0) throw 25
    if (settings.mode === 'coupled')
      settings = {
        ...settings,
        angle: pressure.angle,
        sideslip: pressure.sideslip,
      }
  }
  if (request.tetra) {
    if (!pressure) {
      if (recipe || !request.thermalMesh || unit !== 'm') throw 24
      expectedMesh = request.thermalMesh
    }
    if (request.tetra.size < 56 || request.tetra.size > 10 * 1024 ** 2) throw 24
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
  if (
    (settings.skinThicknessMm || settings.thermalLoad !== 'off') &&
    (!tetra || settings.mode !== 'coupled' || settings.pressureGrid !== 'tet4')
  )
    throw 24
  return {
    triangles,
    geometry: { unit, areaM2, massKg, sha256 },
    pressure,
    tetra,
    tetraSha256,
    settings,
  }
}
