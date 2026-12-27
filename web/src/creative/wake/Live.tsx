import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Play, Square } from 'lucide-react'
import { type Locale, download } from '../../common'
import { Projection, type Angle } from '../Drawing'
import { reference } from '../rotor'
import { fields } from '../fields'
import { limits, type Draft, type Design, type T } from '../types'
import { fmt } from '../engineering/format'
import { vtk } from '../engineering/flightHeat'
import { type Data, type Selection, type Update, type Quantity } from './data'
import { NumberBox, Planes, Plot, Slider } from './Flow'
import { Results, MaterialFields } from './Structure'
import { type Output } from './solve'
import { geometry } from './model'
import { restore, saveInputs } from './files'
import { volumes, range, high } from './probe'
import {
  computeAir,
  choose,
  deform,
  passToEditor,
  saveSummary,
  saveFlow,
  type Study,
  type SelectionResult,
} from './integrate'

type Props = { data: Data; c: Selection; set: Update; t: T; lang: Locale }
type Keys = 'diameter' | 'mass' | 'width' | 'length' | 'minutes' | 'alt'
type Task = 'flow' | 'pack' | 'fem' | 'all'

function Parameter({
  field,
  d,
  set,
  t,
}: {
  field: Keys
  d: Design
  set: (v: number) => void
  t: T
}) {
  const [lo, hi] = limits[field]
  const [ja, en, unit] = fields[field]
  const [value, write] = useState<string>()
  const clear = () => write(undefined)
  useEffect(clear, [d[field]])
  const editing = value !== undefined
  const valid =
    !editing ||
    (value !== '' && Number.isFinite(Number(value)) && Number(value) >= lo && Number(value) <= hi)
  return (
    <label>
      {t(ja, en)} · {unit}
      <input
        data-live-param={field}
        type="number"
        step="any"
        value={value ?? d[field]}
        min={lo}
        max={hi}
        onChange={(e) => write(e.target.value)}
        aria-invalid={!valid}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') clear()
        }}
        onBlur={() => {
          if (editing && valid && Number(value) !== d[field]) set(Number(value))
          clear()
        }}
      />
      {!valid && (
        <span>
          {lo} – {hi}
        </span>
      )}
    </label>
  )
}

function Section({
  flow,
  d,
  c,
  t,
  set,
}: {
  d: Design
  flow: Study['flow']
  c: Selection
  t: T
  set: Update
}) {
  const probe = useMemo(
    () =>
      volumes(
        flow.volume,
        { ...flow, quarter: false, factors: [1, 1, 1, 1] },
        flow.balance.speedMS,
        flow.g.density,
      ),
    [flow],
  )
  const p = probe(c.x, c.y, c.station)
  return (
    <>
      <div className="ex-chart-head">
        <select
          data-live-quantity
          value={c.quantity}
          aria-label={t('流れの物理量', 'Flow quantity')}
          onChange={(e) => set({ quantity: e.target.value as Quantity })}
        >
          <option value="speed">{t('風速', 'Speed')}</option>
          <option value="down">{t('下向き速度', 'Downward speed')}</option>
          <option value="pressure">{t('周囲との圧力差', 'Gauge pressure')}</option>
        </select>
        <b>{flow.shape.join(' × ')}</b>
      </div>
      <Planes c={c} set={set} t={t} />
      <Plot
        c={c}
        set={set}
        t={t}
        sample={probe}
        d={d}
        length={flow.g.length}
        diameter={flow.g.diameter}
        speed={flow.balance.speedMS}
        density={flow.g.density}
      />
      <div className="wk-guidance">
        {t('速度ベクトル', 'Velocity')} (x, y, s) = {fmt(p.u, 3)}, {fmt(p.v, 3)}, {fmt(p.down, 3)}{' '}
        m/s
      </div>
    </>
  )
}

function Solved({
  s,
  c,
  set,
  choice,
  t,
  draft,
  lang,
}: Omit<Props, 'data'> & { s: Study; draft: Draft; choice?: SelectionResult }) {
  const f = s.flow,
    b = f.balance,
    r = f.summary,
    length = f.g.length
  return (
    <div className="wk-split wk-extra" data-live-solved>
      <figure className="wk-figure ex-study-chart">
        <Section flow={f} d={draft.d} c={c} t={t} set={set} />
      </figure>
      <div className="wk-panel">
        <small>01 · {t('計算した流れ場', 'Computed wake')}</small>
        <h3>{t('推力と電力の見積もり', 'Thrust and power')}</h3>
        <dl className="wk-values">
          <NumberBox
            label={t('下向きの反力', 'Download')}
            value={fmt(b.dragN, 3)}
            unit="N"
            tag="live-drag"
          />
          <NumberBox
            label={t('必要推力', 'Thrust')}
            value={fmt(b.requiredN, 3)}
            unit="N"
            tag="live-thrust"
          />
          <NumberBox
            label={t('電気入力', 'Electrical power')}
            value={fmt(f.power.adjustedW, 3)}
            unit="W"
            tag="live-power"
          />
        </dl>
        <p>
          {t('基準の電力', 'Baseline')} {fmt(f.power.baselineW, 2)} W ·{' '}
          {t('下向きの反力 / 推力', 'Download / thrust')} {fmt(100 * b.dragFraction, 2)}% ·{' '}
          {t('機体内の残留速度', 'RMS slip')} {fmt(b.slipRmsMS, 3)} m/s
        </p>
        <Slider
          label={t('円板からの距離', 'Downstream s')}
          tag="station"
          value={c.station}
          min={0}
          max={high}
          set={(station) => set({ station })}
          length={length}
        />
        <Slider
          label={t('前後位置 x', 'Fore / aft x')}
          tag="x"
          value={c.x}
          min={-range}
          max={range}
          set={(x) => set({ x })}
          length={length}
        />
        <Slider
          label={t('左右位置 y', 'Lateral y')}
          tag="y"
          value={c.y}
          min={-range}
          max={range}
          set={(y) => set({ y })}
          length={length}
        />
        <p className="ex-crm-note">
          {fmt(r[1], 0)} steps · {t('無次元時刻', 'Time')} t Uₕ/l = {r[0]} ·{' '}
          {t('最後の3単位を平均', 'Mean of the last 3 units')}
        </p>
        <details>
          <summary>{t('収支と力の向き', 'Balances and forces')}</summary>
          <table>
            <tbody>
              <tr>
                <th>{t('平均速度場の発散', 'Mean-field divergence')}</th>
                <td>{r[21].toExponential(3)}</td>
              </tr>
              <tr>
                <th>{t('境界の質量収支', 'Net flux')}</th>
                <td>{r[6].toExponential(3)}</td>
              </tr>
              <tr>
                <th>{t('軸方向の力積誤差', 'Axial impulse error')}</th>
                <td>{r[7].toExponential(3)}</td>
              </tr>
              <tr>
                <th>{t('鉛直力の残差', 'Vertical force mismatch')}</th>
                <td>{b.verticalErrorN.toExponential(2)} N</td>
              </tr>
              <tr>
                <th>{t('残る水平力', 'Horizontal forces')}</th>
                <td>{b.lateralN.map((v) => fmt(v, 4)).join(', ')} N</td>
              </tr>
              <tr>
                <th>{t('誘導速度', 'Induced speed')}</th>
                <td>{fmt(b.speedMS, 3)} m/s</td>
              </tr>
              <tr>
                <th>{t('空気密度', 'Air density')}</th>
                <td>{fmt(f.g.density, 4)} kg/m³</td>
              </tr>
            </tbody>
          </table>
          <p className="ex-crm-note">
            {t(
              '発散・質量・力積の値は無次元です。横力やモーメントが残るため、完全なトリム状態ではありません。',
              'The first three residuals are dimensionless. Horizontal forces and moments remain, so this is a vertical balance only.',
            )}
          </p>
        </details>
        <div className="wk-group">
          <button data-live-vtk onClick={() => saveFlow(draft.id, f)}>
            <Download size={13} />
            {t('流れ場', 'Flow')} VTK
          </button>
          <button data-live-save onClick={() => saveSummary(draft, s, c, choice)}>
            <Download size={13} />
            {t('設計と結果', 'Design + results')} JSON
          </button>
          <a data-live-return href={passToEditor(draft, s, choice?.best, c.cell, lang)}>
            {t('新しい電力で編集', 'Edit at this power')} ↗
          </a>
        </div>
      </div>
    </div>
  )
}

function Sized({ choice, t, draft }: { choice: SelectionResult; t: T; draft: Draft }) {
  const best = choice.best
  return (
    <div className="wk-extra wk-panel" data-live-selection={choice.state}>
      <small>02 · {t('3D過渡熱と電池選定', '3D heat and battery sizing')}</small>
      {best ? (
        <>
          <h3>
            {best.trial.series}S × {best.trial.parallel}P · {best.trial.cells} {t('セル', 'cells')}
          </h3>
          <dl className="wk-values">
            <NumberBox label={t('電池質量', 'Pack mass')} value={fmt(best.trial.kg, 4)} unit="kg" />
            <NumberBox
              label={t('最高セル温度', 'Peak cell temperature')}
              value={fmt(best.trial.peakCellC, 3)}
              unit="°C"
              tag="live-temp"
            />
            <NumberBox
              label={t('温度の余裕', 'Thermal margin')}
              value={fmt(best.trial.targetC - best.trial.peakCellC, 3)}
              unit="K"
            />
            <NumberBox
              label={t('終了時の残量', 'Final state of charge')}
              value={fmt(best.trial.endSoc, 2)}
              unit="%"
            />
          </dl>
          <div className="wk-group">
            <button
              data-live-temperature
              onClick={() => download(vtk(best.heat, best.frame), draft.id + '-end-hover.vtk')}
            >
              <Download size={14} />
              {t('ホバー終了時の温度', 'End-of-hover temperature')} VTK
            </button>
          </div>
        </>
      ) : (
        <p className="wk-notice">
          {choice.state === 'incomplete'
            ? t(
                '5,000案を調べて探索を止めました。最軽量案は未確定です。',
                'Stopped after 5,000 candidates. The lightest feasible pack is unresolved.',
              )
            : t(
                'このセルでは全条件を満たす案がありません。別のセル形式やホバー時間を試せます。',
                'No stack met every constraint. Try another format or hover duration.',
              )}
        </p>
      )}
      {choice.attempts.length > 0 && (
        <details>
          <summary>
            {t('温度を計算した候補', 'Computed candidates')} · {choice.attempts.length}
          </summary>
          <div className="wk-attempts">
            <table>
              <thead>
                <tr>
                  <th>{t('候補', 'Stack')}</th>
                  <th>kg</th>
                  <th>{t('最高温度', 'Peak')} °C</th>
                  <th>SOC %</th>
                </tr>
              </thead>
              <tbody>
                {choice.attempts.map((a) => (
                  <tr key={a.cells}>
                    <th>
                      {a.series}S × {a.parallel}P
                    </th>
                    <td>{fmt(a.kg, 3)}</td>
                    <td>{fmt(a.peakCellC, 3)}</td>
                    <td>{fmt(a.endSoc, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}

function Controls({ data, c, set, t, lang }: Props) {
  const [angle, look] = useState<Angle>('iso')
  const draft = useMemo<Draft>(
    () =>
      c.input ?? {
        id: c.design,
        name: reference.references.find((a) => a.id === c.design)!.name,
        paint: 'teal',
        d: data.frames[c.design].design,
      },
    [data, c.input, c.design],
  )
  const d = draft.d
  const [study, keep] = useState<Study>()
  const [pack, sized] = useState<SelectionResult>()
  const [out, finish] = useState<Output>()
  const [error, fail] = useState('')
  const [work, busy] = useState<Task>()
  const [stage, notify] = useState('')
  const [fraction, fractionAt] = useState(0)
  const [log, record] = useState<number[]>()
  const controller = useRef<AbortController | null>(null)
  const [auto, all] = useState(true)
  const inputFile = useRef<HTMLInputElement>(null)
  const [invalidFile, rejected] = useState(false)
  const [reading, loading] = useState(false)
  const read = async (file: File) => {
    loading(true)
    rejected(false)
    try {
      const patch = await restore(file)
      set(patch)
    } catch {
      rejected(true)
    } finally {
      loading(false)
    }
  }
  const g = geometry(d)
  const valid = g.ratio >= 0.16 && g.ratio <= Math.SQRT1_2
  const physical = { resolution: c.resolution, penalty: c.penalty, viscosity: c.viscosity }
  const stop = () => {
    controller.current?.abort()
    controller.current = null
    busy(undefined)
    notify('')
    record(undefined)
  }
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    stop()
    fail('')
    keep(undefined)
    sized(undefined)
    finish(undefined)
  }, [d, c.resolution, c.viscosity, c.penalty])
  useEffect(() => {
    stop()
    fail('')
    sized(undefined)
    finish(undefined)
  }, [c.cell])
  useEffect(() => {
    if (controller.current) stop()
    fail('')
    finish(undefined)
  }, [c.young, c.alpha, c.load, c.yieldMpa, c.plastic])
  const launch = async (what: Task) => {
    stop()
    fail('')
    finish(undefined)
    busy(what)
    fractionAt(0)
    if (what !== 'fem') sized(undefined)
    const ctl = new AbortController()
    controller.current = ctl
    const signal = ctl.signal
    let s = study
    let choice = pack
    let phase = 'mesh'
    try {
      if (what === 'all' || what === 'flow' || !s) {
        keep(undefined)
        notify(t('構造格子を生成しています', 'Generating the solid mesh'))
        s = await computeAir(d, physical, signal, (p) => {
          phase = 'flow'
          notify(t('3D後流を計算中', 'Solving the 3D flow'))
          record(p)
          fractionAt((0.65 * p[0]) / 18)
        })
        signal.throwIfAborted()
        keep(s)
        if (what === 'flow') return
      }
      if (what !== 'fem' || !choice) {
        phase = 'heat'
        record(undefined)
        fractionAt(0.66)
        choice = await choose(s, c.cell, signal, (k, v) => {
          if (k === 'candidate')
            notify(t('電池と機体の温度を計算中 · 候補 ', 'Thermal sizing · candidate ') + v)
          else {
            notify(t('温度履歴の再計算', 'Replaying temperature history'))
            fractionAt(0.71 + 0.15 * v)
          }
        })
        signal.throwIfAborted()
        sized(choice)
        if (what === 'pack') return
      }
      if (!choice.best) return
      notify(t('機体の変形を計算中', 'Solving airframe deformation'))
      fractionAt(0.88)
      phase = 'solid'
      const r = await deform(s, choice.best, c, signal)
      signal.throwIfAborted()
      finish(r)
    } catch (e) {
      if (!signal.aborted)
        fail(
          e instanceof Error &&
            ['bounds', 'mount', 'wasm', 'flow', 'mission', 'power'].includes(e.message)
            ? e.message
            : phase,
        )
    } finally {
      if (controller.current === ctl) {
        busy(undefined)
        controller.current = null
        record(undefined)
        notify('')
      }
    }
  }
  const errors: Record<string, string> = {
    mesh: t(
      '外形から有効な構造格子を作れません。胴体とローターの寸法を確認してください。',
      'Geometry did not produce a valid solid. Check body and disk dimensions.',
    ),
    bounds: t(
      '機体の近くに計算領域の境界があります。胴体を短くするか、細かい格子を選んでください。',
      'The body is too close to the outer boundary. Shorten the fuselage or refine the grid.',
    ),
    mount: t(
      'モーター周囲の節点で推力の位置を再現できません。胴体幅か円板の直径を変更してください。',
      'The motor nodes cannot reproduce the thrust center. Change body width or disk diameter.',
    ),
    wasm: t(
      '計算用ファイルを読み込めません。接続を確認してください。',
      'Could not load the solver. Check your connection.',
    ),
    flow: t(
      '流れ場の数値安定性または運動量収支を確認できません。',
      'The solver could not verify stability or the momentum balance.',
    ),
    heat: t('熱解析の収支を確認できません。', 'The thermal balance could not be verified.'),
    mission: t(
      '電力か飛行条件が電池モデルの範囲外です。',
      'The power or duty cycle falls outside the battery model.',
    ),
    power: t('機体と流れ場の荷重が釣り合いません。', 'The transferred loads do not balance.'),
    solid: t(
      '静的な解が得られません。材料や荷重を調整して再計算できます。',
      'No verified static solution. Adjust the material or loading and solve again.',
    ),
  }
  const apply = (patch: Partial<Design>) => set({ input: { ...draft, d: { ...d, ...patch } } })
  const forms = [
    ['standard', t('標準 70 g', 'Standard 70 g')],
    ['compact', t('小型 10 g', 'Compact 10 g')],
  ] as const
  return (
    <>
      <div className="wk-split">
        <figure className="wk-figure ex-study-chart">
          <div className="ex-chart-head">
            <select
              disabled={reading || !!work}
              data-live-design
              aria-label={t('設計例から始める', 'Start from an example')}
              value={c.input ? 'custom' : c.design}
              onChange={(e) => set({ design: e.target.value, input: undefined })}
            >
              {c.input && (
                <option value="custom" disabled>
                  {t('編集した機体', 'Edited design')} · {draft.name}
                </option>
              )}
              {reference.references.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <b>
              {d.engines === 8 ? '4 × 2' : '4 × 1'} · Ø {fmt(d.diameter, 5)} m
            </b>
          </div>
          <div className="wk-model">
            <Projection draft={draft} angle={angle} />
          </div>
          <div className="ro-tabs">
            {(
              [
                ['iso', t('斜め', 'Isometric')],
                ['top', t('上', 'Top')],
                ['front', t('正面', 'Front')],
                ['side', t('横', 'Side')],
              ] as const
            ).map(([k, v]) => (
              <button key={k} aria-pressed={angle === k} onClick={() => look(k)}>
                {v}
              </button>
            ))}
          </div>
          <dl className="wk-values">
            <NumberBox
              label={t('対角軸間距離', 'Motor diagonal')}
              value={fmt(g.length, 4)}
              unit="m"
            />
            <NumberBox label={t('直径比', 'Diameter ratio')} value={fmt(g.ratio, 4)} unit="D/l" />
            <NumberBox label={t('総質量', 'Gross mass')} value={fmt(d.mass, 4)} unit="kg" />
          </dl>
          <div className="wk-guidance">
            {t(
              '上の図は配置の確認用です。CFDは羽根を円板に置き換え、胴体とアームを含む機体で計算します。',
              'Use the view to check layout. CFD replaces blades with disks and includes the structure of the body and arms.',
            )}
          </div>
        </figure>
        <div className="wk-panel">
          <small>{t('ブラウザ内で新規計算', 'New calculation on this device')}</small>
          <h3>{t('4軸機を設計して解く', 'Design and solve a four-axis aircraft')}</h3>
          <div className="wk-group">
            <button
              type="button"
              disabled={reading || !!work}
              data-live-open
              onClick={() => inputFile.current?.click()}
            >
              {t('設計JSONを開く', 'Load design JSON')}
            </button>
            <input
              type="file"
              accept=".json,application/json"
              hidden
              data-live-file
              ref={inputFile}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void read(file)
              }}
            />
            <button
              type="button"
              disabled={reading || !!work}
              data-live-inputs
              onClick={() => saveInputs(draft, c)}
            >
              {t('入力を保存', 'Save inputs')}
            </button>
          </div>
          {invalidFile && (
            <p className="wk-notice" role="alert">
              {t(
                '設計を変更できませんでした。電動4軸機の設計JSONと計算設定を確認してください。',
                'Design unchanged. Check the JSON, four-axis electric layout and solver settings.',
              )}
            </p>
          )}
          <p className="ex-crm-note">
            {t(
              '保存した設定や設計例を読み込み、電力・電池・温度は計算し直します。',
              'Load a design or saved settings. Power, sizing and temperatures are computed anew.',
            )}
          </p>
          <fieldset className="wk-form" disabled={!!work || reading}>
            <legend>{t('外形と条件', 'Geometry and conditions')}</legend>
            <div className="wk-fields">
              {(['diameter', 'mass', 'length', 'width', 'minutes', 'alt'] as const).map((k) => (
                <Parameter key={k} field={k} t={t} d={d} set={(v) => apply({ [k]: v })} />
              ))}
            </div>
            <div className="wk-fields">
              <label>
                {t('格子数 / l', 'Cells / l')}
                <select
                  data-live-resolution
                  value={c.resolution}
                  onChange={(e) => set({ resolution: +e.target.value })}
                >
                  {[4, 6, 8, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}{' '}
                      {n === 4
                        ? t('· 試算', '· coarse')
                        : n === 12
                          ? t('· 基準', '· reference')
                          : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('有効粘性', 'Viscosity')} ν*
                <select
                  data-live-mix
                  value={c.viscosity}
                  onChange={(e) => set({ viscosity: +e.target.value })}
                >
                  {[0.0075, 0.015, 0.03].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('機体抵抗', 'Resistance')} λ*
                <select
                  data-live-drag
                  value={c.penalty}
                  onChange={(e) => set({ penalty: +e.target.value })}
                >
                  {[30, 60, 120].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ro-tabs ro-light">
              {forms.map(([k, label]) => (
                <button
                  key={k}
                  data-live-cell={k}
                  aria-pressed={c.cell === k}
                  onClick={() => set({ cell: k })}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="wk-auto">
              <input
                type="checkbox"
                data-live-auto
                checked={auto}
                onChange={(e) => all(e.target.checked)}
              />
              {t(
                '電池選定・過渡熱・FEMまで続ける',
                'Continue through sizing, transient heat and FEM',
              )}
            </label>
          </fieldset>
          {!valid && (
            <p role="alert">
              {t('直径比 D/l を0.16以上、0.707以下にしてください。', 'Use 0.16 ≤ D/l ≤ 0.707.')}
            </p>
          )}
          <div className="wk-group">
            {work ? (
              <button data-live-stop onClick={stop}>
                <Square size={12} />
                {t('計算を停止', 'Stop solver')}
              </button>
            ) : (
              <>
                <button
                  data-live-run
                  className="wk-action"
                  disabled={!valid}
                  onClick={() => void launch(auto ? 'all' : 'flow')}
                >
                  <Play size={13} />
                  {auto
                    ? t('CFDからFEMまで実行', 'Run CFD through FEM')
                    : t('CFDを実行', 'Run CFD')}
                </button>
                {study && (
                  <button data-live-size onClick={() => void launch('pack')}>
                    {t('この流れで電池を選定', 'Size battery for this flow')}
                  </button>
                )}
                <a
                  data-live-design-link
                  href={passToEditor(draft, undefined, undefined, c.cell, lang)}
                >
                  {t('形状を編集', 'Edit shape')} ↗
                </a>
                {c.input && (
                  <button onClick={() => set({ input: undefined })}>
                    {t('元の例に戻す', 'Reset to example')}
                  </button>
                )}
              </>
            )}
          </div>
          {work && (
            <div className="wk-progress" role="status">
              <div>{stage}</div>
              <progress
                max="1"
                value={work === 'flow' ? Math.min(1, fraction / 0.65) : fraction}
                aria-label={t('計算の進み具合', 'Calculation progress')}
              />
              {log && (
                <span>
                  {log[1]} steps · t {fmt(log[0], 2)} / 18 · max |∇·u| {log[6].toExponential(1)}
                </span>
              )}
            </div>
          )}
          {error && (
            <p className="wk-notice" role="alert">
              {errors[error]}
            </p>
          )}
          <p className="ex-crm-note">
            {t(
              '全域の非定常CFDです。格子数を上げると計算時間も増えます。機体と電池の合計質量は固定します。',
              'Transient CFD uses the full domain. Finer grids take longer. The total mass of the airframe and pack stays fixed.',
            )}
          </p>
        </div>
      </div>
      {study && <Solved s={study} c={c} t={t} set={set} lang={lang} choice={pack} draft={draft} />}
      {pack && <Sized choice={pack} t={t} draft={draft} />}
      <div className="wk-extra wk-panel">
        <small>03 · {t('全機の非線形FEM', 'Nonlinear airframe FEM')}</small>
        <h3>{t('構造計算の条件', 'Solid settings')}</h3>
        <fieldset disabled={!!work} className="wk-form">
          <MaterialFields t={t} c={c} set={set} />
        </fieldset>
        <p className="ex-crm-note">
          {t(
            'ホバー終了時の空気力と温度に対し、慣性リリーフを使う静的解析です。変更した材料定数は構造計算だけに使います。',
            'Static equilibrium at hover end uses inertia relief. The selected material constants apply only to the structural analysis.',
          )}
        </p>
        {pack?.best && !work && (
          <div className="wk-group">
            <button data-live-fem onClick={() => void launch('fem')}>
              <Play size={14} />
              {t('FEMを再計算', 'Recompute FEM')}
            </button>
          </div>
        )}
        {out && <Results out={out} c={c} t={t} body={{ id: draft.id, design: d }} />}
      </div>
    </>
  )
}

export function Live(props: Props) {
  const { c, t, set } = props
  if (c.invalid)
    return (
      <div className="wk-panel">
        <p role="alert">
          {t(
            'この設計の入力を読み取れません。電動4軸機を選択してください。',
            'This design could not be read. Choose an electric four-axis multirotor.',
          )}
        </p>
        <div className="wk-group">
          <button onClick={() => set({ invalid: false, input: undefined })}>
            {t('例から始める', 'Start with an example')}
          </button>
        </div>
      </div>
    )
  return <Controls {...props} />
}
