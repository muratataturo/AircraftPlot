import { useMemo, useState } from 'react'
import { Download, Link2 } from 'lucide-react'
import indexFile from '../../generated/placement-index.json'
import { useArtifact } from '../artifacts'
import type { ExampleProps } from '../WeightExample'
import type { T } from '../types'
import { LiftTrace } from '../volume/LiftTrace'
import '../volume/weight.css'
import { MapView, type View } from './Map'
import { fmt, signed, HeatChart, BalanceChart } from './Charts'
import { Laboratory } from './Laboratory'
import { editor, fromCase, json, saveInput, table } from './files'
import {
  accepted,
  gains,
  previewPoint,
  quantities,
  type Quantity,
  type Local,
  type Case,
  type Study,
} from './model'

export default function Explorer(props: ExampleProps) {
  const { bytes, error, retry } = useArtifact('placement', indexFile)
  const data = useMemo(
    () => (bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Study) : undefined),
    [bytes],
  )
  if (error)
    return (
      <button data-place-reload onClick={retry}>
        {props.t('電池配置データを再読込', 'Retry battery study')}
      </button>
    )
  if (!data) return <p role="status">{props.t('解析結果を照合中…', 'Checking study integrity…')}</p>
  return <Gallery {...props} rows={data.cases} />
}

function scenario(r: Case, t: T) {
  const title: Record<string, string> = {
    x57: t('X-57 概念形状 · 100 km', 'X-57 concept · 100 km'),
    long: t('X-57 概念形状 · 150 km', 'X-57 concept · 150 km'),
    evlift: t('電動垂直離着陸機 · 75 m/s', 'eVTOL concept · 75 m/s'),
    cold: t('X-57 · 熱膨張なし', 'X-57 · expansion off'),
  }
  return title[r.scenario] ?? r.target.id
}
function verdict(r: Case, t: T) {
  switch (r.state) {
    case 'matched':
      return t('両条件を満たす候補', 'Both tolerances met')
    case 'sample':
      return t('探索中', 'Solving')
    case 'unbracketed':
      return t('両端で同じ符号', 'Same sign at both ends')
    case 'limit':
      return t('試行上限', 'Station limit')
    case 'resolution':
      return t('位置の分解能に到達', 'Station resolution reached')
    case 'failed':
      return t('計算未完了', 'Incomplete solve')
    case 'temperature':
      return t('電池温度が上限超過', 'Cell limit exceeded')
    case 'stopped':
      return t('停止済み', 'Stopped')
    default:
      return t('目標揚力に未到達', 'No lift match')
  }
}

function Gallery({ rows, t, lang, app }: ExampleProps & { rows: Case[] }) {
  const [q] = useState(() => {
    const p = new URLSearchParams(location.search)
    return p.get('study') === 'placement' ? p : new URLSearchParams()
  })
  const [id, choose] = useState(() => q.get('run'))
  const current = rows.find((r) => r.key === id) ?? rows[0]
  const mesh = current.target.controls.grid
  const variants = rows.filter((x) => x.scenario === current.scenario)
  const choices = rows.filter((r, i) => i === rows.findIndex((v) => v.scenario === r.scenario))
  const [mode, edit] = useState(q.get('mode') === 'live')
  const [busy, lock] = useState(false)
  const [local, receive] = useState<Local>()
  const [picked, pick] = useState(() =>
    q.has('pos') && /^\d+$/.test(q.get('pos')!) && current.key === id ? Number(q.get('pos')) : -1,
  )
  const [view, change] = useState<View>(() => {
    const k = q.get('field') as Quantity,
      g = q.get('gain')
    return {
      field: quantities.includes(k) ? k : 'temperature',
      half: q.get('cut') !== '0',
      gain: g && gains.includes(+g) ? +g : 20,
    }
  })
  const [copied, remember] = useState('')
  const repo = 'https://github.com/muratataturo/' + app
  const item = mode ? local?.item : current
  const index = item ? (item.positions[picked] ? picked : previewPoint(item)) : 0
  const url = (r = current, pos = index, v = view, live = mode) => {
    const u = new URL(location.href)
    u.search = new URLSearchParams({
      lang,
      study: 'placement',
      run: r.key,
      ...(live ? { mode: 'live' } : { pos: String(pos) }),
      field: v.field,
      cut: v.half ? '1' : '0',
      gain: String(v.gain),
    }).toString()
    return u
  }
  function replace(u: URL) {
    remember('')
    try {
      history.replaceState(null, '', u)
    } catch {
      /* The URL can also be copied manually. */
    }
  }
  function move(r: Case, live = mode) {
    if (busy) return
    choose(r.key)
    edit(live)
    receive(undefined)
    pick(-1)
    replace(url(r, previewPoint(r), view, live))
  }
  const pair = (r: Case, i: number) => {
    const v: View = { field: 'stress', gain: 20, half: true }
    choose(r.key)
    pick(i)
    change(v)
    replace(url(r, i, v))
  }
  const onPick = (i: number) => {
    pick(i)
    if (!mode) replace(url(current, i))
  }
  const onView = (v: View) => {
    change(v)
    replace(url(current, index, v))
  }
  async function share() {
    const u = url().href
    try {
      await navigator.clipboard.writeText(u)
      remember('ok')
    } catch {
      remember(u)
    }
  }
  const note =
    current.scenario === 'evlift'
      ? t(
          '巡航速度を58.33 m/sから75 m/sに変更し、3D Euler法が扱えるマッハ数にしています。',
          'Cruise speed was raised from 58.33 to 75 m/s to enter the Euler solver’s Mach range.',
        )
      : current.scenario === 'cold'
        ? t(
            '温度は計算しています。熱膨張係数だけをゼロにした対照例です。',
            'This control retains heating but sets the expansion coefficient to zero.',
          )
        : ''
  return (
    <div data-place-loaded={current.key}>
      <div className="pl-tool">
        <select
          data-place-mission
          value={current.scenario}
          disabled={busy}
          aria-label={t('機体とミッション', 'Aircraft and mission')}
          onChange={(e) => {
            const cluster = rows.filter((a) => a.scenario === e.target.value)
            move(cluster.find((a) => a.target.controls.grid === mesh) ?? cluster[0])
          }}
        >
          {choices.map((r) => (
            <option key={r.key} value={r.scenario}>
              {scenario(r, t)}
            </option>
          ))}
        </select>
        <div className="pl-controls" role="group" aria-label={t('解析方法', 'Study mode')}>
          <button
            disabled={busy}
            data-place-mode="library"
            aria-pressed={!mode}
            onClick={() => {
              if (mode) move(current, false)
            }}
          >
            {t('計算例', 'Examples')}
          </button>
          <button
            disabled={busy}
            data-place-mode="live"
            aria-pressed={mode}
            onClick={() => {
              if (!mode) move(current, true)
            }}
          >
            {t('条件を変えて解く', 'New calculation')}
          </button>
        </div>
        {!mode && (
          <button data-place-share onClick={share}>
            <Link2 />
            {copied === 'ok' ? t('コピー済み', 'Copied') : t('この試行を共有', 'Copy trial link')}
          </button>
        )}
      </div>
      {copied && copied !== 'ok' && (
        <input
          readOnly
          aria-label="URL"
          data-place-url
          value={copied}
          onFocus={(e) => e.target.select()}
        />
      )}
      {note && <p>{note}</p>}
      {mode ? (
        <Laboratory
          key={current.key}
          base={current}
          t={t}
          lang={lang}
          busy={busy}
          lock={lock}
          present={(v) => {
            receive(v)
            pick(-1)
          }}
        />
      ) : (
        <div className="pl-grid-options">
          {variants.map((r) => {
            const winner = r.selected === null ? null : r.positions[r.selected]
            const c = r.target.controls
            const last = r.positions.at(-1)!
            return (
              <button
                key={r.key}
                data-place-grid={c.grid}
                aria-pressed={r.key === current.key}
                onClick={() => move(r)}
              >
                <span>
                  {c.grid}
                  {t('分割', ' divisions')}
                </span>
                <b>{winner ? winner.stationPct.toFixed(2) + '%' : t('候補なし', 'No match')}</b>
                <small>
                  {winner
                    ? 'α ' + winner.angle.toFixed(3) + '° · ' + signed(winner.pitchCgNm, 3) + ' N·m'
                    : verdict(r, t) + ' · ' + signed(last.pitchCgNm, 3) + ' N·m'}
                </small>
              </button>
            )
          })}
        </div>
      )}
      {!mode && ['x57-24', 'cold-24'].includes(current.key) && (
        <Control t={t} choose={pair} rows={rows} active={current} position={index} />
      )}
      {item && (
        <Results
          item={item}
          t={t}
          lang={lang}
          repo={repo}
          index={index}
          change={onPick}
          local={local}
          view={view}
          setView={onView}
        />
      )}
      <details className="pl-method">
        <summary>{t('何を解き、何を仮定したか', 'Model assumptions and limitations')}</summary>
        <p>
          {t(
            '飛行区間ごとの電力は抗力極線から計算し、電圧、電流、温度、容量と質量の制約で最も軽い電池を選びます。同じ総質量と電池を保ち、接触部に質量と熱を同じ重みで配分します。',
            'The mission polar sets segment power. Voltage, current, temperature, capacity and mass constraints determine the lightest pack. Gross and pack masses stay fixed across stations. Heat and mass use the same contact weights.',
          )}
        </p>
        <p>
          {t(
            '3次元の過渡熱伝導を解き、巡航終了時の温度を固定します。各迎角で非粘性Euler流れ、外板と内部の非線形変形を反復し、慣性リリーフで自由な機体の荷重を求めます。推力線は重心を通ると仮定しています。',
            'Transient 3D conduction supplies a frozen end-of-cruise temperature field. At each incidence the inviscid Euler and nonlinear skin and solid solutions iterate together, with inertia relief. Thrust is assumed to act through the center of gravity.',
          )}
        </p>
        <p>
          {t(
            '粗い格子では圧力抗力に数値誤差が大きく出ます。推進系との釣り合い、安定性、電池の収納空間と取付強度は未評価です。実機の設計値や安全性を保証するものではありません。',
            'Coarse grids can introduce large pressure drag errors. Propulsive equilibrium, stability, installation space and mount strength remain unchecked. These idealized calculations cannot establish flight readiness.',
          )}
        </p>
        <div className="bal-actions pl-controls">
          <a href={repo + '/tree/v1.14.0/examples/volume/placement'}>
            {t('計算手順と出典', 'Reproduction and sources')} ↗
          </a>
          {['positions', 'heat', 'checks'].map((k) => (
            <a key={k} download href={'./placement/' + k + '.csv'}>
              {k}.csv
            </a>
          ))}
        </div>
      </details>
    </div>
  )
}

type Props = {
  item: Case
  t: T
  lang: string
  repo: string
  index: number
  change: (index: number) => void
  local?: Local
  view: View
  setView: (v: View) => void
}
function Results({ item: r, t, lang, repo, index, change, local, view, setView }: Props) {
  const { target: a } = r
  const { pack, legs, thermal } = a.battery
  const p = r.positions[index]
  const rec = r.records[index]
  const point = r.selected === null ? null : r.positions[r.selected]
  const level = r.state === 'matched' ? 'ok' : r.state === 'sample' ? 'sample' : 'none'
  const data = fromCase(r)
  const error = rec?.validation
  const checks = rec?.checks?.[p?.selected]
  const cruise = legs[a.cruiseIndex]
  return (
    <div className="pl-results" data-place-state={r.state} data-place-view={p?.index}>
      <div className="pl-result-head" data-result={level}>
        <div>
          <small>{verdict(r, t)}</small>
          <b data-place-answer>
            {point
              ? point.stationPct.toFixed(3) + '%'
              : r.state === 'sample'
                ? t('計算中', 'Running')
                : t('候補なし', 'No placement')}
          </b>
        </div>
        <div>
          <small>{t('電池パック', 'Battery pack')}</small>
          <b data-place-pack>{fmt(pack.kg, 6)} kg</b>
          <span>
            {pack.series}s × {pack.parallel}p
          </span>
        </div>
        <div>
          <small>{t('巡航電力', 'Cruise power')}</small>
          <b>{fmt(cruise.powerKw)} kW</b>
          <span>{fmt(a.design.km)} km</span>
        </div>
        <div>
          <small>{t('計算した位置', 'Stations solved')}</small>
          <b>{r.positions.length}</b>
          <span>
            {r.positions.reduce((n, x) => n + x.trials, 0)}
            {t('回の迎角計算', ' angle trials')}
          </span>
        </div>
      </div>
      {r.state === 'unbracketed' && (
        <p className="pl-caution" data-place-no-bracket>
          {t(
            '前端と後端でモーメントの符号が変わりません。区間内に解があるかは未確定です。下の図では計算した各端の状態を確認できます。',
            'Both endpoints have the same moment sign. An interior solution remains undetermined. Inspect the two trials below.',
          )}
        </p>
      )}
      {r.state === 'temperature' && (
        <p className="pl-caution">
          {t(
            'モーメントは許容範囲に入りましたが、電池の最高温度が上限を超えました。',
            'Moment matched, but the peak cell temperature exceeded the limit.',
          )}
        </p>
      )}
      {r.failedLift && (
        <div className="pl-error">
          <b>
            {t('迎角探索の中断位置', 'Lift search stopped at')} {fmt(r.failedStation!)}%
          </b>
          <LiftTrace s={r.failedLift} t={t} />
        </div>
      )}
      {p && (
        <>
          <div className="pl-detail-head">
            <h3>
              {t('試行', 'Trial')} {index + 1} · {p.stationPct.toFixed(3)}%
            </h3>
            <span data-place-candidate={accepted(r, index)}>
              {accepted(r, index) ? t('採用候補', 'Selected') : t('比較用の試行', 'Trial only')}
            </span>
            <span>
              {t('巡航終了', 'End cruise')} {(p.thermalSeconds / 60).toFixed(2)} min
            </span>
          </div>
          <div className="pl-pair">
            <MapView {...{ item: r, index, t, local, view, setView }} />
            <BalanceChart {...{ item: r, index, t, change }} />
          </div>
          <div className="pl-figures">
            <div>
              <small>{t('揚力 − 重量', 'Lift − weight')}</small>
              <b data-place-force>{signed(p.deltaN, 5)} N</b>
              <span>
                {t('許容差', 'Tolerance')} ±{fmt(a.controls.lift_tolerance * a.weightN)} N
              </span>
            </div>
            <div>
              <small>{t('電池の最高温度', 'Peak cell temperature')}</small>
              <b data-place-cell>{p.peakCellC.toFixed(2)}°C</b>
              <span>
                {t('温度余裕', 'Margin')} {signed(p.marginC)}°C
              </span>
            </div>
            <div>
              <small>{t('最大変位', 'Maximum displacement')}</small>
              <b>{fmt(p.maxDispMm)} mm</b>
              <span>α {p.angle.toFixed(4)}°</span>
            </div>
            <div>
              <small>{t('内部の最大応力', 'Peak solid stress')}</small>
              <b>{fmt(p.maxMisesMPa)} MPa</b>
              <span>
                {t('外板', 'Skin')} {fmt(p.skinMisesMPa)} MPa
              </span>
            </div>
          </div>
          <div className="pl-pair pl-lower">
            <HeatChart item={r} t={t} index={index} key={r.key + '-' + index} />
            <div className="pl-card">
              <h3>{t('電池と荷重の内訳', 'Pack and load breakdown')}</h3>
              <dl>
                {[
                  [
                    t('電池以外に残る質量', 'Non-battery mass'),
                    fmt(a.design.mass - pack.kg) + ' kg',
                  ],
                  [t('電池容量', 'Pack energy'), fmt(pack.nominalKwh) + ' kWh'],
                  [t('飛行後の充電率', 'End state of charge'), fmt(pack.endSoc, 4) + '%'],
                  [t('セル温度の上限', 'Cell temperature limit'), fmt(thermal.maxCellC) + '°C'],
                  [t('巡航終了時のセル温度', 'End-cruise cell temperature'), fmt(p.cellC) + '°C'],
                  [
                    t('揚力 / 重量', 'Lift / weight'),
                    fmt(p.liftN, 7) + ' / ' + fmt(a.weightN, 7) + ' N',
                  ],
                  [t('圧力抗力 × 速度', 'Pressure drag × speed'), fmt(p.pressureWorkKw, 5) + ' kW'],
                  [t('飛行計画の巡航電力', 'Mission cruise power'), fmt(cruise.powerKw) + ' kW'],
                ].map(([label, v]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="pl-caution">
                {t(
                  '電池の選定には抗力極線から求めた飛行計画の電力を使います。粗い格子の圧力抗力には数値誤差が含まれ、推進効率の扱いも異なります。',
                  'Pack sizing uses mission power from a polar. Pressure drag is sensitive to numerical dissipation, and drag times speed omits propulsion losses.',
                )}
              </p>
            </div>
          </div>
          <details className="pl-audit">
            <summary>{t('迎角の探索履歴と数値検査', 'Angle trials and numerical checks')}</summary>
            <div className="pl-pair">
              <div className="pl-lift">
                <LiftTrace key={r.key + '-' + index} t={t} s={rec.lift} />
              </div>
              <div className="pl-card">
                <dl>
                  <div>
                    <dt>{t('流体セル数', 'Fluid cells')}</dt>
                    <dd>{a.mesh.fluidCells.toLocaleString('en-US')}</dd>
                  </div>
                  <div>
                    <dt>{t('熱収支の最大残差', 'Max energy imbalance')}</dt>
                    <dd>{p.energyErrorJ.toExponential(2)} J</dd>
                  </div>
                  <div>
                    <dt>{t('最小体積比（固体 / 流体）', 'Min volume ratio · solid / fluid')}</dt>
                    <dd>
                      {fmt(p.minJ)} / {fmt(p.minFluidJ)}
                    </dd>
                  </div>
                  {error && (
                    <>
                      <div>
                        <dt>{t('セル温度の差', 'Cell difference')}</dt>
                        <dd>{error.cellErrorK.toExponential(2)} K</dd>
                      </div>
                      <div>
                        <dt>{t('機体温度の差', 'Solid difference')}</dt>
                        <dd>{error.solidErrorK.toExponential(2)} K</dd>
                      </div>
                      <div>
                        <dt>{t('モーメント再積分の差', 'Reintegrated moment gap')}</dt>
                        <dd>{error.momentGap.toExponential(2)} N·m</dd>
                      </div>
                    </>
                  )}
                  {checks && (
                    <>
                      <div>
                        <dt>{t('圧力の再積分誤差', 'Pressure reintegration error')}</dt>
                        <dd>{checks.pressureError.toExponential(2)}</dd>
                      </div>
                      <div>
                        <dt>{t('応力の相対誤差', 'Relative stress error')}</dt>
                        <dd>{checks.stressRelL2.toExponential(2)}</dd>
                      </div>
                    </>
                  )}
                </dl>
                <p>
                  {error
                    ? t(
                        '温度差は同じ入力を別の積分法で解いた、各区間終了時の最大差です。実測との差は未評価です。',
                        'Thermal differences compare two integrators at leg ends. Experimental errors remain unknown.',
                      )
                    : t(
                        '独立した再計算は配布例に対して実施しています。',
                        'Independent verification is provided for the archived examples.',
                      )}
                </p>
              </div>
            </div>
          </details>
        </>
      )}
      <div className="bal-actions pl-controls">
        {r.archive && (
          <a data-place-archive href={repo + '/releases/download/v1.14.0/' + r.archive.file}>
            <Download />
            {t('全試行 ZIP', 'Full trials ZIP')} · {(r.archive.bytes / 1048576).toFixed(1)} MiB
          </a>
        )}
        {!local && (
          <button data-place-scenario onClick={() => saveInput(data)}>
            {t('入力 JSON', 'Input JSON')}
          </button>
        )}
        {!!r.positions.length && (
          <button data-place-table onClick={() => table(r)}>
            {t('配置一覧 CSV', 'Stations CSV')}
          </button>
        )}
        <button
          disabled={r.state === 'sample'}
          data-place-json
          onClick={() => json(r, 'placement-' + r.key)}
        >
          {t('探索履歴 JSON', 'Search JSON')}
        </button>
        {!local && (
          <a data-place-editor href={editor(data, lang)}>
            {t('機体を編集', 'Edit aircraft')} ↗
          </a>
        )}
      </div>
    </div>
  )
}

function Control({
  t,
  rows,
  choose,
  active,
  position,
}: {
  t: T
  rows: Case[]
  choose: (r: Case, n: number) => void
  active: Case
  position: number
}) {
  const ordinary = rows.find((r) => r.key === 'x57-24')
  const control = rows.find((r) => r.key === 'cold-24')
  if (!ordinary || !control) return null
  // Only the two common stations have identical prescribed temperatures.
  const i = position === 1 ? 1 : 0
  const p = ordinary.positions[i],
    q = control.positions[i]
  if (p.fieldSHA256 !== q.fieldSHA256 || p.stationPct !== q.stationPct) return null
  return (
    <details className="pl-compare" data-place-compare>
      <summary>
        {t(
          '同じ温度分布で、熱膨張の有無を比較',
          'Compare thermal expansion on and off at the same temperature',
        )}
      </summary>
      <div className="pl-controls">
        {[0, 1].map((j) => (
          <button
            key={j}
            data-place-anchor={j}
            aria-pressed={j === i}
            onClick={() => choose(active, j)}
          >
            {ordinary.positions[j].stationPct}%
          </button>
        ))}
        <span>
          {t('最大変位の比', 'Displacement ratio')} {fmt(p.maxDispMm / q.maxDispMm, 3)}× ·{' '}
          {t('内部最大応力の比', 'Stress ratio')} {fmt(p.maxMisesMPa / q.maxMisesMPa, 3)}×
        </span>
      </div>
      <div className="pl-control-grid">
        {[ordinary, control].map((r) => {
          const a = r.positions[i]
          return (
            <button
              key={r.key}
              data-place-control={r.key}
              aria-pressed={r.key === active.key && position === i}
              onClick={() => choose(r, i)}
            >
              <b>
                {r === control ? t('熱膨張なし', 'Expansion off') : t('熱膨張あり', 'Expansion on')}{' '}
                · {r.target.controls.alpha_micro} µ/K
              </b>
              <span>
                {t('迎角', 'Angle')} {a.angle.toFixed(4)}° · {fmt(a.maxDispMm, 4)} mm ·{' '}
                {fmt(a.maxMisesMPa, 4)} MPa
              </span>
            </button>
          )
        })}
      </div>
      <p>
        {t(
          '各位置で同じ温度分布を与え、線膨張係数を変えて迎角から解き直しました。各ボタンで上の3D表示を切り替えます。両端は比較用の試行です。',
          'With the same nodal temperatures, changing the expansion coefficient also changes the lift-matched angle. Select a result to see its 3D field above. Both endpoints are comparison trials.',
        )}
      </p>
    </details>
  )
}
