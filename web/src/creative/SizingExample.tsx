import { useState } from 'react'
import { replayParams } from './revision'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import { InputNotice } from './TimeCheck'
import data from '../generated/thermal-sensitivity.json'
import { fmt } from './engineering/format'
import './prismExamples.css'

type Pack = {
  series: number
  parallel: number
  kg: number
  peaks: number[]
  worstC: number
  exceed: number
  evaluations?: number
  targetC: number
}
type Margin =
  | ({ state: 'ok'; threshold?: { cells: number; peak: number; bdf: number }[] } & Pack)
  | { state: 'infeasible'; evaluations: number }
const temp = (v: number) =>
  Math.abs(v - 49) < 0.01 || Math.abs(v - 50) < 0.01 ? v.toFixed(6) : fmt(v, 4)
const labels: Record<string, string[]> = data.labels
const source: Record<string, Pack> = data.baseline
const resized: Record<string, Pack> = data.sized
const margins = data.margin as unknown as Record<string, Margin>
const choices = Object.keys(source)
const params = new URLSearchParams(location.search)
const linked = params.get('study') === 'sizing'
const start = linked && choices.includes(params.get('design')!) ? params.get('design')! : 'quad'
const sample = Number(params.get('sample'))
const firstSample =
  linked &&
  params.has('sample') &&
  Number.isInteger(sample) &&
  sample >= 0 &&
  sample < data.samples.length
    ? sample
    : 10
const colors = ['#fec687', '#93bdf9', '#6de6d3']

export function SizingExample({ lang, t, app }: { lang: Locale; t: Translator; app: string }) {
  const [key, choose] = useState(start)
  const [idx, show] = useState(firstSample)
  const [plan, pick] = useState(
    linked && params.get('pack') === 'baseline'
      ? 0
      : linked && params.get('pack') === 'sized'
        ? 1
        : 2,
  )
  const margin = margins[key]
  const base = source[key]
  const next = resized[key] ?? base
  if (!base) return null
  const packs = [base, next, ...(margin?.state === 'ok' ? [margin] : [])]
  const view = Math.min(plan, packs.length - 1)
  const selected = packs[view]
  const [resolution, film, dt, contact] = data.samples[idx]
  const names = [
    t('電気条件で選定', 'Electrical sizing'),
    t('3D・基準条件', '3D baseline'),
    t('3D・12条件', '3D, 12 samples'),
  ]
  const status = ['baseline', 'sized', 'margin']
  const all = packs.flatMap((c) => c.peaks)
  const low = Math.floor(Math.min(49, ...all) - 0.5)
  const high = Math.ceil(Math.max(Math.max(50, ...all) + 0.5, 50 + (50 - low) * 0.16))
  const ticks = [low, 50, Math.ceil(high)]
  const row = (n: number) => 41 + 16 * n
  const x = (temp: number) => 104 + ((temp - low) / (high - low)) * 284
  function update(k: string, i: number, p: number) {
    choose(k)
    show(i)
    pick(p)
    const url = new URL(location.href)
    url.searchParams.set('study', 'sizing')
    url.searchParams.set('design', k)
    url.searchParams.set('sample', String(i))
    url.searchParams.set('pack', status[p])
    history.replaceState(null, '', url)
  }
  const label = ([n, h, step, scale]: number[]) =>
    scale !== 1 ? 'UA × ' + scale : step !== 5 ? 'Δt ' + step + ' s' : n + ' · h ' + h
  const link =
    '../?' +
    new URLSearchParams({
      creative: key,
      ...replayParams(key),
      show: 'engineering',
      module: 'battery',
      flightheat: '1',
      stack: selected.series + 'x' + selected.parallel,
      sample: String(idx),
      lang,
    })
  return (
    <section
      className="ex-crm ex-sa ex-wall-heat ex-flight ex-sizing"
      data-research="sizing"
      aria-labelledby="sizing-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            aria-label={t('過渡熱解析済みの機体案', 'Designs with a transient solution')}
            data-sizing-design
            value={key}
            onChange={(e) => update(e.target.value, idx, plan)}
          >
            {choices.map((k) => (
              <option value={k} key={k}>
                {labels[k][lang === 'ja' ? 0 : 1]}
              </option>
            ))}
          </select>
          <b>{t('セル群の最高温度', 'Peak temperature')} · °C</b>
        </div>
        <svg
          className="ex-flight-curve"
          role="img"
          viewBox="0 0 423 245"
          aria-label={t(
            '12条件ごとのセル群の最高温度',
            'Maximum cell-group temperature in each of 12 samples',
          )}
        >
          <rect
            x={x(50)}
            y="30"
            width={x(high) - x(50)}
            height="198"
            fill="#fd9166"
            opacity=".09"
          />
          {ticks.map((v) => (
            <g key={v}>
              <text x={x(v)} y="20" textAnchor="middle">
                {v}°
              </text>
              <line
                x1={x(v)}
                x2={x(v)}
                y1="29"
                y2="228"
                stroke={v === 50 ? '#ffbb7c' : '#50667d'}
                strokeDasharray={v === 50 ? '5 3' : undefined}
              />
            </g>
          ))}
          {data.samples.map((sample, i) => (
            <g key={i} className="ex-thermal-row" onClick={() => update(key, i, plan)}>
              <rect
                x="1"
                y={row(i) - 8}
                width="414"
                height="16"
                fill={idx === i ? '#37536c' : 'transparent'}
                rx="4"
              />
              <text x="9" y={row(i) + 4}>
                {label(sample)}
              </text>
              <line
                y1={row(i)}
                y2={row(i)}
                x1={x(Math.min(...packs.map((p) => p.peaks[i])))}
                x2={x(Math.max(...packs.map((p) => p.peaks[i])))}
                stroke="#9db2c3"
                strokeWidth="1"
              />
              {packs
                .map((_, j) => j)
                .sort((a, b) => Number(a === view) - Number(b === view))
                .map((j) => (
                  <circle
                    key={j}
                    cx={x(packs[j].peaks[i])}
                    cy={row(i)}
                    r={j === view ? 4.35 : 3.25}
                    fill={colors[j]}
                    stroke={j === view ? 'white' : '#1b3346'}
                  />
                ))}
            </g>
          ))}
        </svg>
        <div className="ex-flight-legend">
          {packs.map((_, i) => (
            <span style={{ color: colors[i] }} key={i}>
              ● {names[i]}
            </span>
          ))}
        </div>
        <div className="ex-chart-head">
          <select
            aria-label={t('格子と冷却条件', 'Grid and cooling sample')}
            value={idx}
            data-sizing-sample
            onChange={(e) => update(key, Number(e.target.value), plan)}
          >
            {data.samples.map((v, i) => (
              <option value={i} key={i}>
                {i + 1}. {label(v)}
              </option>
            ))}
          </select>
          <b>{temp(selected.peaks[idx])} °C</b>
        </div>
        <div className="ex-sa-hint" data-sizing-condition>
          {t('格子分割', 'Resolution')} {resolution} · h {film} W/(m²·K) · Δt ≤ {dt} s · UA ×{' '}
          {contact}
        </div>
      </figure>
      <div>
        <small>{t('電池の再選定と冷却条件', 'Pack sizing and cooling sensitivity')}</small>
        <h2 id="sizing-title">
          {t('冷えにくい条件で、何kg増える？', 'How much mass does weaker cooling add?')}
        </h2>
        <InputNotice id={key} t={t} />
        <p data-sizing-result={status[view]}>
          {names[view]} ·{' '}
          <strong>
            {selected.series}S × {selected.parallel}P
          </strong>{' '}
          · {fmt(selected.kg, 2)} kg
          {view !== 0 && (
            <>
              {' '}
              ({view === 1 ? t('当初比', 'vs initial') : t('3D基準比', 'vs 3D baseline')} +
              {fmt(selected.kg - (view === 1 ? base.kg : next.kg), 2)} kg)
            </>
          )}
          {' · '}
          {t('12条件の最高', 'Maximum over all samples')}{' '}
          <strong>{temp(selected.worstC)} °C</strong>
        </p>
        <div
          className="ex-sa-table"
          tabIndex={0}
          role="region"
          aria-label={t('電池と最高温度の比較', 'Comparison of mass and temperatures')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('選定方法', 'Selection')}</th>
                <th>kg</th>
                <th>{t('選択中', 'Selected')} °C</th>
                <th>&gt; 50 °C</th>
              </tr>
            </thead>
            <tbody>
              {packs.map((v, i) => (
                <tr key={i} data-chosen={view === i}>
                  <th scope="row">
                    <button
                      type="button"
                      data-sizing-pick={status[i]}
                      aria-pressed={view === i}
                      onClick={() => update(key, idx, i)}
                    >
                      {names[i]}
                    </button>
                  </th>
                  <td>{fmt(v.kg, 2)}</td>
                  <td>{temp(v.peaks[idx])}</td>
                  <td>{v.peaks.filter((z) => z > 50).length} / 12</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {t(
            '電気・搭載・簡易熱モデルの制約を通ったセル数を軽い順に調べました。3Dの基準条件は50℃以下、12条件での選定は各条件49℃以下としました。',
            'We tested counts in mass order after electrical, installation and lumped thermal checks. The 3D target is 50 °C in the baseline, or 49 °C in each of the 12 samples.',
          )}
        </p>
        {(!resized[key] || margin?.state === 'ok') && (
          <p className="ex-crm-note" data-sizing-coverage>
            {!resized[key] &&
              t(
                '当初案が3Dの基準条件を満たすため、両者は同じ構成です。',
                'The initial pack meets the baseline 3D target, so those two selections coincide.',
              )}
            {margin?.state === 'ok' && (
              <>
                {' '}
                {t('12条件での選定は', 'The 12-sample search checked ')}
                {margin.evaluations?.toLocaleString('en-US')}
                {t(
                  '通りのセル数を確認。最高温度は',
                  ' distinct cell counts. Peak temperature ',
                )}{' '}
                {temp(margin.worstC)} °C{t('。', '.')}
              </>
            )}
          </p>
        )}
        {margin?.state === 'ok' && margin.threshold && (
          <details className="ex-thermal-check" data-threshold>
            <summary>
              {t('境界の2案を別の時間積分法で確認', 'Check the two adjacent counts with BDF')}
            </summary>
            <div className="ex-sa-table">
              <table>
                <thead>
                  <tr>
                    <th>{t('セル数', 'Cells')}</th>
                    <th>SDIRK2 / °C</th>
                    <th>BDF / °C</th>
                  </tr>
                </thead>
                <tbody>
                  {margin.threshold.map((r) => (
                    <tr key={r.cells}>
                      <th scope="row">{r.cells.toLocaleString('en-US')}</th>
                      <td>{r.peak.toFixed(6)}</td>
                      <td>{r.bdf.toFixed(6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="ex-crm-note">
              {t(
                '接触UAを半分にしたときの区間端で比較。表示の桁は数値の検証用です。実機での測定精度を示すものではありません。',
                'Compared at segment ends with half the nominal contact UA. The extra digits help check the calculation. Measurement uncertainty is separate.',
              )}
            </p>
          </details>
        )}
        {margin?.state === 'infeasible' && (
          <p data-no-margin>
            {t(
              '候補範囲では12条件すべてに合格する案はありません。',
              'No candidate in the search space passed all 12 targets.',
            )}
          </p>
        )}
        <div className="ex-crm-links">
          <a data-replay-sizing href={link}>
            {t('選択条件で再計算', 'Replay this sample')}
            <ArrowRight />
          </a>
          <a href={'../?creative=quad&show=volume-data&survey=thermal&lang=' + lang}>
            {t('過渡熱の一覧', 'All thermal cases')} <ArrowRight />
          </a>
          {margin?.state === 'ok' && (
            <a
              data-review-expansion
              href={'?' + new URLSearchParams({ lang, study: 'expansion', design: key })}
            >
              {t('12条件の採用案で熱応力を調べる', 'Check final pack thermal stress')}{' '}
              <ArrowRight />
            </a>
          )}
          <a data-all-sized href={'../?creative=quad&show=volume-data&survey=above&lang=' + lang}>
            {t('基準で上限超過の', 'Baseline above target · ')}
            {Object.keys(resized).length}
            {t('案', '')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '総質量と要求電力を固定した概念設計です。最後の3行は格子24・h 25で時間刻みまたは熱接触UAだけを変更。1℃は比較用の余裕です。',
            'Fixed gross mass and power. The final three rows change only time step or contact UA at grid 24 and h 25. The 1 K allowance is illustrative.',
          )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' +
              app +
              '/tree/master/examples/volume/prisms#sizing'
            }
          >
            {t('計算方法', 'Method')}
          </a>
        </p>
        <div className="ex-research-files">
          <a data-sizing-archive href="./volume/survey.zip" download>
            <Download />
            {t('格子・選定・温度の全表', 'All grid, sizing and thermal tables')} ZIP
          </a>
        </div>
      </div>
    </section>
  )
}
