import { useEffect, useMemo, useState } from 'react'
import { replayParams } from './revision'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import { InputNotice, TimeCheck, type Check } from './TimeCheck'
import inputs from '../generated/expansion.json'
import { fmt, legLabel } from './engineering/format'
import type { Leg } from './engineering/types'
import { digest } from './volume/euler'
import './expansion.css'

type Props = { t: Translator; lang: Locale; app: string }
type Metric = 'cellC' | 'maxMisesMPa' | 'misesP99MPa' | 'maxDispMm'
type Row = Record<Metric, number> & {
  step: number
  leg: number
  seconds: number
  maxC: number
  minC: number
}
type Case = {
  label: string[]
  input: number[]
  checks: Check
  series: number
  parallel: number
  steps: number
  legs: { kind: Leg['kind']; step: number }[]
  peaks: Record<Metric, number>
  sha256: string
}
const cases = inputs as Record<string, Case>
const query = new URLSearchParams(location.search)
const linked = query.get('study') === 'expansion'
const initial = linked && Object.hasOwn(cases, query.get('design')!) ? query.get('design')! : 'quad'
const path = (id: string) => './volume/expansion/' + id + '.csv'
const fields: Metric[] = ['cellC', 'maxMisesMPa', 'misesP99MPa', 'maxDispMm']
const units = ['°C', 'MPa', 'MPa', 'mm']
const colors = ['#ffc280', '#65e4ce', '#9abdfc', '#d4afff']

async function read(id: string, signal: AbortSignal) {
  const request = await fetch(path(id), { signal })
  if (!request.ok) throw Error()
  const bytes = await request.arrayBuffer()
  const item = cases[id]
  if (bytes.byteLength > 8 * 1024 * 1024 || (await digest(bytes)) !== item.sha256) throw Error()
  const [header, ...rows] = new TextDecoder().decode(bytes).trim().split('\n')
  const names = header.split(',')
  if (rows.length !== item.steps + 1) throw Error()
  return rows.map((line) => {
    const values = line.split(',')
    return Object.fromEntries(names.map((k, j) => [k, Number(values[j])])) as Row
  })
}

function Curves({
  rows,
  at,
  c,
  seek,
  t,
}: {
  rows: Row[]
  at: number
  c: Case
  seek: (i: number) => void
  t: Translator
}) {
  const plots = useMemo(() => {
    const last = rows[c.steps].seconds
    const x = (s: number) => 46 + (s / last) * 344
    const groups: [Metric, (Metric | 'maxC')?][] = [
      ['cellC', 'maxC'],
      ['maxMisesMPa', 'misesP99MPa'],
      ['maxDispMm'],
    ]
    const bands = groups.map(([field, extra], j) => {
      const bottom = 90 + j * 101
      const lo = j === 0 ? Math.floor(Math.min(...rows.map((r) => Math.min(r.cellC, r.maxC)))) : 0
      const hi = Math.max(lo + 1e-8, ...rows.map((r) => Math.max(r[field], extra ? r[extra] : 0)))
      const y = (v: number) => bottom - (58 * (v - lo)) / (hi - lo)
      const draw = (k: Metric | 'maxC') =>
        rows.map((r) => x(r.seconds).toFixed(2) + ',' + y(r[k]).toFixed(2)).join(' ')
      return {
        bottom,
        lo,
        hi,
        x,
        y,
        field,
        extra,
        points: draw(field),
        secondary: extra && draw(extra),
      }
    })
    return { x, last, bands }
  }, [rows, c])
  const { x, last, bands } = plots
  const row = rows[at]
  const cursor = x(row.seconds)
  const labels = [
    t('セル群 / 機体最高', 'Cells / hottest node'),
    t('最大応力 / P99', 'Peak stress / P99'),
    t('最大変位', 'Max displacement'),
  ]
  return (
    <svg
      className="ex-path-plot"
      viewBox="0 0 402 322"
      role="img"
      aria-label={t(
        '飛行中の温度、ミーゼス応力、変位',
        'Temperature, von Mises stress and motion over time',
      )}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        const seconds = ((((e.clientX - r.left) / r.width) * 402 - 46) / 344) * last
        let i = 1
        while (i < c.steps && seconds > (rows[i].seconds + rows[i + 1].seconds) / 2) i++
        seek(i)
      }}
    >
      {c.legs.map((leg, i) => {
        const a = i ? x(rows[c.legs[i - 1].step].seconds) : 46
        const b = x(rows[leg.step].seconds)
        return (
          <g key={i}>
            <rect
              x={a}
              y={24}
              width={b - a}
              height={270}
              fill={i % 2 ? '#28445f' : '#20384f'}
              opacity={0.5}
            />
            <line x1={b} x2={b} y1="24" y2="294" stroke="#648198" strokeDasharray="3 5" />
          </g>
        )
      })}
      {bands.map(({ bottom, lo, hi, y, field, extra, points, secondary }, j) => {
        const color = colors[fields.indexOf(field)]
        const peak = rows[c.peaks[field]]
        const unit = units[fields.indexOf(field)]
        return (
          <g key={field}>
            {[lo, hi].map((v, k) => (
              <g key={k}>
                <text textAnchor="end" x="40" y={y(v) + 4}>
                  {fmt(v, 1)}
                </text>
                <path d={'M46 ' + y(v) + 'h344'} stroke="#52708b" strokeWidth=".7" />
              </g>
            ))}
            <text x="46" y={bottom - 72}>
              {labels[j]}
            </text>
            <text x="390" y={bottom - 72} textAnchor="end" style={{ fill: color }}>
              {fmt(row[field], 3)}
              {extra && ' / ' + fmt(row[extra], 3)} {unit}
            </text>
            {secondary && (
              <polyline
                points={secondary}
                fill="none"
                stroke={j === 0 ? '#fbdaac' : colors[2]}
                strokeWidth="1.75"
                strokeDasharray="4 3"
              />
            )}
            <polyline
              points={points}
              fill="none"
              stroke={color}
              strokeWidth="2.3"
              strokeLinejoin="round"
            />
            <circle
              cx={x(peak.seconds)}
              cy={y(peak[field])}
              r="4.5"
              fill="#12263a"
              stroke={color}
              strokeWidth="2"
            />
            <line
              x1={cursor}
              x2={cursor}
              y1={bottom - 65}
              y2={bottom + 5}
              stroke="#f4faff"
              opacity=".81"
            />
            <circle cx={cursor} cy={y(row[field])} r="3" fill="white" />
          </g>
        )
      })}
      {[0, 0.5, 1].map((f, i) => (
        <text key={i} x={x(f * last)} y="316" textAnchor={i === 2 ? 'end' : 'middle'}>
          {fmt(last * f, 1)} s
        </text>
      ))}
    </svg>
  )
}

export function ExpansionExample(props: Props) {
  if (!Object.hasOwn(cases, initial)) return null
  return <Explorer {...props} />
}
function Explorer({ lang, t, app }: Props) {
  const [key, set] = useState(initial)
  const c = cases[key]
  const [at, point] = useState(() => {
    const n = Number(query.get('step'))
    return linked && Number.isInteger(n) && n > 0 && n <= c.steps ? n : c.peaks.maxMisesMPa
  })
  const [result, show] = useState<{ id: string; rows?: Row[] }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    read(key, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) show({ id: key, rows })
      })
      .catch(() => {
        if (!controller.signal.aborted) show({ id: key })
      })
    return () => controller.abort()
  }, [key, attempt])
  const data = result?.id === key ? result.rows : undefined
  const names = [
    t('セル群温度', 'Cell temperature'),
    t('最大応力', 'Peak stress'),
    t('応力 P99', 'Stress P99'),
    t('最大変位', 'Peak motion'),
  ]
  function seek(i: number, id = key) {
    point(i)
    set(id)
    const url = new URL(location.href)
    url.searchParams.set('study', 'expansion')
    url.searchParams.set('design', id)
    url.searchParams.set('step', String(i))
    history.replaceState(null, '', url)
  }
  const selected = data?.[at]
  const gap = data && data[c.peaks.maxMisesMPa].seconds - data[c.peaks.cellC].seconds
  const label = (i: number) => legLabel(c.legs[i].kind, t, i)
  const href =
    '../?' +
    new URLSearchParams({
      creative: key,
      ...replayParams(key),
      show: 'engineering',
      module: 'battery',
      flightheat: '1',
      stack: c.series + 'x' + c.parallel,
      sample: '10',
      femAt: String(at),
      lang,
    })
  return (
    <section
      className="ex-crm ex-sa ex-expansion"
      data-research="expansion"
      aria-labelledby="expansion-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            value={key}
            data-path-design
            aria-label={t('機体', 'Aircraft')}
            onChange={(e) => seek(cases[e.target.value].peaks.maxMisesMPa, e.target.value)}
          >
            {Object.entries(cases).map(([id, s]) => (
              <option key={id} value={id}>
                {s.label[lang === 'ja' ? 0 : 1]}
              </option>
            ))}
          </select>
          <b>
            {c.series}S × {c.parallel}P
          </b>
        </div>
        {data && selected ? (
          <>
            <Curves rows={data} at={at} c={c} seek={seek} t={t} />
            <div className="ex-path-at" data-path-at>
              <span>{label(selected.leg)}</span> <b>{fmt(selected.seconds, 2)} s</b>
            </div>
            <input
              type="range"
              data-path-step
              title={t('時刻を選択', 'Select time')}
              min={1}
              max={c.steps}
              step="1"
              value={at}
              onChange={(e) => seek(Number(e.target.value))}
            />
            <div className="ex-path-key">
              {t(
                '○ 各実線の最大値　● 選んだ時刻',
                '○ Maximum of each solid curve　● Selected time',
              )}
            </div>
          </>
        ) : (
          <div className="ex-path-wait">
            {result?.id === key ? (
              <button
                type="button"
                onClick={() => {
                  show(undefined)
                  retry(attempt + 1)
                }}
              >
                {t('時系列を再読込', 'Retry time series')}
              </button>
            ) : (
              t('履歴を読み込み中…', 'Loading time history…')
            )}
          </div>
        )}
      </figure>
      <div>
        <small>
          {t('機体の熱変形', 'Thermal deformation')} · {c.steps.toLocaleString('en-US')}{' '}
          {t('時点', 'time steps')}
        </small>
        <h2 id="expansion-title">
          {t('セル温度と機体応力のピークは同時？', 'When do temperature and stress peak?')}
        </h2>
        <InputNotice t={t} id={key} input={c.input} />
        {data && gap != null && (
          <>
            <p data-path-peak>
              {c.peaks.cellC === 0
                ? t('セル群は開始時が最も高温です。', 'Cell temperature is highest initially. ')
                : gap === 0
                  ? t(
                      'セル群の最高温度と、機体の最大応力が同じ時刻に現れます。',
                      'Cell temperature and peak airframe stress reach their maxima at the same sampled time. ',
                    )
                  : t('機体の最大応力はセル群の温度ピークの', 'Airframe stress peaks ')}
              {c.peaks.cellC !== 0 && gap !== 0 && (
                <>
                  <strong>
                    {fmt(Math.abs(gap), 2)} {t('秒', 's')}
                    {gap > 0 ? t('後', ' later') : t('前', ' earlier')}
                  </strong>
                  {t('です。', '. ')}
                </>
              )}
              {t(
                '指標を選ぶとグラフがその時刻へ移動します。',
                'Select a metric to move the plots to that time.',
              )}
            </p>
            <div className="ex-sa-table">
              <table>
                <thead>
                  <tr>
                    <th>{t('指標', 'Metric')}</th>
                    <th>{t('最大値', 'Maximum')}</th>
                    <th>{t('時刻', 'Time')}</th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((metric, i) => {
                    const peak = data[c.peaks[metric]]
                    return (
                      <tr key={metric} data-chosen={peak.step === at}>
                        <th>
                          <button
                            type="button"
                            data-path-go={metric}
                            disabled={peak.step === 0}
                            onClick={() => seek(peak.step)}
                          >
                            {names[i]}
                          </button>
                        </th>
                        <td>
                          {fmt(peak[metric], 4)} {units[i]}
                        </td>
                        <td>{fmt(peak.seconds, 2)} s</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <TimeCheck
              key={key}
              t={t}
              href={href}
              check={c.checks}
              first={data[1]}
              peak={data[c.peaks.maxMisesMPa]}
            />
          </>
        )}
        <p className="ex-crm-note">
          {t(
            '12条件で選んだ電池を使い、接触熱コンダクタンスを半減させました。各時刻の機体を中実体として、外力ゼロで熱変形を求めます。破線は機体の最高節点温度と、体積で重み付けしたミーゼス応力の99パーセンタイルです。',
            'With the pack selected across twelve samples, we halve thermal contact conductance and let the filled airframe expand freely under zero external load. Dashed curves show peak nodal temperature and the volume-weighted 99th percentile of von Mises stress.',
          )}
        </p>
        <div className="ex-crm-links">
          <a data-path-solve href={href}>
            {t('この時刻のFEMを開く', 'Open FEM at this time')}
            <ArrowRight />
          </a>
          <a data-path-csv download href={path(key)}>
            {t('時系列', 'History')} CSV <Download />
          </a>
          <a
            data-path-sizing
            href={
              '?' +
              new URLSearchParams({
                lang,
                study: 'sizing',
                design: key,
                sample: '10',
                pack: 'margin',
              })
            }
          >
            {t('電池の選定', 'Battery choice')}
            <ArrowRight />
          </a>
        </div>
        <div className="ex-research-files">
          <a
            href={
              'https://github.com/muratataturo/' +
              app +
              '/releases/download/v1.8.0/thermal-response.zip'
            }
          >
            {t('全案の極値と区間終了時', 'Extrema and boundaries, all studies')} · VTK ZIP{' '}
            <Download />
          </a>
        </div>
        <p className="ex-crm-note">
          TET4 · N 24 · E 70 GPa · α 23 µm/(m·K) · Δt ≤ 5 s.{' '}
          {t(
            '空力荷重・振動・疲労は含みません。',
            'Aerodynamic loads, dynamics and fatigue are excluded.',
          )}
        </p>
      </div>
    </section>
  )
}
