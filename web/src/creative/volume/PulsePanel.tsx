import { useEffect, useRef, useState } from 'react'
import type { T } from '../types'
import { PulseField } from './PulseField'
import { surfacePatch, transient, wallLoad, type Patch, type Transient } from './pulse'
import { viscousStudies } from './viscous'
import type { Modes } from './modes'
import './pulse.css'

type Props = { out: Modes; t: T; linked: boolean }
const ranges = {
  width: [0.0001, 1e6],
  end: [0.0001, 1e6],
  height: [-2000, 2000],
  damping: [0, 50],
  newtons: [-1e9, 1e9],
  x: [0, 100],
  y: [-100, 100],
  z: [0, 100],
  radius: [1, 100],
}
type Field = keyof typeof ranges
export function PulsePanel({ out, t, linked }: Props) {
  const m = out.summary
  const f = m.modes[0].hz
  const saved = viscousStudies.find(
    (v) => v.id === 'sa-electric32' && v.tetraSHA256 === m.tetraSHA256,
  )
  const auto = linked && new URLSearchParams(location.search).get('pulse') === 'wall' && !!saved
  const [open, expand] = useState(auto)
  const [source, pick] = useState<'wall' | 'patch' | 'file'>(auto ? 'wall' : 'patch')
  const [file, importFile] = useState<File>()
  const [pressure, only] = useState(false)
  const [axis, direction] = useState(2)
  const [count, retain] = useState(m.modes.length)
  const [form, edit] = useState(() => ({
    width: auto ? '3' : String(+(1000 / f).toPrecision(7)),
    end: auto ? '12' : String(+(4000 / f).toPrecision(7)),
    height: '25',
    damping: '2',
    newtons: '1000',
    x: '45',
    y: '70',
    z: '50',
    radius: '18',
  }))
  const [data, fill] = useState<Transient>()
  const [error, alert] = useState('')
  const [busy, pending] = useState(false)
  const node = useRef<HTMLDetailsElement>(null)
  const task = useRef<AbortController | null>(null)
  const clear = () => {
    task.current?.abort()
    task.current = null
    pending(false)
    fill(undefined)
    alert('')
  }
  const at = (key: Field) => Number(form[key])
  function input(key: Field, label: string) {
    const [min, max] = ranges[key]
    return (
      <label>
        {label}
        <input
          type="number"
          step="any"
          min={min}
          max={max}
          data-drive={key}
          value={form[key]}
          onChange={(e) => {
            clear()
            edit({ ...form, [key]: e.currentTarget.value })
          }}
        />
      </label>
    )
  }
  const run = async () => {
    clear()
    const c = new AbortController()
    task.current = c
    pending(true)
    try {
      const required: Field[] = ['width', 'end', 'height', 'damping']
      if (source === 'patch') required.push('x', 'y', 'z', 'radius', 'newtons')
      const valid = required.every(
        (k) => form[k].trim() !== '' && at(k) >= ranges[k][0] && at(k) <= ranges[k][1],
      )
      if (
        !valid ||
        at('end') < at('width') ||
        !at('height') ||
        (source === 'patch' && !at('newtons'))
      )
        throw Error('range')
      const drive = {
        widthMs: at('width'),
        endMs: at('end'),
        height: at('height') / 100,
        damping: at('damping') / 100,
        count,
      }
      const patch: Patch = {
        axis,
        newtons: at('newtons'),
        center: [at('x') / 100, at('y') / 100, at('z') / 100],
        radius: at('radius') / 100,
      }
      const wall = source === 'wall' ? saved : file
      if (source !== 'patch' && !wall) throw Error('file')
      const load =
        source === 'patch'
          ? surfacePatch(out, patch)
          : await wallLoad(out, wall!, pressure, c.signal)
      c.signal.throwIfAborted()
      const answer = transient(out, load, drive)
      if (!c.signal.aborted) fill(answer)
    } catch (e) {
      if (!c.signal.aborted) {
        switch ((e as Error).message) {
          case 'undersampled':
            alert(
              t(
                '終了時刻を早めるか、荷重時間を長くしてください。',
                'Reduce end time or lengthen the pulse to resolve the response.',
              ),
            )
            break
          case 'range':
            alert(
              t(
                '数値の範囲、荷重、時刻を確認してください。終了時刻は荷重時間以上です。',
                'Check the numerical limits and non-zero force. End time must cover the entire pulse.',
              ),
            )
            break
          case 'empty':
            alert(
              t(
                '荷重がかかる節点がありません。作用点を動かすか半径を広げてください。',
                'Move or widen the patch. No surface nodes or active modes received load.',
              ),
            )
            break
          default:
            alert(
              t(
                '同じ四面体格子の固定壁RANS荷重を指定してください。ファイルの内容と通信も確認してください。',
                'Choose a fixed-wall RANS file on this TET4 mesh. Check file contents or network connection.',
              ),
            )
        }
      }
    } finally {
      if (!c.signal.aborted) pending(false)
    }
  }
  useEffect(() => {
    if (auto) {
      void run()
      node.current?.scrollIntoView({ block: 'start' })
    }
    return () => task.current?.abort()
  }, [])
  return (
    <details
      ref={node}
      className="pu pu-panel"
      data-pulse-panel
      open={open}
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>{t('短い荷重を加えて振動を計算', 'Apply a pulse and compute vibration')}</summary>
      {open && (
        <div className="pu-inside">
          <p>
            {t(
              '静止状態から荷重を滑らかに増減させます。固有振動の各モードに荷重を投影して変位を重ねます。減衰は質量に比例し、指定した減衰比は1次での値です。',
              'Start at rest. A smooth pulse excites the elastic modes. The specified damping ratio applies to the first mode with mass-proportional damping.',
            )}
          </p>
          <div className="pu-fields">
            <label>
              {t('基準荷重', 'Reference load')}
              <select
                data-pulse-source
                value={source}
                onChange={(e) => {
                  clear()
                  pick(e.target.value as typeof source)
                }}
              >
                <option value="patch">{t('表面の一部を押す', 'Surface patch')}</option>
                {saved && <option value="wall">{t('電動機の巡航RANS', 'Electric RANS')}</option>}
                <option value="file">SU2 · loads.json</option>
              </select>
            </label>
            <label>
              {t('モード数', 'Mode count')}
              <select
                data-active-modes
                value={count}
                onChange={(e) => {
                  clear()
                  retain(+e.target.value)
                }}
              >
                {m.modes.map((_, k) => (
                  <option key={k}>{k + 1}</option>
                ))}
              </select>
            </label>
          </div>
          {source === 'patch' ? (
            <>
              <div className="pu-fields pu-patch">
                {input('newtons', t('力', 'Force') + ' · N')}
                <label>
                  {t('方向', 'Axis')}
                  <select
                    value={axis}
                    data-pulse-axis
                    onChange={(e) => {
                      clear()
                      direction(+e.target.value)
                    }}
                  >
                    {['X', 'Y', 'Z'].map((v, i) => (
                      <option key={v} value={i}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {input('radius', t('半径', 'Radius') + ' · %')}
                {input('x', 'X · %')}
                {input('y', 'Y · ±%')}
                {input('z', 'Z · %')}
              </div>
              <p>
                {t(
                  '半径は最大寸法に対する割合です。Yの原点は左右端の中央です。基準荷重は表面積と中心からの距離に応じて分配します。',
                  'Radius is relative to the longest dimension. Y is zero at midspan. The reference force is distributed by surface area and distance from the patch center.',
                )}
              </p>
            </>
          ) : (
            <>
              {source === 'file' && (
                <label className="pu-file">
                  loads.json · ≤16 MiB
                  <input
                    type="file"
                    accept=".json"
                    data-pulse-local
                    onChange={(e) => {
                      clear()
                      importFile(e.target.files?.[0])
                    }}
                  />
                </label>
              )}
              <label className="mv-pair">
                <input
                  type="checkbox"
                  data-pressure-only
                  checked={pressure}
                  onChange={(e) => {
                    clear()
                    only(e.currentTarget.checked)
                  }}
                />
                {t('圧力だけを使う', 'Use pressure only')}
              </label>
              <p>
                {t(
                  '全幅・固定壁の荷重を使います。選択を外すと壁面摩擦と法線方向の粘性応力も含みます。',
                  'The fixed-wall pattern covers the full span. Leave unchecked to include friction and normal viscous stress.',
                )}
              </p>
            </>
          )}
          <div className="pu-fields pu-drive">
            {input('width', t('荷重時間', 'Pulse width') + ' · ms')}
            {input('end', t('終了時刻', 'End time') + ' · ms')}
            {input('height', t('最大荷重の割合', 'Peak fraction') + ' · %')}
            {input('damping', t('1次減衰比', 'Damping at mode 1') + ' · %')}
          </div>
          <div className="mv-actions">
            <button
              type="button"
              data-run-pulse
              className="mv-primary"
              onClick={busy ? clear : () => void run()}
            >
              {busy ? t('停止', 'Stop') : t('振動を計算', 'Compute response')}
            </button>
            <button
              type="button"
              data-drive-resonant
              onClick={() => {
                clear()
                edit({
                  ...form,
                  width: String(+(1000 / f).toPrecision(7)),
                  end: String(+(4000 / f).toPrecision(7)),
                })
              }}
            >
              {t('1次の1周期に合わせる', 'Set to one first-mode period')}
            </button>
          </div>
          {error && (
            <p role="alert" data-pulse-alert>
              {error}
            </p>
          )}
          {data && (
            <>
              {!data.resolutionOK && (
                <p role="status">
                  {t(
                    '表示は最短周期あたり16〜32点です。終了時刻を短くすると詳しく表示できます。',
                    '16–32 samples per shortest period. Shorten the trace for more detail.',
                  )}
                </p>
              )}
              <PulseField
                key={JSON.stringify([
                  data.drive,
                  data.force.sha256,
                  data.force.patch,
                  data.force.component,
                ])}
                out={out}
                r={data}
                t={t}
              />
            </>
          )}
          <p>
            {t(
              'ここで計算するのは線形のモード応答です。初期応力、損傷、流れの時間変化は含みません。',
              'This is a linear modal response. It excludes prestress, damage and time-dependent flow.',
            )}{' '}
            <a href={'./examples/?study=pulse&lang=' + t('ja', 'en')}>
              {t('全自由度の非線形計算と比較', 'Compare full nonlinear solutions')} ↗
            </a>
          </p>
        </div>
      )}
    </details>
  )
}
