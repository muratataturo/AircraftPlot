import { useEffect, useRef, useState } from 'react'
import { Download, Play, Square, RotateCcw, Link2 } from 'lucide-react'
import type { Translator } from '../../common'
import index from '../../generated/quadratic-index.json'
import { readArtifact } from '../artifacts'
import {
  format,
  report,
  type Options,
  type Step,
  type Study,
  type Result,
  type Reply,
} from './model'

type Props = {
  url: string
  t: Translator
  rows: Study['rows']
  result?: Result
  done: (result: Result) => void
}
const defaults: Options = { factor: 1, young: 70, rule: 4 }

const loads = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3]
const moduli = [35, 50, 70, 85, 110, 140, 175, 210]
function initial(): Options {
  const q = new URLSearchParams(location.search)
  if (q.get('study') !== 'quadratic') return defaults
  const factor = Number(q.get('load')),
    young = Number(q.get('young'))
  return {
    factor: loads.includes(factor) ? factor : 1,
    young: moduli.includes(young) ? young : 70,
    rule: q.get('rule') === '14' ? 14 : 4,
  }
}

export function download(name: string, value: ArrayBuffer | string) {
  const url = URL.createObjectURL(
    new Blob([value], {
      type: name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/octet-stream',
    }),
  )
  const link = document.createElement('a')
  link.download = name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 20000)
}

export function Recompute({ url, t, rows, result, done }: Props) {
  const [settings, change] = useState(initial)
  const [sharing, share] = useState(false)
  const address = new URL(url)
  address.searchParams.set('load', String(settings.factor))
  address.searchParams.set('young', String(settings.young))
  address.searchParams.set('rule', String(settings.rule))
  const [state, set] = useState<'idle' | 'loading' | 'running' | 'complete' | 'error' | 'stopped'>(
    'idle',
  )
  const [step, progress] = useState<Step>()
  const ctl = useRef<{ abort: AbortController; worker?: Worker } | undefined>(undefined)
  const [failure, warn] = useState('')
  const busy = state === 'running' || state === 'loading'
  const stop = () => {
    const active = ctl.current
    ctl.current = undefined
    active?.abort.abort()
    active?.worker?.terminate()
  }
  const onFinished = useRef(done)
  useEffect(() => {
    onFinished.current = done
  }, [done])
  useEffect(() => () => stop(), [])
  const begin = async () => {
    if (ctl.current) return
    const abort = new AbortController()
    ctl.current = { abort }
    const { signal } = abort
    const failed = (why: string) => {
      if (signal.aborted) return
      stop()
      set('error')
      warn(why)
    }
    set('loading')
    progress(undefined)
    try {
      const [wasm, model] = await Promise.all([
        readArtifact('quadratic', index.quadratic, signal),
        readArtifact('quadratic', index.model, signal),
      ])
      if (signal.aborted) return
      const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
      ctl.current = { abort, worker }
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (signal.aborted) return
        if ('step' in data) {
          progress(data.step)
          return
        }
        if ('error' in data) {
          failed(data.error)
          return
        }
        stop()
        onFinished.current(data.result)
        set('complete')
      }
      worker.onerror = (e) => {
        e.preventDefault()
        failed('worker')
      }
      worker.onmessageerror = () => failed('transfer')
      set('running')
      worker.postMessage({ wasm, model, settings, rows }, [wasm, model])
    } catch {
      failed('fetch')
    }
  }
  const configure = (next: Partial<Options>) => {
    change({ ...settings, ...next })
    if (!busy) set('idle')
  }
  const steps = step && (
    <span data-q-step>
      Newton {step.newton} · PCG {step.iterations} · {t('相対残差', 'Relative residual')}{' '}
      {step.relative.toExponential(2)}
    </span>
  )
  return (
    <div className="q-lab" data-q-lab>
      <h3>{t('条件を変えて全幅を解く', 'Solve the full span here')}</h3>
      <p>
        {t(
          '保存した空気力を一律に拡大・縮小し、TET10で静的な釣り合いを解き直します。気流は再計算しません。',
          'Scale all saved aerodynamic loads together and solve TET10 static equilibrium again. The flow stays fixed.',
        )}
      </p>
      <div className="q-knobs">
        <label>
          {t('荷重倍率', 'Load factor')}
          <select
            data-q-factor
            value={settings.factor}
            disabled={busy}
            onChange={(e) => configure({ factor: +e.target.value })}
          >
            {loads.map((x) => (
              <option value={x} key={x}>
                × {x.toFixed(2)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('ヤング率', 'Young’s modulus')}
          <select
            data-q-young
            value={settings.young}
            disabled={busy}
            onChange={(e) => configure({ young: +e.target.value })}
          >
            {moduli.map((x) => (
              <option value={x} key={x}>
                {x} GPa
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('要素の積分点', 'Volume integration')}
          <select
            data-q-rule
            value={settings.rule}
            disabled={busy}
            onChange={(e) => configure({ rule: +e.target.value as 4 | 14 })}
          >
            {[4, 14].map((x) => (
              <option value={x} key={x}>
                {x}
                {t('点', ' points')}
              </option>
            ))}
          </select>
        </label>
        <div className="q-buttons">
          {busy ? (
            <button
              data-q-stop
              onClick={() => {
                stop()
                set('stopped')
              }}
            >
              <Square />
              {t('停止', 'Stop')}
            </button>
          ) : (
            <button className="q-run" data-q-run onClick={begin}>
              <Play />
              {t('計算する', 'Run solver')}
            </button>
          )}
          <button
            data-q-reset
            onClick={() => configure(defaults)}
            disabled={busy}
            title={t('条件を初期値に戻す', 'Restore inputs')}
          >
            <RotateCcw />
            {t('初期値', 'Reset')}
          </button>
          <button aria-expanded={sharing} data-q-share onClick={() => share(!sharing)}>
            <Link2 />
            {t('条件のリンク', 'Link to inputs')}
          </button>
        </div>
      </div>
      {sharing && (
        <input
          data-q-url
          aria-label={t('再計算の条件を開くURL', 'Run settings URL')}
          readOnly
          value={address.href}
          onFocus={(e) => e.target.select()}
        />
      )}
      <p className="q-note">
        {t(
          'この端末で実行 · 入力約4.3 MB、ソルバー約241 MiBに加えて表示用メモリが必要です。数十秒から数分かかります。',
          'Runs on this device. Allow 4.3 MB for input and 241 MiB for the solver, plus display memory. Expect tens of seconds to several minutes.',
        )}
      </p>
      <div role="status" data-q-status>
        {busy && (
          <div className="q-progress">
            <span />
            {state === 'loading'
              ? t('モデルの取得と照合中…', 'Fetching and verifying model…')
              : steps || t('剛性行列を組み立て中…', 'Assembling stiffness matrix…')}
          </div>
        )}
        {state === 'stopped' &&
          t(
            '停止しました。途中の値は採用していません。',
            'Stopped. Partial results were discarded.',
          )}
        {state === 'error' && (
          <span>
            {failure === 'fetch'
              ? t(
                  '入力を読み込めません。接続を確認して再試行してください。',
                  'Could not verify inputs. Check your connection and retry.',
                )
              : t(
                  '解を取得できません。端末の空きメモリや入力条件を確認してください。',
                  'No solution returned. Check memory and input settings.',
                )}{' '}
            ({failure})
          </span>
        )}
        {state === 'complete' &&
          t(
            '計算が収束しました。上の図を更新しました。',
            'Converged. The plots above are updated.',
          )}
      </div>
      {result && (
        <div className="q-answer">
          <strong data-q-result>
            {t('直近の計算', 'Last run')} · {format(result.peakMm, 5)} mm
          </strong>
          <span>
            ×{result.settings.factor} · {result.settings.young} GPa · {result.settings.rule}
            {t('点', ' points')} · Newton {result.stats.newton} · PCG {result.stats.iterations} ·{' '}
            {t('残差', 'Residual')} {result.stats.relative.toExponential(2)}
          </span>
          <div className="q-buttons">
            <button data-q-vtk onClick={() => download('crm-tet10.vtk', result.vtk)}>
              {t('節点の変位と反力', 'Displacement and reactions')} VTK <Download />
            </button>
            <button
              data-q-csv
              onClick={() => download('crm-tet10.csv', report(result.cuts, rows, result.settings))}
            >
              {t('18断面', '18 sections')} CSV <Download />
            </button>
            <button
              data-q-log
              onClick={() =>
                download(
                  'crm-solver.json',
                  JSON.stringify(
                    {
                      settings: result.settings,
                      history: result.history,
                      peakMm: result.peakMm,
                      atM: result.atM,
                    },
                    null,
                    2,
                  ),
                )
              }
            >
              {t('収束履歴', 'Solver history')} <Download />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
