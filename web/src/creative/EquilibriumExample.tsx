import { useState, type CSSProperties } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import solutions from '../generated/equilibrium.json'

type Props = { app: string; lang: Locale; t: Translator }
type Metric = 'maxDispMm' | 'cl' | 'maxMisesMPa' | 'skinMisesMPa' | 'gapMm'
type Choice = {
  case: string
  body: string
  creative: string
  grid?: number
  flow: { mach: number; angle: number; sideslip: number; static_pa: number }
  structure: { support: string; skinThicknessMm: number; inertiaKg: number; payloadKg?: number }
  cells: number
  solidCells: number
  leftZmm: number
  rightZmm: number
  coefficientError: number
  forceRelL2: number
  history: ({ iteration: number; settled: boolean; minFluidJ: number } & Record<Metric, number>)[]
}

export function EquilibriumExample({ app, lang, t }: Props) {
  const rows: Choice[] = solutions
  const [key, pick] = useState(
    () =>
      rows.find((x) => x.case === new URLSearchParams(location.search).get('run'))?.case ??
      'fin85p-pair',
  )
  const [field, metric] = useState<Metric>('maxDispMm')
  const [step, seek] = useState<number>()
  const r = rows.find((x) => x.case === key)!
  const { flow, structure, history } = r
  const final = history.at(-1)!
  const index = Math.min(step ?? final.iteration, final.iteration)
  const current = history[index]
  const fly = structure.support === 'inertia'
  const groups = [
    [
      t('同じ全機で支持・搭載を変更', 'One airframe, six load cases'),
      (k: string) => k.startsWith('fin85p-'),
    ],
    [
      t('3種類の形状適合格子', 'Three fitted models'),
      (k: string) => !k.startsWith('fin85p-') && !k.startsWith('auto-'),
    ],
    [t('設計から自動生成', 'Generated from designs'), (k: string) => k.startsWith('auto-')],
  ] as const
  const names: Record<string, string> = {
    'fin85p-pair': t('左右に5 tずつ', '5 t on each side'),
    'fin85p-held': t('中央を固定', 'Centre clamp'),
    'fin85p-uniform': t('一様な内部', 'Uniform core'),
    'fin85p-body': t('胴体側に10 t', '10 t in fuselage'),
    'fin85p-left': t('左側に10 t', '10 t on left'),
    'fin85p-right': t('右側に10 t', '10 t on right'),
    'body-one': t('揚力胴体', 'Lifting body'),
    'bwb-pair': 'BWB · APISAT',
    'crm-pair': 'CRM · WBNPT',
    'auto-box': t('箱翼機', 'Box wing'),
    'auto-bwb': 'BWB · APISAT',
    'auto-evlift': 'eVTOL',
    'auto-freya': 'Freya',
    'auto-oa-a320': 'A320 · OpenAP',
    'auto-solar': t('太陽電池機', 'Solar'),
  }
  const labels: Record<Metric, string> = {
    maxDispMm: t('最大変位', 'Peak displacement'),
    cl: t('揚力係数 CL', 'Lift CL'),
    maxMisesMPa: t('内部応力', 'Core stress'),
    skinMisesMPa: t('外板応力', 'Skin stress'),
    gapMm: t('壁面の差', 'Wall mismatch'),
  }
  const variants = ['uniform', 'body', 'left', 'pair', 'right', 'held'].flatMap((id) =>
    rows.filter((v) => v.case === 'fin85p-' + id),
  )
  const scale = Math.max(...variants.map((v) => v.history.at(-1)!.maxDispMm))
  const error = field === 'gapMm'
  const unit = field === 'cl' ? '' : field.endsWith('Mm') ? ' mm' : ' MPa'
  const fmt = (n: number) =>
    error ? n.toExponential(2) : n.toFixed(field === 'cl' ? 6 : Math.abs(n) >= 10 ? 3 : 6)
  const plot = history.map((a) => (error ? Math.log10(Math.max(a[field], 1e-12)) : a[field]))
  const min = Math.min(...plot),
    max = Math.max(...plot)
  const x = (i: number) => 102 + (262 * i) / final.iteration
  const y = (v: number) => 35 + (135 * (max - v)) / (max - min || 1)
  const txt = (v: number) =>
    error ? (10 ** v).toExponential(1) : max - min < 1e-5 ? v.toFixed(8) : fmt(v)
  const repo = 'https://github.com/muratataturo/' + app
  const address = new URLSearchParams({
    creative: r.creative,
    case: 'euler',
    show: 'volume',
    lang,
    body: r.body,
    mach: String(flow.mach),
    angle: String(flow.angle),
    sideslip: String(flow.sideslip),
    staticPa: String(flow.static_pa),
    method: 'mirror',
    couple: JSON.stringify(structure),
  })
  if (r.grid) address.set('grid', String(r.grid))
  const title = t(
    '荷重を受けて変形した機体で、流れを解き直す',
    'Recompute the flow after the airframe flexes',
  )
  function select(k: string) {
    pick(k)
    seek(undefined)
  }
  return (
    <section data-research="equilibrium" aria-labelledby="ex-equilibrium-title" className="ex-crm">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-equilibrium-case
            aria-label={t('機体と支持条件', 'Airframe and restraint')}
            value={key}
            onChange={(e) => select(e.target.value)}
          >
            {groups.map(([label, filter]) => (
              <optgroup label={label} key={label}>
                {rows
                  .filter((x) => filter(x.case))
                  .map((x) => (
                    <option key={x.case} value={x.case}>
                      {x.grid ? '32 · ' : x.body === 'fin' ? 'WBNPTV · ' : ''}
                      {names[x.case]}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <select
            data-equilibrium-metric
            aria-label={t('変形と荷重の表示量', 'Displayed response')}
            value={field}
            onChange={(e) => metric(e.target.value as Metric)}
          >
            {Object.entries(labels).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <svg
          viewBox="0 0 388 213"
          role="img"
          aria-label={labels[field] + ' · ' + history.map((v) => fmt(v[field])).join(', ') + unit}
        >
          {[max, (min + max) * 0.5, min].map((v, i) => (
            <g key={i}>
              <path d={'M96 ' + y(v) + 'H373'} stroke="#3e566d" />
              <text x="90" y={y(v) + 4} fill="#bdd5df" textAnchor="end" fontSize="13">
                {txt(v)}
              </text>
            </g>
          ))}
          {error && min < Math.log10(0.05) && max > Math.log10(0.05) && (
            <path
              d={'M96 ' + y(Math.log10(0.05)) + 'H373'}
              stroke="#ffc280"
              strokeDasharray="3 4"
            />
          )}
          <polyline
            fill="none"
            stroke="#6ee5d5"
            strokeWidth="2.5"
            points={plot.map((v, i) => x(i) + ',' + y(v)).join(' ')}
          />
          <path
            d={'M' + x(index) + ' ' + y(plot[index]) + 'V181'}
            stroke="#ffc280"
            strokeDasharray="4 3"
          />
          {plot.map((v, i) => (
            <g key={i}>
              <circle
                cx={x(i)}
                cy={y(v)}
                fill={index === i ? '#ffc280' : '#6ee5d5'}
                stroke="#132437"
                strokeWidth="1.5"
                r={index === i ? 7 : 4}
              />
              <text
                x={x(i)}
                y="202"
                fontSize="14"
                textAnchor="middle"
                fill={index === i ? '#ffc280' : '#bdd5df'}
              >
                {i}
              </text>
            </g>
          ))}
        </svg>
        <label className="ex-flow-step">
          <span>
            {t('形状の更新', 'Wall update')} {index} / {final.iteration}{' '}
            {error ? t('・対数軸', ' · log scale') : ''}
          </span>
          <b data-equilibrium-value>
            {fmt(current[field])}
            {unit}
          </b>
          <input
            data-equilibrium-step
            style={{ '--pct': 100 * (index / final.iteration) + '%' } as CSSProperties}
            type="range"
            min="0"
            max={final.iteration}
            value={index}
            onChange={(e) => seek(+e.target.value)}
            aria-label={t('変形後の格子での更新回数', 'Number of grid updates')}
          />
        </label>
        <div className="ex-chart-values" data-equilibrium-endpoints>
          <div>
            {t('形状更新前', 'Original shape')}
            <b>
              {fmt(history[0][field])}
              {unit}
            </b>
          </div>
          <div>
            {t('連成後', 'Coupled')}
            <b>
              {fmt(final[field])}
              {unit}
            </b>
          </div>
        </div>
      </figure>
      <div>
        <small>
          {r.grid ? t('自動格子 32', 'Generated · 32') : r.body === 'fin' ? 'WBNPTV' : 'EG3'} · M{' '}
          {flow.mach} · α {flow.angle}° · β {flow.sideslip}° · {flow.static_pa / 1000} kPa
        </small>
        <h2 id="ex-equilibrium-title">{title}</h2>
        <p>
          {t(
            '壁面圧力から内部と外板の変形を解き、流体格子を動かして空気力を更新します。0は変形前の流れを使った最初の構造解です。',
            'Pressure deforms the solid and its bonded skin. Each grid update recomputes the flow. Step zero uses the original wall.',
          )}
        </p>
        <div
          className="ex-beta"
          role="group"
          aria-label={t('代表例に変更', 'Select a reference case')}
        >
          {['fin85p-pair', 'fin85p-held', 'body-one', 'auto-box'].map((k) => (
            <button
              type="button"
              key={k}
              data-equilibrium-preset={k}
              aria-pressed={key === k}
              onClick={() => select(k)}
            >
              {names[k]}
            </button>
          ))}
        </div>
        <div className="ex-flow-record" aria-live="polite" data-equilibrium-record>
          <p>
            {fly
              ? t('慣性リリーフ', 'Inertia relief') +
                ' · ' +
                structure.inertiaKg.toLocaleString('en-US') +
                ' kg · ' +
                t('搭載物 ', 'Payload ') +
                (structure.payloadKg ?? 0).toLocaleString('en-US', { maximumFractionDigits: 4 }) +
                ' kg'
              : t('中央固定', 'Centre clamp')}{' '}
            · {t('外板', 'Skin')} {structure.skinThicknessMm} mm
          </p>
          <p>
            {t('流体', 'Flow')} {r.cells.toLocaleString('en-US')} · {t('構造', 'Solid')}{' '}
            {r.solidCells.toLocaleString('en-US')} TET4
          </p>
          <p>
            {t('左端・右端の鉛直変位', 'Left and right tip z')}{' '}
            <strong>
              {r.leftZmm.toFixed(3)} / {r.rightZmm.toFixed(3)} mm
            </strong>
          </p>
          <p>
            {t('最終の壁面差', 'Final wall gap')} <strong>{final.gapMm.toPrecision(3)} mm</strong> ·{' '}
            {t('最小流体体積比', 'Min fluid J')} {final.minFluidJ.toFixed(4)}
          </p>
        </div>
        <details className="ex-flow-checks">
          <summary>{t('独立検算での差', 'Independent field checks')}</summary>
          <p>
            {t('表面圧力からの係数の最大差', 'Maximum coefficient error')}{' '}
            {r.coefficientError.toExponential(2)}
          </p>
          <p>
            {t('節点力の相対残差', 'Relative nodal force residual')} {r.forceRelL2.toExponential(2)}
          </p>
          <p>
            {t(
              '出力から再構成した値との比較です。風洞測定との誤差は含みません。',
              'Values reconstructed from the exports. These differences do not measure accuracy against wind-tunnel data.',
            )}
          </p>
        </details>
        <div className="ex-crm-links">
          <a data-equilibrium-run href={'../?' + address}>
            {t('この条件で連成を試す', 'Try this case')} <ArrowRight />
          </a>
          <a href={'?lang=' + lang + '&study=equilibrium&run=' + key} data-equilibrium-permalink>
            {t('この結果へのリンク', 'Link to result')}
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '「流れを計算」の後に「双方向連成を実行」を選びます。全機の定常・非粘性流れと中実の超弾性モデルです。推力、飛行トリムやフラッターは含みません。',
            'Choose Solve flow, then Run two-way coupling. This steady inviscid study uses a filled hyperelastic solid. It omits propulsion, trim and flutter.',
          )}
        </p>
        <div className="ex-research-files">
          <a href="../examples/volume/equilibrium/comparison.csv" download>
            <Download />
            CSV
          </a>
          <a href={repo + '/tree/master/examples/volume/equilibrium'}>
            {t('条件と検算', 'Conditions and checks')} ↗
          </a>
          <a href={repo + '/releases/download/v1.7.0/equilibrium.zip'}>
            <Download />
            EG3 · VTK
          </a>
        </div>
      </div>
      {r.body === 'fin' && (
        <details className="ex-flow-compare" data-equilibrium-comparison open>
          <summary>{t('6条件で翼端の変位を比較', 'Compare tip displacement in six cases')}</summary>
          <p>
            {t(
              '同じ流れの条件で、収束後の値を比較します。翼端は各半幅の外側1%の平均です。中央固定だけは変位の基準が異なります。',
              'Same free stream. Tip z is the mean over the outer 1% of each semi-span. The clamp has a different displacement reference.',
            )}
          </p>
          <table>
            <caption>
              {t('鉛直変位と全機の最大変位', 'Vertical tip and peak airframe displacements')} · mm
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('支持と搭載', 'Load case')}</th>
                <th scope="col">{t('左端 z', 'Left z')}</th>
                <th scope="col">{t('右端 z', 'Right z')}</th>
                <th scope="col">{t('最大', 'Peak')}</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.case} data-selected={v.case === key}>
                  <th scope="row">
                    <button
                      type="button"
                      data-equilibrium-compare={v.case}
                      onClick={() => select(v.case)}
                      aria-pressed={v.case === key}
                    >
                      {names[v.case]}
                    </button>
                  </th>
                  {[v.leftZmm, v.rightZmm, v.history.at(-1)!.maxDispMm].map((value, i) => (
                    <td key={i}>
                      <span>{value.toFixed(2)}</span>
                      <i aria-hidden="true" style={{ width: (100 * value) / scale + '%' }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  )
}
