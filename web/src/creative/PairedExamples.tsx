import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import data from '../generated/paired-comparisons.json'
import controls from '../generated/paired-domains.json'

type Props = { t: Translator; lang: Locale; app: string }
type Metric = 'maxDispMm' | 'maxMisesMPa' | 'cl' | 'cd' | 'volumeDifferencePct' | 'cpRms'
const initial = new URLSearchParams(location.search)
const count = (n: number) => n.toLocaleString('en-US')
export function PairedExamples({ t, lang, app }: Props) {
  const names: Record<string, string> = {
    box: t('ボックス翼', 'Box wing'),
    bwb: 'BWB · APISAT',
    evlift: 'UAM · Lift + Cruise',
    solar: 'Aurora · Solar',
    freya: 'FREYA · H₂',
    'oa-a320': t('A320 諸元からの案', 'A320-based concept'),
  }
  const fields: Record<Metric, string> = {
    maxDispMm: t('最大変位 mm', 'Deflection mm'),
    maxMisesMPa: t('応力 MPa', 'Stress MPa'),
    cl: t('揚力係数 CL', 'Lift CL'),
    cd: t('抗力係数 CD', 'Drag CD'),
    volumeDifferencePct: t('体積差 %', 'Volume shift %'),
    cpRms: t('壁面 Cp の照合', 'Wall Cp RMS'),
  }
  const [key, pick] = useState(
    () => data.find((r) => r.key === initial.get('airframe'))?.key ?? 'box',
  )
  const [resolution, refine] = useState(
    () => data.find((r) => r.resolution === Number(initial.get('grid')))?.resolution ?? 32,
  )
  const [metric, show] = useState<Metric>('maxDispMm')
  const cases = data.filter((r) => r.key === key)
  const row = cases.find((r) => r.resolution === resolution)!
  const limit = Math.max(...cases.map((r) => Math.abs(r[metric])))
  const signed = metric === 'volumeDifferencePct'
  const format = (n: number) =>
    (signed && n > 0 ? '+' : '') +
    n.toFixed(signed ? 1 : metric === 'cpRms' ? 6 : metric === 'cl' || metric === 'cd' ? 5 : 3)
  const url =
    '../?' +
    new URLSearchParams({
      creative: key,
      show: 'volume',
      case: 'euler',
      body: 'design',
      grid: String(resolution),
      domain: '8',
      lang,
    })
  const domains = controls.filter((r) => r.key === key)
  const change = 100 * (cases[2].maxDispMm / cases[1].maxDispMm - 1)
  return (
    <section data-research="paired" aria-labelledby="ex-paired-title" className="ex-crm">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-paired-example
            value={key}
            onChange={(e) => pick(e.target.value)}
            aria-label={t('格子を比較する機体', 'Airframe for mesh comparison')}
          >
            {Object.entries(names).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            data-paired-metric
            value={metric}
            onChange={(e) => show(e.target.value as Metric)}
            aria-label={t('格子に対する変化', 'Quantity across meshes')}
          >
            {Object.entries(fields).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="ex-drag" aria-live="polite">
          {cases.map((r) => (
            <div key={r.resolution} data-paired-row={r.resolution}>
              <div>
                <span>
                  {r.resolution} {t('分割', 'cells')} · Δx {r.pitchM.toFixed(3)} m
                </span>
                <b>{format(r[metric])}</b>
              </div>
              <div className="ex-drag-track" aria-hidden="true" style={{ position: 'relative' }}>
                {signed && (
                  <i
                    style={{
                      position: 'absolute',
                      left: '50%',
                      width: 1,
                      background: '#f5fcff',
                      zIndex: 1,
                    }}
                  />
                )}
                <i
                  style={{
                    position: 'absolute',
                    left: signed ? 50 + Math.min(0, (50 * r[metric]) / limit) + '%' : 0,
                    width: ((signed ? 50 : 100) * Math.abs(r[metric])) / limit + '%',
                    backgroundColor: r.resolution === resolution ? '#65e5c9' : '#9ec9e1',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="ex-chart-values">
          <div>
            {t('流体要素', 'Flow cells')}
            <b>{count(row.fluidCells)}</b>
          </div>
          <div>
            {t('構造要素', 'Solid cells')}
            <b>{count(row.solidCells)}</b>
          </div>
        </div>
      </figure>
      <div>
        <small>CREATIVE MODE · 6 × 3 · M 0.35 · α 5°</small>
        <h2 id="ex-paired-title">
          {t('格子を細かくすると変位はどう変わる？', 'How much does the mesh change deflection?')}
        </h2>
        <p>
          {t(
            '最長辺を32、48、64分割し、機体表面を共有する流体格子と構造格子を作り直しました。48から64分割での最大変位の変化は',
            'We rebuilt the air and solid grids with 32, 48 and 64 cells along the longest dimension. Peak deflection from 48 to 64 cells changed by',
          )}{' '}
          <strong data-paired-change>
            {change > 0 ? '+' : ''}
            {change.toFixed(1)}%
          </strong>
          {t('です。', '.')}
        </p>
        <div className="ex-beta" role="group" aria-label={t('試す分割数', 'Resolution to run')}>
          {cases.map((r) => (
            <button
              key={r.resolution}
              type="button"
              data-paired-choice={r.resolution}
              aria-pressed={r.resolution === resolution}
              onClick={() => refine(r.resolution)}
            >
              {r.resolution} {t('分割', 'cells')}
            </button>
          ))}
        </div>
        <p aria-live="polite" data-paired-result>
          {metric === 'cpRms' ? (
            <>
              {t(
                '剛体・速度投影壁とSU2の面積加重Cp差',
                'Rigid projected wall vs SU2, area-weighted Cp RMS',
              )}{' '}
              <strong>{row.cpRms.toFixed(6)}</strong> · |ΔCL| {Math.abs(row.dCL).toExponential(2)}
            </>
          ) : metric === 'volumeDifferencePct' ? (
            <>
              {t(
                '192分割の占有格子に対する中実体積の差',
                'Filled volume relative to the 192-cell occupancy grid',
              )}{' '}
              <strong>{format(row.volumeDifferencePct)}%</strong>
            </>
          ) : (
            <>
              {t('鏡映壁・連成後', 'Coupled · mirrored wall')}{' '}
              <strong>{row.maxDispMm.toFixed(3)} mm</strong> · {row.maxMisesMPa.toFixed(2)} MPa · CL{' '}
              {row.cl.toFixed(4)} · CD {row.cd.toFixed(4)}
            </>
          )}
        </p>
        <div className="ex-crm-links">
          <a
            href={url + '&method=' + (metric === 'cpRms' ? 'projected' : 'mirror')}
            data-example-paired
          >
            {t('この格子を生成', 'Build this mesh')}
            <ArrowRight />
          </a>
          <a
            href={url + (metric === 'cpRms' ? '&method=mirror' : '&method=projected')}
            data-example-projection
          >
            {metric === 'cpRms'
              ? t('鏡映壁で連成', 'Couple with a mirrored wall')
              : t('速度投影壁で比較', 'Check the projected wall')}
            <ArrowRight />
          </a>
        </div>
        {domains.length > 0 && (
          <details className="ex-domains" data-paired-domains>
            <summary>{t('32分割で遠方境界だけ変える', 'Move the farfield at 32 cells')}</summary>
            <table>
              <thead>
                <tr>
                  <th>{t('格子を開く', 'Open')}</th>
                  <th>{t('半幅 m', 'Half-width m')}</th>
                  <th>CD</th>
                  <th>{t('変位 mm', 'Motion mm')}</th>
                </tr>
              </thead>
              <tbody>
                {domains.map((r) => (
                  <tr key={r.domainScale}>
                    <td>
                      <a
                        data-domain-case={r.domainScale}
                        href={
                          '../?' +
                          new URLSearchParams({
                            creative: key,
                            show: 'volume',
                            case: 'euler',
                            body: 'design',
                            grid: '32',
                            domain: String(r.domainScale),
                            lang,
                          })
                        }
                      >
                        ×{r.domainScale} ↗
                      </a>
                    </td>
                    <td>{r.halfWidthM.toFixed(1)}</td>
                    <td>{r.cd.toFixed(5)}</td>
                    <td>{r.maxDispMm.toFixed(6)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        <p className="ex-crm-note">
          {t(
            '非粘性・推力なし、中実の概念形状です。18条件とも流れと変形の反復は収束しました。格子幅で翼厚や数値抗力が変わり、実機の性能・強度は判断できません。',
            'These inviscid, unpowered concepts use filled solids. All 18 coupling loops settled. Grid spacing affects thickness and numerical drag. Do not infer real performance or strength.',
          )}{' '}
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/paired'}
          >
            {t('計算条件と再現手順', 'Conditions and replay')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/paired/comparison.csv" download>
            <Download />
            {t('18条件の比較', '18 cases')} CSV
          </a>
          <a href="./volume/paired/domain.csv" download>
            <Download />
            {t('遠方境界', 'Domain')} CSV
          </a>
          <a href={'https://github.com/muratataturo/' + app + '/releases/tag/v1.5.0'}>
            {t('全格子・連成履歴・VTK', 'Meshes, iterations and VTK')} ↗
          </a>
        </div>
      </div>
    </section>
  )
}
