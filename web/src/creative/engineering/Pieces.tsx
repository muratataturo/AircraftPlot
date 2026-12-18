import { type ReactNode } from 'react'
import { ArrowUpRight, TriangleAlert, ArrowRight } from 'lucide-react'
import { fmt, reason } from './format'
import type { T } from '../types'
import type { ViewProps } from './types'

export type Stat = [
  label: string,
  value: number | null | string,
  unit?: string,
  warning?: boolean,
  digits?: number,
]
export function Stats({ items }: { items: Stat[] }) {
  return (
    <dl className="en-stats">
      {items.map(([label, value, unit, warning, digits]) => (
        <div key={label} className={warning ? 'is-warning' : ''}>
          <dt>{label}</dt>
          <dd>
            {typeof value === 'string' ? value : fmt(value, digits)}
            {unit && <small> {unit}</small>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
export function Notice({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  return (
    <div className={'en-notice' + (warning ? ' is-warning' : '')}>
      {warning && <TriangleAlert />}
      <div>{children}</div>
    </div>
  )
}
export function Missing({ state, p }: { state: string; p: ViewProps }) {
  const { t, go, update, draft } = p
  const structure = ['section', 'pod', 'singular'].includes(state)
  const power = ['fuel', 'unpowered'].includes(state)
  const manual = ['domain', 'empty'].includes(state)
  return (
    <div className="en-missing" data-reason={state}>
      <Notice warning>{reason(state, t)}</Notice>
      <div className="en-options">
        {power && (
          <button onClick={() => update({ profile: 'electric' })}>
            {t('電動化を仮定する', 'Try an electric conversion')} <ArrowRight />
          </button>
        )}
        {manual && (
          <button onClick={() => go('mission')}>
            {t('区間を編集', 'Edit the duty cycle')} <ArrowRight />
          </button>
        )}
        {structure && (
          <button onClick={() => go('structure')}>
            {t('断面と荷重を確認', 'Review section and loads')} <ArrowRight />
          </button>
        )}
        {state === 'noWing' && (
          <button onClick={() => go('plasticity')}>
            {t('材料試験を開く', 'Open material test')}
            <ArrowRight />
          </button>
        )}
        {draft.id !== 'evlift' && (
          <a
            href={
              './?creative=evlift&show=engineering&module=battery&preset=evlift&lang=' +
              t('ja', 'en')
            }
            target="_blank"
            rel="noreferrer"
          >
            {t('eVTOL の解析例', 'eVTOL example')}
            <ArrowUpRight />
          </a>
        )}
      </div>
    </div>
  )
}
export function Panel({
  title,
  tools,
  children,
}: {
  title: string
  tools?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="en-panel">
      <div className="en-panel-head">
        <h3>{title}</h3>
        {tools}
      </div>
      {children}
    </section>
  )
}
export function Pick<T extends string>({
  value,
  set,
  items,
}: {
  value: T
  set: (x: T) => void
  items: [T, string][]
}) {
  return (
    <div className="en-picker">
      {items.map(([k, label]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}>
          {label}
        </button>
      ))}
    </div>
  )
}
export function Table({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) {
  return (
    <div className="en-table" tabIndex={0} role="region" aria-label={headers.join(' · ')}>
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) =>
                j === 0 ? (
                  <th scope="row" key={j}>
                    {v}
                  </th>
                ) : (
                  <td key={j}>{v}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Reference({
  t,
  href,
  name,
  children,
}: {
  t: T
  href: string
  name: string
  children: ReactNode
}) {
  return (
    <div className="en-reference">
      <p>{children}</p>
      <a href={href} target="_blank" rel="noreferrer">
        {t('参考資料', 'Reference')} · {name}
        <ArrowUpRight />
      </a>
    </div>
  )
}
