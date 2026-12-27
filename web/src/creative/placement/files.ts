import { csv, download } from '../../common'
import { encode, parseJSON } from '../catalog'
import type { Draft } from '../types'
import type { Inputs, Case, Controls } from './model'

export const fromCase = ({ target: a }: Case): Inputs => ({
  id: a.id,
  d: a.design,
  cfg: a.controls,
  settings: a.settings,
})
export const name = (id: string) => (id === 'x57' ? 'X-57' : id === 'evlift' ? 'eVTOL' : id)

function draft({ id, d, settings }: Inputs): Draft {
  return {
    id,
    d,
    name: name(id),
    paint: 'blue',
    engineering: { schema: 'aero-study/1', settings, segments: [] },
  }
}

export function editor(input: Inputs, lang: string) {
  const params = new URLSearchParams({
    lang,
    creative: input.id,
    draft: encode(draft(input)),
    show: 'engineering',
  })
  return '../?' + params
}

export function loadDesign(text: string, base: Controls): Inputs {
  const p = parseJSON(text)
  if (p.engineering?.segments.length) throw Error('Segments')
  const data = JSON.parse(text)
  let cfg = base
  if (Object.hasOwn(data, 'placement')) {
    const sub = data.placement,
      c = sub?.controls
    if (
      !c ||
      sub.schema !== 'aero-placement-settings/1' ||
      Object.keys(sub).length !== 2 ||
      Object.keys(c).length !== Object.keys(base).length ||
      !Object.keys(base).every((k) => Object.hasOwn(c, k) && Number.isFinite(c[k]))
    )
      throw Error('Bounds')
    cfg = c
  }
  return { id: p.id, d: p.d, cfg, settings: p.engineering?.settings ?? {} }
}

export function json(value: unknown, file: string) {
  download(
    new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }),
    file + '.json',
  )
}

export function saveInput(i: Inputs) {
  const { id, name, paint, d, engineering } = draft(i)
  json(
    {
      schema: 'aero-design/1',
      id,
      name,
      paint,
      design: d,
      engineering,
      placement: { schema: 'aero-placement-settings/1', controls: i.cfg },
    },
    'placement-input',
  )
}

export function table(c: Case) {
  const rows = c.positions
  if (!rows.length) return
  const keys = Object.keys(rows[0]) as (keyof (typeof rows)[number])[]
  csv(
    [
      ['state', 'chosen', ...keys],
      ...rows.map((p, i) => [c.state, Number(c.selected === i), ...keys.map((k) => p[k] ?? '')]),
    ],
    'placement-' + c.key,
  )
}
export function trace(c: Case, i: number) {
  const labels = [
    'time_s',
    'cell_C',
    'contact_C',
    'mean_C',
    'min_C',
    'max_C',
    'ambient_C',
    'loss_W',
  ]
  csv([labels, ...c.records[i].heat], 'placement-' + c.key + '-' + i + '-heat')
}
