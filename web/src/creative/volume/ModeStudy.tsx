import { useEffect, useRef, useState } from 'react'
import { Activity, Link2, Play, Square } from 'lucide-react'
import type { ViewProps } from '../engineering/types'
import type { Design, T } from '../types'
import { linkedPack } from '../engineering/PackChoice'
import { fmt } from '../engineering/format'
import { initialModes, solveModes, type ModeOptions, type Modes } from './modes'
import { ModeShape } from './ModeShape'
import { PulsePanel } from './PulsePanel'
import './modes.css'

function reason(code: number, t: T) {
  switch (code) {
    case -17:
      return t(
        '荷重を広げるか位置を移してください。各領域に節点が4つ必要です。',
        'Increase the radius or move the mass. Each region needs four nodes.',
      )
    case -18:
      return t(
        '集中させる質量を総質量より小さくしてください。',
        'Keep the local mass below gross mass.',
      )
    case -2:
    case -13:
      return t(
        '格子を粗くしてメモリ使用量を減らしてください。',
        'Use a coarser grid to reduce memory use.',
      )
    case -19:
      return t(
        '全次数が許容残差に達しませんでした。次数を減らすか格子を変えてください。',
        'The residual is too large. Reduce the mode count or change the grid.',
      )
    case -7:
      return t(
        '剛性行列を分解できません。形状のつながりを確認してください。',
        'Stiffness factorization failed. Inspect the connections.',
      )
    default:
      return t(
        '解析できませんでした。形状のつながりと格子を確認してください。',
        'Could not solve the solid. Check connections and resolution.',
      )
  }
}
type Props = {
  d: Design
  t: T
  settings: ModeOptions
  auto?: boolean
  first?: number
  onMode?: (mode: number) => void
  reference?: { hash: string; values: number[] }
  share?: (opts: ModeOptions, mode: number) => string
}
export function SolveShape({ d, t, settings, auto, first, share, onMode, reference }: Props) {
  const [out, show] = useState<Modes>()
  const [progress, report] = useState<number>()
  const [error, warn] = useState(0)
  const [copied, confirm] = useState(false)
  const [mode, choose] = useState(first ?? 0)
  const task = useRef<AbortController | null>(null)
  const busy = progress !== undefined
  const stop = () => {
    task.current?.abort()
    report(undefined)
  }
  const solve = async () => {
    if (task.current) task.current.abort()
    const c = new AbortController()
    task.current = c
    report(0)
    warn(0)
    show(undefined)
    try {
      const data = await solveModes(d, settings, c.signal, report)
      if (
        reference &&
        (data.summary.tetraSHA256 !== reference.hash ||
          data.summary.modes.some((row, i) => Math.abs(row.hz / reference.values[i] - 1) > 1e-8))
      )
        throw -19
      if (!c.signal.aborted) show(data)
    } catch (e) {
      if (!c.signal.aborted) warn(typeof e === 'number' ? e : -1)
    } finally {
      if (!c.signal.aborted) report(undefined)
    }
  }
  useEffect(() => {
    if (auto) void solve()
    return () => task.current?.abort()
  }, [])
  useEffect(() => {
    if (!copied) return
    const i = setTimeout(() => confirm(false), 2000)
    return () => clearTimeout(i)
  }, [copied])
  const copy = async () => {
    const url = share!(settings, mode)
    try {
      await navigator.clipboard.writeText(url)
      confirm(true)
    } catch {
      window.prompt(t('解析リンク', 'Study link'), url)
    }
  }
  return (
    <div className="mv-solve" data-mode-solve>
      <div className="mv-actions">
        {(!out || !auto) && (
          <button
            type="button"
            data-run-modes
            className="mv-primary"
            onClick={busy ? stop : () => void solve()}
          >
            {busy ? <Square size={14} /> : <Play size={14} />}
            {busy ? t('停止', 'Stop') : t('固有振動を計算', 'Solve modes')}
          </button>
        )}
        {busy && (
          <span role="status">
            {progress
              ? t('部分空間の次元 ', 'Basis ') + progress
              : t('格子と剛性を計算中', 'Meshing and assembling')}
          </span>
        )}
        {out && (
          <span data-mode-grid>
            {fmt(out.summary.solidCells, 0)} TET4 · {fmt(out.summary.dofs, 0)} {t('自由度', 'DOF')}
          </span>
        )}
        {out && share && (
          <button type="button" data-mode-share onClick={() => void copy()}>
            <Link2 size={14} />
            {copied ? t('コピー済み', 'Copied') : t('共有', 'Share')}
          </button>
        )}
      </div>
      {!!error && (
        <p role="alert" data-mode-error={error}>
          {reason(error, t)}
        </p>
      )}
      {out && share && <PulsePanel out={out} t={t} linked={!!auto} />}
      {out && (
        <ModeShape
          out={out}
          t={t}
          first={mode}
          onSelect={(i) => {
            choose(i)
            onMode?.(i)
          }}
        />
      )}
    </div>
  )
}

const limits = { x: [0, 100], y: [-100, 100], z: [0, 100], radius: [1, 100], nu: [0, 0.48] }
const query = new URLSearchParams(location.search)
const integer = (value: string | null, allowed: number[], fallback: number) =>
  value !== null && allowed.includes(Number(value)) ? Number(value) : fallback
const requested = () => query.get('vibration') === '1'
export function modeParams(opts: ModeOptions, mode = 0) {
  const [x, y, z] = opts.center
  const params = new URLSearchParams({
    vibration: '1',
    modeN: String(opts.resolution),
    modes: String(opts.count),
    mode: String(mode + 1),
    nu: String(opts.nu),
  })
  if (opts.payloadKg > 0) {
    params.set('modeKg', String(opts.payloadKg))
    for (const [key, value] of Object.entries({ x, y, z, radius: opts.radius }))
      params.set('mode' + key, String(Number((value * 100).toFixed(8))))
    params.set('modePair', String(Number(opts.symmetric)))
  }
  return params
}
function seed(d: Design, allow: boolean) {
  const linked = allow && requested()
  const load = (name: keyof typeof limits, fallback: number) => {
    const raw = query.get(name === 'nu' ? 'nu' : 'mode' + name)
    const [lo, hi] = limits[name]
    return linked && raw && Number(raw) >= lo && Number(raw) <= hi
      ? String(Number(raw))
      : String(fallback)
  }
  const p = Number(query.get('modeKg'))
  return {
    resolution: linked ? integer(query.get('modeN'), [24, 32, 48, 64], 24) : 24,
    count: linked ? integer(query.get('modes'), [2, 4, 6, 8], 4) : 4,
    nu: load('nu', 0.3),
    kg: String(linked && p > 0 && p < d.mass ? p : 0),
    x: load('x', 42),
    y: load('y', 0),
    z: load('z', 50),
    radius: load('radius', 12),
    pair: linked && query.get('modePair') === '1',
  }
}
export function ModeStudy(p: ViewProps & { address: () => string }) {
  const identity = JSON.stringify([p.draft.id, p.draft.d, p.settings.youngGpa])
  const [base] = useState(identity)
  return <Setup {...p} key={identity} first={base === identity} />
}
function Setup({
  draft,
  t,
  settings: s,
  result,
  first,
  address,
}: ViewProps & { first: boolean; address: () => string }) {
  const d = draft.d
  const [values, edit] = useState(() => seed(d, first))
  const [start] = useState(values)
  const [open, toggle] = useState(first && requested())
  const linked = first && requested() && start === values
  const mission = result.mission,
    b = result.battery
  const best =
    b.state === 'ok' && mission.state === 'ok'
      ? (linkedPack({ d, s, pack: b.best, legs: mission.legs, candidates: b.candidates }, first) ??
        b.best)
      : undefined
  const settings: ModeOptions = {
    ...initialModes,
    resolution: values.resolution,
    count: values.count,
    youngGPa: s.youngGpa,
    nu: Number(values.nu),
    payloadKg: Number(values.kg),
    symmetric: values.pair,
    radius: Number(values.radius) / 100,
    center: [Number(values.x) / 100, Number(values.y) / 100, Number(values.z) / 100],
  }
  const valid =
    values.kg !== '' &&
    settings.payloadKg >= 0 &&
    settings.payloadKg < d.mass &&
    (Object.keys(limits) as (keyof typeof limits)[]).every((k) => {
      const [lo, hi] = limits[k]
      return values[k] !== '' && Number(values[k]) >= lo && Number(values[k]) <= hi
    })
  const field = (name: keyof typeof limits | 'kg', label: string) => {
    const [min, max] = name === 'kg' ? [0, d.mass] : limits[name]
    return (
      <label>
        {label}
        <input
          type="number"
          data-mode-field={name}
          value={values[name]}
          min={min}
          max={max}
          step="any"
          onChange={(e) => edit({ ...values, [name]: e.target.value })}
        />
      </label>
    )
  }
  return (
    <section className="mv-module" data-vibration>
      <button
        type="button"
        className="mv-open"
        data-vibration-open
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Activity size={18} />
        {t('全機の3D固有振動', 'Full-airframe 3D modes')}
        <span>{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div className="mv-body">
          <p>
            {t(
              '支持なしの線形弾性体として、並進と回転の6自由度を除きます。工学解析の構造設定のヤング率を使います。',
              'This free elastic solid excludes the six rigid motions and uses Young’s modulus from the structure settings.',
            )}
          </p>
          <div className="mv-directions">
            <span>
              E <b>{fmt(s.youngGpa, 2)} GPa</b>
            </span>
            <span>
              {t('総質量', 'Gross mass')} <b>{fmt(d.mass, 2)} kg</b>
            </span>
          </div>
          <div className="mv-rows">
            <label>
              {t('格子', 'Grid')}
              <select
                data-mode-grid-select
                value={values.resolution}
                onChange={(e) => edit({ ...values, resolution: Number(e.target.value) })}
              >
                {[24, 32, 48, 64].map((n) => (
                  <option key={n} value={n}>
                    N {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('求める次数', 'Mode count')}
              <select
                data-mode-count
                value={values.count}
                onChange={(e) => edit({ ...values, count: Number(e.target.value) })}
              >
                {[2, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {field('nu', t('ポアソン比', 'Poisson ratio'))}
            {field('kg', t('局所質量 kg', 'Local mass kg'))}
          </div>
          <div className="mv-actions">
            <button type="button" data-mode-distribute onClick={() => edit({ ...values, kg: '0' })}>
              {t('全質量を均等密度に', 'Uniform density')}
            </button>
            {best && best.kg < d.mass && (
              <button
                type="button"
                data-mode-battery
                onClick={() => edit({ ...values, kg: String(best.kg) })}
              >
                {t('電池を配置', 'Place pack')} · {best.series}S × {best.parallel}P ·{' '}
                {fmt(best.kg, 2)} kg
              </button>
            )}
          </div>
          {settings.payloadKg > 0 && (
            <>
              <div className="mv-rows">
                {field('x', 'X %')}
                {field('y', 'Y %')}
                {field('z', 'Z %')}
                {field('radius', t('半径 %', 'Radius %'))}
              </div>
              <label className="mv-pair">
                <input
                  type="checkbox"
                  data-mode-pair
                  checked={values.pair}
                  onChange={(e) => edit({ ...values, pair: e.target.checked })}
                />
                {t('左右に半分ずつ配置', 'Split equally about the centreline')}
              </label>
              <p>
                {t(
                  'X・Zは機体の各軸の最小から最大を0〜100%、Yは中央を0、左右端を±100%とします。半径は最大寸法に対する割合です。局所質量を引いた残りを均等密度で配分します。',
                  'X and Z run from 0 to 100% of each axis. Y runs from −100 to +100% about the midplane. Radius is relative to the longest dimension. The remaining mass is distributed by volume.',
                )}
              </p>
            </>
          )}
          {valid ? (
            <SolveShape
              key={JSON.stringify(settings)}
              d={d}
              settings={settings}
              t={t}
              auto={linked}
              first={linked ? integer(query.get('mode'), [1, 2, 3, 4, 5, 6, 7, 8], 1) - 1 : 0}
              share={(options, mode) => {
                const u = new URL(address())
                modeParams(options, mode).forEach((value, key) => u.searchParams.set(key, value))
                return u.href
              }}
            />
          ) : (
            <p role="alert">
              {t(
                '質量は総質量未満、ポアソン比は0〜0.48です。位置と半径も確認してください。',
                'Use a local mass below gross mass and a Poisson ratio from 0 to 0.48. Check position and radius.',
              )}
            </p>
          )}
          <p>
            {t(
              '外形を埋めた等価な中実体です。固有値解析には内部骨組み、初期応力、減衰、空力を含みません。格子を変えて差を確かめてください。',
              'The model fills the outer envelope. The eigenproblem omits internal framing, prestress, damping and aerodynamics. Check more than one grid.',
            )}
          </p>
        </div>
      )}
    </section>
  )
}
