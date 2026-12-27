import type { CSSProperties } from 'react'
import { useState } from 'react'
import type { T } from '../types'
import { fmt } from '../engineering/format'
import {
  papers,
  scale,
  unit,
  type Data,
  type Kind,
  type Selection,
  type Update,
  type Sensor,
} from './data'
import { ModelChoice, NumberBox } from './Flow'

type Props = { data: Data; c: Selection; set: Update; t: T }
const colors = { cfd: '#72ead4', jet: '#b6bfff', observed: '#ffc37b' }
const at = (row: Sensor) => row.r ?? row.s

function Compare({
  points,
  t,
  kind,
  factor,
  suffix,
}: {
  points: Sensor[]
  t: T
  kind: Kind
  factor: number
  suffix: string
}) {
  const [cursor, pick] = useState(0)
  const index = Math.min(cursor, points.length - 1),
    row = points[index]
  const xLabel = kind === 'profile' ? 'r/l' : 's/l'
  const max = Math.max(...points.flatMap((p) => [p.observed, p.cfd ?? 0, p.jet ?? 0])) * factor
  const quantum = 10 ** Math.floor(Math.log10(max))
  const ymax = (Math.ceil((max / quantum) * 2) / 2) * quantum
  const xmax = Math.ceil(Math.max(...points.map(at)))
  const x = (v: number) => 44 + (322 * v) / xmax,
    y = (v: number) => 219 - (190 * v * factor) / ymax
  const number = (value: number | null) => (value === null ? '—' : fmt(value * factor, 3))
  const lines = kind === 'offset' ? (['cfd'] as const) : (['cfd', 'jet'] as const)
  const headers = { observed: t('論文の図', 'Paper'), cfd: 'CFD', jet: t('経験式', 'Jet fit') }
  return (
    <>
      <div className="wk-key">
        <span style={{ color: colors.observed }}>● {headers.observed}</span>
        <span style={{ color: colors.cfd }}>◆ CFD</span>
        {kind !== 'offset' && <span style={{ color: colors.jet }}>┄ {headers.jet}</span>}
      </div>
      <svg
        className="wk-compare"
        role="img"
        aria-label={t(
          '論文の図から読み取った値と計算値の比較',
          'Comparison of digitized and computed values',
        )}
        viewBox="0 0 385 262"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const target = ((e.clientX - rect.left) * 385) / rect.width
          const d = points.map((r) => Math.abs(x(at(r)) - target))
          pick(d.indexOf(Math.min(...d)))
        }}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <g key={i}>
            <path d={'M44 ' + (219 - i * 47.5) + 'H366'} stroke="#445c70" />
            <text x="37" y={223 - i * 47.5} textAnchor="end">
              {Number(((i * ymax) / 4).toPrecision(3))}
            </text>
          </g>
        ))}
        {Array.from(
          { length: (xmax <= 5 ? xmax : 5) + 1 },
          (_, i) => (i * xmax) / (xmax <= 5 ? xmax : 5),
        ).map((v) => (
          <g key={v}>
            <path d={'M' + x(v) + ' 29 V219'} stroke="#445c70" strokeDasharray="3 5" />
            <text x={x(v)} y="237" textAnchor="middle">
              {Number(v.toFixed(1))}
            </text>
          </g>
        ))}
        <text x="44" y="16">
          {suffix}
        </text>
        <text x="207" y="257" textAnchor="middle">
          {xLabel}
        </text>
        <path d={'M' + x(at(row)) + ' 25V219'} stroke="#f4fafa" strokeDasharray="3 4" />
        {lines.map((k) => (
          <g key={k}>
            <polyline
              fill="none"
              stroke={colors[k]}
              strokeWidth="2"
              strokeDasharray={k === 'jet' ? '5 4' : undefined}
              points={points
                .filter((p) => p[k] !== null)
                .map((p) => x(at(p)) + ',' + y(p[k]!))
                .join(' ')}
            />
            {points.map(
              (p, i) =>
                p[k] !== null && (
                  <rect
                    key={i}
                    width={6}
                    height={6}
                    x="-3"
                    y="-3"
                    transform={'translate(' + x(at(p)) + ',' + y(p[k]!) + ') rotate(45)'}
                    fill={colors[k]}
                  />
                ),
            )}
          </g>
        ))}
        {points.map((p, i) => (
          <circle
            key={i}
            r={i === index ? 5 : 3.8}
            cx={x(at(p))}
            cy={y(p.observed)}
            fill={colors.observed}
            stroke="#152e3e"
          />
        ))}
      </svg>
      <label className="wk-control">
        <span>
          {t('測定位置', 'Station')} {xLabel}
        </span>
        <b>{fmt(at(row), 3)}</b>
        <input
          data-wake-sensor
          style={{ '--pct': 100 * (index / (points.length - 1)) + '%' } as CSSProperties}
          type="range"
          min={0}
          max={points.length - 1}
          value={index}
          aria-valuetext={xLabel + ' ' + at(row)}
          onChange={(e) => pick(e.target.valueAsNumber)}
        />
      </label>
      <dl className="wk-values" data-wake-reading>
        {(['observed', ...lines] as const).map((k) => (
          <NumberBox key={k} label={headers[k]} tag={k} value={number(row[k])} unit={suffix} />
        ))}
      </dl>
      <details>
        <summary>
          {t('測定位置別の数値', 'Values at every point')} · {suffix}
        </summary>
        <table>
          <thead>
            <tr>
              <th>{xLabel}</th>
              <th>{headers.observed}</th>
              {lines.map((k) => (
                <th key={k}>{headers[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p, i) => (
              <tr key={i}>
                <th>{fmt(at(p), 3)}</th>
                <td>{number(p.observed)}</td>
                {lines.map((k) => (
                  <td key={k}>{number(p[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  )
}

export function Profiles(props: Props) {
  const { c, t, set, data } = props
  const { s, versions, details, extract, model } = papers(data, c)
  const [si, units] = useState(true)
  const kind = c.kind,
    points = extract(kind)
  const factor = si ? scale(s, kind) : 1
  const suffix = si ? unit(kind) : unit(kind) === 'm' ? '÷ l' : '÷ Uₕ'
  const kinds: [Kind, string][] = [
    ['profile', t('半径方向', 'Radial speed')],
    ['center', t('中心速度', 'Center speed')],
    ['width', t('半値幅', 'Half-width')],
    ['offset', t('噴流の間隔', 'Jet offset')],
  ]
  const titles = {
    profile: t('ローターから 3 l 下の風速', 'A radial cut at 3 l below the rotors'),
    center: t('下流での中心速度', 'Center speed downstream'),
    width: t('噴流が広がる速さ', 'How fast does the jet spread?'),
    offset: t('噴流が重なる位置', 'Do the separate jets merge?'),
  }
  const explanations = {
    profile: t(
      '図7の中央値を読み取りました。CFDでは各半径の円周を96点で測り、時間平均した速度ベクトルの大きさの中央値を取ります。',
      'Fig. 7 gives median speed. For CFD we take the magnitude of the time-mean velocity at 96 points per ring, then the median.',
    ),
    center: t(
      '図8の中心速度は、半径方向の分布に円形噴流の式を当てはめた値です。断面図の中心点の値とは異なることがあります。',
      'Fig. 8 gives the fitted center speed from a round-jet profile. The value at a single point on the axis can differ.',
    ),
    width: t(
      '図8の半値幅は、円形噴流の近似式で中心の半分の風速になる半径です。横軸は円板からの下流距離です。',
      'The half-width in Fig. 8 is the radius where the fitted speed drops to half its center value. The horizontal axis is distance below the disks.',
    ),
    offset: t(
      '図5の δ は左右対称なガウス分布2個の中心間距離の半分です。山が一つに見えても δ が正になることがあり、合流の判定には限界があります。',
      'In Fig. 5, δ is half the separation of two fitted Gaussian centers. They can remain separated in a single-peaked profile, limiting inference about merging.',
    ),
  }
  const far = kind === 'center' || kind === 'width'
  const score = model.errors[kind].cfd
  // Compare each method at the same stations. The long field adds three far Kolibri stations.
  const paired = points.filter((p) => p.cfd !== null && p.jet !== null)
  const jetError = paired.reduce((v, p) => v + Math.abs(p.jet! - p.observed), 0) / paired.length
  return (
    <div className="wk-split">
      <figure className="wk-figure ex-study-chart">
        <div className="ex-chart-head">
          <ModelChoice {...props} frame={false} />
          <select
            aria-label={t('比較する量', 'Profile quantity')}
            data-wake-kind
            value={kind}
            onChange={(e) => set({ kind: e.target.value as Kind })}
          >
            {kinds.map(([k, title]) => (
              <option key={k} value={k}>
                {title}
              </option>
            ))}
          </select>
        </div>
        <div className="ro-tabs">
          <button aria-pressed={si} onClick={() => units(true)}>
            {t('実寸・実速度', 'SI units')}
          </button>
          <button aria-pressed={!si} data-wake-normal onClick={() => units(false)}>
            {t('無次元', 'Normalized')}
          </button>
        </div>
        <Compare
          key={kind + c.jet}
          points={points}
          factor={factor}
          t={t}
          suffix={suffix}
          kind={kind}
        />
      </figure>
      <div className="wk-panel">
        <small>Bauersfeld et al. · IEEE RA-L · 2024</small>
        <h3>{titles[kind]}</h3>
        <p>{explanations[kind]}</p>
        <p className="ex-crm-note">
          {t('機体対角長', 'Motor diagonal')} l = {s.diagonalM} m · {t('誘導速度', 'Induced speed')}{' '}
          Uₕ = {s.inducedMS} m/s
        </p>
        <div className="wk-group">
          <button aria-pressed={!c.long} onClick={() => set({ long: false })}>
            16 {t('セル', 'cells')} / l · s ≤ 8 l
          </button>
          {versions.long8 && (
            <button aria-pressed={c.long} data-wake-far onClick={() => set({ long: true })}>
              8 {t('セル', 'cells')} / l · s ≤ 18 l
            </button>
          )}
        </div>
        {score && (
          <>
            <h4>
              {t('平均絶対誤差', 'Mean absolute error')} · {score.n} {t('点', 'points')}{' '}
              {far && ' · s ≥ 2.5 l'}
            </h4>
            <dl className="wk-values">
              <NumberBox
                label="CFD"
                tag="cfd-mae"
                value={fmt(score.mae * factor, 3)}
                unit={suffix}
              />
              {paired.length > 0 && (
                <NumberBox
                  label={t('論文の経験式', 'Published fit')}
                  tag="jet-mae"
                  value={fmt(jetError * factor, 3)}
                  unit={suffix}
                />
              )}
              <NumberBox
                label={t('CFDの最大誤差', 'Largest CFD error')}
                value={fmt(score.max * factor, 3)}
                unit={suffix}
              />
            </dl>
          </>
        )}
        {far && (
          <p className="ex-crm-note">
            {t(
              '両者とも計算領域内かつ s ≥ 2.5 l の点に限定して集計しています。領域外の値は外挿しません。',
              'Scores use only common stations with s ≥ 2.5 l inside the CFD domain. Dashes indicate unavailable values.',
            )}
          </p>
        )}
        <p className="ex-crm-note">
          {t(
            '論文の図から読み取った近似値です。計測の生データは含みません。傾斜ローターの2機は比較から除きました。',
            'Digitized figure values have reading uncertainty. Raw instrument data are unavailable here. Two canted-rotor configurations are excluded.',
          )}
        </p>
        <p className="ex-crm-note">
          {details.run.pressureCells.toLocaleString('en-US')} {t('圧力セル', 'pressure cells')} ·{' '}
          {details.run.steps} steps
          {c.jet.startsWith('offboard') &&
            t(
              '。Offboard 1と2は同じ直径比のため無次元解を共有します。',
              '. Offboard 1 and 2 have the same diameter ratio and share one nondimensional solution.',
            )}
        </p>
        <div className="wk-group">
          <button onClick={() => set({ mode: 'grids' })}>
            {t('格子による差を確認', 'Check mesh sensitivity')} →
          </button>
        </div>
      </div>
    </div>
  )
}
