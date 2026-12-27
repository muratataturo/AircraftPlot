import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link2 } from 'lucide-react'
import type { T } from '../types'
import { active, initial, share, type State, type View } from './data'
import './wing.css'
const Lab = lazy(() => import('./Lab'))
const Dynamic = lazy(() => import('./Dynamic'))
export function S10({ app, t }: { app: string; t: T }) {
  const [c, select] = useState(initial)
  const [loaded, start] = useState(active)
  const [copied, mark] = useState('')
  const parent = useRef<HTMLElement>(null)
  useEffect(() => {
    if (loaded || !parent.current) return
    const io = new IntersectionObserver(
      (items) => {
        if (items.some((r) => r.isIntersecting)) start(true)
      },
      { rootMargin: '240px 0px' },
    )
    io.observe(parent.current)
    return () => io.disconnect()
  }, [loaded])
  const set = (change: Partial<State>) => {
    const reset = change.run !== undefined && change.run !== c.run
    const next = { ...c, ...(reset ? { station: -1, channel: -1, period: -1 } : {}), ...change }
    start(true)
    mark('')
    select(next)
    try {
      history.replaceState(null, '', share(next))
    } catch {
      /* Share still uses the latest values. */
    }
  }
  const controls: [View, string][] = [
    ['wind', t('風洞と比較', 'Wind tunnel')],
    ['strain', t('桁のひずみ', 'Strain')],
    ['ground', t('地上振動', 'Ground test')],
    ['vibration', t('風を受けた振動', 'In-flow modes')],
    ['onset', t('フラッター試験', 'Flutter tests')],
    ['signals', t('センサー解析', 'Sensors')],
    ['motion', t('実測の動き', 'Motion capture')],
    ['design', t('桁を設計', 'Design a spar')],
  ]
  const waiting = (
    <div className="s10-loading" role="status">
      {t('翼と風洞のデータを読み込み中…', 'Loading wing and tunnel records…')}
    </div>
  )
  const save = async () => {
    const address = share(c).href
    try {
      await navigator.clipboard.writeText(address)
      mark('ok')
    } catch {
      mark(address)
    }
  }
  return (
    <section className="ex-crm s10" data-research="s10" ref={parent} aria-labelledby="s10-title">
      <div className="s10-headline">
        <div>
          <small>S10 · PAZY WING &nbsp; / &nbsp; TECHNION 2026</small>
          <h2 id="s10-title">
            {t('風を受けた翼はどこまでたわむ？', 'How far does a flexible wing bend?')}
          </h2>
        </div>
        <button onClick={save} data-s10-share>
          <Link2 size={15} />
          {copied === 'ok' ? t('コピーしました', 'Copied') : t('この条件を共有', 'Share setup')}
        </button>
      </div>
      {copied && copied !== 'ok' && (
        <input
          aria-label={t('共有用URL', 'Share link')}
          readOnly
          value={copied}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      <div
        className="s10-choice s10-tabs"
        role="group"
        aria-label={t('S10の実験と設計', 'S10 experiments and design')}
      >
        {controls.map(([view, title]) => (
          <button
            key={view}
            data-s10-tab={view}
            aria-pressed={c.view === view}
            onClick={() => set({ view, field: view === 'strain' ? 'axial' : 'shape' })}
          >
            {title}
          </button>
        ))}
      </div>
      {!loaded ? (
        waiting
      ) : (
        <Suspense fallback={waiting}>
          {c.view === 'onset' || c.view === 'motion' || c.view === 'signals' ? (
            <Dynamic {...{ app, t, c, set }} />
          ) : (
            <Lab {...{ app, t, c, set }} />
          )}
        </Suspense>
      )}
    </section>
  )
}
