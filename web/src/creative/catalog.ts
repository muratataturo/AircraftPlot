import { useEffect, useMemo, useState } from 'react'
import config from '../generated/creative.json'
import { surveyEntry, revision } from './revision'
import { checkedVolume } from './volume/inputs'
import { checkedStudy } from './engineering/study'
import {
  type Draft,
  type Design,
  type Entry,
  type View,
  defaultView,
  paints,
  profiles,
  limits,
  freeGlide,
} from './types'

const synonyms = [
  ['ボーイング', 'boeing'],
  ['エアバス', 'airbus'],
  ['セスナ', 'cessna'],
  ['ホンダ', 'honda'],
  ['三菱', 'mitsubishi'],
  ['ロッキード', 'lockheed'],
  ['エンブラエル', 'embraer'],
  ['ボンバルディア', 'bombardier'],
  ['ダグラス', 'douglas'],
  ['零戦', 'mitsubishia6mzero'],
  ['ライトフライヤー', 'wrightflyer'],
  ['ホンダジェット', 'hondajet'],
  ['コンコルド', 'concorde'],
]
export function normalize(q: string) {
  let s = q
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
  for (const [a, b] of synonyms)
    s = s.replaceAll(a.normalize('NFKD').replace(/\p{Diacritic}/gu, ''), b)
  return s
}
function searchable(r: Entry) {
  const p = profiles[r.layout]
  r.search = normalize(
    [
      r.id,
      r.name,
      r.ja,
      r.code,
      r.variant,
      r.year,
      r.cert,
      r.plant,
      r.author,
      r.ref,
      r.origin,
      p.ja,
      p.en,
    ]
      .filter(Boolean)
      .join(' '),
  )
  return r
}
export const archived = (id: string) => {
  const old = surveyEntry(id)
  return old && (old.search ? old : searchable(old))
}
export const examples = (config.demos as unknown as Entry[]).map(searchable)
export const studies = examples.filter((r) => r.origin === 'studies')
export const templates = examples.filter((r) => r.origin === 'new')
export const total = Object.values(config.files).reduce((v, x) => v + x.count, 0)
export const sources = Object.keys(config.files) as (keyof typeof config.files)[]
const blocks = sources.flatMap((origin) =>
  config.files[origin].blocks.map((block, i) => ({
    ...block,
    origin,
    label: origin === 'world' ? 'world ' + (i + 1) : origin,
  })),
)
type Block = (typeof blocks)[number]
const loaded = new Map<string, Entry[]>()
const records = () => blocks.flatMap((b) => loaded.get(b.file) ?? [])
function contains(b: Block, id: string) {
  if (!id.startsWith(b.prefix)) return false
  if (b.origin !== 'world') return true
  const n = Number(id.slice(1).split('-')[0])
  return Number.isInteger(n) && n >= b.first && n <= b.last
}
async function read(info: Block, signal: AbortSignal) {
  const key = info.origin
  const response = await fetch('./models/' + info.file, { signal })
  if (!response.ok) throw Error(key)
  const file = (await response.json()) as { origin: string; fields: string[]; values: unknown[][] }
  if (file.origin !== key || file.values.length !== info.count) throw Error(key)
  const list: Entry[] = []
  for (let i = 0; i < file.values.length; i++) {
    if (signal.aborted) throw Error('stopped')
    const values = file.values[i],
      fields = file.fields
    const r: Record<string, unknown> = { origin: key }
    for (let j = 0; j < fields.length; j++) if (values[j] != null) r[fields[j]] = values[j]
    const base = r.base as (string | number)[]
    r.base = Object.fromEntries(config.fields.map((k, j) => [k, base[j]]))
    r.link ??=
      key === 'world'
        ? 'https://en.wikipedia.org/w/index.php?oldid=' + r.rev
        : config.files[key].link
    list.push(searchable(r as Entry))
    if (i > 0 && i % 1300 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return list
}
export function useAtlas(requested: string[]) {
  const [rows, set] = useState(records)
  const [failed, fail] = useState<string[]>([])
  const [version, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fail([])
    // Place the current design and pins first. Preserve catalog order as
    // independent requests finish, and retry only missing blocks.
    const priority = (b: Block) => Number(requested.some((id) => contains(b, id)))
    const queue = blocks
      .filter((b) => !loaded.has(b.file))
      .sort((a, b) => priority(b) - priority(a))
    const worker = async () => {
      while (!controller.signal.aborted) {
        const b = queue.shift()
        if (!b) return
        try {
          const data = await read(b, controller.signal)
          if (controller.signal.aborted) return
          loaded.set(b.file, data)
          set(records())
        } catch {
          if (!controller.signal.aborted) fail((list) => list.concat(b.label))
        }
      }
    }
    for (let i = 0; i < 4; i++) void worker()
    return () => controller.abort()
  }, [version, requested])
  const entries = useMemo(() => new Map([...examples, ...rows].map((r) => [r.id, r])), [rows])
  return {
    rows,
    entries,
    failed,
    ready: loaded.size + failed.length === blocks.length,
    missing: blocks.some(
      (b) => failed.includes(b.label) && requested.some((id) => contains(b, id)),
    ),
    retry: () => reload((v) => v + 1),
  }
}
export type Atlas = ReturnType<typeof useAtlas>
export function fresh(r: Entry): Draft {
  return {
    id: r.id,
    name: r.name,
    snapshot: r.snapshot,
    d: { ...r.base },
    paint:
      (
        {
          bwb: 'blue',
          box: 'teal',
          solar: 'orange',
          quad: 'slate',
          lift: 'teal',
          ttbw: 'blue',
          x57: 'orange',
        } as Record<string, string>
      )[r.id] ?? 'blue',
  }
}
export const encode = (a: Draft) =>
  JSON.stringify([
    a.id,
    a.name,
    a.paint,
    ...config.fields.map((k) => a.d[k as keyof Design]),
    ...(a.inspiration ? [a.inspiration] : []),
    ...(a.engineering ? [a.engineering] : []),
    ...(a.volume ? [a.volume] : []),
    ...(a.snapshot ? [a.snapshot] : []),
  ])
export function valid(x: unknown): x is Design {
  if (!(x && typeof x === 'object')) return false
  const d = x as Design
  for (const [k, range] of Object.entries(limits)) {
    const v = d[k as keyof typeof limits]
    if (
      !Number.isFinite(v) ||
      v < range[0] ||
      v > range[1] ||
      ((k === 'engines' || k === 'rotors') && !Number.isInteger(v))
    )
      return false
  }
  for (const [k, values] of Object.entries(config.options)) {
    const v = d[k as keyof typeof config.options]
    if (typeof v !== 'string' || !(values as string[]).includes(v)) return false
  }
  return Object.keys(x).length === config.fields.length && (d.energy !== 'glide' || freeGlide(d))
}
function unpack(id: unknown, name: unknown, paint: unknown, d: unknown, paper?: unknown): Draft {
  if (
    typeof id !== 'string' ||
    !/^[-A-Za-z0-9_]{1,96}$/.test(id) ||
    typeof name !== 'string' ||
    !valid(d)
  )
    throw Error('design')
  const inspiration =
    typeof paper === 'string' &&
    paper.length <= 180 &&
    /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(paper)
      ? paper
      : undefined
  return {
    id,
    inspiration,
    name:
      name
        .slice(0, 90)
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim() || id,
    paint: typeof paint === 'string' && Object.hasOwn(paints, paint) ? paint : 'blue',
    d,
  }
}
export function decode(a: string) {
  const list = JSON.parse(a)
  const snapshot = Array.isArray(list) && list.at(-1) === 'v1.8' ? list.pop() : undefined
  const volume =
    Array.isArray(list) && list.at(-1)?.schema === 'aero-volume/1'
      ? checkedVolume(list.pop())
      : undefined
  const engineering =
    Array.isArray(list) && list.length > config.fields.length + 3 && typeof list.at(-1) === 'object'
      ? checkedStudy(list.pop())
      : undefined
  if (
    !Array.isArray(list) ||
    ![config.fields.length + 3, config.fields.length + 4].includes(list.length)
  )
    throw Error('length')
  const draft = unpack(
    list[0],
    list[1],
    list[2],
    Object.fromEntries(config.fields.map((k, i) => [k, list[i + 3]])),
    list[config.fields.length + 3],
  )
  draft.snapshot = revision(draft, snapshot)
  if (volume) draft.volume = volume
  return engineering ? { ...draft, engineering } : draft
}
export function parseJSON(text: string) {
  const a = JSON.parse(text)
  if (a?.schema !== 'aero-design/1') throw Error('schema')
  const draft = unpack(a.id, a.name, a.paint, a.design, a.inspiration)
  draft.snapshot = revision(draft, a.snapshot)
  if (a.volume !== undefined) draft.volume = checkedVolume(a.volume)
  return a.engineering === undefined
    ? draft
    : { ...draft, engineering: checkedStudy(a.engineering) }
}
export function href(draft: Draft, lang: string, pins: Draft[] = [], target?: string, view?: View) {
  const url = target
    ? new URL('https://muratataturo.github.io/' + target + '/')
    : new URL(location.pathname, location.origin)
  url.searchParams.set('creative', draft.id)
  url.searchParams.set('lang', lang)
  url.searchParams.set('draft', encode(draft))
  for (const pin of pins.slice(0, 3)) url.searchParams.append('pin', encode(pin))
  if (view) url.searchParams.set('view3d', JSON.stringify(view))
  return url.href
}
export function readView(q: URLSearchParams): View {
  try {
    const v = JSON.parse(q.get('view3d') || '')
    const cam = v.cam
    if (
      !['solid', 'wire', 'points'].includes(v.mode) ||
      !Array.isArray(v.hidden) ||
      v.hidden.length > 30 ||
      v.hidden.some((s: unknown) => typeof s !== 'string' || s.length > 30)
    )
      return defaultView
    for (const k of ['dark', 'explode', 'grid', 'dims'])
      if (typeof v[k] !== 'boolean') return defaultView
    for (const [k, min, max] of [
      ['yaw', -360, 360],
      ['pitch', -90, 90],
      ['zoom', 0.4, 6],
      ['panX', -1, 1],
      ['panY', -1, 1],
    ] as const)
      if (!Number.isFinite(cam[k]) || cam[k] < min || cam[k] > max) return defaultView
    return {
      dark: v.dark,
      mode: v.mode,
      explode: v.explode,
      grid: v.grid,
      dims: v.dims,
      hidden: v.hidden,
      cam: { yaw: cam.yaw, pitch: cam.pitch, zoom: cam.zoom, panX: cam.panX, panY: cam.panY },
    }
  } catch {
    return defaultView
  }
}
export function matches(r: Entry, tokens: string[]) {
  return tokens.every((word) => r.search.includes(word))
}
export function queryTerms(s: string) {
  return s.trim().split(/\s+/g).map(normalize).filter(Boolean)
}
