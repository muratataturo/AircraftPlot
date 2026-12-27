import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Link2 } from 'lucide-react'
import type { Locale } from '../../common'
import type { T } from '../types'
import { Flow } from './Flow'
import { Grids } from './Grids'
import { Profiles } from './Profiles'
import {
  initial,
  active,
  link,
  useBytes,
  dataset,
  type Data,
  type Selection,
  type Mode,
} from './data'
import './wake.css'

const Live = lazy(async () => ({ default: (await import('./Live')).Live }))
const Structure = lazy(async () => ({ default: (await import('./Structure')).Structure }))

type Props = { t: T; app: string; lang: Locale }

export function WakeExample({ t, app, lang }: Props) {
  const [c, select] = useState(initial)
  const [visible, reveal] = useState(active)
  const root = useRef<HTMLElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const { bytes, error, retry } = useBytes(visible ? dataset : undefined)
  const data = useMemo(
    () => (bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Data) : undefined),
    [bytes],
  )
  const [copied, done] = useState(false)
  const [manual, prompt] = useState('')
  useEffect(() => {
    if (visible || !root.current) return
    const io = new IntersectionObserver(
      (items) => {
        if (items.some((v) => v.isIntersecting)) reveal(true)
      },
      { rootMargin: '180px 0px' },
    )
    io.observe(root.current)
    return () => io.disconnect()
  }, [visible])
  useEffect(() => () => clearTimeout(timer.current), [])
  const set = (patch: Partial<Selection>) => {
    const next = { ...c, ...patch }
    select(next)
    reveal(true)
    done(false)
    prompt('')
    clearTimeout(timer.current)
    const address = link(next)
    const start = location.href
    const write = () => {
      if (location.href === start) history.replaceState(null, '', address)
    }
    if (patch.x !== undefined || patch.y !== undefined || patch.station !== undefined)
      timer.current = window.setTimeout(write, 140)
    else write()
  }
  const modes: [Mode, string][] = [
    ['live', t('自分で解く', 'Run CFD')],
    ['flow', t('3D流れ場', 'Flow field')],
    ['profiles', t('論文と比較', 'Measurements')],
    ['structure', t('電池と構造解析', 'Battery + FEM')],
    ['grids', t('計算条件の影響', 'Sensitivity')],
  ]
  const loading = (
    <div className="wk-wait" role="status">
      {error ? (
        <button data-wake-retry onClick={retry}>
          {t('データ取得に失敗。再試行', 'Retry loading data')}
        </button>
      ) : (
        t('計算結果を読み込んでいます…', 'Loading the study…')
      )}
    </div>
  )
  const props = data ? { t, c, set, lang, data } : undefined
  return (
    <section
      data-research="wake"
      className="ex-crm ex-wake"
      ref={root}
      aria-labelledby="wake-title"
    >
      <div className="wk-heading">
        <div>
          <small>HOVER · 3D CFD / FEM</small>
          <h2 id="wake-title">
            {t('ローターの後流と機体への荷重', 'Rotor wakes and airframe loads')}
          </h2>
        </div>
        <div className="wk-group">
          {modes.map(([key, label]) => (
            <button
              key={key}
              data-wake-tab={key}
              aria-pressed={c.mode === key}
              onClick={() => set({ mode: key })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!props ? (
        loading
      ) : (
        <Suspense fallback={loading}>
          {c.mode === 'live' ? (
            <Live {...props} />
          ) : c.mode === 'flow' ? (
            <Flow {...props} />
          ) : c.mode === 'profiles' ? (
            <Profiles {...props} />
          ) : c.mode === 'grids' ? (
            <Grids {...props} />
          ) : (
            <Structure {...props} />
          )}
        </Suspense>
      )}
      <div className="ex-crm-links">
        <a href={data?.reference.source ?? 'https://arxiv.org/abs/2403.13321v3'}>
          Bauersfeld et al. ↗
        </a>
        <a href="./wake/probes.csv" data-wake-probes download>
          <Download />
          {t('測定点', 'Probes')} CSV
        </a>
        <a href="./wake/aircraft.csv" data-wake-airframes download>
          <Download />
          {t('設計比較', 'Designs')} CSV
        </a>
        <a href="./wake/examples.zip" data-wake-zip download>
          <Download />
          {t('26件の設計入力', '26 design inputs')} ZIP
        </a>
        <a href={'https://github.com/muratataturo/' + app + '/tree/master/examples/wake'}>
          {t('計算法と再現手順', 'Method and replication')} ↗
        </a>
        <button
          data-wake-share
          onClick={() => {
            const url = link(c).href
            if (navigator.clipboard?.writeText)
              void navigator.clipboard
                .writeText(url)
                .then(() => done(true))
                .catch(() => prompt(url))
            else prompt(url)
          }}
        >
          <Link2 size={14} />
          {copied ? t('コピーしました', 'Copied') : t('この条件を共有', 'Share settings')}
        </button>
      </div>
      {manual && (
        <input
          readOnly
          aria-label={t('共有用URL', 'Share URL')}
          value={manual}
          onFocus={(e) => e.target.select()}
        />
      )}
      <p className="ex-crm-note">
        {t(
          '4つの円板で推力を表す非圧縮流の近似です。翼の回転、旋回流、地面効果、同軸ローター間の干渉は解像していません。',
          'This incompressible approximation uses four actuator disks. It omits blade rotation, swirl, ground effect and interaction between stacked rotors.',
        )}
      </p>
    </section>
  )
}
