import { WeightCheck } from './WeightCheck'
import { isViscous, viscousCases, type ViscousStudy, modes, studyName } from './viscous'
import { useState } from 'react'
import { Download } from 'lucide-react'
import tables from '../../generated/volume-comparisons.json'
import type { T } from '../types'
import { fmt } from './Figure'
import { crmCases, isCRM, type Demo, type CRM } from './stl'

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
  if (isViscous(demo)) return <ViscousEvidence s={viscousCases[demo]} t={t} />
  if (demo === 'rans') return <WallEvidence t={t} />
  if (demo === 'flex85' || demo === 'bwb35')
    return <ElasticEvidence custom={demo === 'bwb35'} t={t} />
  if (crm && (crmCases[demo].folder === 'vertical' || crmCases[demo].beta !== 0))
    return <FinEvidence demo={demo} t={t} />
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
        <a href={'./examples/?study=tunnel&lang=' + t('ja', 'en')}>
          {t('風洞のねじれと比較', 'Compare measured twist')} ↗
        </a>
      </div>
    </details>
  )
}

function FinEvidence({ demo, t }: { demo: CRM; t: T }) {
  const current = crmCases[demo]
  const subject = current.folder === 'vertical' ? 'WBNPTV' : 'WBNPT'
  const row = tables.vertical.find(
    (a) => a.configuration === subject && a.sideslip === current.beta && a.mach === current.mach,
  )!
  const label = t('横滑りと垂直尾翼の比較', 'Sideslip and vertical tail')
  return (
    <details open className="vl-panel vl-evidence" data-fin-check>
      <summary>
        {label} · {subject}
      </summary>
      <p>
        {t('元の空力計算', 'Original aerodynamics')} · M {row.mach} · β {row.sideslip}° ·
        <strong>
          {' '}
          CFy {fmt(row.CFy, 6)} · CMz {fmt(row.CMz, 6)}
        </strong>
      </p>
      <p>
        {t(
          '機体軸は後方が+x、右が+y、上が+zです。CFyは機体横方向の力、CMzは上向き軸まわりのモーメントです。ここでは代表長64.362 mと同じ基準点を使います。',
          'Body axes point aft, right and up. CFy is body-axis side force. CMz is the moment around +z. Both configurations use the same pole and 64.362 m reference length.',
        )}
      </p>
      <DataTable
        label={label}
        titles={[
          t('垂直尾翼', 'Fin'),
          'M',
          'β °',
          'CFy',
          'CMz',
          'CL',
          'CD',
          t('変位 mm', 'Disp. mm'),
        ]}
        rows={[...tables.vertical]
          .sort(
            (a, b) =>
              a.mach - b.mach ||
              a.sideslip - b.sideslip ||
              a.configuration.localeCompare(b.configuration),
          )
          .map((a) => [
            a.configuration === 'WBNPTV' ? t('あり', 'With') : t('なし', 'Without'),
            fmt(a.mach),
            fmt(a.sideslip),
            fmt(a.CFy, 6),
            fmt(a.CMz, 6),
            fmt(a.CL, 5),
            fmt(a.CD, 5),
            fmt(a.maxDispMm, 2),
          ])}
      />
      <p>
        {t(
          'マッハ0.85の±3°の差から求めた傾きと、対称性の確認用に残した0°での値です。',
          'Slopes over ±3° at Mach 0.85 and the residual bias at zero sideslip.',
        )}
      </p>
      <DataTable
        label={t('左右差から計算した傾き', 'Centered slopes')}
        titles={[
          t('垂直尾翼', 'Fin'),
          'ΔCFy/Δβ · rad⁻¹',
          'ΔCMz/Δβ · rad⁻¹',
          'CFy (0°)',
          'CMz (0°)',
        ]}
        rows={tables.slopes.map((a) => [
          a.configuration === 'WBNPTV' ? t('あり', 'With') : t('なし', 'Without'),
          fmt(a.CFyPerRad, 5),
          fmt(a.CMzPerRad, 5),
          fmt(a.CFyAtZero, 6),
          fmt(a.CMzAtZero, 6),
        ])}
      />
      <p>
        {t(
          '左右差を調べるため、垂直尾翼付きの各荷重を反転して同じ構造にかけました。最大応力には約14 MPaの差が出ますが、体積で重み付けした99%点の差は0.01 MPa以内です。反転行は追加のCFD解析ではありません。',
          'The two fin loads were also reflected on the same structural grid. Peak stress shifts by about 14 MPa under reflection, while the volume-weighted 99th percentile changes by less than 0.01 MPa. Reflections are load checks only.',
        )}
      </p>
      <DataTable
        label={t('反転荷重による検算', 'Reflected load check')}
        titles={[
          t('元の横滑り', 'Source β'),
          t('荷重', 'Load'),
          t('変位 mm', 'Disp. mm'),
          t('最大 MPa', 'Peak MPa'),
          'P99 MPa',
          'P99.9 MPa',
        ]}
        rows={tables.reflected.map((a) => [
          a.case === 'fin85p' ? '+3°' : '−3°',
          a.reflected ? t('反転', 'Mirrored') : t('そのまま', 'Original'),
          fmt(a.maxDispMm, 2),
          fmt(a.maxMisesMPa, 2),
          fmt(a.misesP99MPa, 3),
          fmt(a.misesP999MPa, 3),
        ])}
      />
      <p>
        {t(
          '公開時の初期設定による独自試算。垂直尾翼はONERAの公開形状を合成しました。構成を変えると流体・構造の格子も変わります。尾翼付きでは構造格子生成時に2つの四面体に形状警告が出ました。局所応力と方向安定性の判定には使えません。',
          'Independent comparison at the published defaults. The ONERA fin is an added surface. Both meshes change with configuration. The fin case flagged two ill-shaped tetrahedra during generation. Local stresses and directional stability require further checks.',
        )}
      </p>
      <div className="vl-study-files">
        <a href="./examples/volume/vertical/sideslip.csv" download>
          <Download /> {t('8条件', '8 cases')} CSV
        </a>
        <a href="./examples/volume/vertical/reflected.csv" download>
          <Download /> {t('反転荷重', 'Reflection')} CSV
        </a>
        <a href="./examples/volume/vertical/slopes.csv" download>
          <Download /> {t('傾き', 'Slopes')} CSV
        </a>
        <a href="./examples/volume/vertical-airframe.zip" download>
          <Download /> WBNPTV ZIP
        </a>
        <a href="./examples/volume/lateral-airframe.zip" download>
          <Download /> WBNPT ±3° ZIP
        </a>
      </div>
    </details>
  )
}

function WallEvidence({ t }: { t: T }) {
  const a = tables.wall
  const label = t('粘性の寄与と風洞値', 'Viscous contribution and wind-tunnel data')
  return (
    <details className="vl-panel vl-evidence" data-wall-check open>
      <summary>{label} · WB</summary>
      <p>
        {t(
          '主翼と胴体のみ。M 0.85、迎角2.791°での比較。風洞の値はDPW4のCL=0.5補間点で、数値計算は迎角を固定しています。',
          'Wing–body only at M 0.85 and 2.791° incidence. The DPW4 tunnel values are interpolated at CL=0.5. Simulations keep incidence fixed.',
        )}
      </p>
      <DataTable
        label={label}
        titles={[t('出典・計算', 'Source / solver'), 'CL', 'CD', 'CMy']}
        rows={tables.viscous.map((r) => [r.method, fmt(r.CL, 6), fmt(r.CD, 6), fmt(r.CMy, 6)])}
      />
      <p>
        {t(
          '同じ迎角でも形状の版、格子、境界条件、乱流モデルに差があります。実験値との差を含めて比較してください。',
          'Geometry revisions, grids, boundary conditions and turbulence models differ. Compare the discrepancies as well as the coefficients.',
        )}
      </p>
      <DataTable
        label={t('荷重の内訳', 'Wall load decomposition')}
        titles={[t('成分', 'Component'), 'CL', 'CD', 'CMy']}
        rows={(
          [
            [t('圧力', 'Pressure'), a.pressureHalf],
            [t('粘性全体', 'All viscous'), a.viscousHalf],
            [t('うち接線摩擦', 'Tangential part'), a.shearHalf],
            [t('圧力＋摩擦と総荷重の差', 'P + shear − solver'), a.transmittedMinusSolverHalf],
          ] as const
        ).map(([name, field]) => [name, fmt(field.CL, 6), fmt(field.CD, 6), fmt(field.CMy, 6)])}
      />
      <p>
        {t('最後の100反復の変動幅', 'Final 100-iteration ranges')} · CL {fmt(a.range100.CL)} · CD{' '}
        {fmt(a.range100.CD)} · CMy {fmt(a.range100.CMy)}
        <br />
        {t('流体壁面のy⁺ 中央値 / 95%点 / 最大', 'CFD wall y⁺ median / p95 / max')} ·{' '}
        {fmt(a.yPlus.median)} / {fmt(a.yPlus.p95)} / {fmt(a.yPlus.max)}
        <br />
        {t(
          '流体節点から構造面までの距離 中央値 / 最大',
          'Fluid to structure distance, median / max',
        )}{' '}
        · {fmt(1000 * a.projection.wallToSolidGapM.median)} /{' '}
        {fmt(1000 * a.projection.wallToSolidGapM.max)} mm
      </p>
      <DataTable
        label={t('格子依存性', 'Grid sensitivity')}
        titles={[
          t('格子', 'Grid'),
          t('セル', 'Cells'),
          t('壁面', 'Wall faces'),
          'CL',
          'CD',
          'CMy',
          'y⁺ P50',
          'y⁺ max',
        ]}
        rows={tables.levels.map((r) => [
          r.level,
          fmt(r.cells, 0),
          fmt(r.wallQuads, 0),
          fmt(r.CL, 5),
          fmt(r.CD, 5),
          fmt(r.CMy, 5),
          fmt(r.medianYPlus, 2),
          fmt(r.maxYPlus, 2),
        ])}
      />
      <p>
        {t(
          '格子記号の3桁は元のL1からまとめた区間数です。中央の桁は壁の法線方向を表します。',
          'Three-digit labels give the number of original L1 intervals grouped together along each axis. The middle digit is wall-normal.',
        )}
      </p>
      <p>
        {t(
          'DPW5の半機格子（' +
            a.configuration.level +
            '）を使用。圧力と接線摩擦を左右に展開し、合力とモーメントを保存してDPW6由来の構造格子に配分しました。CFDのダウンロードは右半分の六面体格子です。',
          'The DPW5 half-domain grid (' +
            a.configuration.level +
            ') is mirrored for display and transfer. Loads on the DPW6-derived structure preserve force and moment. The CFD download retains the simulated half-domain hexes.',
        )}
      </p>
      <div className="vl-study-files">
        <a href="./examples/volume/rans/levels.csv" download>
          <Download /> {t('格子', 'Grids')} CSV
        </a>
        <a href="./examples/volume/rans/comparison.csv" download>
          <Download /> {t('比較', 'Comparison')} CSV
        </a>
        <a href="./examples/volume/rans/history.csv" download>
          <Download /> {t('収束履歴', 'Convergence')} CSV
        </a>
        <a href="./examples/volume/rans/audit.json" download>
          <Download /> {t('検証', 'Audit')} JSON
        </a>
        <a href="./examples/volume/rans-airframe.zip" download>
          <Download /> RANS + FEM ZIP
        </a>
        <a href={'./examples/?study=wingbox&load=viscous&lang=' + t('ja', 'en')}>
          {t('翼箱の荷重と応力', 'Wingbox loads and stress')} ↗
        </a>
      </div>
    </details>
  )
}

function ElasticEvidence({ t, custom }: { t: T; custom: boolean }) {
  const a = custom ? tables.custom : tables.elastic
  const path = './examples/volume/' + (custom ? 'custom' : 'elastic')
  const first = a[0]
  const last = a.at(-1)!
  const label = t('変形と空気力の反復', 'Static aeroelastic iterations')
  const change = (x: number, y: number) => ((y / x - 1) * 100).toFixed(2) + '%'
  const minJ = Math.min(...a.map((item) => item.minFluidJ))
  const maxJ = Math.max(...a.map((item) => item.maxFluidJ))
  return (
    <details open className="vl-panel vl-evidence" data-elastic-check>
      <summary>
        {label} · {custom ? 'BWB' : 'WBNPTV'}
      </summary>
      <p>
        {t('公表例の最初と最後を比較', 'Published first and final steps')} · CL{' '}
        {change(first.CL, last.CL)} · CD {change(first.CD, last.CD)} ·{' '}
        {t('最大変位', 'Peak displacement')} {change(first.maxDispMm, last.maxDispMm)}
      </p>
      <DataTable
        label={label}
        titles={[
          t('連成回', 'Step'),
          'CL',
          'CD',
          t('壁の移動 mm', 'CFD wall mm'),
          t('変位 mm', 'FEM mm'),
          t('最大差 mm', 'Gap mm'),
          t('応力 P99 MPa', 'P99 MPa'),
        ]}
        rows={a.map((r) => [
          String(r.iteration),
          fmt(r.CL, 7),
          fmt(r.CD, 7),
          fmt(r.motionMaxMm, 4),
          fmt(r.maxDispMm, 4),
          fmt(r.interfaceMm, 5),
          fmt(r.misesP99MPa, 3),
        ])}
      />
      <p>
        {t('最後の最大差は', 'Final wall mismatch')} {fmt(last.interfaceMm, 5)} mm · L₂{' '}
        {last.relativeL2.toExponential(2)} · {t('流体要素の体積比', 'Fluid volume ratio')}{' '}
        {fmt(minJ, 4)}–{fmt(maxJ, 4)}
      </p>
      <p>
        {t(
          '0回は変形前の機体で解いた空気力です。変形に合わせて格子を動かし、圧力と面の向き・面積を更新しました。最大差は全壁面節点で比較した変位ベクトルの差の最大値です。',
          'Step 0 uses the original shape. Each updated mesh gives new pressure, normals and areas. The interface gap is the largest pointwise displacement difference across wall nodes.',
        )}
      </p>
      <p>
        {t(
          '推力なしの定常Eulerと均質な中実構造の数値実験です。反復は事前計算です。設定変更後も、この表と最後の流れ場は固定です。',
          'Steady Euler, no thrust and a homogeneous solid. This table records the precomputed loop. Edits reuse the final external flow field.',
        )}
      </p>
      <div className="vl-panel-title">
        <a href={path + '/coupling.csv'} download>
          <Download />
          {t('連成履歴', 'Coupling')} CSV
        </a>
        <a href={path + '/iterations.json'} download>
          <Download />
          {t('検算', 'Audit')} JSON
        </a>
        <a href={path + '-airframe.zip'} download>
          <Download />
          FSI + FEM ZIP
        </a>
        {custom ? (
          <a href={path + '/design.json'} download>
            <Download />
            {t('入力設計', 'Design')} JSON
          </a>
        ) : (
          <a href={'./examples/?study=elastic&lang=' + t('ja', 'en')}>
            {t('全反復をグラフで比較', 'Compare all iterations')} ↗
          </a>
        )}
      </div>
    </details>
  )
}

function ViscousEvidence({ s, t }: { s: ViscousStudy; t: T }) {
  const base = './examples/volume/prisms/' + s.id + '/'
  const label = t('全幅の粘性流れと非線形FEM', 'Full-span viscous flow and nonlinear FEM')
  const mixed = s.prisms > 0
  const total = s.parts.total
  const force = (c: ViscousStudy['ca']) =>
    [c.CL, c.CD, c.CSF, c.CMx, c.CMy, c.CMz].map((x) => fmt(x, 7))
  return (
    <details className="vl-panel vl-evidence" data-viscous-check={s.id} open>
      <summary>
        {label} · {studyName(s, t)}
      </summary>
      <p>
        {t('公開時の計算条件', 'Published conditions')} · M {s.mach} · α {s.angle}° · β {s.sideslip}
        ° · Re {fmt(s.re, 0)} · q {fmt(s.q, 2)} Pa
        <br />
        SU2 · RANS / SA · {fmt(s.cells, 0)} {t('要素', 'cells')} ·{' '}
        {mixed
          ? fmt(s.prisms, 0) + ' PRISM6 (' + s.layers + t('層', ' layers') + ') + TET4'
          : 'HEX8'}
        <br />
        {t('最終形状の反復数', 'Flow iterations on final shape')} {fmt(s.iterations, 0)} · log₁₀ RMS
        ρ {fmt(s.rho)} · SA {fmt(s.nu)}
        <br />
        {t('流体壁面の y⁺ 中央値 / 95%点 / 最大', 'Wall y⁺ median / p95 / max')} ·{' '}
        {fmt(s.y.median, 2)} / {fmt(s.y.p95, 2)} / {fmt(s.y.max, 2)}
      </p>
      <WeightCheck study={s} t={t} />
      <DataTable
        label={t('壁面力とモーメント係数', 'Wall forces and moments')}
        titles={[t('成分', 'Component'), 'CL', 'CD', 'CSF', 'CMx', 'CMy', 'CMz']}
        rows={[
          [t('圧力', 'Pressure'), ...force(s.pressure)],
          [t('接線摩擦', 'Tangential shear'), ...force(s.shear)],
          [t('法線粘性応力', 'Normal viscous stress'), ...force(s.normal)],
          [t('全体', 'Whole model'), ...force(s.ca)],
          ['Y < 0', ...force(s.sides.negativeY)],
          ['Y > 0', ...force(s.sides.positiveY)],
        ]}
      />
      <p>
        {t(
          '全幅で流れを解き、中心面上の荷重は左右に等分しています。',
          'Flow covers both wings. Loads on the center plane are split evenly.',
        )}{' '}
        {t('構造', 'Solid')} · {fmt(s.solidCells, 0)} TET4 · E {s.settings.youngGpa ?? 70} GPa
      </p>
      <DataTable
        label={t(
          '同じ流れで荷重を切り替えたときの構造応答',
          'Structural responses under the same flow field',
        )}
        titles={[
          t('荷重', 'Load'),
          'CL',
          'CD',
          t('最大変位 mm', 'Peak mm'),
          t('最大ミーゼス MPa', 'Peak von Mises MPa'),
          'min J',
        ]}
        rows={modes(t).map(([key, title]) => {
          const r = s.parts[key]
          return [
            title,
            fmt(r.meanLift, 7),
            fmt(r.meanDrag, 7),
            fmt(r.maxDispMm, 6),
            fmt(r.maxMisesMPa, 5),
            fmt(r.minJ, 6),
          ]
        })}
      />
      {s.coupled && (
        <>
          <p>
            {t(
              '静的連成の履歴。各形状で流れを解き直し、FEMで求めた変位と流体壁面に反映した変位を比較しました。',
              'Static coupling. Each step resolves the flow on the updated shape and compares the FEM displacement with the motion applied to the fluid wall.',
            )}
          </p>
          <DataTable
            label={t('流体と構造の反復', 'Fluid–structure iterations')}
            titles={[
              '#',
              'CL',
              'CD',
              t('壁面 mm', 'Applied mm'),
              t('FEM mm', 'Solid mm'),
              t('ずれ mm', 'Gap mm'),
              'L₂ / ‖u‖',
            ]}
            rows={s.coupling.map((v) => [
              String(v.step),
              fmt(v.CL, 7),
              fmt(v.CD, 7),
              fmt(v.appliedMm, 6),
              fmt(v.maxDispMm, 6),
              fmt(v.interfaceMm, 6),
              fmt(v.relativeL2, 6),
            ])}
          />
        </>
      )}
      <p>
        {t('荷重係数の最大差', 'Peak coefficient difference')} · SU2{' '}
        {fmt(s.verification.errors.toSU2)} · FEM {fmt(s.verification.errors.toSolid)}
        <br />
        {t('全成分の構造残差', 'Relative structural residual, total load')} {fmt(total.relative)}
      </p>
      <p>
        {t(
          '上の数値は公開した計算結果です。画面で材料や支持を変えると最終荷重で構造だけを再計算します。中実構造と粗い格子による検討用の値です。',
          'These tables retain the published results. Changing material or supports recomputes the solid under the final loads. The filled solid and coarse grid support exploratory comparisons.',
        )}
      </p>
      <div className="vl-study-files">
        {mixed && (
          <a href={base + 'job.zip'} download>
            <Download /> {t('入力', 'Job')} ZIP
          </a>
        )}
        {mixed && (
          <a href={base + 'coupling.csv'} download>
            <Download /> {t('反復', 'Steps')} CSV
          </a>
        )}
        <a href={base + 'audit.json'} download>
          <Download /> {t('検証', 'Audit')} JSON
        </a>
        <a href={base + 'study.json'} download>
          <Download /> FEM JSON
        </a>
        <a href="./examples/volume/prisms/comparison.csv" download>
          <Download /> {t('全条件', 'All cases')} CSV
        </a>
        <a href={'./examples/?study=prisms&run=' + s.id + '&lang=' + t('ja', 'en')}>
          {t('計算例を比較', 'Compare cases')} ↗
        </a>
      </div>
    </details>
  )
}
