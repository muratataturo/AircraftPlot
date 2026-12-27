import { useState } from 'react'
import { encode } from './catalog'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import { mechanics, shareSetup } from './volume/structure'
import { WeightCheck } from './volume/WeightCheck'
import { WallPreview } from './WallPreview'
import {
  isViscous,
  labLink,
  modes,
  studyName,
  viscousCases,
  viscousStudies,
  type ViscousStudy,
} from './volume/viscous'
import './prismExamples.css'

type Props = { t: Translator; lang: Locale; app: string }
function chooseStart() {
  const q = new URLSearchParams(location.search)
  const key = q.get('run')
  return q.get('study') === 'prisms' && isViscous(key)
    ? viscousCases[key]
    : (viscousStudies.find((s) => s.id === 'sa-bwb24') ?? viscousStudies[0])
}
const fmt = (n: number) => Number(n.toPrecision(6)).toString()
function designLink(s: ViscousStudy, lang: Locale) {
  const q = new URLSearchParams({
    creative: s.design,
    lang,
    show: 'volume',
    case: 'euler',
    body:
      s.geometry === 'vertical'
        ? 'fin'
        : s.geometry === 'custom'
          ? 'bwb'
          : s.geometry === 'su2'
            ? 'body'
            : 'design',
  })
  const n = s.id.match(/(24|32|48|64|96)(?:-|$)/)?.[1]
  if (n) q.set('grid', n)
  q.set('viscous', '1')
  q.set('scenarioSA', s.id)
  q.set('angle', String(s.angle))
  q.set('sideslip', String(s.sideslip))
  if (s.battery || s.draft) q.set('flight', 'design')
  if (s.draft) q.set('draft', encode(s.draft))
  else q.set('mach', String(s.mach))
  const setup = shareSetup({
    young: s.settings.youngGpa ?? 70,
    relaxation: 1,
    structure: mechanics(s.settings),
  })
  if (setup) q.set('couple', setup)
  return '../?' + q
}
export function PrismExamples({ t, lang, app }: Props) {
  const [s, set] = useState(chooseStart)
  const files = './volume/prisms/' + s.id + '/'
  const mixed = s.prisms > 0
  const release = 'https://github.com/muratataturo/' + app + '/releases/download/v1.8.0/'
  const key = s.id.slice(3).replace(/-fixed$/, '')
  const archive = key.startsWith('cl-') ? 'lift-' + key.slice(3).toUpperCase() : 'raw-' + key
  const choose = (value: string) => {
    if (!isViscous(value)) return
    set(viscousCases[value])
    const url = new URL(location.href)
    url.searchParams.set('study', 'prisms')
    url.searchParams.set('run', value)
    history.replaceState(null, '', url)
  }
  const end = s.coupling.at(-1)
  return (
    <section className="ex-crm ex-sa" data-research="prisms" aria-labelledby="ex-sa-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            aria-label={t('粘性流れの計算例', 'Viscous study')}
            data-sa-study
            value={s.id}
            onChange={(e) => choose(e.target.value)}
          >
            {viscousStudies.map((a) => (
              <option key={a.id} value={a.id}>
                {studyName(a, t)}
              </option>
            ))}
          </select>
          <b>
            M {fmt(s.mach)} · α {s.angle}° · β {s.sideslip}°
          </b>
        </div>
        <WallPreview s={s} t={t} />
        <div className="ex-sa-grid">
          <span>
            {t('流体', 'CFD')} <b>{s.cells.toLocaleString('en-US')}</b>
          </span>
          <span>
            {t('構造', 'FEM')} <b>{s.solidCells.toLocaleString('en-US')}</b>
          </span>
          <span>
            y⁺ P50 <b>{fmt(s.y.median)}</b>
          </span>
        </div>
      </figure>
      <div>
        <small>
          {s.coupled
            ? t('静的双方向連成', 'Static two-way coupling')
            : t('固定形状から荷重を転送', 'Loads from a fixed shape')}{' '}
          · SU2 RANS / SA
        </small>
        <h2 id="ex-sa-title">
          {t(
            '圧力と摩擦で機体はどう変形する？',
            'How do pressure and friction deform the airframe?',
          )}
        </h2>
        <p data-sa-result={s.id}>
          {s.coupled && end
            ? t(
                '変形を格子に反映し、' +
                  s.coupling.length +
                  '回の流体計算で、壁面と構造の変位の最大差が ' +
                  fmt(end.interfaceMm) +
                  ' mm まで下がりました。',
                'After ' +
                  s.coupling.length +
                  ' flow solves on successive shapes, the largest mismatch between wall and solid motion fell to ' +
                  fmt(end.interfaceMm) +
                  ' mm.',
              )
            : t(
                '左右両翼の周りの流れを解き、圧力、接線摩擦、法線方向の粘性応力を構造に渡しました。',
                'The flow around both wings supplies pressure, tangential friction and normal viscous stress to the solid.',
              )}
        </p>
        <div
          className="ex-sa-table"
          tabIndex={0}
          role="region"
          aria-label={t('壁面荷重の比較', 'Compare wall loads')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('壁面荷重', 'Wall load')}</th>
                <th>CL</th>
                <th>CD</th>
                <th>{t('最大変位', 'Peak')} mm</th>
              </tr>
            </thead>
            <tbody>
              {modes(t).map(([key, name]) => {
                const row = s.parts[key]
                return (
                  <tr key={key}>
                    <th scope="row">{name}</th>
                    <td>{fmt(row.meanLift)}</td>
                    <td>{fmt(row.meanDrag)}</td>
                    <td>{fmt(row.maxDispMm)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="ex-crm-links">
          {[
            ['mach', t('マッハ数断面', 'Mach slice')],
            ['friction', t('壁面摩擦', 'Skin friction')],
            ['movement', t('変位', 'Displacement')],
            ['stress', t('応力', 'Stress')],
          ].map(([plot, name]) => (
            <a key={plot} href={labLink(s, lang, plot)} data-sa-open={plot}>
              {name}
              <ArrowRight />
            </a>
          ))}
          {s.thermal && (
            <a href={labLink(s, lang, 'temperature')} data-sa-open="temperature">
              {t('構造の温度', 'Solid temperature')}
              <ArrowRight />
            </a>
          )}
          {mixed && (
            <a href={designLink(s, lang)} data-sa-design>
              {t('格子と条件を設定', 'Set up a job')}
              <ArrowRight />
            </a>
          )}
        </div>
        <p className="ex-crm-note">
          {t(
            '各行は同じ流れで荷重成分を変えた中実モデルの試算です。格子や材料の影響が大きく、実機の性能値ではありません。新規の粘性流れの計算には別途 SU2 を使います。',
            'Rows use the same flow with different loads on a filled solid. Results depend on grid and material and do not predict aircraft performance. New viscous runs require a local SU2 installation.',
          )}{' '}
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms'}
          >
            {t('再現手順と限界', 'Reproduce the runs')} ↗
          </a>
        </p>
        <WeightCheck study={s} t={t} />
        {s.battery && s.thermal && (
          <p data-sa-pack>
            {s.battery.pack.series}S × {s.battery.pack.parallel}P · {fmt(s.battery.pack.kg)} kg ·{' '}
            {t('定常発熱', 'Steady heat')} {fmt(s.thermal.inputW / 1000)} kW ·{' '}
            {t('構造の最高温度', 'Peak solid temperature')} {fmt(s.thermal.maxC)} °C
          </p>
        )}
        <div className="ex-research-files">
          {s.battery && (
            <a href={files + 'power.json'} download>
              <Download />
              {t('電池とミッション', 'Battery and mission')} JSON
            </a>
          )}
          {mixed && (
            <a href={files + 'job.zip'} download data-sa-archive>
              <Download />
              {t('入力', 'Job')} ZIP
            </a>
          )}
          <a href="./volume/prisms/comparison.csv" download>
            <Download />
            {t('全条件', 'All cases')} CSV
          </a>
          <a data-sa-raw href={release + archive + '.zip'}>
            <Download />
            SU2 ZIP
          </a>
          <a href={release + 'prisms.zip'}>
            <Download />
            {t('全例の解析場', 'All fields')} ZIP
          </a>
          <a href={files + 'audit.json'} download>
            <Download />
            {t('検証', 'Audit')} JSON
          </a>
        </div>
      </div>
    </section>
  )
}
