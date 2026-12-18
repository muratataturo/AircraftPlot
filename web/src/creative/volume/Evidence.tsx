import { useState } from 'react'
import { Download } from 'lucide-react'
import tables from '../../generated/volume-comparisons.json'
import type { T } from '../types'
import { fmt } from './Figure'
import { isCRM, type Demo } from './stl'

export const referencePressure = tables.crm.find((r) => r.case === 'reference')!.qFEM_Pa

function DataTable({ titles, rows, label }: { titles: string[]; rows: string[][]; label: string }) {
  return (
    <div className="vl-over" tabIndex={0} role="region" aria-label={label}>
      <table aria-label={label}>
        <thead>
          <tr>
            {titles.map((k) => (
              <th key={k} scope="col">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, ...cells], i) => (
            <tr key={i}>
              <th scope="row">{name}</th>
              {cells.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Published runs are immutable, independent of edits in this session. */
export function Evidence({ demo, t, initial }: { demo?: Demo; t: T; initial: string }) {
  const crm = isCRM(demo)
  const fitted = crm || demo === 'su2'
  const [tab, setTab] = useState(initial === 'box' ? 'box' : 'bwb')
  const label = fitted
    ? crm
      ? 'NASA CRM · DPW6'
      : t('揚力胴体', 'Lifting body')
    : tab === 'sphere'
      ? t('球 · Re 100', 'Sphere · Re 100')
      : tab === 'box'
        ? 'Box wing'
        : 'BWB'
  const source = crm
    ? 'crm/sensitivity.csv'
    : fitted
      ? 'su2/sensitivity.csv'
      : tab === 'sphere'
        ? 'sphere.csv'
        : 'refinement-both.csv'
  const cases: Record<string, string> = {
    coarse: t('粗い格子', 'Coarse'),
    medium: t('中間格子', 'Medium'),
    reference: t('基準', 'Reference'),
    transonic: t('遷音速', 'Transonic'),
    'dense flow': t('流体のみ細分 1', 'Finer flow 1'),
    'denser flow': t('流体のみ細分 2', 'Finer flow 2'),
    'equal dynamic pressure': t('同じ動圧', 'Equal q'),
    'tighter tolerance': t('許容誤差 10⁻⁸', 'Tolerance 10⁻⁸'),
  }
  const grid = [t('流体要素', 'Flow cells'), t('構造要素', 'Solid cells')]
  const disp = t('最大変位 mm', 'Peak disp. mm')
  const margin = t('余白 / L', 'Margin / L')
  return (
    <>
      {crm && <WindTunnel t={t} />}
      <details className="vl-panel vl-evidence" data-reference-check>
        <summary>
          {fitted
            ? t('格子・計算条件による差', 'Grid and condition sensitivity')
            : t('内蔵CFDの格子・領域の影響', 'Grid and domain sensitivity of built-in CFD')}
        </summary>
        <p>
          {t(
            '公開例の比較です。この画面で編集した条件は反映されません。',
            'These published reference runs are independent of current edits.',
          )}
        </p>
        <div className="vl-panel-title">
          {fitted ? (
            <h4>{label}</h4>
          ) : (
            <select
              aria-label={t('比較対象', 'Reference problem')}
              value={tab}
              onChange={(e) => setTab(e.target.value)}
            >
              <option value="bwb">BWB</option>
              <option value="box">Box wing</option>
              <option value="sphere">{t('球 · Re 100', 'Sphere · Re 100')}</option>
            </select>
          )}
          <a href={'./examples/volume/' + source} download>
            <Download /> CSV
          </a>
        </div>
        {crm ? (
          <>
            <DataTable
              label={label}
              titles={[
                t('条件', 'Study'),
                t('流束', 'Flux'),
                'M',
                'q FEM · Pa',
                ...grid,
                'CL',
                'CD',
                disp,
                t('ミーゼス MPa', 'Mises MPa'),
              ]}
              rows={tables.crm.map((r) => [
                cases[r.case] + (r.flowWarning || r.solidWarning ? ' *' : ''),
                r.method,
                fmt(r.Mach),
                fmt(r.qFEM_Pa, 1),
                fmt(r.flowCells),
                fmt(r.solidCells),
                fmt(r.CL, 5),
                fmt(r.CD, 5),
                fmt(r.maxDispMm, 4),
                fmt(r.maxMisesMPa, 4),
              ])}
            />
            <p>
              {t(
                '大気圧を101,325 Paに固定したため、マッハ数で動圧も変わります。「同じ動圧」ではM 0.85の圧力係数にM 0.35の動圧を掛けています。',
                'At a fixed static pressure of 101,325 Pa, dynamic pressure changes with Mach. “Equal q” uses M 0.85 pressure coefficients with the M 0.35 dynamic pressure.',
              )}
            </p>
            <p>
              {t(
                '流体のみ細分では、外形・構造格子と計算手法が同じです。M 0.85のMUSCLでは流体格子を細かくすると最大変位が343 mmから375 mmに変わります。',
                'In the finer flow studies the surface, solid mesh and method are fixed. At M 0.85 with MUSCL, peak displacement changes from 343 to 375 mm.',
              )}
            </p>
            <a href="./examples/volume/crm/schemes.csv" download>
              <Download /> {t('未収束を含む試行履歴', 'Method trials including rejected runs')} ·
              CSV
            </a>
          </>
        ) : fitted ? (
          <DataTable
            label={label}
            titles={[t('試行', 'Run'), ...grid, 'CL', 'CD', disp]}
            rows={tables.su2.map((r, i) => [
              (r.case === 'published' ? t('公開例', 'Published') : String(i + 1)) +
                (r.flowMeshWarning ? ' *' : ''),
              fmt(r.cells),
              fmt(r.solidCells),
              fmt(r.CL, 5),
              fmt(r.CD, 5),
              fmt(r.maxDispMm, 4),
            ])}
          />
        ) : tab === 'sphere' ? (
          <>
            <DataTable
              label={label}
              titles={['N', margin, 'CD', t('相関式', 'Correlation'), t('差 %', 'Diff. %')]}
              rows={tables.sphere.map((r) => [
                fmt(r.N),
                fmt(r.margin),
                fmt(r.CD, 4),
                fmt(r.reference, 4),
                fmt(r.difference_pct, 2),
              ])}
            />
            <p>
              {t(
                'Schiller–Naumannの相関式との比較です。余白を直径の1.5倍に広げても、24分割で抗力は相関値より約28%高くなりました。',
                'Compared with Schiller–Naumann at Re 100. Even with 24 cells per diameter and a 1.5-diameter margin, drag is about 28% above this estimate.',
              )}
            </p>
          </>
        ) : (
          <DataTable
            label={label}
            titles={['N', margin, 'tU/L', 'CL', 'CD', disp]}
            rows={tables.regular
              .filter((r) => r.id === tab)
              .map((r) => [
                fmt(r.N),
                fmt(r.margin),
                fmt(r.lengths),
                fmt(r.meanLift, 5),
                fmt(r.meanDrag, 5),
                fmt(r.maxDispMm, 5),
              ])}
          />
        )}
        <p>
          {fitted
            ? t(
                '* 格子生成時に警告が出た試行です。残差が小さくても、形状近似と格子の影響は残ります。',
                '* Mesh generator warning. Small residuals do not establish grid independence or geometric accuracy.',
              )
            : t(
                'N は最長寸法 L の分割数です。余白や格子を変えると、閉塞の影響と機体の表現が変わります。',
                'N divides the longest dimension L. Grid and margin affect resolved geometry and blockage.',
              )}
        </p>
      </details>
    </>
  )
}

/** These are independent geometries, not a validation of the featured WBNPT. */
function WindTunnel({ t }: { t: T }) {
  const [drag, setDrag] = useState(true)
  const coeff = drag ? 'CD' : 'CL'
  const points = tables.wind.map((row) => ({
    ...row,
    ref: drag ? row.measuredCD : row.measuredCL,
    cfd: row[coeff],
    diff: drag ? row.CDerrorPct : row.CLerrorPct,
  }))
  const scale = Math.max(...points.map((p) => Math.max(p.cfd, p.ref)))
  const range = points.map((p) => p.diff)
  const label = t('風洞試験との比較', 'Wind-tunnel comparison')
  return (
    <details className="vl-panel vl-evidence" data-wind-tunnel>
      <summary>{label} · NASA CRM</summary>
      <p>
        {t(
          'ナセル・パイロン付き（WBNP）、水平尾翼付き（WBT）、主翼と胴体のみ（WB）を別々に計算しました。現在の全装備構成（WBNPT）の実測値ではありません。',
          'WBNP has nacelles and pylons, WBT a horizontal tail, and WB just wing and body. Each has its own grid. No measurements of the featured WBNPT are used here.',
        )}
      </p>
      <div className="vl-panel-title">
        <select
          aria-label={t('風洞との比較量', 'Wind-tunnel quantity')}
          value={coeff}
          onChange={(e) => setDrag(e.target.value === 'CD')}
        >
          <option value="CD">{t('抗力係数 CD', 'Drag coefficient CD')}</option>
          <option value="CL">{t('揚力係数 CL', 'Lift coefficient CL')}</option>
        </select>
        <a href="./examples/volume/crm/wind-tunnel.csv" download>
          <Download /> CSV
        </a>
      </div>
      <p data-wind-delta>
        {t('風洞値に対する計算値の差', 'Difference relative to tunnel data')}{' '}
        <strong>
          {fmt(Math.min(...range), 1)}% – {fmt(Math.max(...range), 1)}%
        </strong>
      </p>
      <div className="vl-over" tabIndex={0} role="region" aria-label={label}>
        <table aria-label={label}>
          <thead>
            <tr>
              {[
                t('構成', 'Model'),
                'M',
                'α °',
                t('風洞', 'Tunnel') + ' ' + coeff,
                'Euler ' + coeff,
                t('差 %', 'Diff. %'),
                t('出典', 'Source'),
              ].map((x) => (
                <th key={x} scope="col">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((r) => (
              <tr key={r.case}>
                <th scope="row">{r.configuration.toUpperCase()}</th>
                <td>{fmt(r.nominalMach)}</td>
                <td>{fmt(r.alpha, 3)}</td>
                <td>
                  {fmt(r.ref, 5)}
                  <span className="vl-wind-ref" style={{ width: (r.ref / scale) * 100 + '%' }} />
                </td>
                <td>
                  {fmt(r.cfd, 5)}
                  <span className="vl-wind-sim" style={{ width: (r.cfd / scale) * 100 + '%' }} />
                </td>
                <td>{fmt(r.diff, 1)}</td>
                <td>{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {t(
          '風洞はレイノルズ数約500万。NTF 197の補正済みデータを迎角で線形補間し、同じ条件の試行を平均しました。DPW4では公表値の迎角を使いました。計算は非粘性のRoe＋MUSCLです。粘性、形状、格子、支持方法などの差を含みます。',
          'Tunnel Re ≈ 5 million. We interpolate corrected NTF 197 runs in incidence and average repeats. DPW4 uses the published incidence. Predictions use inviscid Roe with MUSCL. Viscosity, geometry, grid and support conditions differ.',
        )}
      </p>
      <div className="vl-wind-links">
        <a href="./examples/volume/crm/interpolation.csv" download>
          <Download /> {t('補間の内訳', 'Interpolation')} · CSV
        </a>
        <a
          href="https://commonresearchmodel.larc.nasa.gov/experimental-data/ntf-experimental-results/test-197-run-data/"
          target="_blank"
          rel="noreferrer"
        >
          NASA NTF 197 ↗
        </a>
        <a
          href="https://www.aiaa-dpw.org/Workshop4/wind_tunnel_data_4.html"
          target="_blank"
          rel="noreferrer"
        >
          AIAA DPW4 ↗
        </a>
      </div>
    </details>
  )
}
