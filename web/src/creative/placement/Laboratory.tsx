import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square, FileUp, Download } from 'lucide-react'
import { limits, type T } from '../types'
import { fields } from '../engineering/study'
import { fromCase, name, editor, loadDesign, saveInput } from './files'
import { fmt, signed } from './Charts'
import { place, prepare } from './run'
import type { Case, Local, Inputs, Active, Controls } from './model'

function message(key: string, t: T) {
  const messages: Record<string, string> = {
    Mission: t(
      '翼を使って巡航する電動機の設計と、抗力極線モデルを選んでください。',
      'Use a battery aircraft with wing-borne cruise and the polar model.',
    ),
    Mach: t(
      '飛行速度か高度を変え、巡航をマッハ0.20〜0.95の範囲に収めてください。',
      'Adjust speed or altitude for cruise between Mach 0.20 and 0.95.',
    ),
    Bounds: t(
      '入力範囲と前後の順序を確認してください。',
      'Check the input ranges and the order of the endpoints.',
    ),
    Battery: t(
      'この条件では最軽量の電池を選べません。飛行距離、出力、重量と温度の制約を確認してください。',
      'No minimum-mass pack is available. Check range, power, weight and temperature constraints.',
    ),
    Segments: t(
      '手入力の飛行区間は読み込めません。機体から作るミッションを選んでください。',
      'Use a mission derived from the aircraft. Manual legs are unsupported.',
    ),
    'Mass budget': t(
      '電池と外板を合わせた質量が総質量に収まりません。',
      'Battery and skin exceed the mass budget.',
    ),
    'Payload region': t(
      '搭載領域に十分な節点がありません。分布半径か配置を変えてください。',
      'Too few nodes in the pack region. Change radius or placement.',
    ),
    'Flow not settled': t(
      '流れが収束していません。速度や迎角範囲を見直してください。',
      'Flow did not settle. Reconsider the incidence range and speed.',
    ),
    'Outer limit': t(
      '圧力と変形の反復が収束しませんでした。',
      'The pressure and deformation loop did not settle.',
    ),
    '-13': t(
      '解析規模がブラウザの上限を超えています。時間刻みや格子を見直してください。',
      'This job exceeds browser limits. Check the time step and grid.',
    ),
    '-17': t('電池の接触領域が不足しています。', 'Insufficient battery contact region.'),
    File: t(
      'Creative Modeの設計JSONと入力範囲を確認してください。',
      'Check the Creative Mode design JSON and input bounds.',
    ),
  }
  return (
    messages[key] ??
    t('この条件では計算を完了できませんでした。', 'The analysis did not complete.') +
      ' (' +
      key.slice(0, 72) +
      ')'
  )
}

function Monitor({ a, t }: { a: Active; t: T }) {
  const flow = a.flow
  const phase = flow
    ? {
        flow: t('流れ', 'Flow'),
        solid: t('構造', 'Structure'),
        motion: t('格子移動', 'Mesh motion'),
      }[flow.phase]
    : a.phase === 'mesh'
      ? t('格子生成', 'Meshing')
      : a.phase === 'heat'
        ? t('過渡熱伝導', 'Transient heat')
        : t('迎角探索', 'Lift search')
  const last = a.lift?.points.at(-1)
  return (
    <div className="pl-monitor" data-place-progress={a.phase}>
      <b>
        {t('位置', 'Station')} {a.index + 1} · {a.station.toFixed(3)}%
      </b>
      <span>
        {phase}{' '}
        {a.heat != null
          ? Math.floor(100 * a.heat) + '%'
          : flow
            ? 'α ' +
              fmt(flow.angle, 6) +
              '° · ' +
              t('反復', 'Update') +
              ' ' +
              flow.step +
              (flow.inner != null ? ' / ' + flow.inner : '')
            : ''}
      </span>
      {last && (
        <span>
          {t('前回', 'Last')} {last.angle.toFixed(4)}° · ΔL {signed(last.deltaN)} N
        </span>
      )}
    </div>
  )
}
type Props = {
  base: Case
  t: T
  lang: string
  busy: boolean
  lock: (v: boolean) => void
  present: (v?: Local) => void
}
export function Laboratory({ base, t, lang, busy, lock, present }: Props) {
  const [input, edit] = useState<Inputs>(() => fromCase(base))
  const [serial, reload] = useState(0)
  const [active, mark] = useState<Active>()
  const [error, warn] = useState('')
  const [saved, loaded] = useState('')
  const stop = useRef<AbortController | null>(null)
  const selected = useRef<Local | undefined>(undefined)
  const file = useRef<HTMLInputElement>(null)
  const [reading, read] = useState(false)
  useEffect(() => () => stop.current?.abort(), [])
  const trial = useMemo(() => {
    try {
      return { ok: true as const, ...prepare(input) }
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Bounds' }
    }
  }, [input])
  const { cfg, d } = input
  const patch = (p: Partial<Inputs>) => {
    warn('')
    selected.current = undefined
    present()
    edit((prev) => ({ ...prev, ...p }))
  }
  const reset = (next: Inputs, label = '') => {
    patch(next)
    loaded(label)
    reload((s) => s + 1)
  }
  async function readInput(f: File) {
    read(true)
    try {
      if (f.size > 4 * 1024 ** 2) throw Error('File')
      const next = loadDesign(await f.text(), base.target.controls)
      reset(next, f.name.slice(0, 80))
    } catch (e) {
      warn(
        message(
          e instanceof Error && ['Segments', 'Bounds'].includes(e.message) ? e.message : 'File',
          t,
        ),
      )
    } finally {
      read(false)
    }
  }
  async function start() {
    if (!trial.ok || busy || reading || stop.current) return
    const ctl = new AbortController()
    stop.current = ctl
    lock(true)
    warn('')
    present()
    selected.current = undefined
    const deliver = (v: Local) => {
      selected.current = v
      present(v)
    }
    try {
      await place(input, ctl.signal, mark, deliver)
    } catch (e) {
      const candidate = selected.current as Local | undefined
      if (candidate) {
        deliver({
          ...candidate,
          item: {
            ...candidate.item,
            selected: null,
            next: null,
            state: ctl.signal.aborted ? 'stopped' : 'failed',
            failedStation: candidate.item.next ?? undefined,
          },
        })
      }
      warn(
        ctl.signal.aborted
          ? t('計算を停止しました。配置は採用していません。', 'Stopped. No placement was accepted.')
          : message(e instanceof Error ? e.message : String(e), t),
      )
    } finally {
      stop.current = null
      mark(undefined)
      lock(false)
    }
  }
  const field = (
    k: string,
    v: number,
    label: string,
    unit: string,
    on: (n: number) => void,
    min: number,
    max: number,
    step: number | 'any' = 'any',
  ) => (
    <label className="pl-number" key={k}>
      <span>
        {label}
        {unit && <small>{unit}</small>}
      </span>
      <input
        data-place-input={k}
        aria-label={label + (unit ? ' ' + unit : '')}
        required
        type="number"
        defaultValue={v}
        min={min}
        max={max}
        step={step}
        onChange={(e) => on(e.currentTarget.valueAsNumber)}
      />
    </label>
  )
  const design = (k: 'mass' | 'km' | 'alt' | 'speed', label: string, unit: string) =>
    field(k, d[k], label, unit, (v) => patch({ d: { ...d, [k]: v } }), limits[k][0], limits[k][1])
  const setting = (
    k: keyof Controls,
    label: string,
    unit: string,
    min: number,
    max: number,
    step: number | 'any' = 'any',
  ) => field(k, cfg[k], label, unit, (v) => patch({ cfg: { ...cfg, [k]: v } }), min, max, step)
  const cell = (k: 'initialC' | 'maxCellC' | 'cellUA', label: string, unit: string) =>
    field(
      k,
      input.settings[k] ?? (trial.ok ? trial.source.s[k] : base.target.battery.thermal[k]),
      label,
      unit,
      (v) => patch({ settings: { ...input.settings, [k]: v } }),
      fields[k][4],
      fields[k][5],
    )
  return (
    <form
      className="pl-lab"
      data-place-lab
      onSubmit={(e) => {
        e.preventDefault()
        void start()
      }}
    >
      <div className="pl-heading">
        <h3>
          {t('手元のブラウザで再計算', 'Recalculate in this browser')} · {name(input.id)}
        </h3>
        <div className="pl-controls">
          <input
            hidden
            ref={file}
            type="file"
            data-place-file
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void readInput(f)
            }}
          />
          <button type="button" disabled={busy || reading} onClick={() => file.current?.click()}>
            <FileUp />
            {t('機体JSONを開く', 'Open design JSON')}
          </button>
          <button
            type="button"
            disabled={busy || reading}
            data-place-reset
            onClick={() => reset(fromCase(base))}
          >
            {t('例に戻す', 'Reset inputs')}
          </button>
        </div>
      </div>
      {saved && <p data-place-source>{saved}</p>}
      <fieldset key={serial} disabled={busy || reading}>
        <div className="pl-form">
          {design('km', t('巡航距離', 'Cruise distance'), 'km')}
          {design('speed', t('巡航速度', 'Cruise speed'), 'm/s')}
          {design('alt', t('高度', 'Altitude'), 'm')}
          {design('mass', t('電池込み総質量', 'Gross mass'), 'kg')}
          <label className="pl-number">
            <span>{t('格子分割数', 'Grid divisions')}</span>
            <select
              data-place-input="grid"
              value={cfg.grid}
              onChange={(e) => patch({ cfg: { ...cfg, grid: +e.target.value } })}
            >
              {[24, 32, 48].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          {setting('front', t('前端', 'Front limit'), '%', 0, 100)}
          {setting('rear', t('後端', 'Rear limit'), '%', 0, 100)}
          {setting('radius', t('分布半径', 'Support radius'), '%', 1, 100)}
        </div>
        <details>
          <summary>
            {t('材料・放熱・迎角と左右の配置', 'Material, heat, incidence and lateral placement')}
          </summary>
          <div className="pl-form">
            {setting('alpha_micro', t('線膨張係数', 'Expansion'), 'µ/K', -50, 200)}
            {setting('young_gpa', t('内部のヤング率', 'Core modulus'), 'GPa', 0.001, 1000)}
            {setting('skin_mm', t('外板厚', 'Skin thickness'), 'mm', 0.000001, 50)}
            {setting('conductivity', t('熱伝導率', 'Conductivity'), 'W/(m·K)', 0.01, 2000)}
            {setting('film', t('熱伝達率', 'Convection'), 'W/(m²·K)', 0, 5000)}
            {cell('initialC', t('初期温度', 'Initial temperature'), '°C')}
            {cell('maxCellC', t('セル温度上限', 'Cell limit'), '°C')}
            {cell('cellUA', t('セルごとの熱コンダクタンス', 'Cell conductance'), 'W/K')}
            {setting('lateral', t('半幅方向', 'Lateral position'), '%', 0, 100)}
            {setting('height', t('高さ', 'Height'), '%', 0, 100)}
            {setting('lower', t('迎角下限', 'Lower angle'), '°', -15, 15)}
            {setting('upper', t('迎角上限', 'Upper angle'), '°', -15, 15)}
          </div>
          <p>
            {t(
              '左右の位置が0なら中央に1つ、正なら左右対称に質量を分けます。分布半径は最長辺に対する割合です。',
              'Zero puts one mass on the centerline. Positive values split the mass symmetrically. Radius is a fraction of the largest extent.',
            )}
          </p>
        </details>
      </fieldset>
      {trial.ok ? (
        <div className="pl-sizing" data-place-sized>
          <b>
            {t('最軽量案', 'Minimum mass')} {fmt(trial.battery.pack.kg)} kg
          </b>
          <span>
            {trial.battery.pack.series}s × {trial.battery.pack.parallel}p
          </span>
          <span>{fmt(trial.battery.pack.nominalKwh)} kWh</span>
          <span>
            {t('巡航', 'Cruise')} {fmt(trial.battery.legs[trial.cruiseIndex].powerKw)} kW
          </span>
          <span>M {trial.conditions.mach.toFixed(3)}</span>
        </div>
      ) : (
        <p role="alert" data-place-validation>
          {message(trial.error, t)}
        </p>
      )}
      <div className="pl-controls bal-actions">
        {busy ? (
          <button
            key="stop"
            type="button"
            data-place-stop
            onClick={(event) => {
              // The stop action must never become a submit action when the worker
              // rejects the pending promise in the same click.
              event.preventDefault()
              stop.current?.abort()
            }}
          >
            <Square />
            {t('停止', 'Stop')}
          </button>
        ) : (
          <button
            key="submit"
            type="submit"
            className="pl-start"
            data-place-start
            disabled={reading || !trial.ok}
          >
            <Play />
            {t('熱・揚力・配置を計算', 'Solve heat, lift and placement')}
          </button>
        )}
        <button
          type="button"
          disabled={!trial.ok || reading}
          data-place-input-json
          onClick={() => saveInput(input)}
        >
          <Download />
          {t('入力 JSON', 'Input JSON')}
        </button>
        {trial.ok && (
          <a href={editor(input, lang)}>
            {t('Creative Modeで設計を編集', 'Edit aircraft in Creative Mode')} ↗
          </a>
        )}
      </div>
      <p>
        {t(
          '計算は端末内で行います。24分割でも数分かかることがあります。総質量を固定するため、電池質量が増えると残りの質量は減ります。',
          'Everything runs locally. Even 24 divisions may take minutes. Gross mass stays fixed, so heavier batteries reduce the mass left for other components.',
        )}
      </p>
      {active && <Monitor a={active} t={t} />}
      {error && (
        <p role="alert" data-place-message>
          {error}
        </p>
      )}
    </form>
  )
}
