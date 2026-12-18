import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { csv } from '../../common'
import type { T } from '../types'
import type { Result } from './inputs'
import { fmt } from './Figure'
import './sections.css'
import './inertia.css'

// Keep a central band so centre-plane nodes never bias a left/right comparison.
// Sum actual nodal loads, including the final load factor on unloading.
function distribute(r: Result) {
  const { Points: p, Inertia, Load, NodalMass, Payload } = r.fields
  const n = r.stats.nodes,
    count = 41
  let left = Infinity,
    right = -Infinity
  for (let i = 0; i < n; i++) {
    const y = p![3 * i + 1]
    left = Math.min(left, y)
    right = Math.max(right, y)
  }
  const h = (right - left) / count
  const rows = Array.from({ length: count }, (_, j) => ({
    yMinM: left + h * j,
    yMaxM: left + h * (j + 1),
    yM: left + h * (j + 0.5),
    nodes: 0,
    massKg: 0,
    payloadKg: 0,
    appliedXN: 0,
    appliedYN: 0,
    appliedZN: 0,
    inertiaXN: 0,
    inertiaYN: 0,
    inertiaZN: 0,
    netXN: 0,
    netYN: 0,
    netZN: 0,
  }))
  const centre = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const j = Math.min(count - 1, Math.floor((p![i * 3 + 1] - left) / h))
    const a = rows[j]
    a.nodes++
    a.massKg += NodalMass![i]
    a.payloadKg += Payload![i]
    for (const [d, axis] of (['X', 'Y', 'Z'] as const).entries()) {
      const f = r.stats.loadFactor * Load![3 * i + d],
        g = Inertia![3 * i + d]
      a[`applied${axis}N`] += f
      a[`inertia${axis}N`] += g
      a[`net${axis}N`] += f + g
      centre[d] += p![3 * i + d] * Payload![i]
    }
  }
  return { rows, centre: centre.map((x) => x / (r.stats.payloadKg || 1)) }
}
const tick = (x: number) => Number(x.toPrecision(3)).toString()
type View = 'Z' | 'X' | 'Y' | 'mass'
export function InertiaPanel({ r, t, id }: { r: Result; t: T; id: string }) {
  const { rows, centre } = useMemo(() => distribute(r), [r])
  const [view, show] = useState<View>(
    r.settings.mode === 'heat' || r.stats.loadFactor === 0 ? 'mass' : 'Z',
  )
  const [i, move] = useState(20)
  const a = r.stats
  const mass = view === 'mass',
    unit = mass ? 'kg' : 'N'
  const series: [keyof (typeof rows)[number], string, string][] =
    view === 'mass'
      ? [
          ['massKg', t('総質量', 'Total'), '#65e2cf'],
          ['payloadKg', t('搭載質量', 'Payload'), '#ffb975'],
        ]
      : [
          [`applied${view}N`, t('外力', 'Applied'), '#65e2cf'],
          [`inertia${view}N`, t('慣性力', 'Inertia'), '#ffb975'],
          [`net${view}N`, t('合計', 'Net'), '#f4ebff'],
        ]
  const values = rows.flatMap((b) => series.map(([key]) => b[key]))
  const hi = Math.max(0, ...values) || (!Math.min(0, ...values) ? 1 : 0),
    lo = Math.min(0, ...values)
  const x = (j: number) => 70 + ((j + 0.5) * 394) / rows.length
  const y = (n: number) => 17 + ((hi - n) * 150) / (hi - lo)
  const vector = (...v: number[]) => v.map((x) => fmt(x, 5)).join(' / ')
  const facts = [
    [t('総質量', 'Total mass'), fmt(a.inertialMassKg, 2) + ' kg'],
    [
      t('内部 / 外板 / 搭載 · kg', 'Core / skin / payload · kg'),
      vector(a.coreMassKg, a.skinMassKg, a.payloadKg),
    ],
    [t('初期重心 · m', 'Initial CG · m'), vector(a.cgX, a.cgY, a.cgZ)],
    ...(a.payloadKg ? [[t('実際の搭載重心 · m', 'Actual payload CG · m'), vector(...centre)]] : []),
    [t('並進加速度 · m/s²', 'Acceleration · m/s²'), vector(a.accelX, a.accelY, a.accelZ)],
    [t('角加速度 · rad/s²', 'Angular acceleration · rad/s²'), vector(a.alphaX, a.alphaY, a.alphaZ)],
    [
      t('外力の合計 · N', 'Applied force · N'),
      vector(a.fx * a.loadFactor, a.fy * a.loadFactor, a.fz * a.loadFactor),
    ],
    [t('慣性力の合計 · N', 'Inertial force · N'), vector(a.inertiaFx, a.inertiaFy, a.inertiaFz)],
    [
      t('力 / モーメントの残差', 'Force / moment imbalance'),
      a.balanceN.toExponential(2) + ' N / ' + a.balanceNm.toExponential(2) + ' N·m',
    ],
    [
      t('座標系のずれ', 'Frame drift'),
      a.frameShiftM.toExponential(2) + ' m / ' + a.frameTwistRad.toExponential(2) + ' rad',
    ],
  ]
  const exportBands = () => {
    const keys = Object.keys(rows[0]) as (keyof (typeof rows)[number])[]
    csv([keys, ...rows.map((b) => keys.map((k) => b[k]))], id + '-inertia')
  }
  return (
    <section className="vl-panel ir-panel" data-inertia>
      <div className="vl-panel-title">
        <h4>{t('慣性リリーフ · 固定節点なし', 'Inertia relief · no fixed nodes')}</h4>
        <button data-inertia-csv onClick={exportBands}>
          <Download />
          {t('分布', 'Bands')} CSV
        </button>
      </div>
      <p>
        {t(
          '最終ステップの質量と荷重です。変形前の y 座標で41区間に分けて節点値を合計します。ベクトルは x / y / z の順です。',
          'Final state. Each of 41 bands sums nodal values by reference y coordinate. Vectors use x / y / z order.',
        )}
      </p>
      <div className="ir-grid">
        <div className="section-curve">
          <div className="sc-head">
            <select
              aria-label={t('慣性力の表示量', 'Inertia quantity')}
              value={view}
              data-inertia-plot
              onChange={(e) => show(e.target.value as View)}
            >
              {['Z', 'X', 'Y'].map((d) => (
                <option key={d} value={d}>
                  {t('荷重', 'Forces')} · {d.toLowerCase()} (N)
                </option>
              ))}
              <option value="mass">{t('質量分布', 'Mass distribution')} (kg)</option>
            </select>
            <b>y = {fmt(rows[i].yM, 2)} m</b>
          </div>
          <svg
            viewBox="0 0 485 202"
            role="img"
            aria-label={series.map((s) => s[1]).join(' / ') + ' · ' + unit}
            onPointerDown={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const u = (((e.clientX - box.left) * 485) / box.width - 70) / 394
              move(Math.max(0, Math.min(rows.length - 1, Math.floor(u * rows.length))))
            }}
          >
            {[0, 1, 2, 3, 4].map((k) => {
              const v = lo + ((hi - lo) * k) / 4
              return (
                <g key={k}>
                  <line x1={70} x2={464} y1={y(v)} y2={y(v)} stroke="#385870" />
                  <text x={63} textAnchor="end" y={y(v) + 4}>
                    {tick(v)}
                  </text>
                </g>
              )
            })}
            <line x1="70" x2="464" y1={y(0)} y2={y(0)} stroke="#87a5b6" />
            {[0, 10, 20, 30, 40].map((j) => (
              <text key={j} x={x(j)} y="190" textAnchor="middle">
                {tick(rows[j].yM)}
              </text>
            ))}
            <rect x={x(i) - 5} y="10" width={10} height="166" fill="#e7f8ff" opacity=".14" />
            {series.map(([key, , color], d) => (
              <g key={key}>
                <polyline
                  points={rows.map((b, index) => x(index) + ',' + y(b[key])).join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth={d === 2 ? 1.6 : 2.3}
                  strokeDasharray={['none', '6 3', '2 2'][d]}
                />
                <circle
                  cx={x(i)}
                  cy={y(rows[i][key])}
                  r={5 - d}
                  fill="#10283c"
                  stroke={color}
                  strokeWidth="2"
                />
              </g>
            ))}
          </svg>
          <label>
            {t('左', 'Left')}
            <input
              type="range"
              min={0}
              max={40}
              data-inertia-band
              aria-label={t('翼幅方向の区間', 'Spanwise band')}
              value={i}
              onChange={(e) => move(+e.target.value)}
            />
            {t('右', 'Right')}
          </label>
          <div className="sc-values">
            {series.map(([key, label, color]) => (
              <div key={key}>
                <span style={{ color }}>{label}</span>
                <b>
                  {fmt(rows[i][key], 3)} {unit}
                </b>
              </div>
            ))}
          </div>
          <small>
            {fmt(rows[i].yMinM, 3)} … {fmt(rows[i].yMaxM, 3)} m{' '}
            <b>
              {rows[i].nodes} {t('節点', 'nodes')}
            </b>
          </small>
        </div>
        <dl className="vl-facts">
          {facts.map(([label, val]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{val}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p>
        {t(
          '質量分布から求めた瞬間の慣性力で外力を釣り合わせます。変位は機体に対する相対値です。飛行経路や過渡振動、回転速度による遠心力は計算していません。',
          'Instantaneous inertia balances the applied loads. Motion is relative to the airframe. Flight trajectory, transient vibration and centrifugal loads from spin are excluded.',
        )}
      </p>
    </section>
  )
}
