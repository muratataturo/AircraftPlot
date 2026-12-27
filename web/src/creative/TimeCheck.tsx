import { ArrowRight, Download } from 'lucide-react'
import type { Translator } from '../common'
import { fmt } from './engineering/format'
import { review, caution } from './volume/review'
import './timeCheck.css'

export type Check = {
  early: number[][]
  first: number
  atPeak: number
  minC: number
}
type Point = { seconds: number; minC: number; maxMisesMPa: number }

export function InputNotice({ id, input, t }: { id: string; input?: number[]; t: Translator }) {
  if (!review(id)) return null
  return (
    <p className="ex-input-review" data-input-review={id}>
      <b>{t('元の寸法を要確認', 'Check input dimensions')}</b>
      {input && (
        <>
          {' '}
          · {fmt(input[0], 4)} kg · {t('翼幅', 'span')} {fmt(input[1], 2)} m
        </>
      )}
      <br />
      {caution(id, t)}{' '}
      {review(id) === 'historical-rotor' && (
        <a href={'?study=rotor&design=' + id + '&lang=' + t('ja', 'en')} data-time-rotor>
          {t('現在の機体案へ', 'Current reference')} ↗{' '}
        </a>
      )}
      {t(
        'この例は数値手順の確認用です。実機の性能比較からは除いてください。',
        'Use this for numerical exercises only. Exclude it from aircraft performance comparisons.',
      )}
    </p>
  )
}

export function TimeCheck({
  first,
  peak,
  check,
  href,
  t,
}: {
  first: Point
  peak: Point
  check: Check
  href: string
  t: Translator
}) {
  const early = check.early.reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])
  const missed = early[1] > peak.maxMisesMPa
  const limit = Math.max(early[1], first.maxMisesMPa, check.first, 0.001) * 1.08
  const series = [[0, 0], ...check.early, [first.seconds, check.first]]
  const x = (n: number) => 48 + (327 * n) / first.seconds
  const y = (n: number) => 148 - (122 * n) / limit
  const step = Math.max(1, Math.min(100, Math.round((early[0] / first.seconds) * 100)))
  const url = new URL(href, location.href)
  url.searchParams.set('startup', '100')
  url.searchParams.set('femAt', String(step))
  return (
    <details className="ex-time-check" data-time-reference open={missed}>
      <summary>{t('時間刻みの影響を見る', 'Check time resolution')}</summary>
      <p>
        {t(
          '表の最大応力を記録した時刻で、温度の計算法を変えて同じ構造を解き直します。',
          'At the time of the tabulated peak, a second thermal integration drives the same structural solve.',
        )}
      </p>
      <div className="ex-reference-values">
        <span>{fmt(peak.seconds, 2)} s</span>
        <span>
          SDIRK <b>{fmt(peak.maxMisesMPa, 5)} MPa</b>
        </span>
        <span>
          BDF <b>{fmt(check.atPeak, 5)} MPa</b>
        </span>
      </div>
      <div className="ex-startup">
        <b>{t('最初の刻みの応力', 'Stress in the first interval')} · MPa</b>
        <svg viewBox="0 0 398 180" aria-hidden="true">
          {[0, 0.5, 1].map((a) => (
            <g key={a}>
              <path d={'M48 ' + y(limit * a) + 'H375'} stroke="#c5d7df" strokeDasharray="3 3" />
              <text x="42" y={y(limit * a) + 4} textAnchor="end">
                {fmt(limit * a, 2)}
              </text>
              <text x={x(a * first.seconds)} y="169" textAnchor="middle">
                {fmt(first.seconds * a, 2)} s
              </text>
            </g>
          ))}
          <polyline
            points={series.map(([s, v]) => x(s) + ',' + y(v)).join(' ')}
            stroke="#00736b"
            fill="none"
            strokeWidth="2"
          />
          {series.map(([s, v]) => (
            <circle key={s} cx={x(s)} cy={y(v)} r={v === early[1] ? 4.5 : 2.9} fill="#00736b" />
          ))}
          <rect
            x={x(first.seconds) - 4}
            y={y(first.maxMisesMPa) - 4}
            width="8"
            height="8"
            stroke="#a24516"
            strokeWidth="2"
            fill="none"
          />
        </svg>
        <div>
          <span>● BDF</span>
          <span>□ SDIRK</span>
        </div>
      </div>
      <p data-time-early>
        {missed
          ? t(
              '最初の出力より前に、表の最大値を超える応力が見つかりました。',
              'Before the first output, a sampled stress exceeds the tabulated maximum. ',
            )
          : t(
              '最初の出力までの追加点で最大の応力',
              'Largest additional sample before first output',
            )}{' '}
        <strong>
          {fmt(early[1], 4)} MPa · {fmt(early[0], 2)} s
        </strong>
      </p>
      <p className="ex-crm-note" data-time-cold>
        {t('最初の出力時の最低節点温度', 'Lowest nodal temperature at first output')} · SDIRK{' '}
        {fmt(first.minC, 3)} °C · BDF {fmt(check.minC, 3)} °C.{' '}
        {t(
          'BDFは時間刻みを自動調整します。追加点の間ではさらに大きい値をとる可能性があります。',
          'BDF adapts the time step. Larger peaks between samples remain possible.',
        )}
      </p>
      <div className="ex-research-files">
        <a data-refine-open href={'../?' + url.searchParams}>
          {t('最初を100分割して再計算', 'Rerun with 100 starting substeps')} <ArrowRight />
        </a>
        <a data-peak-checks download href="./volume/expansion/peak-checks.csv">
          {t('77案の照合', 'All 77 checks')} CSV <Download />
        </a>
      </div>
      <p className="ex-crm-note">
        {t(
          '再計算はSDIRKです。区間ごとに100分割から徐々に元の刻みへ戻し、上の追加点に近い時刻を選びます。',
          'The SDIRK replay starts each leg with 100 subdivisions and gradually returns to the original interval. It opens near the time of the largest extra sample.',
        )}
      </p>
    </details>
  )
}
