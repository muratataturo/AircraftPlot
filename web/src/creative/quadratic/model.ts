export type Vec = [number, number, number]
export type Component = 'FxN' | 'FyN' | 'FzN' | 'MxNm' | 'MyNm' | 'MzNm'
export const components: Component[] = ['FxN', 'FyN', 'FzN', 'MxNm', 'MyNm', 'MzNm']
export type Wrench = Record<Component, number>

export type Cut = {
  referenceM: Vec
  originM: Vec
  meanDisplacementM: Vec
  areaM2: number
  fromPlane: Wrench
  external: Wrench
}
export type SavedCut = Cut & { fromNodes: Wrench; externalAtNodes: Wrench; elements: number }
export type Station = {
  eta: number
  wblIn: number
  side: number
  yM: number
  triangles: number
  tet4: SavedCut
  tet10: SavedCut
  fourteen: SavedCut
}
export type Step = {
  newton: number
  iterations: number
  relative: number
  minJ: number
  maxJ: number
  memoryMiB: number
  step: number
  linearResidual: number
  strainEnergyJ: number
}
export type Peak = { peakMm: number; atM: Vec; stats: Step }
export type Study = {
  flow: { angle: number; CL: number; cells: number; mach: number; dynamicPa: number }
  mesh: {
    vertices: number
    nodes: number
    clamped: number
    tetrahedra: number
    faces: number
    surfaceVertices: number
  }
  tet4: Peak
  tet10: Peak & { history: Step[]; check: { relativePhysical: number; internalMaxN: number } }
  fourteen: Peak & { maxDifferenceUm: number }
  direct: Peak & { maxDifferenceUm: number; points: number; gapM: number }
  rows: Station[]
}
export type Options = { factor: number; young: number; rule: 4 | 14 }
export type Result = Peak & {
  settings: Options
  cuts: Cut[]
  history: Step[]
  stress: Float32Array
  surface: Float32Array
  vtk: ArrayBuffer
}
export type Request = { wasm: ArrayBuffer; model: ArrayBuffer; rows: Station[]; settings: Options }
export type Reply = { step: Step } | { result: Result } | { error: string }
export type Shape = { nv: number; nn: number; nt: number; nf: number; ns: number; nc: number }
function header(bytes: ArrayBuffer): Shape {
  const [code, version, nv, nn, nt, nf, ns, nc] = new Uint32Array(bytes, 0, 8)
  if (
    code !== 0x30315451 ||
    version !== 1 ||
    nv < 4 ||
    nv > 55000 ||
    nn <= nv ||
    nn > 500000 ||
    nt < 1 ||
    nt > 250000 ||
    nf <= 0 ||
    ns <= 0 ||
    ns > nv ||
    nc <= 0
  )
    throw Error('shape')
  return { nv, nn, nt, nf, ns, nc }
}
function cursor(bytes: ArrayBuffer) {
  let i = 32
  return {
    f32(n: number) {
      const a = new Float32Array(bytes, i, n)
      i += n * 4
      return a
    },
    f64(n: number) {
      const a = new Float64Array(bytes, i, n)
      i += n * 8
      return a
    },
    u32(n: number) {
      const a = new Uint32Array(bytes, i, n)
      i += n * 4
      return a
    },
    u8(n: number) {
      const a = new Uint8Array(bytes, i, n)
      i += n
      return a
    },
    check() {
      if (i !== bytes.byteLength) throw Error('length')
    },
  }
}
export function view(bytes: ArrayBuffer) {
  const { ns, nf, nc } = header(bytes),
    arr = cursor(bytes)
  const v = {
    ids: arr.u32(ns),
    panels: arr.u32(nf * 3),
    xyz: arr.f32(ns * 3),
    u4: arr.f32(ns * 3),
    u10: arr.f32(ns * 3),
    tiles: arr.f32(nc * 6),
    s4: arr.f32(nc),
    s10: arr.f32(nc),
  }
  arr.check()
  return v
}
export type View = ReturnType<typeof view>
export function unpack(bytes: ArrayBuffer) {
  const shape = header(bytes),
    { nv, nn, nt, nf, nc } = shape,
    arr = cursor(bytes)
  const v = {
    ...shape,
    xyz: arr.f64(nv * 3),
    corners: arr.f64(nf * 9),
    tiles: arr.f64(nc * 6),
    cells: arr.u32(nt * 10),
    edge: arr.u32(2 * (nn - nv)),
    faces: arr.u32(nf * 6),
    parent: arr.u32(nc),
    fixed: arr.u8(nn),
  }
  arr.check()
  return v
}
export type Mesh = ReturnType<typeof unpack>
export async function inflate(bytes: ArrayBuffer) {
  if (!('DecompressionStream' in globalThis)) throw Error('gzip')
  return new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
}
export function format(n: number, d = 3) {
  return n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })
}
export function defect(cut: Cut, key: Component) {
  return cut.fromPlane[key] - cut.external[key]
}
export function relative(cut: Cut, key: Component) {
  return (100 * defect(cut, key)) / Math.abs(cut.external[key])
}
export function score(cuts: Cut[], key: Component) {
  const sum = (get: (v: Cut) => number) => cuts.reduce((s, x) => s + Math.abs(get(x)), 0)
  return {
    total: (100 * sum((x) => defect(x, key))) / sum((x) => x.external[key]),
    max: Math.max(...cuts.map((x) => Math.abs(relative(x, key)))),
  }
}
export function report(cuts: Cut[], rows: Station[], settings: Options) {
  const keys = [
    'eta',
    'y_m',
    'E_GPa',
    'load_scale',
    'quadrature',
    'area_m2',
    'meanUx_m',
    'meanUy_m',
    'meanUz_m',
    'originX_m',
    'originY_m',
    'originZ_m',
    ...['external', 'plane', 'difference'].flatMap((g) => components.map((k) => g + '_' + k)),
  ]
  const csv = cuts.map((c, i) =>
    [
      rows[i].eta,
      rows[i].yM,
      settings.young,
      settings.factor,
      settings.rule,
      c.areaM2,
      ...c.meanDisplacementM,
      ...c.originM,
      ...components.map((k) => c.external[k]),
      ...components.map((k) => c.fromPlane[k]),
      ...components.map((k) => defect(c, k)),
    ].join(','),
  )
  return [keys.join(','), ...csv].join('\n') + '\n'
}
