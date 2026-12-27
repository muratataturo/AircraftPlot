import { useState } from 'react'
import type { Translator } from '../../common'
import {
  components,
  defect,
  format,
  relative,
  score,
  type Cut,
  type Station,
  type Component,
} from './model'

type Props = {
  t: Translator
  rows: Station[]
  idx: number
  cuts: Cut[]
  select: (i: number) => void
  custom: boolean
  firstOrder: boolean
}

const names = ['Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz']

export function Diagram({ t, rows, cuts, select, idx, custom, firstOrder }: Props) {
  const [key, change] = useState<Component>('MxNm')
  const row = rows[idx],
    field = firstOrder ? row.tet4 : cuts[idx]
  const series = rows.map((r, i) => ({ r, i, cut: cuts[i] })).filter((g) => g.r.side === row.side)
  const x = (v: number) => 58 + (450 * (v - 0.12)) / 0.85
  const values = series.flatMap(({ r, cut }) => [
    r.tet4.fromPlane[key],
    cut.external[key],
    cut.fromPlane[key],
  ])
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  const y = (v: number) => 166 - (140 * (v - low)) / (high - low || 1)
  const path = (value: (g: (typeof series)[number]) => number) =>
    series.map((g) => [x(g.r.eta), y(value(g))].join(',')).join(' ')
  const name = names[components.indexOf(key)]
  const unit = key[0] === 'M' ? 'kN·m' : 'kN'
  const current = custom ? t('直近の計算', 'Last run') : 'TET10'
  const a = score(
      rows.map((r) => r.tet4),
      key,
    ),
    b = score(cuts, key)
  return (
    <div className="q-check">
      <div className="q-line">
        <h3>{t('断面は荷重を伝えている？', 'Do the section loads balance?')}</h3>
        <label>
          {t('比較する成分', 'Component')}
          <select
            data-q-component
            value={key}
            onChange={(e) => change(e.target.value as Component)}
          >
            {components.map((k, i) => (
              <option key={k} value={k}>
                {names[i]}
                {i === 3
                  ? t(' · 曲げ', ' · bending')
                  : i === 2
                    ? t(' · 鉛直力', ' · vertical force')
                    : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        {t(
          '翼端側にかかる外力の合計と、断面の応力を直接積分した値を比べます。',
          'Compare the outboard applied loads with the stresses integrated over the cut.',
        )}
      </p>
      <div className="q-work">
        <div className="q-diagram">
          <div className="q-series">
            <span>{t('外力', 'Applied')}</span>
            <span>{current}</span>
            <span>TET4 {t('基準', 'baseline')}</span>
          </div>
          <svg role="img" aria-label={name + ' ' + unit} viewBox="0 0 536 210" data-q-plot>
            <text x="7" y="14">
              {name} · {unit}
            </text>
            {[low, 0.5 * (low + high), high].map((v, i) => (
              <g key={i}>
                <line x1="58" x2="517" y1={y(v)} y2={y(v)} stroke="#d0e1e5" />
                <text x="50" textAnchor="end" y={y(v) + 4}>
                  {format(v / 1e3, Math.abs(v) < 50000 ? 1 : 0)}
                </text>
              </g>
            ))}
            <line
              x1={x(row.eta)}
              x2={x(row.eta)}
              y1="22"
              y2="171"
              stroke="#93a6b2"
              strokeDasharray="3 3"
            />
            <polyline
              points={path((g) => g.r.tet4.fromPlane[key])}
              stroke="#ba5719"
              strokeWidth="2"
              strokeDasharray="5 3"
              fill="none"
            />
            <polyline
              points={path((g) => g.cut.external[key])}
              stroke="#233f57"
              strokeWidth="4"
              fill="none"
            />
            <polyline
              points={path((g) => g.cut.fromPlane[key])}
              stroke="#048275"
              strokeWidth="2"
              fill="none"
            />
            {series.map(({ r, cut, i }) => (
              <g key={i} onClick={() => select(i)} style={{ cursor: 'pointer' }}>
                <circle
                  cx={x(r.eta)}
                  cy={y(cut.external[key])}
                  r="4"
                  fill="white"
                  stroke="#17364c"
                  strokeWidth="2"
                />
                <circle
                  cx={x(r.eta)}
                  cy={y(cut.fromPlane[key])}
                  r={i === idx ? 5.5 : 2.6}
                  fill="#048275"
                  stroke={i === idx ? 'white' : 'none'}
                  strokeWidth="1.5"
                />
                <rect
                  x={x(r.eta) - 3}
                  y={y(r.tet4.fromPlane[key]) - 3}
                  width="6"
                  height="6"
                  fill="#ba5719"
                />
                <text x={x(r.eta)} y="184" textAnchor="middle" fontWeight={i === idx ? 700 : 400}>
                  {r.eta.toFixed(2)}
                </text>
                <rect x={x(r.eta) - 15} width="30" y="15" height="175" fill="transparent">
                  <title>
                    η {r.eta} · {format(cut.fromPlane[key] / 1e3, 3)} {unit}
                  </title>
                </rect>
              </g>
            ))}
            <text x="284" y="204" textAnchor="middle">
              η · {row.side === 1 ? t('右翼', 'Right wing') : t('左翼', 'Left wing')}
            </text>
          </svg>
          <p className="q-note">
            {t(
              '左右18断面の絶対差の合計 ÷ 外力の絶対値合計',
              'Sum of absolute gaps / sum of absolute applied loads at 18 sections',
            )}
          </p>
          <div className="q-scores" data-q-score>
            <span>
              TET4 <b>{format(a.total, 3)}%</b>
            </span>
            <span>
              {current} <b>{format(b.total, 3)}%</b>
            </span>
            <span>
              {t('最大差', 'Max gap')} · {current} <b>{format(b.max, 2)}%</b>
            </span>
          </div>
        </div>
        <div className="q-matrix">
          <div className="q-line">
            <b>
              η {row.eta.toFixed(3)} · {name}
            </b>
            <span data-q-delta>
              {t('差', 'Gap')} {format(relative(field, key), 4)}%
            </span>
          </div>
          <table>
            <caption>
              {firstOrder ? 'TET4' : current} ·{' '}
              {t('力は kN、モーメントは kN·m', 'Forces in kN and moments in kN·m')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('軸', 'Axis')}</th>
                <th scope="col">{t('外力', 'Applied')}</th>
                <th scope="col">{t('応力積分', 'Stress integral')}</th>
                <th scope="col">{t('差', 'Gap')}</th>
              </tr>
            </thead>
            <tbody>
              {components.map((k, i) => (
                <tr data-q-row={k} key={k} className={k === key ? 'active' : ''}>
                  <th scope="row">{names[i]}</th>
                  <td>{format(field.external[k] / 1e3)}</td>
                  <td>{format(field.fromPlane[k] / 1e3)}</td>
                  <td>{format(defect(field, k) / 1e3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="q-note">
            {t(
              '差は応力積分から外力を引いた値。モーメントの基準点は断面の変形後の面積平均位置です。',
              'Gap is stress integral minus applied load. Moments use the mean mapped position weighted by reference area.',
            )}
          </p>
        </div>
      </div>
      {custom && (
        <p>
          {t(
            'TET4は荷重1倍、70 GPaの保存値です。条件が異なる場合は要素だけの比較になりません。',
            'TET4 stays at 1× load and 70 GPa. If the settings differ, the comparison includes those changes.',
          )}
        </p>
      )}
      <p className="q-caveat">
        {t(
          '基準のTET10でも、最も胴体に近い断面の鉛直力には約15.5%の差が残ります。節点で力が釣り合っていても、要素をまたぐ応力は不連続です。',
          'Even the baseline TET10 vertical force differs by about 15.5% at the innermost section. Element stresses can jump across faces even at nodal equilibrium.',
        )}
      </p>
    </div>
  )
}
