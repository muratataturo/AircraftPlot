import type { Translator } from '../../common'
import { Aircraft, Section } from '../quadratic/Panels'
import {
  components,
  defect,
  format,
  type Component,
  type Cut,
  type SavedCut,
} from '../quadratic/model'
import type { PlanePair } from './planes'
import type { Surface } from './lab'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import '../quadratic/study.css'
import './airframes.css'

export type CompareRow = PlanePair & { fourteen?: SavedCut }
export type CompareField = Surface & { tiles: Float32Array; s4: Float32Array; s10: Float32Array }
export function value(n: number) {
  if (!n) return '0'
  if (Math.abs(n) < 0.001) return n.toExponential(2)
  return format(n, Math.abs(n) < 1 ? 5 : Math.abs(n) < 100 ? 3 : 2)
}
export const unit = (k: Component) => (k.startsWith('F') ? 'N' : 'N·m')
export const caption = (k: Component) => k.slice(0, 2)
function line(name: string, cut: Cut, k: Component, active: boolean) {
  const delta = defect(cut, k)
  return (
    <tr key={name} className={active ? 'af-focus' : ''}>
      <th scope="row">{name}</th>
      <td>{value(cut.external[k])}</td>
      <td>{value(cut.fromPlane[k])}</td>
      <td>{value(delta)}</td>
    </tr>
  )
}
export function planeTable(rows: CompareRow[], rule: number) {
  const axes = [
    'axis',
    'station_m',
    'side',
    'nodes_per_tet',
    'volume_points',
    'area_m2',
    'origin_x_m',
    'origin_y_m',
    'origin_z_m',
    'mean_ux_m',
    'mean_uy_m',
    'mean_uz_m',
  ]
  const fields = ['external', 'fromPlane', 'difference']
  const head = axes.concat(fields.flatMap((f) => components.map((k) => f + '_' + k)))
  const records = rows.flatMap((r) =>
    [r.tet4, r.tet10].map((c, n) => [
      r.axis,
      r.stationM,
      r.side,
      n ? 10 : 4,
      n ? rule : 1,
      c.areaM2,
      ...c.originM,
      ...c.meanDisplacementM,
      ...components.map((k) => c.external[k]),
      ...components.map((k) => c.fromPlane[k]),
      ...components.map((k) => defect(c, k)),
    ]),
  )
  return [head, ...records].map((r) => r.join(',')).join('\n') + '\n'
}

export function Order({
  four,
  choose,
  t,
}: {
  four: boolean
  choose: (v: boolean) => void
  t: Translator
}) {
  return (
    <div
      className="q-buttons af-order"
      role="group"
      aria-label={t('要素の節点数', 'Nodes per element')}
    >
      <button data-af-four aria-pressed={four} onClick={() => choose(true)}>
        TET4
      </button>
      <button data-af-ten aria-pressed={!four} onClick={() => choose(false)}>
        TET10
      </button>
    </div>
  )
}

type Props = {
  t: Translator
  rows: CompareRow[]
  index: number
  view: CompareField
  limit: number
  difference?: Float32Array
  four: boolean
  select: (index: number, coordinate: number) => void
  component: Component
  change: (k: Component) => void
}
export function Compare({
  t,
  rows,
  index,
  view,
  limit,
  difference,
  four,
  select,
  component: k,
  change,
}: Props) {
  const r = rows[index]
  const cut = four ? r.tet4 : r.tet10
  const [expanded, show] = useState(false)
  const averaged = cut.meanDisplacementM
  const labels = [
    t('表面の外力', 'Clipped load'),
    t('断面の応力から', 'Stress integral'),
    t('差', 'Difference'),
  ]
  return (
    <div className="af-compare" data-af-plane={r.axis} data-af-position={r.stationM}>
      <div className="af-plots">
        <Aircraft
          v={view}
          u={four ? view.u4 : view.u10}
          rows={rows}
          idx={index}
          t={t}
          select={select}
          limit={limit}
          difference={difference}
        />
        <Section
          v={view}
          stress={four ? view.s4 : view.s10}
          other={four ? view.s10 : view.s4}
          rows={rows}
          idx={index}
          t={t}
          cut={cut}
        />
      </div>
      <div className="af-check">
        <div className="q-line">
          <h3>{t('断面を伝わる力とモーメント', 'Loads carried through the cut')}</h3>
          <div className="q-buttons" role="group" aria-label={t('荷重成分', 'Load component')}>
            {components.map((c) => (
              <button
                key={c}
                data-af-component={c}
                aria-pressed={c === k}
                onClick={() => change(c)}
              >
                {caption(c)}
              </button>
            ))}
          </div>
        </div>
        <div
          className="af-table"
          tabIndex={0}
          role="region"
          aria-label={t('断面力を比較', 'Section loads')}
        >
          <table data-af-result={k}>
            <thead>
              <tr>
                <th scope="col">
                  {caption(k)} · {unit(k)}
                </th>
                {labels.map((l) => (
                  <th key={l} scope="col">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {line('TET4', r.tet4, k, four)}
              {line('TET10', r.tet10, k, !four)}
              {r.fourteen && line(t('TET10 · 14点', 'TET10 · 14 pt'), r.fourteen, k, false)}
            </tbody>
          </table>
        </div>
        <p className="q-note">
          {t(
            '差は断面応力から求めた値から、切断面の外側の荷重を引いたものです。複数の部品を横切る場合は合算します。',
            'Difference is the stress integral minus the load on the selected side. A cut through multiple parts sums all of them.',
          )}
        </p>
        <button className="af-expand" aria-expanded={expanded} onClick={() => show(!expanded)}>
          <ChevronDown />
          {t('基準点と6成分を確認', 'Reference point and all six components')}
        </button>
        {expanded && (
          <div className="af-detail">
            <p>
              {four ? 'TET4' : 'TET10'} · {t('モーメント原点', 'Moment origin')} (
              {cut.originM.map((n) => format(n, 5)).join(', ')}) m ·{' '}
              {t('平均変位', 'Mean displacement')} ({averaged.map((n) => value(n * 1e3)).join(', ')}
              ) mm
            </p>
            <div
              className="af-table"
              role="region"
              tabIndex={0}
              aria-label={t('6成分の比較', 'Six-component comparison')}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t('成分', 'Axis')}</th>
                    {labels.map((l) => (
                      <th key={l} scope="col">
                        {l}
                      </th>
                    ))}
                    {'fromNodes' in cut && <th scope="col">{t('節点の差', 'Nodal gap')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {components.map((c) => (
                    <tr key={c} className={c === k ? 'af-focus' : ''}>
                      <th scope="row">
                        {caption(c)} · {unit(c)}
                      </th>
                      <td>{value(cut.external[c])}</td>
                      <td>{value(cut.fromPlane[c])}</td>
                      <td>{value(defect(cut, c))}</td>
                      {'fromNodes' in cut && (
                        <td>
                          {value(
                            (cut as SavedCut).fromNodes[c] - (cut as SavedCut).externalAtNodes[c],
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {'fromNodes' in cut && (
              <p className="q-note">
                {t(
                  '節点の差は、断面を横切る要素が外側の節点に伝える力と、その節点への等価外力との差です。断面応力を積分した差とは別の検査です。',
                  'The nodal gap compares crossing-element forces at the outer nodes with equivalent applied nodal forces. This is a separate check from the direct stress integral.',
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
