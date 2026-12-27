import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import levels from '../generated/viscous-levels.json'
import './prismExamples.css'

type Props = { t: Translator; lang: Locale }
type Row = (typeof levels)[number]
const choices = Array.from(new Set(levels.map((s) => s.design)))
const q = new URLSearchParams(location.search)
const initial =
  q.get('study') === 'levels' && choices.includes(q.get('design')!) ? q.get('design')! : choices[0]
const signed = (n: number, d = 1) => (n > 0 ? '+' : '') + n.toFixed(d)
const fmt = (n: number) => Number(n.toPrecision(5)).toString()

function readouts(t: Translator) {
  return [
    ['CL', t('揚力係数', 'Lift coefficient'), 'CL'],
    ['CD', t('抗力係数', 'Drag coefficient'), 'CD'],
    ['CMy', t('ピッチングモーメント係数', 'Pitching moment'), 'CMy'],
    ['maxDispMm', t('最大変位', 'Peak displacement'), 'mm'],
    ['maxMisesMPa', t('最大ミーゼス応力', 'Peak von Mises stress'), 'MPa'],
    ['solidM3', t('格子上の機体体積', 'Meshed solid volume'), 'm³'],
    ['medianYPlus', t('壁面の中央値', 'Wall median'), 'y⁺'],
    ['maxYPlus', t('壁面の最大値', 'Wall maximum'), 'y⁺'],
  ] as const
}

export function LevelExamples({ t, lang }: Props) {
  const options = readouts(t)
  const [design, show] = useState(initial)
  const [metric, select] = useState(() => {
    const k = options.findIndex(([field]) => field === q.get('metric'))
    return q.get('study') === 'levels' && k >= 0 ? k : 0
  })
  if (!choices.length) return null
  const names: Record<string, string> = {
    box: t('箱翼', 'Box wing'),
    bwb: t('翼胴一体型', 'Blended wing'),
    'oa-a320': t('旅客機型', 'Transport'),
    evlift: t('電動垂直離着陸機', 'Electric VTOL'),
  }
  const rows = levels.filter((s) => s.design === design)
  const first = rows[0]
  const last = rows.at(-1)!
  const [field, label, unit] = options[metric]
  const scale = Math.max(1e-15, ...rows.map((s) => Math.abs(s[field])))
  function change(key: string, index: number) {
    show(key)
    select(index)
    const url = new URL(location.href)
    url.searchParams.set('study', 'levels')
    url.searchParams.set('design', key)
    url.searchParams.set('metric', options[index][0])
    history.replaceState(null, '', url)
  }
  function link(row: Row) {
    return '?' + new URLSearchParams({ lang, study: 'prisms', run: row.id })
  }
  return (
    <section
      className="ex-crm ex-sa ex-levels"
      data-research="levels"
      aria-labelledby="ex-levels-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-level-design
            aria-label={t('機体', 'Design')}
            value={design}
            onChange={(e) => change(e.target.value, metric)}
          >
            {choices.map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
          <b>
            M {fmt(first.mach)} · α {first.angle}°
          </b>
        </div>
        <div className="ex-chart-head">
          <select
            data-level-field
            aria-label={t('比較項目', 'Measure')}
            value={field}
            onChange={(e) => change(design, e.target.selectedIndex)}
          >
            {options.map(([k, name, u]) => (
              <option key={k} value={k}>
                {name} / {u}
              </option>
            ))}
          </select>
        </div>
        <div className="ex-level-bars" aria-label={label}>
          {rows.map((row) => (
            <div key={row.id} data-level-row={row.resolution}>
              <div>
                <span>N {row.resolution}</span>
                <strong>
                  {fmt(row[field])} {unit}
                </strong>
              </div>
              <div className="ex-level-track">
                <span style={{ width: (100 * Math.abs(row[field])) / scale + '%' }} />
              </div>
              <div>
                <span>
                  {row.fluidCells.toLocaleString('en-US')} CFD ·{' '}
                  {row.solidCells.toLocaleString('en-US')} FEM
                </span>
                <span>log₁₀ RMS(ρ) {row.logRho.toFixed(2)}</span>
              </div>
            </div>
          ))}
        </div>
        <figcaption>
          {t(
            '棒の長さは絶対値。Nは形状を切り出す際の分割数です。',
            'Bar length shows magnitude. N sets the initial shape sampling.',
          )}
        </figcaption>
      </figure>
      <div>
        <small>{t('同じ条件で格子を比較', 'Fixed-wall grid comparison')} · RANS / TET4</small>
        <h2 id="ex-levels-title">
          {t(
            '格子を細かくすると、答えはどれだけ変わる？',
            'How much does refinement change the answer?',
          )}
        </h2>
        <p data-level-summary>
          {t('N を', 'From N ')} {first.resolution} {t('から', 'to')} {last.resolution}{' '}
          {t('に変えると、揚力係数の差は', 'the lift coefficient changes by')}{' '}
          {signed(last.deltaCL, 5)}
          {t('、抗力係数の差は', ', drag by')} {signed(last.deltaCD, 5)}
          {t('、最大変位の変化は', ', and peak displacement by')}{' '}
          {signed(last.displacementChangePct)}%{t('です。', '.')}
        </p>
        <div className="ex-sa-table">
          <table>
            <thead>
              <tr>
                <th>N</th>
                <th>CL</th>
                <th>CD</th>
                <th>{t('変位', 'Disp.')} / mm</th>
                <th>{t('体積差', 'Δ Vol.')} / %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.resolution}</th>
                  <td>{row.CL.toFixed(4)}</td>
                  <td>{row.CD.toFixed(4)}</td>
                  <td>{fmt(row.maxDispMm)}</td>
                  <td>{row === first ? '—' : signed(row.volumeChangePct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ex-crm-note">
          {t(
            '形状の再分割で翼厚や接合部も変わります。残差が小さくても、格子に依存するため実機の性能は確定できません。CMyは最初の格子の基準点に換算しています。',
            'Resampling can alter wing thickness and junctions. Small residuals do not establish grid independence or real aircraft performance. CMy uses the first grid’s moment centre.',
          )}
        </p>
        <div className="ex-crm-links">
          {rows.map((row) => (
            <a key={row.id} href={link(row)} data-level-open={row.resolution}>
              N {row.resolution} <ArrowRight />
            </a>
          ))}
          <a href="./volume/prisms/levels.csv" download>
            CSV <Download />
          </a>
        </div>
      </div>
    </section>
  )
}
