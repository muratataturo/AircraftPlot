import { useMemo, useRef, useState, useEffect } from 'react'
import { Download, ArrowUpRight } from 'lucide-react'
import type { Translator, Locale } from '../common'
import study from '../generated/flutter.json'
import { Wing } from './volume/flutter/Wing'
import { Checks, Resolution } from './volume/flutter/Checks'
import { Design, keys } from './volume/flutter/Design'
import { Branches } from './volume/flutter/Branches'
import { ref, folder, direct, load, type Results } from './volume/flutter/data'
import { solve, standard, lower, upper, type Inputs } from './volume/flutter/solve'
import './volume/flutter/wing.css'

type Props = { t: Translator; lang: Locale; app: string }
const modes = ['design', 'sweep', 'pressure'] as const
type State = {
  tab: (typeof modes)[number]
  branch: number
  step: number
  field: 'hz' | 'growth'
  inputs: Inputs
}
const query = new URLSearchParams(location.search)
const active = query.get('study') === 'flutter'
function numeric(k: string, lo: number, hi: number, defaultValue: number) {
  const v = Number(query.get(k))
  return active && query.has(k) && v >= lo && v <= hi && Number.isInteger(v) ? v : defaultValue
}
const branch = numeric('branch', 1, 20, ref.branch)
const initial: State = {
  tab: modes.find((v) => active && query.get('wing') === v) ?? 'design',
  branch,
  step: numeric('point', 0, study.analysis.lengths[branch - 1] - 1, ref.bracket[1]),
  field: active && query.get('trace') === 'hz' ? 'hz' : 'growth',
  inputs: standard.map((defaultValue, i) => {
    const scale = i === 3 ? 1000 : 200
    const k = keys[i],
      v = Math.round((Number(query.get(k)) * scale) / 100)
    return active &&
      query.has(k) &&
      v >= Math.round(lower[i] * scale) &&
      v <= Math.round(upper[i] * scale)
      ? v / scale
      : defaultValue
  }) as Inputs,
}

function Experiment({ data, t, lang }: { data: Results; t: Translator; lang: Locale }) {
  const [state, update] = useState(initial)
  const { inputs, step, branch, tab, field } = state
  const air = tab === 'pressure',
    sweep = tab === 'sweep'
  const path = data.paths[branch - 1],
    point = path[step]
  const result = useMemo(() => {
    try {
      return solve(data.design, inputs)
    } catch {
      return undefined
    }
  }, [data, inputs])
  const motion = useMemo(
    () =>
      air
        ? undefined
        : sweep
          ? data.coefficients.subarray(point.index * 40, (point.index + 1) * 40)
          : result?.u,
    [air, sweep, data, point, result],
  )
  const frequency = air ? direct.frequencyHz : sweep ? point.hz : result?.frequencyHz
  const change = (partial: Partial<State>) => {
    const next = { ...state, ...partial }
    next.step = Math.min(next.step, study.analysis.lengths[next.branch - 1] - 1)
    update(next)
    const url = new URLSearchParams({ study: 'flutter', lang, wing: next.tab })
    if (next.tab === 'sweep') {
      url.set('branch', String(next.branch))
      url.set('point', String(next.step))
      url.set('trace', next.field)
    }
    keys.forEach((key, i) => {
      if (next.inputs[i] !== standard[i])
        url.set(key, String(Number((100 * next.inputs[i]).toFixed(3))))
    })
    history.replaceState(history.state, '', '?' + url + location.hash)
  }
  return (
    <>
      <div className="fl-tabs" role="group" aria-label={t('主翼の解析', 'Wing analysis')}>
        {modes.map((v, i) => (
          <button
            key={v}
            type="button"
            aria-pressed={tab === v}
            data-fl-tab={v}
            onClick={() => change({ tab: v })}
          >
            {
              [
                t('設計を変える', 'Design'),
                t('動圧を追う', 'Pressure sweep'),
                t('圧力分布', 'Pressure field'),
              ][i]
            }
          </button>
        ))}
      </div>
      <div className="fl-body">
        <div>
          {frequency !== undefined && (
            <Wing key={tab} t={t} data={data} air={air} u={motion} frequency={frequency} />
          )}
          <p className="ex-crm-note">
            {air
              ? t(
                  '基準設計の右主翼。色は下面と上面の圧力差です。',
                  'Reference right wing. Colors show lower minus upper pressure.',
                )
              : sweep
                ? t(
                    '基準設計の20モードを動圧ゼロから追跡。振動数順の番号は無風時のものです。',
                    'Track 20 modes from zero pressure on the reference design. Numbers follow their dry frequencies.',
                  )
                : t(
                    '右主翼の翼箱を表示しています。設計変更後も基準設計で見つけた振動を追い、増幅に転じる動圧を解き直します。',
                    'This is the right wingbox. The calculation follows the same vibration as the design changes and solves for the pressure at which it starts growing.',
                  )}
          </p>
        </div>
        {air ? (
          <Resolution t={t} />
        ) : sweep ? (
          <Branches
            t={t}
            branch={branch}
            point={point}
            path={path}
            field={field}
            onChange={(branch, step, field) => change({ branch, step, field })}
          />
        ) : (
          <Design t={t} inputs={inputs} result={result} change={(inputs) => change({ inputs })} />
        )}
      </div>
    </>
  )
}

export function FlutterExample({ t, app, lang }: Props) {
  const panel = useRef<HTMLElement>(null)
  const [live, start] = useState(active)
  const [data, set] = useState<Results>()
  const [failed, fail] = useState(false)
  const [retry, again] = useState(0)
  useEffect(() => {
    if (live) return
    const observer = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) start(true)
    })
    observer.observe(panel.current!)
    return () => observer.disconnect()
  }, [live])
  useEffect(() => {
    if (!live) return
    const controller = new AbortController()
    fail(false)
    load(controller.signal)
      .then((v) => {
        if (!controller.signal.aborted) set(v)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [live, retry])
  const repo = 'https://github.com/muratataturo/' + app
  return (
    <section className="ex-crm fl" data-research="flutter" ref={panel} aria-labelledby="fl-title">
      <div>
        <small>NASA CRM V15 · M 0.85 · DLM + FEM</small>
        <h2 id="fl-title">
          {t(
            '板厚と質量でフラッターの境界はどう動く？',
            'How do gauge and mass shift flutter onset?',
          )}
        </h2>
        <p>
          {t(
            '空気力が振動を強めると、揺れが収まらなくなります。基準設計では、無風時の2次モードを追うと約54.88 kPaで減衰から増幅に変わります。',
            'Aerodynamic loads can feed energy into a vibration. The branch that starts at the second dry mode changes from decay to growth near 54.88 kPa in the reference design.',
          )}
        </p>
      </div>
      {data ? (
        <Experiment data={data} t={t} lang={lang} />
      ) : (
        <div className="fl-placeholder">
          {failed ? (
            <button type="button" onClick={() => again(retry + 1)}>
              {t('データを再取得', 'Retry download')}
            </button>
          ) : (
            <span role="status">
              {t('主翼と空気力のデータを読み込み中…', 'Loading wing and pressure data…')}
            </span>
          )}
        </div>
      )}
      <p className="ex-crm-note">
        {t(
          '対称な片翼モデルで速度を289.25 m/sに固定し、空気密度を変えた計算です。線形の空気力モデルは衝撃波や剝離を扱いません。結果は設計比較用で、飛行限界を示すものではありません。',
          'The symmetric half-wing study varies density at a fixed 289.25 m/s. Linear potential flow omits shocks and separation. Use this for design comparisons only. It cannot establish flight limits.',
        )}
      </p>
      <Checks t={t} />
      <div className="ex-research-files">
        <a href={folder + 'tracks.csv'} download="flutter.csv" data-fl-csv>
          <Download />
          {t('全4,915点', 'All 4,915 samples')} · CSV
        </a>
        <a href={folder + 'study.json'} download="flutter.json">
          <Download />
          {t('比較結果', 'Study')} · JSON
        </a>
        <a href={repo + '/releases/download/v1.9.0/flutter.zip'} data-fl-zip>
          <Download />
          {t('振動モードと圧力', 'Modes and pressure')} · NPZ + VTK
        </a>
        <a href={repo + '/tree/master/examples/volume/flutter'}>
          {t('計算手順', 'Method')}
          <ArrowUpRight />
        </a>
        <a href="https://commonresearchmodel.larc.nasa.gov/fem-file/wingbox-fem-files/">
          {t('NASAの入力', 'NASA inputs')}
          <ArrowUpRight />
        </a>
      </div>
    </section>
  )
}
