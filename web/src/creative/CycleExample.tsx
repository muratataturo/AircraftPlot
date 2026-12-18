import { useState, type CSSProperties } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import refs from '../generated/volume-comparisons.json'

type Props = { app: string; lang: Locale; t: Translator }
const x = (v: number) => 46 + (v / 700) * 346
const y = (fraction: number) => 190 - fraction * 162
const color = ['#75ebd2', '#ffc579']

export function CycleExample({ app, lang, t }: Props) {
  const [n, choose] = useState(4)
  const [step, inspect] = useState(8)
  const summary = refs.cycle.find((r) => r.increments === n)!
  const trace = refs.cycleTrace.filter((r) => r.increments === n)
  const sample = trace[step - 1]
  const loading = [{ loadFactor: 0, maxDispMm: 0 }, ...trace.slice(0, n)]
  const unloading = trace.slice(n - 1)
  const phase = [t('負荷', 'Loading'), t('除荷', 'Unloading')]
  const link = (plot: string) =>
    '../?' +
    new URLSearchParams({
      creative: 'bwb',
      show: 'volume',
      case: 'fin85p',
      lang,
      plot,
      increment: String(step),
      fem: JSON.stringify({
        law: 'finiteJ2',
        cycle: 'unload',
        steps: n,
        yieldMpa: 20,
        hardeningGpa: 1.5,
      }),
    })
  const repo = 'https://github.com/muratataturo/' + app
  return (
    <section className="ex-crm" data-research="cycle" aria-labelledby="ex-full-cycle-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <b>{t('空力荷重', 'Aerodynamic load')} (%)</b>
          {phase.map((label, i) => (
            <span key={label} style={{ color: color[i] }}>
              {i === 0 ? '━ ' : '┄ '}
              {label}
            </span>
          ))}
        </div>
        <svg
          viewBox="0 0 420 238"
          width="100%"
          role="img"
          aria-label={t(
            '空力荷重と全機の最大変位。除荷後も変形が残ります。',
            'Peak displacement versus load. Some deformation remains after unloading.',
          )}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f} fill="#cfebf3" fontSize="12">
              <line x1={x(0)} x2={x(700)} y1={y(f)} y2={y(f)} stroke="#486175" />
              <text x={34} y={y(f) + 4} textAnchor="end">
                {100 * f}
              </text>
              <text x={x(f * 700)} y={210} textAnchor="middle">
                {700 * f}
              </text>
            </g>
          ))}
          <text x="220" y="232" textAnchor="middle" fontSize="13" fill="#cfebf3">
            {t('最大変位', 'Peak displacement')} (mm)
          </text>
          {[loading, unloading].map((rows, i) => (
            <g key={i}>
              <polyline
                fill="none"
                stroke={color[i]}
                strokeWidth={2.4}
                strokeDasharray={i ? '6 4' : undefined}
                points={rows.map((r) => x(r.maxDispMm) + ',' + y(r.loadFactor)).join(' ')}
              />
              {rows.map((r, k) => (
                <circle
                  key={k}
                  cx={x(r.maxDispMm)}
                  cy={y(r.loadFactor)}
                  r={n < 16 ? 2.5 : 1.8}
                  fill={color[i]}
                />
              ))}
            </g>
          ))}
          <line
            stroke="#f5fffa"
            strokeDasharray="3 3"
            x1={x(sample.maxDispMm)}
            x2={x(sample.maxDispMm)}
            y1={y(0)}
            y2={y(sample.loadFactor)}
          />
          <circle
            cx={x(sample.maxDispMm)}
            cy={y(sample.loadFactor)}
            fill="#122334"
            stroke="white"
            strokeWidth="2.4"
            r="6.5"
          />
        </svg>
        <label className="ex-skin-input">
          <span>
            {phase[Number(step > n)]} {step}/{2 * n} · {(100 * sample.loadFactor).toFixed(1)}%
          </span>
          <input
            type="range"
            min="1"
            max={2 * n}
            step="1"
            value={step}
            data-full-cycle-step
            style={{ '--pct': 100 * ((step - 1) / (2 * n - 1)) + '%' } as CSSProperties}
            aria-label={t('全機の荷重段階', 'Airframe load step')}
            aria-valuetext={phase[Number(step > n)] + ' ' + step + ' / ' + 2 * n}
            onChange={(e) => inspect(e.target.valueAsNumber)}
          />
        </label>
        <div className="ex-chart-values" aria-live="polite" data-full-cycle-values>
          <div>
            {t('最大変位', 'Peak displacement')}
            <b>{sample.maxDispMm.toFixed(3)} mm</b>
          </div>
          <div>
            {t('最大ミーゼス応力', 'Peak von Mises')}
            <b>{sample.maxMisesMPa.toFixed(3)} MPa</b>
          </div>
          <div>
            {t('最大相当塑性ひずみ', 'Max. equivalent plastic strain')}
            <b>{sample.maxPlasticPct.toFixed(5)}%</b>
          </div>
          <div>
            {t('累積散逸', 'Dissipation')}
            <b>{(sample.dissipatedJ / 1000).toFixed(3)} kJ</b>
          </div>
        </div>
      </figure>
      <div>
        <small>WBNPTV · M 0.85 · α 2.5° · β +3° · 98,065 TET4</small>
        <h2 id="ex-full-cycle-title">
          {t(
            '荷重の刻みを変えると、残留変位はどう変わる？',
            'How do load increments affect permanent set?',
          )}
        </h2>
        <p>
          {t(
            '尾翼・ナセルを含む全機に、CFDで求めた圧力分布を段階的に加えてから取り除きます。負荷と除荷をそれぞれ何段階に分けるか選んでください。',
            'Apply and remove a CFD pressure field on an airframe with tails and nacelles. Choose the number of increments on each leg of the cycle.',
          )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('片道の段階数', 'Increments per leg')}>
          {refs.cycle.map(({ increments: i }) => (
            <button
              key={i}
              aria-pressed={i === n}
              data-full-cycle-n={i}
              onClick={() => {
                inspect(Math.max(1, Math.round((step * i) / n)))
                choose(i)
              }}
            >
              {i} + {i}
            </button>
          ))}
        </div>
        <p aria-live="polite" data-full-cycle-summary>
          {t('最大荷重時', 'At peak load')} <strong>{summary.atLoadMm.toFixed(2)} mm</strong> →{' '}
          {t('除荷後', 'unloaded')} <strong>{summary.residualMm.toFixed(2)} mm</strong>
          {' · '}
          {t('エネルギー収支の差', 'Work gap')} <strong>{summary.workGapPct.toFixed(3)}%</strong>
        </p>
        <div className="ex-crm-links">
          {[
            ['plastic', t('塑性ひずみ', 'Plastic strain')],
            ['movement', t('変形', 'Deformation')],
            ['stress', t('応力', 'Stress')],
          ].map(([plot, label]) => (
            <a key={plot} data-full-cycle-link={plot} href={link(plot)}>
              {label} · 3D
              <ArrowRight />
            </a>
          ))}
        </div>
        <p className="ex-crm-note">
          {n > 5 &&
            t(
              '3D画面を開き「計算を実行」を押すと、選んだ段階を表示します。',
              'Open a 3D view and select “Run analysis” to see the chosen step. ',
            )}
          {t(
            '有限ひずみJ2の静解析です。中実モデルに降伏応力20 MPa、硬化係数1.5 GPaを仮定した教材です。実機の材料特性や耐荷重を表しません。',
            'Static finite-strain J2 illustration with a filled solid, assumed yield stress 20 MPa and hardening modulus 1.5 GPa. These values do not establish aircraft material properties or load capacity.',
          )}
        </p>
        <details className="ex-domains">
          <summary>
            {t('エネルギー収支と残留変位を比較', 'Compare work balance and residual displacement')}
          </summary>
          <table>
            <thead>
              <tr>
                <th>{t('各段数', 'Per leg')}</th>
                <th>{t('除荷後', 'Residual')} mm</th>
                <th>{t('散逸', 'Diss.')} kJ</th>
                <th>{t('差', 'Gap')} %</th>
              </tr>
            </thead>
            <tbody>
              {refs.cycle.map((r) => (
                <tr key={r.increments}>
                  <td>{r.increments}</td>
                  <td>{r.residualMm.toFixed(3)}</td>
                  <td>{(r.dissipatedJ / 1000).toFixed(2)}</td>
                  <td>{r.workGapPct.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="ex-crm-note">
            {t(
              '各節点で力と変位増分から求めた外力仕事を、除荷後の蓄積エネルギーと累積散逸の和で割り、1を引いた相対差です。図の面積は仕事を表しません。',
              'The gap divides nodal work by the sum of remaining stored energy and dissipation, then subtracts one. The area of this plot does not measure work.',
            )}{' '}
            <a href={repo + '/tree/master/examples/volume/cycle'}>
              {t('計算と検証', 'Method and checks')} ↗
            </a>
          </p>
        </details>
        <div className="ex-research-files">
          {[
            ['comparison', t('段階数比較', 'Comparison')],
            ['steps', t('全履歴', 'Path')],
            ['checks', t('独立検算', 'Verification')],
          ].map(([file, label]) => (
            <a key={file} href={'./volume/cycle/' + file + '.csv'} download>
              <Download />
              {label} CSV
            </a>
          ))}
          <a href={repo + '/releases/tag/v1.6.0'}>
            {t('4・32段階のVTK', 'VTK at 4 and 32 steps')} ↗
          </a>
        </div>
      </div>
    </section>
  )
}
