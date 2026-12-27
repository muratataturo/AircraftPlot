import { useEffect, useState } from 'react'
import source from '../generated/rotor.json'
import manifest from '../generated/rotor-packs.json'
import settings from '../generated/rotor-settings.json'
import { encode } from './catalog'
import { emptyStudy } from './engineering/study'
import type { Locale } from '../common'
import type { Design } from './types'

export const reference = source
export type Aircraft = (typeof source.references)[number]
export type Sample = (typeof source.cases)[number]
export type Model = (typeof source.models)[keyof typeof source.models]
export type Format = keyof typeof settings
export type Trial = {
  series: number
  parallel: number
  cells: number
  kg: number
  endSoc: number
  lossKwh: number
  peakTimeS: number
  peakCellC: number
  marginK: number
}
export type Pack = {
  state: 'infeasible' | 'ok'
  feasible: number
  lowerKg: number
  lowerL: number
  massBudgetKg: number
  volumeBudgetL: number
  trials?: Trial[]
  trace?: number[][]
  response?: {
    seconds: number
    cellC: number
    maxDispMm: number
    maxMisesMPa: number
    misesP99MPa: number
    minJ: number
  }[]
  reference?: { cellErrorK: number; solidErrorK: number; steps: number }
}
export type Run = {
  id: string
  elements: number
  dofs: number
  modes: { hz: number }[]
  packs: Record<Format, Pack>
}
const designs = manifest.designs as unknown as Record<string, Design>
export const draft = (r: Aircraft, format: Format) => ({
  id: r.id,
  name: r.name,
  paint: 'teal',
  d: designs[r.id],
  engineering: { ...emptyStudy(), settings: settings[format] },
})
export function replay(r: Aircraft, format: Format, lang: Locale, step: number, best?: Trial) {
  const q = new URLSearchParams({
    creative: r.id,
    lang,
    draft: encode(draft(r, format)),
    show: 'engineering',
    module: 'battery',
  })
  if (best) {
    q.set('stack', best.series + 'x' + best.parallel)
    q.set('sample', '0')
    q.set('flightheat', '1')
    q.set('femAt', String(step))
  }
  return '../?' + q
}
export function usePacks(active: boolean) {
  const [runs, set] = useState<Run[]>()
  const [error, fail] = useState(false)
  const [attempt, change] = useState(0)
  useEffect(() => {
    if (!active || runs) return
    const abort = new AbortController()
    fail(false)
    void (async () => {
      const res = await fetch('./rotor/packs.json?v=' + manifest.sha256.slice(0, 12), {
        signal: abort.signal,
      })
      if (!res.ok) throw Error('fetch')
      const raw = await res.arrayBuffer()
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
      if (Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('') !== manifest.sha256)
        throw Error('changed')
      const info = JSON.parse(new TextDecoder().decode(raw))
      if (info.schema !== 'aero-rotor-packs/1' || info.cases.length !== source.cases.length)
        throw Error('schema')
      if (!abort.signal.aborted) set(info.cases)
    })().catch(() => {
      if (!abort.signal.aborted) fail(true)
    })
    return () => abort.abort()
  }, [active, runs, attempt])
  return { runs, error, retry: () => change((n) => n + 1) }
}

export type Tab = 'times' | 'layout' | 'battery'
export type Choice = {
  key: string
  tab: Tab
  format: Format
  load: number
  step: number
}
const rows = source.references
export function initial(): Choice {
  const params = new URLSearchParams(location.search)
  const q = params.get('study') === 'rotor' ? params : new URLSearchParams()
  const key = rows.find((r) => r.id === q.get('design'))?.id ?? 'w78723066'
  const tab = q.get('rotor')
  const step = Number(q.get('step') ?? 60),
    load = Number(q.get('payload'))
  return {
    key,
    tab: tab === 'layout' || tab === 'battery' ? tab : 'times',
    format: q.get('cell') === 'standard' ? 'standard' : 'compact',
    load:
      Number.isInteger(load) &&
      load >= 0 &&
      load <= reference.loaded.filter((r) => r.id === key).length
        ? load
        : 0,
    step: Number.isInteger(step) && step >= 1 && step <= 180 ? step : 60,
  }
}
export function address(c: Choice) {
  const u = new URL(location.href)
  if (u.searchParams.get('study') !== 'rotor') {
    const lang = u.searchParams.get('lang')
    u.search = ''
    if (lang) u.searchParams.set('lang', lang)
  }
  u.searchParams.set('study', 'rotor')
  u.searchParams.set('design', c.key)
  u.searchParams.set('rotor', c.tab)
  for (const name of ['payload', 'cell', 'step']) u.searchParams.delete(name)
  if (c.tab === 'battery') {
    u.searchParams.set('cell', c.format)
    u.searchParams.set('step', String(c.step))
  } else if (c.tab === 'times' && c.load) u.searchParams.set('payload', String(c.load))
  history.replaceState(null, '', u)
}
