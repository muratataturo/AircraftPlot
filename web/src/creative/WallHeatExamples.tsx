import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import sweeps from '../generated/wall-heat.json'
import { WallPreview } from './WallPreview'
import { labLink, viscousCases, type ViscousKey, type ViscousStudy } from './volume/viscous'
import type { Inputs } from './volume/inputs'
import './prismExamples.css'

type Heat = {
  id: string
  run: ViscousKey
  ja: string
  en: string
  settings: Inputs
  fem: Partial<Inputs>
  values: {
    minC: number
    maxC: number
    maxDispMm: number
    maxMisesMPa: number
    maxPlasticPct: number
    skinMisesMPa: number
    peakAtSupport: number
  }
  verification: { directSolveK: number; heatBalance: number }
  steps: { maxDispMm: number }[]
  preview: ViscousStudy['preview']
}

const cases = sweeps as Heat[]
const designs = Array.from(new Set(cases.map((row) => row.run)))
function initial() {
  const q = new URLSearchParams(location.search)
  return (q.get('study') === 'wallheat' && cases.find((v) => v.id === q.get('run'))) || cases[0]
}
const fmt = (n: number) => Number(n.toPrecision(5)).toString()
const table = './volume/prisms/thermal/'
export function WallHeatExamples({ t, lang, app }: { t: Translator; lang: Locale; app: string }) {
  const [row, set] = useState(initial)
  const s = viscousCases[row.run]
  const pack = s.battery?.pack
  const selected = cases.filter((v) => v.run === row.run)
  const cfg = row.settings,
    v = row.values
  const unload = cfg.cycle === 'unload'
  const link = (plot: string) =>
    labLink(s, lang, plot) + '&fem=' + encodeURIComponent(JSON.stringify(row.fem))
  function pick(r: Heat) {
    set(r)
    const url = new URL(location.href)
    url.searchParams.set('study', 'wallheat')
    url.searchParams.set('run', r.id)
    history.replaceState(null, '', url)
  }
  return (
    <section
      className="ex-crm ex-sa ex-wall-heat"
      data-research="wallheat"
      aria-labelledby="ex-wall-heat-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-heat-study
            value={row.id}
            onChange={(e) => pick(cases.find((v) => v.id === e.target.value)!)}
            aria-label={t('機体と熱条件', 'Design and heat case')}
          >
            {designs.map((k) => (
              <optgroup key={k} label={t(viscousCases[k].ja, viscousCases[k].en)}>
                {cases
                  .filter((v) => v.run === k)
                  .map((o) => (
                    <option value={o.id} key={o.id}>
                      {t(viscousCases[k].ja, viscousCases[k].en).split(' · ')[0]} · {t(o.ja, o.en)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <b>{fmt(cfg.heatKw)} kW</b>
        </div>
        <WallPreview s={s} t={t} heat={row} />
        <div className="ex-sa-grid">
          <span>
            {t('外気温', 'Ambient')} <b>{fmt(cfg.ambientC)} °C</b>
          </span>
          <span>
            h <b>{cfg.film} W/(m²·K)</b>
          </span>
          <span>
            k <b>{cfg.conductivity} W/(m·K)</b>
          </span>
        </div>
        <figcaption>
          {t(
            '表面色は表示ごとに範囲を調整します。表の最高温度は内部を含む全節点の値です。',
            'Colours scale to this surface. Table maxima include all interior nodes.',
          )}
        </figcaption>
      </figure>
      <div>
        <small>
          {t(
            '空力荷重・定常伝熱・非線形構造',
            'Aerodynamic loads, steady heat and nonlinear solids',
          )}{' '}
          · TET4
        </small>
        <h2 id="ex-wall-heat-title">
          {t('発熱する部品をどこに置く？', 'Where should the heat source go?')}
        </h2>
        {designs.length > 1 && (
          <div
            className="ex-heat-design"
            role="group"
            aria-label={t('機体を選択', 'Choose airframe')}
          >
            {designs.map((k) => (
              <button
                key={k}
                data-heat-airframe={k}
                type="button"
                onClick={() => pick(cases.find((o) => o.run === k)!)}
                aria-pressed={k === row.run}
              >
                {t(viscousCases[k].ja, viscousCases[k].en).split(' · ')[0]}
              </button>
            ))}
          </div>
        )}
        <p>
          {pack
            ? t(
                '巡航中の電池損失を一定と仮定し、電池質量と発熱を同じ場所に与えます。工学解析のセル過渡温度と、ここでの構造の定常温度は別の量です。',
                'Hold the cruise loss constant. The pack mass and heat share one location. Engineering estimates transient cell temperature. Here we solve for steady solid temperature.',
              )
            : t(
                '空力荷重を固定し、45 kWの発熱位置や冷却条件を変えます。行を選ぶと表面の分布と再計算の条件が切り替わります。',
                'Hold aerodynamic loads fixed and vary the location and cooling of a 45 kW source. Pick a row to change the surface and replay inputs.',
              )}
        </p>
        {pack && (
          <p data-heat-pack>
            {pack.series}S × {pack.parallel}P · {fmt(pack.kg)} kg ·{' '}
            {t('セルの最高温度', 'Peak cell temperature')} {fmt(pack.peakC)} °C
          </p>
        )}
        <div
          className="ex-sa-table"
          tabIndex={0}
          role="region"
          aria-label={t('熱条件を比較', 'Compare heat cases')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('熱・構造の条件', 'Case')}</th>
                <th>{t('最高', 'Max')} °C</th>
                <th>{t('負荷時', 'Loaded')} mm</th>
              </tr>
            </thead>
            <tbody>
              {selected.map((r) => (
                <tr key={r.id} data-chosen={r === row}>
                  <th scope="row">
                    <button
                      type="button"
                      aria-pressed={r === row}
                      data-heat-select={r.id}
                      onClick={() => pick(r)}
                    >
                      {t(r.ja, r.en)}
                    </button>
                  </th>
                  <td>{r.values.maxC.toFixed(3)}</td>
                  <td>{fmt(r.steps[r.settings.steps - 1].maxDispMm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p data-heat-result={row.id} aria-live="polite">
          {unload ? (
            <>
              {t('除荷後の最大変位', 'Peak displacement after unloading')}{' '}
              <strong>{fmt(v.maxDispMm)} mm</strong> ·{' '}
              {t('最大相当塑性ひずみ', 'Peak equivalent plastic strain')} {fmt(v.maxPlasticPct)}%
              <br />
              {t(
                '変形を観察するため降伏応力を0.1 MPaに設定。温度は全負荷時、変位は除荷後を表示します。',
                'Teaching case with a low 0.1 MPa yield stress. The view shows full-load temperature and post-unload motion.',
              )}
            </>
          ) : (
            <>
              {t('最大相当応力', 'Peak von Mises stress')} <strong>{fmt(v.maxMisesMPa)} MPa</strong>
              {v.peakAtSupport ? ' ' + t('（拘束部）', '(at support)') : ''}
              {cfg.skinThicknessMm > 0 && (
                <>
                  {' '}
                  · {t('膜', 'Membrane')} {cfg.skinThicknessMm} mm · {fmt(v.skinMisesMPa)} MPa
                </>
              )}
            </>
          )}
        </p>
        <div className="ex-crm-links">
          <a data-heat-open="temperature" href={link('temperature')}>
            {t('温度を再計算', 'Recompute temperature')}
            <ArrowRight />
          </a>
          <a data-heat-open="stress" href={link(unload ? 'plastic' : 'stress')}>
            {unload ? t('塑性ひずみ', 'Plastic strain') : t('応力と変形', 'Stress and motion')}
            <ArrowRight />
          </a>
          {pack && (
            <a
              href={
                '../?creative=' +
                s.design +
                '&lang=' +
                lang +
                '&show=engineering&module=battery&flightheat=1'
              }
            >
              {t('区間ごとの3D過渡熱解析', '3D heat through the mission')}
              <ArrowRight />
            </a>
          )}
        </div>
        <p className="ex-crm-note">
          {t(
            '各行は同じRANS壁面荷重を使い、表面の熱伝達率を指定しています。流れとの共役熱伝達は解いていません。',
            'Rows share one RANS wall load with prescribed film cooling. Conjugate heat transfer is outside this model.',
          )}{' '}
          {v.minC < cfg.ambientC &&
            t(
              '格子誤差で一部が外気温を下回ります。',
              'Some nodes fall below ambient due to discretization.',
            )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms#heat'
            }
          >
            {t('独立検算との差', 'Independent check')}{' '}
            {row.verification.directSolveK.toExponential(1)} K ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a download href={table + 'comparison.csv'} data-wall-heat-csv>
            <Download />
            {t('比較表', 'Comparison')} CSV
          </a>
          <a download href={table + row.id + '.json'} data-wall-heat-report>
            <Download />
            {t('条件と履歴', 'Inputs and history')} JSON
          </a>
        </div>
      </div>
    </section>
  )
}
