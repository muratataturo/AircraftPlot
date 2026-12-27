import { differences } from './difference'
import refined from '../../generated/refinement-index.json'
import index from '../../generated/airframe-index.json'
import { inflate, type SavedCut, type Step, type Component, components } from '../quadratic/model'
import { readArtifact } from '../artifacts'
import type { CompareField, CompareRow } from './Compare'
import type { Axis, Bounds } from './planes'

export const cases = index.cases
export const csv = index.sections
export const fineCSV = refined.sections
export const fineCases = refined.cases
export const original = (c: Case) => cases.find((row) => row.id === c.id)!
export const finer = (c: Case) => fineCases.find((row) => row.id === c.id)
export const subdivided = (c: Case) => finer(c) === c
type Gap = { relativeL2: number; peakChangeMm: number }
type Transfer = {
  tet4: Gap
  tet10: Gap
  parentSHA256: string
  restrictedLoadMaxN: number
  parentWorkJ: number
  restrictedWorkJ: number
}
export type Case = (typeof cases)[number]
export type Report = {
  id: string
  transfer?: Transfer
  mesh: Bounds & { tetrahedra: number; clamped: number }
  tet10: { stats: Step; check: { relativePhysical: number } }
  flow: { angle: number; sideslip: number; mach: number; CL: number; CD: number; dynamicPa: number }
  rows: (CompareRow & {
    fraction: number | null
    tet4: SavedCut
    tet10: SavedCut
    fourteen: SavedCut
  })[]
}
export type Data = {
  spec: Case
  report: Report
  view: CompareField
  parent?: Report
  delta?: ReturnType<typeof differences>
}
export type Position = { c: Case; idx: number; four: boolean; k: Component; changes: boolean }
export function axisOf(c: Case, idx: number): Axis {
  return idx < 18 ? 'y' : idx < 26 ? 'x' : c.count > 26 ? 'z' : 'x'
}
export const componentOf = (axis: Axis): Component =>
  axis === 'x' ? 'MyNm' : axis === 'z' ? 'FyN' : 'MxNm'
export function start(): Position {
  const q = new URLSearchParams(location.search)
  const c = cases.find((r) => r.id === q.get('airframe')) ?? cases[0]
  const axis = q.get('axis'),
    arg = q.get('station')
  const idx =
    arg && Number.isInteger(+arg) && +arg >= 0 && +arg < c.count
      ? +arg
      : axis === 'x'
        ? 23
        : axis === 'z' && c.count > 26
          ? c.count - 2
          : 13
  const k = components.find((k) => k === q.get('component')) ?? componentOf(axisOf(c, idx))
  return {
    c: q.get('mesh') === 'refined' ? (finer(c) ?? c) : c,
    idx,
    changes: q.get('view') === 'difference',
    four: q.get('order') === '4',
    k,
  }
}

export function url(p: Position, lang: string) {
  const { c, idx, k, four } = p
  const url = new URL(location.href)
  url.hash = ''
  url.search = new URLSearchParams({
    study: 'airframes',
    airframe: c.id,
    axis: axisOf(c, idx),
    station: String(idx),
    component: k,
    order: four ? '4' : '10',
    lang,
    ...(subdivided(c) ? { mesh: 'refined' } : {}),
    ...(subdivided(c) && p.changes ? { view: 'difference' } : {}),
  }).toString()
  return url.href
}

export async function open(c: Case, signal: AbortSignal): Promise<Data> {
  const base = original(c)
  const folder = subdivided(c) ? 'refined' : 'airframes'
  const [info, compressed, earlier] = await Promise.all([
    readArtifact(folder, c.report, signal),
    readArtifact(folder, c.view, signal),
    folder === 'refined' ? open(base, signal) : undefined,
  ])
  const parent = earlier?.report
  const report = JSON.parse(new TextDecoder().decode(info)) as Report
  const bytes = await inflate(compressed)
  const [code, version, n, f, nt, nodes] = new Uint32Array(bytes, 0, 8)
  if (
    code !== 0x31534641 ||
    version !== 1 ||
    report.id !== c.id ||
    (parent &&
      (report.transfer?.parentSHA256 !== base.report.sha256 ||
        parent.id !== c.id ||
        parent.rows.length !== c.count ||
        parent.rows.some(
          (row, i) =>
            row.stationM !== report.rows[i].stationM ||
            row.axis !== report.rows[i].axis ||
            row.side !== report.rows[i].side,
        ))) ||
    nodes !== c.nodes ||
    report.rows.length !== c.count ||
    !n ||
    n > nodes ||
    !f ||
    !nt ||
    report.rows.reduce((a, r) => a + r.triangles, 0) !== nt ||
    bytes.byteLength !== 32 + 40 * n + 12 * f + 32 * nt
  )
    throw Error('layout')
  let i = 32 + 4 * n
  const panels = new Uint32Array(bytes, i, 3 * f)
  i += 12 * f
  if (!panels.every((j) => j < n)) throw Error('faces')
  function take(n: number) {
    const x = new Float32Array(bytes, i, n)
    i += n * 4
    return x
  }
  const view = {
    panels,
    xyz: take(3 * n),
    u4: take(3 * n),
    u10: take(3 * n),
    tiles: take(6 * nt),
    s4: take(nt),
    s10: take(nt),
  }
  for (const a of [view.s4, view.s10]) for (let k = 0; k < a.length; k++) a[k] *= 1e6
  const delta = earlier ? differences(earlier.view, view) : undefined
  return { spec: c, report, view, parent, delta }
}
