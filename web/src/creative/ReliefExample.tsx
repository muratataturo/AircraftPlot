import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import results from '../generated/relief.json'
import { SectionChart } from './volume/SectionChart'

type Props = { app: string; lang: Locale; t: Translator }
export function ReliefExample({ app, lang, t }: Props) {
  const [level, scale] = useState('scaled')
  const [code, choose] = useState('both')
  const options: Record<string, string> = {
    held: t('中央固定', 'Clamped'),
    uniform: t('一様な内部', 'Uniform core'),
    fuselage: t('胴体に10 t', 'Body · 10 t'),
    both: t('左右に5 tずつ', '5 t per side'),
    left: t('左に10 t', 'Left · 10 t'),
    right: t('右に10 t', 'Right · 10 t'),
  }
  const rows = results.filter((r) => r.level === level)
  const sample = rows.find((r) => r.code === code)!
  const base = rows.find((r) => r.code === 'uniform')!
  const delta = sample.maxDispMm - base.maxDispMm
  const pressure = { scaled: '12 kPa', original: '51.245 kPa' }
  const repo = 'https://github.com/muratataturo/' + app
  const link = (plot: string) =>
    '../?' +
    new URLSearchParams({
      creative: 'bwb',
      show: 'volume',
      case: 'fin85p',
      lang,
      plot,
      fem: JSON.stringify(sample.fem),
    })
  return (
    <section className="ex-crm" data-research="relief" aria-labelledby="ex-relief-title">
      <div>
        <SectionChart cuts={sample.cuts} t={t} />
        <p className="ex-crm-note">
          {t(
            '左右各41断面で、面積平均の上向き変位と断面の回転を比較します。慣性リリーフの変位は重心に追従する座標系での値です。',
            'Compare mean vertical displacement and rotation at 41 sections per side. Inertia relief measures deformation relative to a frame moving with the centre of mass.',
          )}
        </p>
      </div>
      <div>
        <small>WBNPTV · M 0.85 · α 2.5° · β +3° · 98,065 TET4</small>
        <h2 id="ex-relief-title">
          {t(
            '同じ重さで、搭載位置を変えると翼はどう曲がる？',
            'How does moving the same payload change wing bending?',
          )}
        </h2>
        <p>
          {t(
            '総質量233 t、外板2 mmを仮定し、内部から10 tを移します。中央固定を選ぶと支持節点を設けます。ほかの5条件では慣性力が圧力荷重と釣り合います。',
            'Move 10 t from the uniform core of a model with an assumed gross mass of 233 t and 2 mm skin. The clamped case fixes a central region. In the five free cases, inertia balances pressure loads.',
          )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('荷重換算の動圧', 'Pressure scale')}>
          {Object.entries(pressure).map(([k, n]) => (
            <button
              key={k}
              aria-pressed={level === k}
              data-relief-level={k}
              onClick={() => scale(k)}
            >
              {n}
            </button>
          ))}
        </div>
        <div
          className="ex-beta"
          role="group"
          aria-label={t('支持と搭載位置', 'Restraint and payload')}
        >
          {rows.map(({ code: k }) => (
            <button
              key={k}
              data-relief-code={k}
              aria-pressed={k === code}
              onClick={() => choose(k)}
            >
              {options[k]}
            </button>
          ))}
        </div>
        <p aria-live="polite" data-relief-values>
          {t('最大変位', 'Peak displacement')} <strong>{sample.maxDispMm.toFixed(2)} mm</strong>
          {' · '}
          {t('固定節点', 'Fixed nodes')} <strong>{sample.fixedNodes}</strong>
          {code !== 'held' && (
            <>
              {' '}
              · {t('一様な内部との変位差', 'Change from uniform core')}{' '}
              <strong>
                {delta > 0 ? '+' : ''}
                {delta.toFixed(2)} mm
              </strong>
            </>
          )}
        </p>
        <p>
          {t('内部の最大応力', 'Peak core stress')}{' '}
          <strong>{sample.maxMisesMPa.toFixed(2)} MPa</strong> ·{' '}
          {t('外板の最大応力', 'Peak skin stress')}{' '}
          <strong>{sample.skinMisesMPa.toFixed(2)} MPa</strong>
        </p>
        <div className="ex-crm-links">
          {[
            ['movement', t('変形', 'Deformation')],
            ['membrane', t('外板応力', 'Skin stress')],
            ['stress', t('内部応力', 'Core stress')],
          ].map(([p, n]) => (
            <a href={link(p)} key={p} data-relief-link={p}>
              {n} · 3D <ArrowRight />
            </a>
          ))}
        </div>
        <p className="ex-crm-note">
          {t(
            '圧縮性Eulerの圧力係数を固定し、荷重の倍率だけを変更します。中実の超弾性体に弾性膜を貼った教材です。実機の質量分布や飛行中の振動は再現しません。',
            'Both load scales use the same compressible Euler pressure coefficients. This illustration uses a hyperelastic solid with an elastic membrane. Actual mass distribution and flight vibration are outside the model.',
          )}{' '}
          <a href={repo + '/tree/master/examples/volume/relief'}>{t('計算方法', 'Method')} ↗</a>
        </p>
        <div className="ex-research-files">
          {[
            ['comparison', t('全12条件', '12 cases')],
            ['sections', t('断面', 'Sections')],
            ['checks', t('独立検算', 'Checks')],
          ].map(([k, n]) => (
            <a key={k} href={'./volume/relief/' + k + '.csv'} download>
              <Download />
              {n} CSV
            </a>
          ))}
          <a href={repo + '/releases/tag/v1.6.0'}>{t('全条件のVTK', 'All VTK fields')} ↗</a>
        </div>
      </div>
    </section>
  )
}
