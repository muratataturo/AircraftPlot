import { csv, type Translator } from '../../common'
import { ChevronDown, Download } from 'lucide-react'
import {
  fmt,
  signed,
  percent,
  type Database,
  type Paired,
  type Settings,
  type Select,
  type Sample,
} from './model'
import { strips } from './quadrature'

type Props = {
  t: Translator
  db: Database
  state: Settings
  choose: Select
  pair: Paired
  c: Sample
}
export function Strips({ t, db, state, choose, pair, c }: Props) {
  const all = strips(db, state, c, pair),
    current = all[state.station]
  const peak = all.reduce((p, q) =>
    Math.abs(p.row.tapMinusCut) > Math.abs(q.row.tapMinusCut) ? p : q,
  )
  const { start, end } = state
  const x = (u: number) => 60 + 410 * u
  const name = t('翼弦の積分範囲と共通の測点', 'Integrated chord interval and shared taps')
  const chart = (
    <svg viewBox="0 0 484 112" role="img" aria-label={name} className="strip-map">
      <rect x={x(start / 100)} y="12" width={(end - start) * 4.1} height="70" fill="#cdeee7" />
      {[current.upper, current.lower].map((series, j) => {
        const y = 30 + 34 * j
        return (
          <g key={j}>
            <text x="1" y={y + 5}>
              {j ? t('下面', 'Lower') : t('上面', 'Upper')}
            </text>
            <path d={'M60 ' + y + ' H470'} fill="none" stroke="#526779" />
            {series.map((a) => (
              <circle
                key={a}
                cx={x(a)}
                cy={y}
                r={4}
                stroke={j ? '#84451f' : '#08625f'}
                fill={a >= start / 100 && a <= end / 100 ? (j ? '#84451f' : '#08625f') : 'white'}
                strokeWidth={1.7}
              />
            ))}
          </g>
        )
      })}
      {[0, 0.2, 0.4, 0.6, 0.8, 1].map((u) => (
        <text key={u} x={x(u)} y="103" textAnchor="middle">
          {u * 100}%
        </text>
      ))}
    </svg>
  )
  return (
    <div className="strip-study">
      <button
        data-cp-strips
        className="strip-heading"
        onClick={() => choose({ strips: !state.strips })}
        aria-expanded={state.strips}
        aria-controls="cp-strips-content"
      >
        <span>
          {t(
            '測点の間隔で圧力積分はどう変わる？',
            'How much does tap spacing change the pressure integral?',
          )}
        </span>
        <small>
          {t('最大差', 'Largest gap')} {signed(peak.row.tapMinusCut)} · η {fmt(peak.row.eta, 3)}
        </small>
        <ChevronDown />
      </button>
      <div id="cp-strips-content" hidden={!state.strips}>
        <p>
          {t(
            '選んだ翼弦範囲で、下面の圧力係数から上面の値を引いて積分します。CFDの断面上の全点を使った値と、両風洞の共通測点だけに間引いた同じCFDを比較します。',
            'Integrate lower minus upper Cp over part of the chord. Compare every point on the CFD cut with the same CFD solution sampled only at taps shared by both tunnels.',
          )}
        </p>
        <div className="strip-controls">
          <div>
            <label>
              {t('始点', 'Start')} · {start}%{' '}
              <input
                type="range"
                data-cp-x0
                min={4}
                max={end - 1}
                value={start}
                aria-valuetext={start + '%'}
                onChange={(e) => choose({ start: Number(e.target.value) })}
              />
            </label>
            <label>
              {t('終点', 'End')} · {end}%{' '}
              <input
                type="range"
                data-cp-x1
                min={start + 1}
                max={85}
                value={end}
                aria-valuetext={end + '%'}
                onChange={(e) => choose({ end: Number(e.target.value) })}
              />
            </label>
            <button data-cp-reset-window onClick={() => choose({ start: 4, end: 85 })}>
              {t('4〜85%に戻す', 'Reset to 4–85%')}
            </button>
          </div>
          <div>
            <small>
              η {fmt(current.row.eta, 3)} · {t('共通測点と積分範囲', 'Shared taps and window')}
            </small>
            {chart}
          </div>
        </div>
        <div aria-live="polite" aria-atomic="true" data-cp-integral className="cp-selection">
          <span>
            CFD · {t('全点', 'Cut')} <b>{fmt(current.row.cutCFD, 5)}</b>
          </span>
          <span>
            CFD · {t('測点', 'Taps')} <b>{fmt(current.row.tapCFD, 5)}</b>
          </span>
          <span>
            {t('測点 − 全点', 'Taps − cut')}{' '}
            <b data-cp-lost>{signed(current.row.tapMinusCut, 5)}</b>
          </span>
          <span>
            {t('最大測点間隔', 'Largest tap interval')} <b>{percent(current.row.largestTapGap)}</b>
          </span>
        </div>
        <div
          className="cp-scroll"
          role="region"
          tabIndex={0}
          aria-label={t('9断面の圧力積分', 'Pressure integral at nine stations')}
        >
          <table>
            <thead>
              <tr>
                <th>η</th>
                <th>CFD · {t('全点', 'Cut')}</th>
                <th>CFD · {t('測点', 'Taps')}</th>
                <th>{t('測点 − 全点', 'Taps − cut')}</th>
                <th>NTF</th>
                <th>Ames</th>
                <th>{t('最大測点間隔', 'Largest interval')}</th>
              </tr>
            </thead>
            <tbody>
              {all.map(({ row: r, index }) => (
                <tr key={r.eta} data-active={state.station === index}>
                  <th scope="row">
                    <button
                      data-cp-strip={fmt(r.eta, 3)}
                      aria-pressed={state.station === index}
                      onClick={() => choose({ station: index })}
                    >
                      {fmt(r.eta, 3)}
                    </button>
                  </th>
                  <td>{fmt(r.cutCFD)}</td>
                  <td>{fmt(r.tapCFD)}</td>
                  <td>{signed(r.tapMinusCut)}</td>
                  <td>{fmt(r.NTF)}</td>
                  <td>{fmt(r.Ames)}</td>
                  <td>{percent(r.largestTapGap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {t(
            '胴体座標系の上向き圧力荷重を単位翼幅あたりで求め、動圧と投影翼弦長の積で割った値です。全機揚力や粘性力は含みません。各面の点を直線でつなぎ、外挿しない共通範囲で計算します。最大間隔は積分に使った上下の測点の元の間隔です。測点を間引いた影響はCFDに関する値で、風洞の補正には使えません。',
            'This is partial body-axis vertical pressure force per unit span divided by dynamic pressure times projected chord. It excludes shear and cannot give whole-aircraft lift. Each side uses linear interpolation within the shared bounds. The gap column reports the widest original interval used on either side. CFD sampling sensitivity cannot be applied as a tunnel correction.',
          )}
        </p>
        <div className="cp-bar">
          <button
            data-cp-strip-csv
            onClick={() =>
              csv(
                [Object.keys(all[0].row), ...all.map((t) => Object.values(t.row))],
                ['crm', c.level, c.point.index, state.match, start, end].join('-'),
              )
            }
          >
            {t('選んだ範囲', 'Current interval')} CSV <Download />
          </button>
          <a href="./pressure/strips.csv" download data-cp-strip-all>
            {t('全ケース · 4〜85%', 'All cases · 4–85%')} CSV
          </a>
        </div>
      </div>
    </div>
  )
}
