import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Clipboard, Download, Layers3 } from 'lucide-react'
import { download } from '../../common'
import { app } from '../../creativeHost'
import type { T, Draft } from '../types'
import { isViscous, viscousCases } from './viscous'
import { loads, PackLoad, type PackSettings } from './PackLoad'
import type { Grid, Conditions } from './euler'
import { cruise, defaults, jobFile, preview, type Layers } from './prismJob'
import { options, mechanics, validMechanics, type Setup } from './structure'
import './prisms.css'

type Props = {
  draft?: Draft
  resolution: number
  scale: number
  t: T
  grid: Grid
  flow: Conditions
  setup: Setup
  busy: boolean
}
export function RansPanel({
  t,
  grid,
  flow: original,
  setup,
  busy,
  draft,
  resolution,
  scale,
}: Props) {
  const openPanel = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const node = openPanel.current
    if (!node || new URLSearchParams(location.search).get('viscous') !== '1') return
    node.open = true
    const tick = requestAnimationFrame(() => node.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(tick)
  }, [])
  const [preset] = useState(() => {
    const key = new URLSearchParams(location.search).get('scenarioSA')
    return isViscous(key) && viscousCases[key].gridHash === grid.hash
      ? viscousCases[key]
      : undefined
  })
  const [input, set] = useState(() => {
    if (!preset?.conditions) return defaults(grid)
    const { reynolds, temperature, chord, layers, growth, firstM } = preset.conditions
    return { reynolds, temperature, chord, layers, growth, firstM }
  })
  const [atSpeed, match] = useState(
    () => new URLSearchParams(location.search).get('flight') === 'design',
  )
  const [pack, apply] = useState<PackSettings | undefined>(() => {
    if (!draft || !preset?.battery || draft.d.mass !== preset.battery.grossKg) return
    const source = loads(draft, preset.battery.pack)
    if (
      !source ||
      source.best.series !== preset.battery.pack.series ||
      source.best.parallel !== preset.battery.pack.parallel
    )
      return
    const selected = source.legs.find(({ i }) => i === preset.leg)?.settings
    if (
      selected &&
      Math.abs(selected.heatKw - (preset.settings.heatKw ?? -1)) < 1e-8 &&
      Math.abs(selected.ambientC - (preset.settings.ambientC ?? -200)) < 1e-8 &&
      Math.abs(selected.payloadKg - (preset.settings.payloadKg ?? -1)) < 1e-8
    )
      return selected
  })
  const previous = useRef(draft)
  useEffect(() => {
    if (previous.current?.engineering !== draft?.engineering || previous.current?.d !== draft?.d)
      apply(undefined)
    previous.current = draft
  }, [draft])
  const flight = useMemo(
    () => (draft && draft.d.span > 0 && draft.d.area > 0 ? cruise(draft.d) : undefined),
    [draft],
  )
  const using = !!flight?.wing && atSpeed
  const s = useMemo(
    () =>
      using && flight
        ? {
            ...input,
            temperature: flight.temperature,
            chord: flight.chord,
            reynolds: flight.reynolds,
          }
        : input,
    [using, flight, input],
  )
  const flow = useMemo(
    () => (using && flight ? { ...original, mach: flight.mach } : original),
    [original, flight, using],
  )
  const [editing, edit] = useState<keyof Layers>()
  const [couple, mode] = useState(preset?.coupled ?? true)
  const [goal, chooseGoal] = useState('angle')
  const [minAngle, lower] = useState('-1')
  const [maxAngle, upper] = useState('5')
  const [coefficient, setTarget] = useState('0.5')
  const searching = goal !== 'angle'
  const [writing, wait] = useState(false)
  const [message, say] = useState('')
  const [copied, copy] = useState('')
  const pending = useRef<AbortController | undefined>(undefined)
  const result = useMemo(() => preview(grid, flow, s), [grid, flow, s])
  const base = mechanics()
  const required =
    draft && draft.d.mass > 0 ? (9.80665 * draft.d.mass) / (grid.area * result.q) : undefined
  const sameMass =
    goal !== 'weight' ||
    !draft ||
    !!pack ||
    setup.structure.support !== 'inertia' ||
    setup.structure.inertiaKg === draft.d.mass ||
    !setup.structure.inertiaKg
  const desired = goal === 'weight' ? required : Number(coefficient)
  const goalValid =
    !searching ||
    (sameMass &&
      minAngle !== '' &&
      maxAngle !== '' &&
      Number(minAngle) >= -3 &&
      Number(minAngle) < Number(maxAngle) &&
      Number(maxAngle) <= 6 &&
      (goal === 'weight' || coefficient !== '') &&
      desired != null &&
      desired >= -5 &&
      desired <= 5)
  const setupValid =
    result.valid &&
    validMechanics(setup.structure) &&
    setup.young >= 0.001 &&
    setup.young <= 1000 &&
    (grid.key !== 'local' || !!grid.tet)
  const valid = setupValid && goalValid
  const sweep = scale === 8 && [24, 32, 48].includes(resolution)
  const segmentModel = draft?.engineering?.settings
  const followOn =
    using &&
    flow.sideslip === 0 &&
    segmentModel?.profile !== 'manual' &&
    !segmentModel?.ambientShift
  function saveDesign() {
    if (!draft || !valid || !followOn) return
    const { id, name, paint, d, engineering } = draft
    const data = { schema: 'aero-design/1', id, name, paint, design: d, engineering }
    download(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      'aircraft.json',
    )
  }
  const command =
    'python -m ' +
    app.toLowerCase() +
    '.creative.volume.hybrid ' +
    (searching ? 'lift' : couple ? 'couple' : 'run') +
    ' rans.zip study --threads 2 --full-field --young-gpa ' +
    setup.young +
    (searching
      ? (goal === 'weight' ? ' --mass-kg ' + draft?.d.mass : ' --target ' + Number(coefficient)) +
        ' --lower ' +
        Number(minAngle) +
        ' --upper ' +
        Number(maxAngle) +
        (couple ? ' --updates 6' : '')
      : '') +
    (couple && setup.relaxation !== 1 ? ' --relaxation ' + setup.relaxation : '') +
    options
      .filter(
        (k) =>
          !(pack && Object.hasOwn(pack, k)) &&
          k !== 'tolerance' &&
          setup.structure[k] !== base[k] &&
          (k !== 'inertiaKg' || setup.structure.support === 'inertia'),
      )
      .map((k) => ' --set ' + k + '=' + setup.structure[k])
      .join('') +
    (setup.structure.tolerance < 1e-8 ? ' --set tolerance=' + setup.structure.tolerance : '') +
    (pack
      ? Object.entries(pack)
          .map(([k, v]) => ' --set ' + k + '=' + v)
          .join('')
      : '')
  useEffect(() => {
    say('')
    return () => pending.current?.abort()
  }, [grid, flow, s])
  async function save() {
    const controller = new AbortController()
    pending.current = controller
    wait(true)
    try {
      const blob = await jobFile(grid, flow, s, controller.signal)
      if (!controller.signal.aborted) {
        download(blob, 'rans.zip')
        say(
          t(
            '入力を保存しました。解析はPC上で実行します。',
            'Saved the inputs. Run the solver on your computer.',
          ),
        )
      }
    } catch {
      if (!controller.signal.aborted)
        say(t('格子と構造の照合に失敗しました。', 'Could not verify the fluid and solid grids.'))
    } finally {
      if (pending.current === controller) wait(false)
    }
  }
  async function clipboard() {
    try {
      await navigator.clipboard.writeText(command)
      copy(command)
    } catch {
      say(
        t('表示したコマンドを選択してコピーしてください。', 'Select the command below to copy it.'),
      )
    }
  }
  function field(
    key: keyof Layers,
    label: string,
    low: number,
    high: number,
    step: number | 'any' = 'any',
    scale = 1,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          data-prism-input={key}
          readOnly={using && ['reynolds', 'chord', 'temperature'].includes(key)}
          min={low}
          max={high}
          step={step}
          value={
            Number.isFinite(s[key])
              ? editing === key
                ? s[key] * scale
                : Number((s[key] * scale).toPrecision(9))
              : ''
          }
          onFocus={() => edit(key)}
          onBlur={() => edit(undefined)}
          onChange={(e) => set({ ...input, [key]: e.target.valueAsNumber / scale })}
        />
      </label>
    )
  }
  const format = (v: number) => v.toLocaleString('en-US')
  return (
    <details className="sa-job" data-rans-panel ref={openPanel}>
      <summary>
        <Layers3 /> {t('粘性流れと全機FEM', 'Viscous flow and full-airframe FEM')}
        <small>SU2 · RANS / SA</small>
      </summary>
      <p>
        {t(
          '現在の機体と左右両翼を含む格子を使います。レイノルズ数と温度から動圧を求めるため、Euler用の静圧は使いません。',
          'Uses the current airframe and both wings. Reynolds number and temperature determine q independently of the Euler static pressure.',
        )}
      </p>
      <fieldset disabled={writing || busy}>
        <legend>
          Mach {Number(flow.mach.toPrecision(7))} · α {flow.angle}° · β {flow.sideslip}°
        </legend>
        {draft && flight?.wing && (
          <label className="sa-flight">
            <input
              type="checkbox"
              data-design-cruise
              checked={using}
              onChange={(e) => match(e.target.checked)}
            />
            {t('設計の巡航速度と高度を使用', 'Use design cruise and altitude')} ·{' '}
            {Number(draft.d.speed.toFixed(2))} m/s · {draft.d.alt} m
          </label>
        )}
        <div className="sa-inputs">
          {field('reynolds', 'Re', 1e6, 3e7)}
          {field('chord', t('基準翼弦 m', 'Reference chord m'), 0.00001, 1e6)}
          {field('temperature', t('静温 K', 'Static T · K'), 200, 350)}
          {field('layers', t('プリズム層数', 'Prism layers'), 2, 32, 1)}
          {field('growth', t('厚さの倍率', 'Growth factor'), 1, 1.8)}
          {field(
            'firstM',
            t('第1層 µm · 0 は自動', 'First µm · 0 auto'),
            0,
            grid.length * 20000,
            'any',
            1e6,
          )}
        </div>
        {setupValid ? (
          <div data-rans-preview className="sa-metrics">
            <span>
              q <b>{result.q.toFixed(2)} Pa</b>
            </span>
            <span>
              {t('第1層目標', 'Target')} <b>{(result.firstM * 1e6).toPrecision(4)} µm</b>
            </span>
            <span>
              PRISM6 <b>{format(result.prisms)}</b>
            </span>
            <span>
              {t('流体要素計', 'Flow cells')} <b>{format(result.cells)}</b>
            </span>
          </div>
        ) : (
          <p role="alert">
            {t(
              'Mach 0.15〜0.9、迎角 −3〜6°、横滑り ±10°、構造格子と入力範囲を確認してください。上限は100万点、200万要素です。',
              'Check M 0.15–0.9, α −3 to 6°, β ±10°, the solid grid and layer settings. Limit of 1M nodes and 2M cells.',
            )}
          </p>
        )}
        <p>
          {t(
            '第1層の厚さは鋭い角や狭い部分で自動調整します。実際の厚さと y⁺ は計算後に確認してください。',
            'Layer thickness can decrease near corners. Check actual heights and y⁺ after solving.',
          )}
        </p>
        {draft && valid && draft.d.mass > 0 && (
          <p data-rans-required>
            {t(
              'この動圧で機体重量と等しい揚力に必要な CL',
              'Lift coefficient needed to balance weight at this q',
            )}{' '}
            <strong>{((9.80665 * draft.d.mass) / (grid.area * result.q)).toPrecision(5)}</strong> ·{' '}
            {t('推力の鉛直成分を除く', 'Without vertical thrust')}
          </p>
        )}
        <div className="sa-inputs sa-goal">
          <label>
            {t('迎角の決め方', 'Incidence condition')}
            <select data-rans-goal value={goal} onChange={(e) => chooseGoal(e.target.value)}>
              <option value="angle">{t('指定した迎角を使用', 'Fixed angle')}</option>
              <option value="cl">{t('CLを指定', 'Target lift coefficient')}</option>
              {draft && draft.d.mass > 0 && (
                <option value="weight">{t('重量に揚力を合わせる', 'Match weight')}</option>
              )}
            </select>
          </label>
          {goal === 'cl' && (
            <label>
              {t('目標 CL', 'Target CL')}
              <input
                type="number"
                data-target-cl
                value={coefficient}
                min={-5}
                max={5}
                step="any"
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
          )}
          {searching && (
            <>
              <label>
                {t('迎角の下限 / °', 'Lower angle / °')}
                <input
                  type="number"
                  data-rans-low
                  value={minAngle}
                  min={-3}
                  max={6}
                  step="any"
                  onChange={(e) => lower(e.target.value)}
                />
              </label>
              <label>
                {t('迎角の上限 / °', 'Upper angle / °')}
                <input
                  type="number"
                  data-rans-high
                  value={maxAngle}
                  min={-3}
                  max={6}
                  step="any"
                  onChange={(e) => upper(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
        {!goalValid && (
          <p role="alert" data-goal-invalid>
            {!sameMass
              ? t(
                  '慣性リリーフ質量を機体総質量に合わせてください。',
                  'Match the inertia-relief mass to the design gross mass.',
                )
              : goal === 'weight' && required != null && required > 5
                ? t(
                    'この動圧で機体の重量を支えるにはCLが5を超えます。巡航条件を確認してください。',
                    'The required CL exceeds 5 at this dynamic pressure. Check the cruise conditions.',
                  )
                : t(
                    '−3〜6°で下限を上限より小さくし、目標CLを−5〜5の範囲で指定してください。',
                    'Use ordered angles from −3 to 6° and a target CL from −5 to 5.',
                  )}
          </p>
        )}
        {searching && (
          <p>
            {t(
              'PCで上下限の流れを解き、目標を挟むときだけ間の迎角を試します。最大8点。変形を反映する場合は各点で反復します。推力とモーメントの釣り合いは調整しません。',
              'On your computer, solve the bounds and test intermediate angles only if they bracket the target. Up to eight points, with optional deformation feedback at each. Thrust and moment balance are separate.',
            )}
          </p>
        )}
        {draft?.d.energy === 'battery' && (
          <PackLoad
            t={t}
            draft={draft}
            active={pack}
            specified={preset?.battery?.pack}
            apply={apply}
            reset={() => apply(undefined)}
          />
        )}
        <div className="sa-tools">
          <button type="button" data-save-rans disabled={!valid} onClick={() => void save()}>
            <Download />
            {writing ? t('準備中', 'Preparing') : t('解析入力を保存', 'Save inputs')} · ZIP
          </button>
          <label>
            <input
              type="checkbox"
              checked={couple}
              data-rans-couple
              onChange={(e) => mode(e.target.checked)}
            />
            {t('変形を流れに反映', 'Update flow after deformation')}
          </label>
        </div>
      </fieldset>
      <p>
        {t(
          'ZIPには流体条件と格子、下のコマンドには構造・発熱の条件を含みます。PCで SU2 8.6 と Python の追加機能をインストールし、ZIPのある場所で実行します。初期形状で計算する場合はチェックを外してください。',
          'The ZIP stores flow inputs and meshes. The command stores solid and heat inputs. Install SU2 8.6 and the Python extras on your computer. Run from the ZIP folder. Clear the checkbox for fixed geometry.',
        )}
      </p>
      <div className="sa-tools">
        <code data-rans-command>
          {goalValid ? command : t('条件を確認してください', 'Review the inputs')}
        </code>
        <button type="button" disabled={!valid} onClick={() => void clipboard()}>
          {copied === command ? <Check /> : <Clipboard />}
          {t('コピー', 'Copy')}
        </button>
      </div>
      {draft && goal === 'weight' && (
        <div className="sa-follow" data-power-follow>
          <b>
            {t(
              '重量に見合う揚力が得られた後の電池選定',
              'Size a pack after matching lift to weight',
            )}
          </b>
          {followOn ? (
            <>
              <p>
                {t(
                  '設計JSONをZIPと同じ場所に保存します。上の計算が met で終わったら、同じ機体の全抗力から巡航電力を求めます。質量は固定し、機体と電池の過渡熱、巡航終了時の構造応答を計算します。',
                  'Save the design beside the ZIP. After a met result, use total drag for cruise demand at fixed mass, then solve the thermal history and the cruise-end structure.',
                )}{' '}
                {sweep
                  ? t('12条件の温度余裕は1 Kです。', 'The twelve samples use 1 K thermal margin.')
                  : t(
                      '現在の格子で基準の冷却条件を確認します。',
                      'This grid uses nominal cooling.',
                    )}
              </p>
              <div className="sa-tools">
                <code data-performance-command>
                  {'python -m ' +
                    app.toLowerCase() +
                    '.creative.volume.hybrid.performance aircraft.json study mission --grid ' +
                    resolution +
                    ' --scale ' +
                    scale +
                    (sweep ? ' --sweep' : '')}
                </code>
                <button
                  type="button"
                  data-performance-design
                  disabled={!valid || busy}
                  onClick={saveDesign}
                >
                  <Download /> aircraft.json
                </button>
              </div>
              <p>
                {t(
                  '結果は mission/performance.json、再解析の入力は mission/design.json です。',
                  'See mission/performance.json for results. Open mission/design.json to revisit the electrical study.',
                )}
              </p>
            </>
          ) : (
            <p>
              {t(
                '設計巡航、横滑り角0°、自動区間、外気温の補正0 Kで使用します。',
                'Use design cruise, zero sideslip, automatic mission legs and zero ambient offset.',
              )}
            </p>
          )}
          <a href={'./examples/?study=power&lang=' + t('ja', 'en')}>
            {t('電動の翼胴一体型で試す', 'Explore the electric wing example')} ↗
          </a>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <p>
        {searching
          ? t(
              'study/lift.json の state が met の場合は、selected に対応する run-番号/result の荷重を使います。unbracketed は両端で目標を挟めず、incomplete は回数上限を示します。',
              'If study/lift.json reports met, open the result folder of the selected run. Unbracketed means the endpoints missed the bracket. Incomplete means the trial limit was reached.',
            )
          : t(
              '収束後、study/result の loads.stl・loads.tet・loads.json を「全機3D解析」で開けます。流れの断面も見る場合は flow.vtk.gz と flow.fields.json を追加します。',
              'Open loads.stl, loads.tet and loads.json in Airframe 3D from study/result. Include flow.vtk.gz and flow.fields.json for flow sections.',
            )}{' '}
        <a
          href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms'}
          target="_blank"
          rel="noreferrer"
        >
          {t('手順と検証例', 'Setup and worked cases')} ↗
        </a>
      </p>
    </details>
  )
}
