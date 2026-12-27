import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import result from '../generated/matched-lift.json'
import './prismExamples.css'

type Point = {
  index: number
  angle: number
  CL: number
  CD: number
  CMy: number
  cells: number
  iterations: number
  logRho: number
  logNu: number
  pressureCD: number
  shearCD: number
  normalViscousCD: number
  medianYPlus: number
  maxYPlus: number
  liftDrag: number
}
type Study = {
  level: string
  search: { tolerance: number }
  solid: string | null
  selected: number
  points: Point[]
}
type Props = { t: Translator; lang: Locale; app: string }
const { ntf } = result
const cases: Study[] = result.cases
const signed = (n: number, d = 1) => (n > 0 ? '+' : '') + n.toFixed(d)
const params = new URLSearchParams(location.search)
const shared = params.get('study') === 'lift'
const initial =
  cases.find((c) => shared && c.level === params.get('level')) ??
  cases.find((c) => c.level === '131') ??
  cases[0]

function Diagram({ study, active, t }: { study: Study; active: number; t: Translator }) {
  const points = study.points
  const lo = Math.floor(Math.min(ntf.CL, ...points.map((p) => p.CL)) * 20 - 0.3) / 20
  const hi = Math.ceil(Math.max(ntf.CL, ...points.map((p) => p.CL)) * 20 + 0.3) / 20
  const left = Math.min(ntf.angle, ...points.map((p) => p.angle)) - 0.06
  const right = Math.max(ntf.angle, ...points.map((p) => p.angle)) + 0.06
  const x = (a: number) => 57 + (343 * (a - left)) / (right - left)
  const y = (v: number) => 211 - (181 * (v - lo)) / (hi - lo)
  const target = y(ntf.CL)
  return (
    <svg
      className="ex-lift-plot"
      viewBox="0 0 422 256"
      role="img"
      aria-label={t('迎角と計算した揚力係数', 'Computed lift at each incidence')}
    >
      <text x="18" y="14">
        CL
      </text>
      {[0, 1, 2, 3, 4].map((i) => {
        const v = lo + ((hi - lo) * i) / 4
        return (
          <g key={i}>
            <path d={'M56 ' + y(v) + 'H402'} stroke="#375068" />
            <text x="45" y={y(v) + 4} textAnchor="end">
              {v.toFixed(3)}
            </text>
          </g>
        )
      })}
      {[0, 1, 2, 3, 4].map((i) => {
        const v = left + ((right - left) * i) / 4
        return (
          <g key={i}>
            <path d={'M' + x(v) + ' 30V211'} stroke="#2b455e" />
            <text x={x(v)} y="230" textAnchor="middle">
              {v.toFixed(2)}
            </text>
          </g>
        )
      })}
      <text x="228" y="251" textAnchor="middle">
        {t('迎角 α / °', 'Incidence α / °')}
      </text>
      <path d={'M56 ' + target + 'H402'} stroke="#ffbb7c" strokeWidth="1.4" strokeDasharray="6 4" />
      <path d={'M' + x(ntf.angle) + ' ' + (target - 6) + ' l6 6 -6 6 -6 -6z'} fill="#ffbb7c" />
      {points.map((p, i) => (
        <circle
          key={p.index}
          cx={x(p.angle)}
          cy={y(p.CL)}
          r={i === study.selected ? 5.3 : 4.4}
          fill={i === study.selected ? '#73ecd5' : '#95c3ff'}
          stroke="#132437"
          strokeWidth="1.5"
        />
      ))}
      <circle
        cx={x(points[active].angle)}
        cy={y(points[active].CL)}
        r="9"
        stroke="#f5fbff"
        fill="none"
        strokeWidth="1.3"
      />
    </svg>
  )
}

export function MatchedLiftExample({ t, lang, app }: Props) {
  const [study, set] = useState(initial)
  const [active, select] = useState(() => {
    const value = Number(params.get('point'))
    return shared && params.has('point') && initial?.points[value] ? value : initial?.selected
  })
  if (!study) return null
  const matched = study.points[study.selected],
    ref = study.points[1]
  const p = study.points[active]
  const base = './volume/prisms/lift/'
  const prefix = base + study.level + '/run-' + String(active).padStart(2, '0') + '-'
  function update(next: Study, i: number) {
    set(next)
    select(i)
    const url = new URL(location.href)
    url.searchParams.set('study', 'lift')
    url.searchParams.set('level', next.level)
    url.searchParams.set('point', String(i))
    history.replaceState(null, '', url)
  }
  return (
    <section className="ex-crm ex-sa ex-lift" data-research="lift" aria-labelledby="ex-lift-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            value={study.level}
            data-lift-level
            aria-label={t('計算格子', 'Grid')}
            onChange={(e) => {
              const next = cases[e.target.selectedIndex]
              update(next, next.selected)
            }}
          >
            {cases.map((c) => (
              <option key={c.level} value={c.level}>
                {c.level} · {c.points[0].cells.toLocaleString('en-US')} HEX8
              </option>
            ))}
          </select>
          <b>M {result.flow.mach} · Re 5 × 10⁶</b>
        </div>
        <Diagram study={study} active={active} t={t} />
        <div className="ex-lift-legend">
          <span>◆ NTF</span>
          <span>● {t('計算点', 'RANS')}</span>
          <span>● {t('目標に到達', 'Matched lift')}</span>
        </div>
        <div className="ex-chart-head">
          <select
            data-lift-point
            aria-label={t('解いた迎角', 'Solved incidence')}
            value={active}
            onChange={(e) => update(study, Number(e.target.value))}
          >
            {study.points.map((a) => (
              <option key={a.index} value={a.index}>
                {a.index + 1} · α {a.angle.toFixed(5)}°
              </option>
            ))}
          </select>
          <b>
            CL {p.CL.toFixed(6)} · L/D {p.liftDrag.toFixed(2)}
          </b>
        </div>
        <div className="ex-lift-details" data-lift-values={active}>
          <div>
            {t('圧力 CD', 'Pressure CD')} <b>{p.pressureCD.toFixed(6)}</b>
          </div>
          <div>
            {t('摩擦 CD', 'Shear CD')} <b>{p.shearCD.toFixed(6)}</b>
          </div>
          <div>
            {t('粘性法線 CD', 'Normal viscous CD')} <b>{p.normalViscousCD.toExponential(2)}</b>
          </div>
          <div>
            y⁺ P50 <b>{p.medianYPlus.toFixed(2)}</b>
          </div>
          <div>
            {t('反復数', 'Iterations')} <b>{p.iterations.toLocaleString('en-US')}</b>
          </div>
          <div>
            log₁₀ RMS(ρ) <b>{p.logRho.toFixed(2)}</b>
          </div>
        </div>
        <div className="ex-research-files">
          <a data-lift-history href={prefix + 'history.csv'} download>
            <Download />
            {t('選択点の残差 CSV', 'Selected history CSV')}
          </a>
          <a href={prefix + 'audit.json'} download>
            <Download />
            {t('壁面積分', 'Wall audit')}
          </a>
        </div>
        {cases.length > 1 && (
          <div className="ex-lift-grids">
            <table>
              <caption>
                {t(
                  'CL 0.500 での格子差 · ΔCD は風洞との差（カウント）',
                  'Grids at CL 0.500 · ΔCD from NTF in counts',
                )}
              </caption>
              <thead>
                <tr>
                  <th>{t('格子', 'Grid')}</th>
                  <th>α / °</th>
                  <th>y⁺ P50</th>
                  <th>ΔCD</th>
                  <th>ΔCMy</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => {
                  const a = c.points[c.selected]
                  return (
                    <tr key={c.level} data-current={c === study}>
                      <th scope="row">
                        <button
                          type="button"
                          aria-pressed={c === study}
                          data-lift-grid={c.level}
                          onClick={() => update(c, c.selected)}
                        >
                          {c.level}
                        </button>
                      </th>
                      <td>{a.angle.toFixed(3)}</td>
                      <td>{a.medianYPlus.toFixed(2)}</td>
                      <td>{signed(10000 * (a.CD - ntf.CD))}</td>
                      <td>{signed(a.CMy - ntf.CMy, 4)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </figure>
      <div>
        <small>NASA CRM · {t('主翼・胴体と風洞試験', 'Wing–body and wind tunnel')} / RANS–SA</small>
        <h2 id="ex-lift-title">
          {t(
            '揚力をそろえると、抗力の差はどうなる？',
            'How does matching lift affect the drag difference?',
          )}
        </h2>
        <p data-lift-result={study.level}>
          {t('風洞と同じ迎角での抗力係数の差は', 'At the tunnel angle, the drag difference is')}{' '}
          {signed(1e4 * (ref.CD - ntf.CD))}
          {t('カウント。揚力係数を0.500に合わせると、', ' counts. At CL 0.500, the difference is ')}
          <strong>
            {signed(1e4 * (matched.CD - ntf.CD))}
            {t('カウント', ' counts')}
          </strong>
          {t('です。1カウントは抗力係数0.0001です。', '. One count is 0.0001 in CD.')}
        </p>
        <div className="ex-sa-table">
          <table>
            <thead>
              <tr>
                <th>{t('条件', 'Case')}</th>
                <th>α / °</th>
                <th>CL</th>
                <th>CD</th>
                <th>CMy</th>
              </tr>
            </thead>
            <tbody>
              {[ntf, ref, matched].map((a, i) => (
                <tr key={i}>
                  <th scope="row">{['NTF', t('同迎角', 'Fixed α'), t('同揚力', 'Fixed CL')][i]}</th>
                  <td>{a.angle.toFixed(3)}</td>
                  <td>{a.CL.toFixed(5)}</td>
                  <td>{a.CD.toFixed(5)}</td>
                  <td>{a.CMy.toFixed(5)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {t('各迎角で全幅の流れを計算しました。', 'We solved the full span at each angle. ')}
          {study.points.length}
          {t('回の計算で', ' solutions gave')} ΔCL {signed(matched.CL - ntf.CL, 6)}
          {t('。許容差は', ' with a tolerance of')} ±{study.search.tolerance}
          {t('。', '.')}
        </p>
        <div className="ex-crm-links">
          {study.solid && (
            <a
              data-lift-solid
              href={'?' + new URLSearchParams({ lang, study: 'prisms', run: study.solid })}
            >
              {t('同揚力の構造応答', 'Matched-lift FEM')} <ArrowRight />
            </a>
          )}
          <a
            data-lift-pressure
            href={
              '?' +
              new URLSearchParams({
                lang,
                study: 'pressure',
                level: study.level,
                point: String(active),
                match: 'lift',
                eta: '0.603',
              })
            }
          >
            {t('翼面の圧力差', 'Pressure differences')} <ArrowRight />
          </a>
          <a href={base + 'comparison.csv'} download>
            {t('全計算点', 'All points')} CSV <Download />
          </a>
          <a
            data-lift-archive
            href={
              'https://github.com/muratataturo/' +
              app +
              '/releases/download/v1.8.0/lift-' +
              study.level +
              '.zip'
            }
          >
            SU2 ZIP <Download />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '風洞値はNTFの繰り返し試験を補間した値です。計算は水平尾翼・ナセル・推力を含まず、モーメントは釣り合わせていません。差には形状・格子・乱流モデルなどの影響が残ります。',
            'The tunnel reference interpolates repeated NTF runs. This model excludes the tail, nacelles and thrust. Pitch is untrimmed, and geometry, grid and turbulence choices affect the differences.',
          )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms#lift'
            }
          >
            {t('格子の作り方と適用範囲', 'Grid definitions and limits')} ↗
          </a>
          {' · '}
          <a href={ntf.source} target="_blank" rel="noreferrer">
            AIAA DPW4 · WB ↗
          </a>
        </p>
      </div>
    </section>
  )
}
