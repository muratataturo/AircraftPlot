import catalog from './generated/catalog.json'
import { clamp, query, type Translator } from './common'

export type CaseId = keyof typeof catalog.cases
export type Numbers = Record<string, number>
export type Vec = [number, number, number]
export type Mode = 'solid' | 'wire' | 'points'
export type Camera = { yaw: number; pitch: number; zoom: number; panX: number; panY: number }
export type Settings = {
  preset: CaseId
  values: Numbers
  mode: Mode
  hidden: string[]
  paint: string
  explode: boolean
  grid: boolean
  dims: boolean
  dark: boolean
  cam: Camera
}
type Meta = {
  group: string
  material: string
  vertices: number
  triangles: number
  active: string[]
}
export type Part = Meta & {
  positions: Float32Array
  indices: Uint32Array
  delta: Record<string, Float32Array>
}
export type Display = Part & { xyz: Float32Array }
type Manifest = { initial: Numbers; origin: Numbers; parts: Meta[]; file: string; tipChord: number }
export const presets: Record<CaseId, Manifest> = catalog.cases
export const colors: Record<string, string> = catalog.colors
export const liveries: Record<string, [string, string, string, string]> = {
  blue: ['#164fde', '#6ac2ff', 'コバルト', 'Cobalt'],
  teal: ['#007d7c', '#56dac9', 'ティール', 'Teal'],
  orange: ['#e45419', '#ffb746', 'オレンジ', 'Orange'],
  rose: ['#bd204e', '#f69eb5', 'ローズ', 'Rose'],
  slate: ['#273851', '#7b9abf', 'スレート', 'Slate'],
}

export const cameraPresets: Record<string, [number, number]> = {
  iso: [-129, 26],
  top: [-90, 90],
  side: [-90, 0],
  front: [-180, 0],
}
export function camera(name = 'iso'): Camera {
  const [yaw, pitch] = cameraPresets[name]
  return { yaw, pitch, zoom: 1, panX: 0, panY: 0 }
}

export const cases = Object.keys(presets) as CaseId[]
export const captions: Record<CaseId, [string, string, string, string]> = {
  a320: ['A320', 'A320', '双発ジェット機', 'Twin-engine jet'],
  a320_dist: ['分散ファン機', 'Distributed fan', '分散ファン搭載機', 'Distributed propulsion'],
  drone: ['ドローン', 'Drone', '6ローター機', 'Six-rotor drone'],
}
export const groups: Record<string, [string, string]> = {
  cockpit: ['コックピット', 'Cockpit'],
  cabin: ['客室・胴体', 'Cabin'],
  after_cabin: ['後部胴体', 'Aft fuselage'],
  main_wing: ['主翼', 'Main wing'],
  hori_wing: ['水平尾翼', 'Horizontal tail'],
  vert_wing: ['垂直尾翼', 'Vertical tail'],
  engine: ['エンジン', 'Engines'],
  distributed_fan: ['分散ファン', 'Distributed fans'],
  arm: ['アーム', 'Arms'],
  propeller: ['プロペラ', 'Propellers'],
}

export function fields(id: CaseId, t: Translator) {
  const drone = id === 'drone'
  return {
    length: {
      label: t('胴体長', 'Fuselage length'),
      unit: 'm',
      min: drone ? 4 : 28,
      max: drone ? 9 : 46,
      step: 0.1,
      digits: 1,
    },
    span: { label: t('翼幅', 'Wingspan'), unit: 'm', min: 26, max: 52, step: 0.1, digits: 1 },
    sweep: { label: t('後退角', 'Wing sweep'), unit: '°', min: 0, max: 42, step: 0.1, digits: 1 },
    dihedral: { label: t('上反角', 'Dihedral'), unit: '°', min: -4, max: 12, step: 0.1, digits: 1 },
    root: {
      label: t('翼根弦長', 'Root chord'),
      unit: 'm',
      min: 3.8,
      max: 8,
      step: 0.01,
      digits: 2,
    },
    reach: {
      label: t('アーム延長', 'Arm extension'),
      unit: 'm',
      min: 0.5,
      max: 2,
      step: 0.01,
      digits: 2,
    },
    rotor: {
      label: t('ローター半径', 'Rotor radius'),
      unit: 'm',
      min: 0.25,
      max: 0.95,
      step: 0.01,
      digits: 2,
    },
    stagger: {
      label: t('取付高の差', 'Vertical stagger'),
      unit: 'm',
      min: 0,
      max: 0.45,
      step: 0.01,
      digits: 2,
    },
  }
}
export function visibleGroups(id: CaseId) {
  return Array.from(new Set(presets[id].parts.map((p) => p.group)))
}
export function initial(preset: CaseId): Settings {
  return {
    preset,
    values: { ...presets[preset].initial },
    mode: 'solid',
    hidden: [],
    paint: 'blue',
    explode: false,
    grid: true,
    dims: false,
    dark: false,
    cam: camera(),
  }
}
function readNumber(key: string, def: number, min: number, max: number) {
  const raw = query.get(key)
  const n = Number(raw)
  return raw?.trim() && Number.isFinite(n) ? clamp(n, min, max) : def
}
export function read(): Settings {
  const requested = query.get('model') as CaseId
  const id = cases.includes(requested) ? requested : 'a320'
  const s = initial(id),
    spec = fields(id, (ja) => ja)
  for (const key of Object.keys(s.values)) {
    const { min, max, digits } = spec[key as keyof typeof spec]
    s.values[key] = Number(readNumber(key, s.values[key], min, max).toFixed(digits))
  }
  const mode = query.get('mode')
  if (mode === 'wire' || mode === 'points') s.mode = mode
  const paint = query.get('paint')
  if (paint && Object.hasOwn(liveries, paint)) s.paint = paint
  const all = visibleGroups(id)
  const hidden = all.filter((k) => query.get('hide')?.split(',').includes(k))
  s.hidden = hidden.length === all.length ? [] : hidden
  s.grid = query.get('grid') !== '0'
  for (const k of ['explode', 'dims', 'dark'] as const) s[k] = query.get(k) === '1'
  s.cam = {
    yaw: readNumber('yaw', -129, -360, 360),
    pitch: readNumber('pitch', 26, -90, 90),
    zoom: readNumber('zoom', 1, 0.4, 6),
    panX: readNumber('panX', 0, -1, 1),
    panY: readNumber('panY', 0, -1, 1),
  }
  return s
}
export function link(s: Settings, lang: string) {
  const url = new URL(location.pathname, location.origin)
  const pairs = {
    model: s.preset,
    lang,
    ...s.values,
    mode: s.mode,
    paint: s.paint,
    hide: s.hidden.join(','),
    grid: +s.grid,
    dims: +s.dims,
    dark: +s.dark,
    explode: +s.explode,
    ...s.cam,
  }
  for (const [k, v] of Object.entries(pairs))
    if (v !== '') url.searchParams.set(k, typeof v === 'number' ? String(+v.toFixed(4)) : v)
  return url.href
}
export function analysisLink(s: Settings, lang: string) {
  const url = new URL('https://muratataturo.github.io/IAEA/')
  url.search = new URLSearchParams({
    lang,
    span_m: String(s.values.span),
    area_m2: (((s.values.root + presets[s.preset].tipChord) * s.values.span) / 2).toFixed(2),
    source: s.preset,
  }).toString()
  return url.href
}

export async function loadParts(id: CaseId, signal: AbortSignal): Promise<Part[]> {
  const info = presets[id]
  const res = await fetch('./models/' + info.file, { signal })
  if (!res.ok || !res.body) throw new Error('Model download failed')
  const bytes = await new Response(
    res.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
  let offset = 0
  function floats(count: number) {
    const block = new Float32Array(bytes, offset, count * 3)
    offset += block.byteLength
    return block
  }
  const parts = info.parts.map((meta) => {
    const positions = floats(meta.vertices)
    const indices = new Uint32Array(bytes, offset, meta.triangles * 3)
    offset += indices.byteLength
    const delta = Object.fromEntries(meta.active.map((k) => [k, floats(meta.vertices)]))
    return { ...meta, positions, indices, delta }
  })
  if (offset !== bytes.byteLength) throw new Error('Unexpected mesh size')
  return parts
}

export function transform(parts: Part[], id: CaseId, values: Numbers, explode: boolean): Display[] {
  const { origin } = presets[id],
    coords = { ...values }
  if (id !== 'drone') {
    coords.setback = (values.span / 2) * Math.tan((values.sweep * Math.PI) / 180)
    coords.rise = (values.span / 2) * Math.tan((values.dihedral * Math.PI) / 180)
  }
  const shifts: Record<string, Vec> = {
    cockpit: [-0.12, 0, 0],
    after_cabin: [0.15, 0, 0],
    main_wing: [0, 0.14, 0],
    vert_wing: [0.06, 0, 0.12],
    hori_wing: [0.12, 0.12, 0.01],
    engine: [0, 0.14, -0.12],
    distributed_fan: [0, 0.04, 0.14],
    arm: [0, 0.12, 0],
    propeller: [0, 0.12, 0.14],
  }
  return parts.map((part) => {
    const xyz = part.positions.slice()
    for (const key of part.active) {
      const scale = coords[key] - origin[key]
      const delta = part.delta[key]
      if (scale !== 0) for (let i = 0; i < xyz.length; i++) xyz[i] += scale * delta[i]
    }
    const shift = shifts[part.group]
    if (explode && shift) {
      let sign = 1
      if (shift[1]) {
        // Mirrored surfaces are separate islands and retain their winding at the centreline.
        for (let k = 0; k < part.indices.length; k += 3) {
          const a = part.indices[k] * 3 + 1,
            b = part.indices[k + 1] * 3 + 1,
            c = part.indices[k + 2] * 3 + 1
          sign = Math.sign(part.positions[a] + part.positions[b] + part.positions[c]) || sign
          for (const n of [a, b, c])
            xyz[n] = part.positions[n] === 0 ? sign * values.length * shift[1] : xyz[n]
        }
      }
      for (let i = 0; i < xyz.length; i += 3) {
        xyz[i] += shift[0] * values.length
        if (part.positions[i + 1] !== 0)
          xyz[i + 1] += Math.sign(part.positions[i + 1]) * shift[1] * values.length
        xyz[i + 2] += shift[2] * values.length
      }
    }
    return { ...part, xyz }
  })
}

export function paintColor(material: string, paint: string) {
  return material === 'accent'
    ? liveries[paint][0]
    : material === 'stripe'
      ? liveries[paint][1]
      : colors[material]
}

export function obj(parts: Display[]) {
  const rows = ['# AircraftPlot | m | X aft, Y span, Z up']
  let start = 1
  for (const { group, material, xyz, indices } of parts) {
    rows.push('g ' + group + '_' + material)
    for (let i = 0; i < xyz.length; i += 3)
      rows.push(
        'v ' + xyz[i].toFixed(6) + ' ' + xyz[i + 1].toFixed(6) + ' ' + xyz[i + 2].toFixed(6),
      )
    for (let i = 0; i < indices.length; i += 3)
      rows.push(
        'f ' +
          (indices[i] + start) +
          ' ' +
          (indices[i + 1] + start) +
          ' ' +
          (indices[i + 2] + start),
      )
    start += xyz.length / 3
  }
  return new Blob([rows.join('\n') + '\n'], { type: 'text/plain' })
}

export function pointsCSV(parts: Display[]) {
  const rows = ['component,material,x_m,y_m,z_m']
  for (const { group, material, xyz } of parts) {
    for (let i = 0; i < xyz.length; i += 3)
      rows.push(
        [group, material, xyz[i].toFixed(6), xyz[i + 1].toFixed(6), xyz[i + 2].toFixed(6)].join(
          ',',
        ),
      )
  }
  return new Blob([rows.join('\n') + '\n'], { type: 'text/csv' })
}
