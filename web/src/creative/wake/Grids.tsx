import type { T } from '../types'
import { fmt } from '../engineering/format'
import { papers, type Data, type Selection, type Update, type Display } from './data'
import { NumberBox, ModelChoice } from './Flow'

type Props = { data: Data; c: Selection; set: Update; t: T }

function History({ display, t }: { display: Display; t: T }) {
  const rows = display.samples,
    end = rows.at(-1)![0]
  const max = Math.ceil(Math.max(...rows.map((r) => r[1])) * 4) / 4
  const x = (time: number) => 41 + (308 * time) / end,
    y = (u: number) => 158 - (133 * u) / max
  return (
    <>
      <div className="wk-key">
        <span style={{ color: '#74f2dd' }}>{t('円板通過速度', 'Disk speed')} / Uₕ</span>
      </div>
      <svg
        viewBox="0 0 372 194"
        className="wk-history"
        role="img"
        aria-label={t(
          '始動から平均区間までの円板通過速度',
          'Disk velocity from startup to averaging interval',
        )}
      >
        <rect x={x(end - 4)} y="16" height="142" width={x(end) - x(end - 4)} fill="#41576a" />
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <path d={'M41 ' + y(v * max) + 'H349'} stroke="#567082" strokeDasharray="2 5" />
            <text x="35" y={y(max * v) + 4} textAnchor="end">
              {fmt(max * v, 2)}
            </text>
            <text x={x(v * end)} y="175" textAnchor="middle">
              {v * end}
            </text>
          </g>
        ))}
        <text x="195" y="191" textAnchor="middle">
          t Uₕ / l
        </text>
        <polyline
          points={rows.map((r) => x(r[0]) + ',' + y(r[1])).join(' ')}
          fill="none"
          stroke="#74f2dd"
          strokeWidth="2.2"
        />
      </svg>
    </>
  )
}

export function Grids(props: Props) {
  const { data, c, set, t } = props
  const { s, versions, display, details, extract } = papers(data, { ...c, long: false })
  const rows = Object.entries(versions).map(([k, v]) => {
    const m = v.models.find((a) => a.id === s.id)!
    return { k, v, m, n: v.mesh.per_length }
  })
  const grids = rows.filter((r) => /^n\d+$/.test(r.k)).sort((a, b) => a.n - b.n)
  const other = rows.filter((r) => !grids.includes(r))
  const names: Record<string, string> = {
    full: t('全域 n8', 'Full n8'),
    low_mix: 'ν* 0.0075',
    high_mix: 'ν* 0.030',
    central: t('中央差分', 'Central'),
    small_dt: t('Δt 半減', 'Half Δt'),
    wide: t('広域 n12', 'Wide n12'),
    long8: t('下流 18 l', 'Depth 18 l'),
    p30: 'λ* 30',
    p120: 'λ* 120',
  }
  const n = details.run
  const base = data.sensitivity.n12
  const records = Object.entries(data.sensitivity)
  const order = ['n8', 'n12', 'n16', 'n20', 'p30', 'p120', 'wide']
  const values = records.map(([, v]) => v.power.adjustedW)
  const measured = extract('profile')[0].observed * s.inducedMS
  const sens = (table: typeof rows) => (
    <table>
      <thead>
        <tr>
          <th>{t('条件', 'Run')}</th>
          <th>{t('軸上 m/s', 'Axis m/s')}</th>
          <th>MAE m/s</th>
          <th>Uᴅ / Uₕ</th>
        </tr>
      </thead>
      <tbody>
        {table.map(({ k, m, v }) => (
          <tr key={k} data-wake-grid={k}>
            <th>{names[k] ?? k}</th>
            <td>{fmt(m.axis3MS, 4)}</td>
            <td>{fmt(m.errors.profile.cfd!.mae * s.inducedMS, 4)}</td>
            <td>{fmt(v.run.diskSpeed, 4)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  return (
    <>
      <div className="wk-split">
        <figure className="wk-figure ex-study-chart">
          <div className="ex-chart-head">
            <ModelChoice {...props} frame={false} />
            <b>Fig. 7 · s/l = 3</b>
          </div>
          {sens(grids)}
          {other.length > 0 && sens(other)}
          <History display={display} t={t} />
          <div className="wk-guidance">
            {t(
              'n16の時間履歴。網掛け部分で平均しました。',
              'Time history at n16. The shaded region marks the averaging window.',
            )}
          </div>
        </figure>
        <div className="wk-panel">
          <small>{t('機体なし', 'Disk only')} · n16</small>
          <h3>{t('どこまで数値条件に左右されるか', 'Sensitivity to numerical settings')}</h3>
          <p>
            {t(
              'n は対角軸間距離 l あたりの格子数です。基準の有効粘性は ν* = 0.015、風上差分の割合は15%です。',
              'n counts cells per motor diagonal l. The baseline uses an effective viscosity ν* = 0.015 and a 15% upwind fraction.',
            )}
          </p>
          <dl className="wk-values">
            <NumberBox
              label={t('図7の軸上', 'Fig. 7 on axis')}
              value={fmt(measured, 3)}
              unit="m/s"
            />
            <NumberBox
              label={t('最細格子との差', 'Finest minus Fig. 7')}
              value={fmt(grids.at(-1)!.m.axis3MS - measured, 3)}
              unit="m/s"
            />
            <NumberBox
              label={t('最細2格子の差', 'Finest two grids')}
              value={fmt(Math.abs(grids.at(-1)!.m.axis3MS - grids.at(-2)!.m.axis3MS), 4)}
              unit="m/s"
            />
          </dl>
          <p>
            {t(
              'MAE は図7の全半径での平均絶対誤差です。Uᴅ は推力で重み付けした下向き速度です。格子を細かくしても、測定値に近づくとは限りません。',
              'MAE covers all radii in Fig. 7. Uᴅ is the thrust-weighted downward velocity. Refinement alone does not ensure agreement with the measurements.',
            )}
          </p>
          <p className="ex-crm-note">
            {t(
              '広域、全域、粘性、風上差分、時間刻みの比較はMatrice 300で実施。遠方の比較は低解像度で下流18 lまで計算しています。',
              'Matrice 300 includes wider boundaries, full domain, viscosity, upwinding and time-step checks. The longer run extends to 18 l at reduced resolution.',
            )}
          </p>
          <p className="ex-crm-note">
            {n.shape.join(' × ')} · {n.steps.toLocaleString('en-US')} steps ·{' '}
            {t('発散の最大値', 'Max divergence')} {n.meanDivMax.toExponential(1)} ·{' '}
            {t('運動量収支の最大誤差', 'Max impulse imbalance')}{' '}
            {n.impulseErrorMax.toExponential(1)}
          </p>
          <div className="wk-group">
            <button onClick={() => set({ mode: 'profiles', long: false, kind: 'profile' })}>
              {t('図7を比較', 'Compare Fig. 7')} →
            </button>
            {s.id !== 'matrice300' && (
              <button onClick={() => set({ jet: 'matrice300' })}>Matrice 300</button>
            )}
          </div>
        </div>
      </div>
      <div className="wk-split wk-extra">
        <div>
          <small>Matrice 300 · {t('機体あり', 'With airframe')}</small>
          <h3>{t('抵抗の仮定と電池の選択', 'Airframe resistance and battery choice')}</h3>
          <p>
            {t(
              '機体内部の流れに抵抗をかける近似で、表面の速度を厳密にゼロにはしていません。基準は n12、無次元抵抗 λ* = 60 です。',
              'Distributed resistance slows flow inside the body. This method leaves residual velocity at the surface. Baseline n12 uses dimensionless resistance λ* = 60.',
            )}
          </p>
          <p className="ex-crm-note">
            {t(
              'D/Tは下向きの反力の割合。セル数は標準 / 小型の順。基準条件で機体内の速度の二乗平均平方根は',
              'D/T is the download fraction. Cells show standard / compact. The baseline RMS slip inside the body is',
            )}{' '}
            {fmt(base.balance.slipRmsMS, 3)} m/s.
          </p>
          <dl className="wk-values">
            <NumberBox
              label={t('最小電力', 'Minimum')}
              value={fmt(Math.min(...values), 1)}
              unit="W"
            />
            <NumberBox
              label={t('基準電力', 'Baseline')}
              value={fmt(base.power.adjustedW, 1)}
              unit="W"
            />
            <NumberBox
              label={t('最大電力', 'Maximum')}
              value={fmt(Math.max(...values), 1)}
              unit="W"
            />
          </dl>
        </div>
        <div>
          <table data-wake-sensitivity>
            <thead>
              <tr>
                <th>{t('条件', 'Run')}</th>
                <th>D/T %</th>
                <th>{t('電力', 'Power')} W</th>
                <th>{t('セル数', 'Cells')}</th>
              </tr>
            </thead>
            <tbody>
              {records
                .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
                .map(([k, v]) => (
                  <tr key={k}>
                    <th>{names[k] ?? k}</th>
                    <td>{fmt(v.balance.dragFraction * 100, 2)}</td>
                    <td>{fmt(v.power.adjustedW, 2)}</td>
                    <td>
                      {v.packs.standard.selected?.cells ?? '—'} /{' '}
                      {v.packs.compact.selected?.cells ?? '—'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <div className="wk-group">
            <button
              onClick={() =>
                set({ mode: 'structure', design: data.sensitivityCase, cell: 'standard' })
              }
            >
              {t('基準条件を開く', 'Inspect baseline')} →
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
