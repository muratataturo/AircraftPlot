import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import flight from '../generated/flight-heat.json'
import { fmt, legLabel } from './engineering/format'
import type { Leg } from './engineering/types'
import './prismExamples.css'

type Props = { lang: Locale; t: Translator; app: string }
type CruiseEnd = {
  case: string
  seconds: number
  maxDispMm: number
  maxMisesMPa: number
  'isothermal-maxDispMm': number
  'isothermal-maxMisesMPa': number
  minC: number
  maxC: number
  cellC: number
}
const { cases, seconds, pack } = flight
const standard = cases[0],
  last = seconds.at(-1)!
const x = (sec: number) => 33 + (sec * 369) / last
const y = (c: number) => 207 - ((c - 19) * 181) / 14
const curve = (series: number[]) =>
  series.map((v, i) => x(seconds[i]).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')
const path = './volume/prisms/transient/'
const initial = () => {
  const q = new URLSearchParams(location.search)
  return (
    (q.get('study') === 'flightheat' && cases.find((c) => c.id === q.get('run'))) ||
    cases.find((c) => c.id === 'weak')!
  )
}

export function FlightHeatExample({ lang, t, app }: Props) {
  const [s, switchTo] = useState(initial)
  const [frame, scrub] = useState<number>()
  const labels: Record<string, string> = {
    base: t('基準', 'Reference'),
    weak: t('熱接触を半減', 'Half contact UA'),
    strong: t('熱接触を2倍', 'Double contact UA'),
    paired: t('左右の翼に分散', 'Split between wings'),
    aft: t('機体後方に移動', 'Aft station'),
    vent: t('表面冷却を2倍', 'Double film coefficient'),
    insulated: t('断熱境界', 'Insulated exterior'),
  }
  const active = frame ?? s.series.indexOf(Math.max(...s.series))
  const minute = seconds[active] / 60
  const result = (flight.responses as CruiseEnd[]).find((r) => r.case === s.id)
  const leg = (time: number) => {
    const index = flight.end.slice(1).findIndex((d) => time <= d.seconds + 1e-6)
    const i = index < 0 ? flight.legs.length - 1 : index
    return legLabel(flight.legs[i].kind as Leg['kind'], t, i)
  }
  const pick = (key: string) => {
    const next = cases.find((c) => c.id === key)
    if (!next) return
    switchTo(next)
    scrub(undefined)
    const url = new URL(location.href)
    url.searchParams.set('study', 'flightheat')
    url.searchParams.set('run', key)
    history.replaceState(null, '', url)
  }
  const href =
    '../?' +
    new URLSearchParams({
      creative: 'evlift',
      show: 'engineering',
      module: 'battery',
      lang,
      flightheat: '1',
      cool: s.id,
    })
  const selected = t('セル群の温度', 'Cell group temperature')
  return (
    <section
      className="ex-crm ex-sa ex-wall-heat ex-flight"
      data-research="flightheat"
      aria-labelledby="flightheat-head"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            aria-label={t('冷却と電池の位置', 'Cooling and location')}
            value={s.id}
            data-flight-case
            onChange={(e) => pick(e.target.value)}
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {labels[c.id]}
              </option>
            ))}
          </select>
          <b>
            {pack.series}S × {pack.parallel}P · {fmt(pack.kg)} kg
          </b>
        </div>
        <svg
          viewBox="0 0 424 244"
          className="ex-flight-curve"
          role="img"
          aria-label={selected + ' · ' + labels[s.id]}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' && !e.buttons) return
            const b = e.currentTarget.getBoundingClientRect()
            const sec = (last * (((e.clientX - b.left) / b.width) * 424 - 33)) / 369
            scrub(
              seconds.reduce(
                (j, u, i) => (Math.abs(u - sec) < Math.abs(seconds[j] - sec) ? i : j),
                0,
              ),
            )
          }}
        >
          <text x="7" y="14">
            °C
          </text>
          <text x="405" y="239" textAnchor="end">
            min
          </text>
          {flight.end.slice(1).map((end, i) => {
            const a = flight.end[i].seconds
            return (
              <rect
                key={i}
                x={x(a)}
                y="26"
                width={x(end.seconds) - x(a)}
                height="181"
                fill={i % 2 ? '#203a52' : '#704b32'}
                opacity=".72"
              />
            )
          })}
          {[20, 23, 26, 29, 32].map((c) => (
            <g key={c}>
              <text x="24" y={y(c) + 4} textAnchor="end">
                {c}
              </text>
              <line x1="33" x2="402" y1={y(c)} y2={y(c)} stroke="#405770" />
            </g>
          ))}
          {[0, 5, 10, 15, 20, 25, 30].map((v) => (
            <text key={v} x={x(v * 60)} y="223" textAnchor="middle">
              {v}
            </text>
          ))}
          <text x="152" y="17" textAnchor="middle">
            {t('巡航', 'Cruise')}
          </text>
          <text x="343" y="17" textAnchor="middle">
            {t('冷却', 'Cooldown')}
          </text>
          {s !== standard && (
            <polyline
              fill="none"
              stroke="#a9c5d8"
              strokeWidth="1.7"
              strokeDasharray="5 4"
              points={curve(standard.series)}
            />
          )}
          <polyline
            points={curve(s.series)}
            fill="none"
            stroke="#75ecce"
            strokeWidth="2.7"
            strokeLinejoin="round"
          />
          <line
            x1={x(seconds[active])}
            x2={x(seconds[active])}
            y1="26"
            y2="207"
            stroke="#ffe5ba"
            strokeDasharray="3 3"
          />
          <circle
            cx={x(seconds[active])}
            cy={y(s.series[active])}
            r="4"
            fill="#ffcc83"
            stroke="#102737"
          />
        </svg>
        <div className="ex-flight-legend">
          <span>{t('緑線は選択条件', 'Green line shows selection')}</span>
          {s !== standard && <span>{t('破線は基準', 'Dashes show reference')}</span>}
          <span>{t('橙の帯はホバー', 'Orange bands show hover')}</span>
        </div>
        <input
          aria-label={t('ミッションの時刻', 'Mission time')}
          type="range"
          data-flight-time
          style={
            {
              '--pct': (100 * active) / (seconds.length - 1) + '%',
              '--accent': '#45d8bf',
              '--track': '#527189',
            } as React.CSSProperties
          }
          min="0"
          max={seconds.length - 1}
          value={active}
          aria-valuetext={fmt(minute) + ' min · ' + fmt(s.series[active], 3) + ' °C'}
          onChange={(e) => scrub(e.target.valueAsNumber)}
        />
        <div className="ex-chart-values" data-flight-sample>
          <div>
            {leg(seconds[active])}
            <b>{fmt(minute, 3)} min</b>
          </div>
          <div>
            {selected}
            <b>{fmt(s.series[active], 3)} °C</b>
          </div>
        </div>
        {result && (
          <div className="ex-flight-response" data-cruise-case={s.id}>
            <div>
              <b>{t('巡航終了時の全機FEM', 'Full-span FEM at cruise end')}</b>
              <button type="button" onClick={() => scrub(flight.end[2].index)} data-mark-cruise>
                {fmt(result.seconds / 60, 2)} min
              </button>
            </div>
            <div>
              {t('機体の温度', 'Solid temperature')}
              <span>
                {fmt(result.minC, 2)} 〜 {fmt(result.maxC, 2)} °C
              </span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>{t('熱膨張', 'Expansion')}</th>
                  <th>{t('最大変位', 'Max motion')}</th>
                  <th>{t('最大ミーゼス', 'Peak von Mises')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t('あり', 'On')}</th>
                  <td>{fmt(result.maxDispMm, 4)} mm</td>
                  <td>{fmt(result.maxMisesMPa, 4)} MPa</td>
                </tr>
                <tr>
                  <th scope="row">{t('なし', 'Off')}</th>
                  <td>{fmt(result['isothermal-maxDispMm'], 4)} mm</td>
                  <td>{fmt(result['isothermal-maxMisesMPa'], 4)} MPa</td>
                </tr>
              </tbody>
            </table>
            <p>
              {t(
                '巡航RANS荷重を固定し、区間端の温度を使用。慣性リリーフ、E = 70 GPa、無応力温度25 °C。',
                'Frozen cruise RANS loads with segment-end temperatures, inertia relief, E = 70 GPa and a stress-free state at 25 °C.',
              )}
            </p>
          </div>
        )}
      </figure>
      <div>
        <small>
          {t('電動垂直離着陸機 · 3D過渡熱解析', 'Electric VTOL · 3D transient conduction')}
        </small>
        <h2 id="flightheat-head">
          {t('電池が最も熱くなるのはいつ？', 'When do the cells get hottest?')}
        </h2>
        <p data-flight-answer={s.id}>
          {t('選択条件での最高温度は', 'Peak temperature for this case is')}{' '}
          <strong>{fmt(s.peakCellC, 3)} °C</strong>
          {t('。', ' at ')}
          {fmt(s.peakTimeS / 60, 2)} {t('分後の', 'min during ')}
          {leg(s.peakTimeS)}
          {t('で記録しました。', '. ')}
          {t(
            '離陸・着陸時のホバーは各30秒。発熱はどちらも約85.6 kWで、巡航中は約2.29 kWです。',
            'Both 30 s hovers dissipate about 85.6 kW. Cruise losses are about 2.29 kW.',
          )}
        </p>
        <div
          className="ex-sa-table"
          role="region"
          tabIndex={0}
          aria-label={t('熱接触と配置の比較', 'Contact and position comparison')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('冷却・配置', 'Cooling / station')}</th>
                <th>{t('最高', 'Peak')} °C</th>
                <th>{t('終了時', 'End')} °C</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id} data-chosen={s === c}>
                  <th scope="row">
                    <button
                      type="button"
                      data-flight-variant={c.id}
                      aria-pressed={s === c}
                      onClick={() => pick(c.id)}
                    >
                      {labels[c.id]}
                    </button>
                  </th>
                  <td>{c.peakCellC.toFixed(3)}</td>
                  <td>{c.endCellC.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ex-crm-links">
          <a data-replay-flight href={href}>
            {t('3Dで試す', 'Try it in 3D')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            'セル群を一様温度とし、熱を機体に渡して外面から放熱します。電池の選定時とは放熱経路が異なります。',
            'Heat flows from one cell group through the solid to ambient. Pack sizing uses a different cooling path.',
          )}{' '}
          UA {fmt(s.contactW)} W/K · h {s.film} W/(m²·K).{' '}
          <a
            href={
              'https://github.com/muratataturo/' +
              app +
              '/tree/master/examples/volume/prisms#mission'
            }
          >
            {t('計算条件と時間刻みの検証', 'Setup and time refinement')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a download href={path + 'thermal.zip'} data-flight-archive>
            <Download />
            {t('全区間のデータ', 'Mission files')} ZIP
          </a>
          <a download href={path + 'cell-history.csv'}>
            <Download />
            {t('温度履歴', 'Temperatures')} CSV
          </a>
          {result && (
            <a download href={path + 'response.csv'} data-cruise-table>
              <Download />
              {t('熱膨張と応力', 'Expansion and stress')} CSV
            </a>
          )}
          <a download href={path + 'time-steps.csv'}>
            <Download />
            {t('検算', 'Checks')} CSV
          </a>
        </div>
      </div>
    </section>
  )
}
