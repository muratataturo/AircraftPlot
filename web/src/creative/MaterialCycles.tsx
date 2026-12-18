import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import ref from '../generated/volume-comparisons.json'
import type { Locale, Translator } from '../common'

type Props = { app: string; lang: Locale; t: Translator }
const zero = { loadFactor: 0, maxDispMm: 0, maxPlasticPct: 0, dissipatedJ: 0 }
const laws = ['finiteJ2', 'j2']
const colors = ['#75ebd2', '#ffc579']

export function MaterialCycles({ t, lang, app }: Props) {
  const [g, set] = useState(4)
  const [step, inspect] = useState(16)
  const values = laws.map((law) => ref.material.find((s) => s.g === g && s.law === law)!)
  const cycles = values.map((s) => [zero, ...s.trace])
  const active = cycles[0][step]
  const max = Math.ceil(Math.max(...cycles.map((s) => s[8].maxDispMm)) / 100) * 100
  const x = (mm: number) => 41 + (351 * mm) / max
  const y = (v: number) => 190 - v * 152
  const names = [t('有限ひずみ', 'Finite strain'), t('微小ひずみ', 'Small strain')]
  const load = t('荷重', 'Load') + ' (g)'
  const disp = t('最大変位', 'Peak displacement') + ' (mm)'
  const link = (k: string) =>
    '../?' +
    new URLSearchParams({
      creative: 'box',
      lang,
      show: 'volume',
      case: k,
      cycleLoad: String(g),
      plot: 'plastic',
    })
  const phase =
    step === 0
      ? t('初期状態', 'Start')
      : step === 8
        ? t('最大荷重', 'Peak load')
        : step === 16
          ? t('除荷後', 'Unloaded')
          : step < 8
            ? t('負荷中', 'Loading')
            : t('除荷中', 'Unloading')
  return (
    <section className="ex-crm" data-research="material" aria-labelledby="ex-material-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <b>{load}</b>
          {names.map((name, i) => (
            <span key={i} style={{ color: colors[i] }}>
              {i === 0 ? '━ ' : '┄ '}
              {name}
            </span>
          ))}
        </div>
        <svg
          viewBox="0 0 417 235"
          width="100%"
          role="img"
          aria-label={t('負荷から除荷までの最大変位', 'Peak displacement over a load cycle')}
        >
          {[0, 0.5, 1].map((v) => (
            <g key={v} fill="#cfebf3" fontSize={12}>
              <line x1={x(0)} x2={x(max)} y1={y(v)} y2={y(v)} stroke="#486175" />
              <text x={30} y={y(v) + 4} textAnchor="end">
                {v * g}
              </text>
              <text x={x(v * max)} y={210} textAnchor="middle">
                {v * max}
              </text>
            </g>
          ))}
          <text x={215} y={231} textAnchor="middle" fontSize={13} fill="#cfebf3">
            {disp}
          </text>
          {cycles.map((s, i) => (
            <g key={i} stroke={colors[i]}>
              <polyline
                fill="none"
                strokeWidth={2.4}
                strokeDasharray={i ? '5 4' : undefined}
                points={s.map((row) => x(row.maxDispMm) + ',' + y(row.loadFactor)).join(' ')}
              />
              <circle
                cx={x(s[step].maxDispMm)}
                cy={y(s[step].loadFactor)}
                r={i ? 4 : 6}
                fill={i ? colors[i] : '#132437'}
                strokeWidth={2.3}
              />
            </g>
          ))}
        </svg>
        <label className="ex-skin-input">
          <span>
            {phase} {step}/16 · {active.loadFactor * g} g
          </span>
          <input
            type="range"
            aria-label={t('負荷と除荷の段階', 'Load cycle step')}
            data-cycle-step
            min={0}
            max={16}
            step={1}
            value={step}
            onChange={(e) => inspect(+e.target.value)}
          />
        </label>
        <div className="ex-chart-values" aria-live="polite" data-cycle-values>
          {cycles.map((s, i) => (
            <div key={i}>
              {names[i]}
              <b>{s[step].maxDispMm.toFixed(2)} mm</b>
            </div>
          ))}
        </div>
      </figure>
      <div>
        <small>HEX8 · J2 · 8 + 8</small>
        <h2 id="ex-material-title">
          {t('荷重を取り除いた後、翼はどこまで戻るか', 'How far does the wing spring back?')}
        </h2>
        <p>
          {t(
            'ボックス翼に左右差のある荷重を加え、同じ段数で取り除きます。荷重の大きさを選び、スライダーで変形と塑性ひずみの履歴をたどってください。',
            'Apply and remove asymmetric loads on a box wing. Select the peak load and drag the slider to follow displacement and plastic strain.',
          )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('最大荷重', 'Peak load')}>
          {[2, 3, 4, 6].map((v) => (
            <button
              key={v}
              data-cycle-g={v}
              type="button"
              aria-pressed={v === g}
              onClick={() => set(v)}
            >
              {v} g
            </button>
          ))}
        </div>
        <p data-cycle-plastic>
          {t(
            '有限ひずみモデルの最大相当塑性ひずみ',
            'Peak equivalent plastic strain at finite strain',
          )}{' '}
          <strong>{active.maxPlasticPct.toFixed(3)}%</strong> · {t('累積散逸', 'Dissipation')}{' '}
          {(active.dissipatedJ / 1000).toFixed(2)} kJ
        </p>
        <div className="ex-crm-links">
          <a href={link('finite')} data-example-cycle>
            {t('有限ひずみで再計算', 'Run finite-strain FEM')}
            <ArrowRight />
          </a>
          <a href={link('plastic')}>
            {t('微小ひずみで再計算', 'Run small-strain FEM')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '降伏を見やすくする仮想材料を使います。実機の残留変位や耐荷重を示す値ではありません。',
            'Illustrative material chosen to expose yielding. These values cannot establish aircraft strength or permanent set.',
          )}
          {values[1].peakGradient > 0.05 &&
            ' ' +
              t(
                '変位勾配が大きいため微小ひずみの結果は比較専用です。',
                'Large displacement gradients limit the small-strain result to comparison.',
              )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/material'
            }
          >
            {t('条件と検証', 'Checks and conditions')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/material/cycles.csv" download>
            <Download />
            {t('18件の比較', '18 cycles')} CSV
          </a>
          <a href="./volume/material/history.csv" download>
            <Download />
            {t('荷重履歴', 'History')} CSV
          </a>
        </div>
      </div>
    </section>
  )
}
