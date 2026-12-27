import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import data from '../generated/x57.json'
import { fmt } from './engineering/format'
import './prismExamples.css'

const models = data.scenarios
const ref = models[0]
const time = data.schedule.reduce((s, row) => s + row.seconds, 0)
const steps = data.schedule.map((row, i) => ({
  ...row,
  start: data.schedule.slice(0, i).reduce((n, v) => n + v.seconds, 0),
}))
const scale = (v: number) => 36 + (v * 374) / time
const y = (v: number) => 118 - (v - 25) * 13
const path = (values: number[]) =>
  values.map((v, i) => scale(i * 5).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')

function initial() {
  const q = new URLSearchParams(location.search)
  return q.get('study') === 'x57' && models.some((m) => m.id === q.get('run'))
    ? q.get('run')!
    : 'soc20'
}
export function X57Example({ t, lang, app }: { t: Translator; lang: Locale; app: string }) {
  const [key, update] = useState(initial)
  const choice = models.find((m) => m.id === key)!
  const r = choice.result
  const [index, select] = useState(5)
  const segment = steps[index]
  const end = segment.start + segment.seconds
  const title = (a: typeof choice) =>
    a.id === 'reference'
      ? t('公称構成', 'Published layout')
      : a.id === 'loss20'
        ? t('最小損失 · 20%', 'Min loss · 20%')
        : t('最軽量 · ', 'Min mass · ') + a.result.reservePct + '%'
  const names = [
    t('往路地上走行', 'Taxi out'),
    t('点検', 'Checklist'),
    t('試運転', 'Run-up'),
    t('待機', 'Hold'),
    t('離陸', 'Takeoff'),
    t('上昇', 'Climb'),
    t('巡航', 'Cruise'),
    t('降下', 'Descent'),
    t('進入', 'Approach'),
    t('着陸復行', 'Go-around'),
    t('場周経路', 'Pattern'),
    t('最終進入', 'Final approach'),
    t('着陸滑走', 'Rollout'),
    t('復路地上走行', 'Taxi in'),
  ]
  function choose(value: string) {
    update(value)
    const url = new URL(location.href)
    url.searchParams.set('study', 'x57')
    url.searchParams.set('run', value)
    history.replaceState(null, '', url)
  }
  const link =
    '../?' +
    new URLSearchParams({
      creative: 'x57',
      show: 'engineering',
      module: 'battery',
      profile: 'x57',
      run: key,
      stack: r.series + 'x' + r.parallel,
      flightheat: '1',
      lang,
    })
  return (
    <section
      className="ex-crm ex-sa ex-wall-heat ex-flight ex-x57"
      data-research="x57"
      aria-labelledby="x57-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-x57-case
            aria-label={t('電池の構成と目的', 'Battery configuration and objective')}
            value={key}
            onChange={(e) => choose(e.target.value)}
          >
            {models.map((v) => (
              <option key={v.id} value={v.id}>
                {title(v)}
              </option>
            ))}
          </select>
          <b>
            {r.series}S × {r.parallel}P · {fmt(r.nominalKwh, 2)} kWh
          </b>
        </div>
        <svg
          className="ex-flight-curve"
          role="img"
          aria-label={t(
            '14区間の電池温度と電力',
            'Battery temperature and electrical demand over 14 segments',
          )}
          viewBox="0 0 424 246"
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' && !e.buttons) return
            const b = e.currentTarget.getBoundingClientRect()
            const seconds = ((((e.clientX - b.left) / b.width) * 424 - 36) * time) / 374
            select(Math.max(0, steps.filter((x) => x.start <= seconds).length - 1))
          }}
        >
          <rect
            x={scale(segment.start)}
            y="23"
            width={scale(end) - scale(segment.start)}
            height="195"
            fill="#f6c57f"
            opacity=".2"
          />
          {[25, 27, 29, 31].map((c) => (
            <g key={c}>
              <line x1="36" x2="410" y1={y(c)} y2={y(c)} stroke="#455e78" />
              <text textAnchor="end" x="26" y={y(c) + 4}>
                {c}
              </text>
            </g>
          ))}
          <text x="7" y="16">
            °C
          </text>
          <text x="7" y="141">
            kW
          </text>
          <text x="27" textAnchor="end" y="156">
            130
          </text>
          <text x="27" textAnchor="end" y="220">
            0
          </text>
          {choice !== ref && (
            <polyline
              points={path(ref.temperatures)}
              fill="none"
              stroke="#becdda"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
          )}
          <polyline
            points={path(choice.temperatures)}
            fill="none"
            stroke="#78f2d5"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx={scale(end)} cy={y(choice.temperatures[end / 5])} r="4" fill="#ffcf8b" />
          {steps.map((v, i) => (
            <rect
              key={v.name}
              x={scale(v.start)}
              y={216 - v.kw / 2}
              width={Math.max(1, (374 * v.seconds) / time - 0.7)}
              height={v.kw / 2}
              fill={i === index ? '#ffcf8b' : '#79b5dd'}
            />
          ))}
          <line x1="36" x2="410" y1="216" y2="216" stroke="#6b89a4" />
          {[0, 10, 20, 30, 40, 50].map((v) => (
            <text key={v} x={scale(60 * v)} y="237" textAnchor="middle">
              {v}
            </text>
          ))}
          <text x="410" y="237" textAnchor="end">
            min
          </text>
        </svg>
        <div className="ex-flight-legend">
          <span>{t('緑はセル群', 'Cell group in green')}</span>
          {choice !== ref && <span>{t('破線は公称構成', 'Dashed reference')}</span>}
          <span>{t('棒は要求電力', 'Bars show demand')}</span>
        </div>
        <div className="ex-chart-head">
          <select
            aria-label={t('飛行区間', 'Flight segment')}
            data-x57-segment
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {names.map((v, i) => (
              <option value={i} key={v}>
                {i + 1}. {v}
              </option>
            ))}
          </select>
          <b>
            {segment.start}–{end} s
          </b>
        </div>
        <div className="ex-chart-values" data-x57-reading>
          <div>
            {t('電力', 'Demand')}
            <b>{fmt(segment.kw, 3)} kW</b>
          </div>
          <div>
            {t('区間終了時', 'Segment end')}
            <b>{fmt(choice.temperatures[end / 5], 3)} °C</b>
          </div>
        </div>
      </figure>
      <div>
        <small>X-57 · {t('NASA資料の分解と再設計', 'Sizing from a NASA load schedule')}</small>
        <h2 id="x57-title">{t('着陸後に何％残す？', 'How much charge should remain?')}</h2>
        <p data-x57-answer={key}>
          {t('終了時の残量', 'End of mission')} <strong>{fmt(r.endSoc, 2)}%</strong> ·{' '}
          {t('電池損失', 'Loss')} {fmt(r.lossKwh, 3)} kWh · {t('最高温度', 'Peak temperature')}{' '}
          {fmt(r.peakCellC, 2)} °C.{' '}
          {t(
            '2パックを等価な128直列・40並列にまとめた公称構成と、同じ電力を供給する設計案を比較します。',
            'Compare two reference packs represented by 128S × 40P with alternatives supplying the same load.',
          )}
        </p>
        <div
          className="ex-sa-table"
          tabIndex={0}
          role="region"
          aria-label={t('電池構成の比較', 'Battery comparisons')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('目的と最低残量', 'Objective and reserve')}</th>
                <th>S × P</th>
                <th>kg</th>
                <th>{t('残量', 'Final')} %</th>
              </tr>
            </thead>
            <tbody>
              {models.map((v) => (
                <tr key={v.id} data-chosen={choice === v}>
                  <th scope="row">
                    <button
                      type="button"
                      data-x57-variant={v.id}
                      aria-pressed={choice === v}
                      onClick={() => choose(v.id)}
                    >
                      {title(v)}
                    </button>
                  </th>
                  <td>
                    {v.result.series} × {v.result.parallel}
                  </td>
                  <td>{fmt(v.result.kg, 1)}</td>
                  <td>{fmt(v.result.endSoc, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="ex-crm-links">
          <a data-x57-replay href={link}>
            {t('14区間で再計算', 'Replay all 14 stages')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '補足資料の区間別電力を積算すると50.75 kWh、最大131.89 kW。概要の46.2 kWh・約145 kWとは一致せず、ここでは表の数値をそのまま使いました。25℃、一定電圧・内部抵抗と仮定した独自の計算です。',
            'The schedule gives 50.75 kWh and 131.89 kW versus 46.2 kWh and about 145 kW in the summary. We used the listed values unchanged. This separate model assumes 25 °C ambient, constant open-circuit voltage and resistance.',
          )}{' '}
          <a href={data.article}>{t('NASA資料', 'NASA preprint')}</a> ·{' '}
          <a href={data.supplement}>{t('補足資料 §S1', 'Supplement §S1')}</a> ·{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/engineering/x57'
            }
          >
            {t('仮定と検算', 'Assumptions and checks')}
          </a>
        </p>
        <div className="ex-research-files">
          <a download href="./engineering/x57.zip" data-x57-zip>
            <Download />
            {t('全6案と区間別データ', 'All six cases and segments')} ZIP
          </a>
        </div>
      </div>
    </section>
  )
}
