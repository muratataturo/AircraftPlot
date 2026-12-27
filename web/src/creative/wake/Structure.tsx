import type { CSSProperties } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Download, Play, Square } from 'lucide-react'
import { download, type Locale } from '../../common'
import { fmt } from '../engineering/format'
import { Figure } from '../volume/Figure'
import { SolidPlane } from '../volume/SolidPlane'
import { saveVTK } from '../volume/export'
import type { T } from '../types'
import type { Format, Trial } from '../rotor'
import type { Body, Data, Pack, ResponseKind, Selection, Update } from './data'
import { editor, simulate, type Output } from './solve'
import { ModelChoice, NumberBox } from './Flow'
import '../volume/volume.css'

type Props = { data: Data; c: Selection; set: Update; t: T; lang: Locale }
const loadnames = (t: T): [ResponseKind, string][] => [
  ['mechanical', t('空気力', 'Air loads')],
  ['thermal', t('熱膨張', 'Heat')],
  ['combined', t('両方', 'Both')],
]
const stack = (v: Trial | null) => (v ? v.series + 'S × ' + v.parallel + 'P' : '—')

function PackChart({ p, t }: { p: Pack; t: T }) {
  const data = p.trace
  const [at, choose] = useState(60)
  if (!data)
    return (
      <div className="wk-placeholder">
        {t('制約を満たす電池案がありません。', 'No feasible stack with this cell.')}
      </div>
    )
  const lo = Math.floor(Math.min(...data.map((a) => a[2])) / 5) * 5
  const hi = Math.max(50, Math.ceil(p.selected!.peakCellC / 5) * 5)
  const x = (n: number) => 36 + (310 * n) / 900
  const y = (v: number) => 183 - (154 * (v - lo)) / (hi - lo)
  const row = data[at]
  return (
    <>
      <div className="wk-key">
        <span style={{ color: '#ffbf75' }}>{t('セル群', 'Cells')}</span>
        <span style={{ color: '#85ecda' }}>{t('機体の最高温度', 'Warmest node')}</span>
        <span style={{ color: '#afbcff' }}>{t('最低温度', 'Coolest node')}</span>
      </div>
      <svg
        className="wk-compare"
        viewBox="0 0 364 222"
        role="img"
        aria-label={t('飛行と冷却の温度履歴', 'Heating and cooling history')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          choose(
            Math.min(
              180,
              Math.max(0, Math.round(((((e.clientX - r.left) / r.width) * 364 - 36) * 180) / 310)),
            ),
          )
        }}
      >
        <rect x={x(0)} width={x(300) - x(0)} y="24" height="159" fill="#334b5e" />
        <text x={x(150)} y="14" textAnchor="middle">
          {t('ホバー', 'Hover')}
        </text>
        <text x={x(600)} y="14" textAnchor="middle">
          {t('冷却', 'Cooling')}
        </text>
        {Array.from({ length: 1 + (hi - lo) / 5 }, (_, i) => lo + 5 * i).map((v) => (
          <g key={v}>
            <path
              d={'M36 ' + y(v) + 'H346'}
              stroke={v === 50 ? '#ffb6a4' : '#536878'}
              strokeDasharray={v === 50 ? '3 3' : undefined}
            />
            <text x="30" y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {[0, 3, 5, 8, 10, 12, 15].map((v) => (
          <text key={v} x={x(v * 60)} y="201" textAnchor="middle">
            {v}
          </text>
        ))}
        <text x="20" y="14" textAnchor="end">
          °C
        </text>
        <text x="190" y="218" textAnchor="middle">
          min
        </text>
        <path d={'M' + x(row[0]) + ' 22V183'} stroke="white" strokeDasharray="3 4" />
        {['#ffbf75', '#afbcff', '#85ecda'].map((color, k) => (
          <g key={color} fill={color}>
            <polyline
              points={data.map((a) => x(a[0]) + ',' + y(a[k + 1])).join(' ')}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeDasharray={k === 1 ? '5 3' : undefined}
            />
            <circle cx={x(row[0])} cy={y(row[k + 1])} r="3.5" stroke="#142c41" />
          </g>
        ))}
      </svg>
      <label className="wk-control">
        <span>{t('温度を読む時刻', 'Sample time')}</span>
        <b>{row[0]} s</b>
        <input
          data-wake-time
          style={{ '--pct': 100 * (at / 180) + '%' } as CSSProperties}
          value={at}
          min="0"
          max="180"
          step="1"
          type="range"
          aria-valuetext={row[0] + ' s'}
          onChange={(e) => choose(e.target.valueAsNumber)}
        />
      </label>
      <div className="wk-caption" data-wake-temperature>
        <b>{fmt(row[1], 2)} °C</b>
        <span>
          {t('機体', 'Nodes')} {fmt(row[2], 2)} – {fmt(row[3], 2)} °C
        </span>
      </div>
    </>
  )
}

export function Results({
  out,
  c,
  body,
  t,
}: {
  out: Output
  c: Selection
  body: Pick<Body, 'design' | 'id'>
  t: T
}) {
  const a = out.result.stats
  const name = 'hover-' + body.id + '-' + c.cell + '-' + c.load
  return (
    <div className="wk-output" data-wake-ready>
      <div className="wk-caption">
        <h3>
          {t('再計算した3D場', 'Recomputed solid')} ·{' '}
          {loadnames(t).find((a) => a[0] === c.load)![1]}
        </h3>
        <div className="wk-group">
          <button data-wake-vtk onClick={() => saveVTK(name, out.result, 'solid')}>
            <Download size={14} />
            VTK
          </button>
          <button
            data-wake-json
            onClick={() =>
              download(
                new Blob([JSON.stringify(out.info, null, 2) + '\n'], { type: 'application/json' }),
                name + '.json',
              )
            }
          >
            <Download size={14} />
            JSON
          </button>
        </div>
      </div>
      <dl className="wk-values">
        <NumberBox
          label={t('最大変位', 'Displacement')}
          value={fmt(a.maxDispMm * 1000, 3)}
          unit="µm"
          tag="move"
        />
        <NumberBox
          label={t('ミーゼス応力最大', 'Peak von Mises')}
          value={fmt(a.maxMisesMPa, 5)}
          unit="MPa"
          tag="stress"
        />
        <NumberBox
          label={t('体積基準の応力 P99', 'Stress P99 by volume')}
          value={fmt(a.misesP99MPa, 4)}
          unit="MPa"
        />
        <NumberBox
          label={t('相対残差', 'Relative residual')}
          value={a.relative.toExponential(2)}
          tag="relative"
        />
        {c.plastic && (
          <NumberBox
            label={t('最大相当塑性ひずみ', 'Peak plastic strain')}
            value={fmt(a.maxPlasticPct, 6)}
            unit="%"
            tag="plastic"
          />
        )}
      </dl>
      <p className="ex-crm-note">
        TET4 × {a.solidCells.toLocaleString('en-US')} · min J {fmt(a.minJ, 7)} ·{' '}
        {t('固定節点', 'Fixed nodes')} {a.fixedNodes} · {t('電池最高温度', 'Peak cell temperature')}{' '}
        {fmt(out.info.peakCellC, 3)} °C
      </p>
      <Figure
        id={name}
        scene={out.result}
        d={body.design}
        settings={out.result.settings}
        t={t}
        startPlot={c.plastic ? 'plastic' : 'stress'}
      />
      <SolidPlane id={name} initialFraction={0.5} scene={out.result} result={out.result} t={t} />
    </div>
  )
}

export function MaterialFields({ c, set, t }: { c: Selection; set: Update; t: T }) {
  return (
    <>
      <div className="wk-group wk-settings">
        <label>
          {t('荷重', 'Load')}
          <select
            data-wake-load
            value={c.load}
            onChange={(e) => set({ load: e.target.value as ResponseKind })}
          >
            {loadnames(t).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('材料モデル', 'Material model')}
          <select
            data-wake-law
            value={Number(c.plastic)}
            onChange={(e) => set({ plastic: e.target.value === '1' })}
          >
            <option value="0">Neo-Hookean</option>
            <option value="1">{t('有限ひずみ J2', 'Finite-strain J2')}</option>
          </select>
        </label>
        <label>
          {t('ヤング率', 'Young’s modulus')} · GPa
          <select
            value={c.young}
            data-wake-young
            onChange={(e) => set({ young: Number(e.target.value) })}
          >
            {Array.from(new Set([10, 35, 70, 110, 200, c.young]))
              .sort((a, b) => a - b)
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </label>
        {c.load !== 'mechanical' && (
          <label>
            α · µm/(m·K)
            <select
              value={c.alpha}
              data-wake-alpha
              onChange={(e) => set({ alpha: Number(e.target.value) })}
            >
              {Array.from(new Set([5, 12, 23, 35, c.alpha]))
                .sort((a, b) => a - b)
                .map((v) => (
                  <option key={v}>{v}</option>
                ))}
            </select>
          </label>
        )}
        {c.plastic && (
          <label>
            {t('降伏応力', 'Yield stress')} · MPa
            <select
              data-wake-yield
              value={c.yieldMpa}
              onChange={(e) => set({ yieldMpa: Number(e.target.value) })}
            >
              {Array.from(new Set([0.5, 1, 3, 10, 60, 280, c.yieldMpa]))
                .sort((a, b) => a - b)
                .map((v) => (
                  <option key={v}>{v}</option>
                ))}
            </select>
          </label>
        )}
      </div>
      {c.plastic && (
        <p className="ex-crm-note">
          {t(
            '硬化係数 1 GPa の仮想材料です。小さな降伏応力は塑性域の変化を見るために選べます。温度履歴に沿った塑性の累積は扱いません。',
            'The assumed hardening modulus is 1 GPa. Low yield settings illustrate local plasticity. The ramp is static, with no plastic history carried through the thermal transient.',
          )}
        </p>
      )}
    </>
  )
}

function FieldSolve({ c, set, t, body }: { c: Selection; set: Update; t: T; body: Body }) {
  const [busy, busyLabel] = useState('')
  const [error, fail] = useState(false)
  const [out, show] = useState<Output>()
  const job = useRef<AbortController | null>(null)
  useEffect(() => {
    show(undefined)
    fail(false)
    busyLabel('')
    return () => job.current?.abort()
  }, [c.young, c.alpha, c.load, c.yieldMpa, c.plastic])
  const run = async () => {
    job.current?.abort()
    const controller = new AbortController()
    job.current = controller
    fail(false)
    show(undefined)
    try {
      const result = await simulate(body, c, controller.signal, (k, p) => {
        if (!controller.signal.aborted)
          busyLabel(
            k === 'heat'
              ? t('3D過渡熱', '3D transient heat') + ' ' + Math.round((p ?? 0) * 100) + '%'
              : k === 'load'
                ? t('荷重を照合中…', 'Checking loads…')
                : t('非線形FEM計算中…', 'Solving nonlinear FEM…'),
          )
      })
      if (!controller.signal.aborted) show(result)
    } catch {
      if (!controller.signal.aborted) fail(true)
    } finally {
      if (job.current === controller) busyLabel('')
    }
  }
  return (
    <div className="wk-solve">
      <h3>{t('材料と荷重を変えて再計算', 'Change the material and loads')}</h3>
      <p>
        {t(
          '推力と機体が受ける反力には、事前計算した時間平均を使います。ブラウザで15分間の熱解析を行い、ホバー終了時の荷重または温度を使って、固定点のない機体の変形を解きます。',
          'The thrust and airframe reaction come from the precomputed mean flow. Your browser solves 15 minutes of heat transfer, then static deformation at the end of hover using inertia relief.',
        )}
      </p>
      <MaterialFields c={c} set={set} t={t} />
      <div className="wk-group">
        {busy ? (
          <button data-wake-cancel onClick={() => job.current?.abort()}>
            <Square size={12} />
            {t('停止', 'Stop')}
          </button>
        ) : (
          <button data-wake-run className="wk-action" onClick={() => void run()}>
            <Play size={14} />
            {t('熱解析とFEMを実行', 'Run heat + FEM')}
          </button>
        )}
        <span role="status">{busy || t('ホバー終了時 300 s', 'End of hover · 300 s')}</span>
      </div>
      {error && (
        <p role="alert">
          {t(
            '荷重・格子の一致または解の収束を確認できません。接続と材料の条件を確認してください。',
            'Could not verify the load, mesh or convergence. Check your connection and material settings.',
          )}
        </p>
      )}
      {out && <Results out={out} c={c} body={body} t={t} />}
    </div>
  )
}

export function Structure(props: Props) {
  const { c, data, set, t, lang } = props
  const b = data.frames[c.design],
    f = b.balance,
    p = b.power
  const pack = b.packs[c.cell],
    prev = pack.previous,
    best = pack.selected
  const forms: [Format, string][] = [
    ['standard', t('標準 70 g', 'Standard 70 g')],
    ['compact', t('小型 10 g', 'Compact 10 g')],
  ]
  return (
    <>
      <div className="wk-split">
        <figure className="wk-figure ex-study-chart">
          <div className="ex-chart-head">
            <ModelChoice {...props} frame />
            <b>
              {fmt(b.plan.mass, 3)} kg · {b.plan.coaxial ? '4 × 2' : '4 × 1'}
            </b>
          </div>
          <div className="ro-tabs">
            {forms.map(([k, label]) => (
              <button
                key={k}
                data-wake-cell={k}
                aria-pressed={c.cell === k}
                onClick={() => set({ cell: k })}
              >
                {label}
              </button>
            ))}
          </div>
          <PackChart p={pack} t={t} />
          <table className="wk-comparison" data-wake-pack>
            <thead>
              <tr>
                <th>{t('ホバー', 'Hover')}</th>
                <th>{t('基準', 'Baseline')}</th>
                <th>{t('後流込み', 'With wake')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>{t('電力', 'Power')} W</th>
                <td>{fmt(p.baselineW, 1)}</td>
                <td>{fmt(p.adjustedW, 1)}</td>
              </tr>
              <tr>
                <th>{t('配列', 'Stack')}</th>
                <td>{stack(prev)}</td>
                <td>{stack(best)}</td>
              </tr>
              <tr>
                <th>{t('電池質量', 'Pack')} kg</th>
                <td>{fmt(prev?.kg, 3)}</td>
                <td>{fmt(best?.kg, 3)}</td>
              </tr>
              <tr>
                <th>{t('最高温度', 'Peak')} °C</th>
                <td>{fmt(prev?.peakCellC, 2)}</td>
                <td>{fmt(best?.peakCellC, 2)}</td>
              </tr>
              <tr>
                <th>{t('残量', 'Final SOC')} %</th>
                <td>{fmt(prev?.endSoc, 2)}</td>
                <td>{fmt(best?.endSoc, 2)}</td>
              </tr>
            </tbody>
          </table>
        </figure>
        <div className="wk-panel">
          <small>
            TET4 × {fmt(b.elements, 0)} · {fmt(b.nodes, 0)} {t('節点', 'nodes')}
          </small>
          <h3>{t('機体に当たる風を考慮した推力', 'Thrust with airframe download')}</h3>
          <dl className="wk-values">
            <NumberBox
              tag="weight"
              label={t('重力 ↓', 'Weight ↓')}
              value={fmt(f.weightN, 2)}
              unit="N"
            />
            <NumberBox
              tag="reaction"
              label={t('下向きの反力 ↓', 'Download ↓')}
              value={fmt(f.dragN, 2)}
              unit="N"
            />
            <NumberBox
              tag="thrust"
              label={t('必要推力 ↑', 'Thrust ↑')}
              value={fmt(f.requiredN, 2)}
              unit="N"
            />
          </dl>
          <p>
            {t('推力の', 'The airframe reaction absorbs ')}
            <b>{fmt(f.dragFraction * 100, 1)}%</b>
            {t(
              'が機体への下向きの反力と相殺します。電力は基準より',
              ' of thrust. Electrical demand changes by ',
            )}{' '}
            <b>{fmt((p.adjustedW / p.baselineW - 1) * 100, 1)}%</b>
            {t(' 増える試算です。', ' relative to the baseline.')}
          </p>
          <p className="ex-crm-note">
            {t(
              '機体質量は電池込みで一定です。円板の仕事率に基準と同じ損失を足し、駆動効率で割ります。',
              'Gross mass stays fixed. Add the assumed baseline loss to disk power, then divide by motor efficiency.',
            )}{' '}
            ({fmt(f.diskPowerW, 1)} + {fmt(p.assumedLossW, 1)}) / {p.driveEfficiency} W
          </p>
          {best && pack.response ? (
            <>
              <h4>{t('ホバー終了時の構造応答', 'Structural response after hover')} · 300 s</h4>
              <table data-wake-bench>
                <thead>
                  <tr>
                    <th>{t('荷重', 'Load')}</th>
                    <th>{t('変位', 'Disp.')} µm</th>
                    <th>σ MPa</th>
                    <th>P99 MPa</th>
                  </tr>
                </thead>
                <tbody>
                  {loadnames(t).map(([k, label]) => {
                    const r = pack.response![k]
                    return (
                      <tr key={k}>
                        <th>{label}</th>
                        <td>{fmt(r.maxDispMm * 1000, 3)}</td>
                        <td>{fmt(r.maxMisesMPa, 3)}</td>
                        <td>{fmt(r.misesP99MPa, 3)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="ex-crm-note">
                E = 70 GPa · α = 23 µm/(m·K) · ν = 0.3 ·{' '}
                {t(
                  '変位とミーゼス応力は最大値。P99は体積で重み付けした応力の99百分位です。',
                  'Peaks of displacement and von Mises stress. P99 is the stress below which 99% of the volume lies.',
                )}
              </p>
            </>
          ) : (
            <p data-wake-infeasible className="wk-notice">
              {t(
                '質量・体積・電気・温度の制約をすべて満たす案は見つかりませんでした。もう一方のセルを比較できます。',
                'No stack meets all mass, volume, electrical and thermal constraints. Try the other cell.',
              )}
            </p>
          )}
          <details>
            <summary>
              {t('電池の判定過程', 'Battery selection')} · {pack.trials.length} {t('案', 'trials')}
            </summary>
            <p className="ex-crm-note">
              {t(
                '電気的に成立する構成をセル数の少ない順に調べ、機体と熱をやり取りしたときの最高温度が50 °C以下になった時点で止めます。',
                'Start with the fewest electrically feasible cells. Stop at the first stack with peak cell temperature ≤ 50 °C after coupling heat into the solid.',
              )}
            </p>
            {!!pack.trials.length && (
              <table>
                <thead>
                  <tr>
                    <th>{t('配列', 'Stack')}</th>
                    <th>kg</th>
                    <th>{t('最高温度', 'Peak')} °C</th>
                    <th>{t('余裕', 'Margin')} K</th>
                  </tr>
                </thead>
                <tbody>
                  {pack.trials.map((v) => (
                    <tr key={v.cells}>
                      <th>{stack(v)}</th>
                      <td>{fmt(v.kg, 3)}</td>
                      <td>{fmt(v.peakCellC)}</td>
                      <td>{fmt(v.marginK)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
          <div className="wk-group">
            <button onClick={() => set({ mode: 'live', invalid: false, input: undefined })}>
              {t('この機体でCFDを解く', 'Solve CFD for this design')} →
            </button>
            <a data-wake-edit href={editor(b, c, lang)}>
              {t('電力と電池を編集', 'Edit power and battery')} ↗
            </a>
            <button onClick={() => set({ mode: 'flow', body: true })}>
              {t('機体周辺の風', 'Airframe flow')} →
            </button>
          </div>
        </div>
      </div>
      {best && <FieldSolve key={c.cell + c.design} c={c} set={set} t={t} body={b} />}
      <p className="ex-crm-note">
        {t(
          '外形・材料・熱接触は仮定です。鉛直力のみを釣り合わせ、残る横力とモーメントには慣性リリーフを使います。実機の姿勢制御・飛行時間や安全限界は評価できません。',
          'Geometry, material and thermal contact are assumptions. Only vertical forces are balanced. Inertia relief accounts for lateral loads and moments. This model cannot establish attitude control, endurance or safety limits.',
        )}
      </p>
    </>
  )
}
