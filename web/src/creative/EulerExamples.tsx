import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import cases from '../generated/euler-comparisons.json'

type Props = { app: string; lang: Locale; t: Translator }
type Quantity = 'cl' | 'cd' | 'cpRms' | 'maxDispMm'
const names = ['body35', 'bwb35', 'crm35', 'crm85', 'fin85', 'fin85p', 'fin85n']
const keys = ['body', 'bwb', 'crm', 'crm', 'fin', 'fin', 'fin']
const schemes = ['mirror', 'projected', 'limited']

export function EulerExamples({ app, lang, t }: Props) {
  const [index, pick] = useState(4)
  const [metric, show] = useState<Quantity>('cl')
  const [method, set] = useState('mirror')
  const field: Record<Quantity, string> = {
    cl: 'CL',
    cd: 'CD',
    cpRms: 'Cp · RMS',
    maxDispMm: t('変位 mm', 'Motion mm'),
  }
  const labels = [
    t('揚力胴体', 'Lifting body'),
    'BWB',
    'WBNPT',
    'WBNPT',
    'WBNPTV',
    'WBNPTV',
    'WBNPTV',
  ]
  const titles = [
    t('鏡映壁・一次', 'Mirror · Roe 1'),
    t('速度投影・一次', 'Projection · Roe 1'),
    t('鏡映壁・MUSCL', 'Mirror · MUSCL'),
  ]
  const rows = schemes.map((k) => cases.find((c) => c.case === names[index] && c.method === k)!)
  const r = rows[schemes.indexOf(method)]
  const ref = metric === 'cl' ? r.su2CL : metric === 'cd' ? r.su2CD : null
  const data = rows.map((row, i) => ({ name: titles[i], value: row[metric], scheme: row.method }))
  if (ref !== null) data.push({ name: 'SU2 · Roe 1', value: ref, scheme: '' })
  const max = Math.max(...data.map((d) => d.value))
  const fmt = (v: number) =>
    metric === 'cpRms' ? v.toExponential(3) : v.toFixed(metric === 'maxDispMm' ? 3 : 6)
  const url = (body: string, row: typeof r) =>
    '../?' +
    new URLSearchParams({
      creative: 'bwb',
      show: 'volume',
      case: 'euler',
      body,
      method: row.method,
      mach: String(row.mach),
      angle: String(row.angle),
      sideslip: String(row.sideslip),
      lang,
    })
  return (
    <section data-research="euler" aria-labelledby="ex-euler-title" className="ex-crm">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            aria-label={t('機体と条件', 'Airframe and flow')}
            data-compare-euler
            value={index}
            onChange={(e) => pick(+e.target.value)}
          >
            {names.map((k, i) => {
              const row = cases.find((x) => x.case === k)!
              return (
                <option value={i} key={k}>
                  {labels[i]} · M {row.mach} · β {row.sideslip}°
                </option>
              )
            })}
          </select>
          <select
            aria-label={t('比較する値', 'Comparison metric')}
            data-euler-metric
            value={metric}
            onChange={(e) => show(e.target.value as Quantity)}
          >
            {Object.entries(field).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="ex-drag" aria-live="polite">
          {data.map(({ name, value, scheme }) => (
            <div key={name}>
              <div>
                <span>{name}</span>
                <b>{fmt(value)}</b>
              </div>
              <div className="ex-drag-track" aria-hidden="true">
                <i
                  style={{
                    width: (100 * value) / max + '%',
                    backgroundColor: scheme === method ? '#65e5c9' : scheme ? '#9ec9e1' : '#ffc579',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="ex-chart-values">
          <div>
            {t('迎角', 'Incidence')} α<b>{r.angle}°</b>
          </div>
          <div>
            {t('流体四面体', 'Fluid tetrahedra')}
            <b>{r.cells.toLocaleString('en-US')}</b>
          </div>
        </div>
      </figure>
      <div>
        <small>EULER 3D · 7 × 3</small>
        <h2 id="ex-euler-title">
          {t('全機の流れを自分で解く', 'Solve the exterior flow on an airframe')}
        </h2>
        <p>
          {t(
            '飛行条件を変えて圧力とマッハ数をブラウザで計算します。収束したら、非線形FEMで変形を求めて流れを解き直せます。',
            'Change the flight conditions and compute pressure and Mach in this browser. After convergence, couple the flow to nonlinear FEM and update the fluid mesh.',
          )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('使う解法', 'Choose a method')}>
          {schemes.map((k, i) => (
            <button
              key={k}
              type="button"
              data-choose-euler={k}
              aria-pressed={k === method}
              onClick={() => set(k)}
            >
              {titles[i]}
            </button>
          ))}
        </div>
        <p aria-live="polite" data-euler-compare-result>
          {t('初期形状の荷重で最大変位', 'First-pass deflection')}{' '}
          <strong>{r.maxDispMm.toFixed(3)} mm</strong> · {t('最大応力', 'Peak stress')}{' '}
          {r.maxMisesMPa.toFixed(2)} MPa · {r.steps} {t('反復', 'iterations')}
        </p>
        {method === 'projected' && (
          <p className="ex-crm-note">
            ΔC = {r.pressureGap.toFixed(5)} ·{' '}
            {t(
              '圧力による力と数値反力の差。FEMには静圧を渡します。',
              'Pressure force versus numerical reaction. FEM uses static pressure.',
            )}
          </p>
        )}
        <div className="ex-crm-links">
          <a data-example-euler href={url(keys[index], r)}>
            {t('この条件を開く', 'Open these conditions')}
            <ArrowRight />
          </a>
          <a
            data-example-light
            href={url(
              'body',
              cases.find((c) => c.case === 'body35' && c.method === 'mirror')!,
            )}
          >
            {t('小さな格子で試す', 'Try the small grid')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '同じ格子のSU2一次精度を基準に面積加重のCp差を計算しています。非粘性で推力なし。抗力は格子と解法に強く依存します。中実体の変位は実機の予測には使えません。',
            'Cp RMS uses area weights against first-order SU2 on the same mesh. Inviscid, unpowered. Drag is sensitive to the grid and method. Filled-solid deflection is illustrative.',
          )}{' '}
          <a href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/euler'}>
            {t('前提と再現手順', 'Assumptions and replay')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a download href="./volume/euler-airframe.zip">
            <Download />
            {t('4格子', 'Four grids')} ZIP
          </a>
          <a download href="./volume/euler/comparison.csv">
            <Download />
            {t('21件の計算', '21 results')} CSV
          </a>
          <a download href="./volume/euler/su2.csv">
            <Download />
            SU2 Δ CSV
          </a>
          <a download href="./volume/euler/fin-coupling.csv">
            <Download />
            WBNPTV {t('連成', 'loop')} CSV
          </a>
        </div>
      </div>
    </section>
  )
}
