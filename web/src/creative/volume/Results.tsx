import { useState } from 'react'
import { ArrowRight, Download, Info, TriangleAlert } from 'lucide-react'
import type { T } from '../types'
import { fmt } from './Figure'
import { hasFlow, hasSolid, type Inputs, type Result, type Stats, type Summary } from './inputs'
import { comparisonCSV, saveVTK, traceCSV, sectionCSV } from './export'

const value = (n: number, unit = '') => fmt(n, 4) + (unit ? ' ' + unit : '')
export function StatsLine({ r, t }: { r: Result; t: T }) {
  const a = r.stats
  const unloaded = r.fields.Plastic && r.settings.cycle === 'unload'
  const fields = unloaded
    ? [
        [t('荷重時の最大変位', 'At peak load'), value(a.atLoadMm, 'mm')],
        [t('除荷後の最大変位', 'Residual set'), value(a.maxDispMm, 'mm')],
        [t('最大相当塑性ひずみ', 'Peak plastic strain'), value(a.maxPlasticPct, '%')],
        [t('降伏した体積の割合', 'Yielded volume'), value(a.plasticVolumePct, '%')],
      ]
    : [
        ...(r.fields.Temperature
          ? [
              [t('最高温度', 'Peak temperature'), value(a.maxC, '°C')],
              [t('平均温度', 'Mean temperature'), value(a.meanC, '°C')],
            ]
          : []),
        ...(r.fields.Temperature && !r.fields.Disp
          ? [
              [t('放熱量', 'Heat rejected'), value(a.rejectedW, 'W')],
              [t('熱収支の相対誤差', 'Heat imbalance'), a.heatBalance.toExponential(2)],
            ]
          : []),
        ...(r.fields.Disp
          ? [
              [t('最大変位', 'Peak displacement'), value(a.maxDispMm, 'mm')],
              [t('最大ミーゼス応力', 'Peak von Mises'), value(a.maxMisesMPa, 'MPa')],
            ]
          : []),
        ...(r.fields.SurfaceCp
          ? [
              ['SU2 · CL', value(a.meanCpLift)],
              ['SU2 · CD', value(a.meanCpDrag)],
            ]
          : []),
        ...(r.fields.Flow
          ? [
              [t('平均揚力係数 CL', 'Mean lift CL'), value(a.meanLift)],
              [t('平均抗力係数 CD', 'Mean drag CD'), value(a.meanDrag)],
            ]
          : []),
        ...(r.settings.mode === 'solid'
          ? [
              r.fields.Plastic
                ? [t('最大相当塑性ひずみ', 'Peak plastic strain'), value(a.maxPlasticPct, '%')]
                : r.settings.law === 'neo'
                  ? [t('最小体積比 J', 'Minimum det F'), fmt(a.minJ, 7)]
                  : [t('ひずみエネルギー', 'Strain energy'), value(a.strainEnergyJ, 'J')],
              [t('力の相対残差', 'Force residual'), a.relative.toExponential(2)],
            ]
          : []),
        ...(r.settings.mode === 'flow'
          ? [
              [t('横力係数 CY', 'Mean side CY'), value(a.meanSide)],
              [t('流速の変化 RMS', 'Velocity change RMS'), a.flowResidual.toExponential(2)],
            ]
          : []),
      ]
  return (
    <dl className="vl-stats" data-volume-stats>
      {fields.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
function PlotLine({
  rows,
  series,
  log = false,
  t,
  displacement = false,
  strip = false,
}: {
  strip?: boolean
  rows: Stats[]
  series: [string, string][]
  log?: boolean
  t: T
  displacement?: boolean
}) {
  const [at, set] = useState(-1)
  const idx = at >= 0 && at < rows.length ? at : rows.length - 1
  const flat = series.flatMap(([k]) => rows.map((r) => r[k]))
  const transform = (v: number) => (log ? Math.log10(Math.max(1e-16, v)) : v)
  const hi = Math.max(...flat),
    lo = Math.min(...flat)
  const y = (v: number) =>
    84 - (70 * (transform(v) - transform(lo))) / (transform(hi) - transform(lo) || 1)
  const xmax = Math.max(...rows.map((r) => r.maxDispMm || 0))
  const x = (i: number) =>
    strip && rows.length > 1
      ? 10 + (412 * (rows[i].yM - rows[0].yM)) / (rows.at(-1)!.yM - rows[0].yM)
      : displacement
        ? 10 + (412 * rows[i].maxDispMm) / (xmax || 1)
        : rows.length === 1
          ? 216
          : 10 + (412 * i) / (rows.length - 1)
  const palette = ['var(--accent)', '#cf782a', '#8071ce']
  return (
    <div className="vl-graph">
      <div className="vl-readout">
        {series.map(([k, label], i) => (
          <span key={k}>
            <i style={{ background: palette[i] }} />
            {label} <b>{log ? rows[idx][k].toExponential(2) : fmt(rows[idx][k], 5)}</b>
          </span>
        ))}
      </div>
      <svg viewBox="0 0 432 96" role="img" aria-label={series.map((s) => s[1]).join(' · ')}>
        {[14, 49, 84].map((y) => (
          <path
            key={y}
            d={'M10 ' + y + 'h412'}
            stroke="currentColor"
            opacity=".15"
            strokeDasharray="3 3"
          />
        ))}
        {series.map(([k], j) => (
          <polyline
            key={k}
            points={rows.map((r, i) => x(i) + ',' + y(r[k])).join(' ')}
            fill="none"
            stroke={palette[j]}
            strokeWidth="2"
          />
        ))}
        <line x1={x(idx)} x2={x(idx)} y1="5" y2="91" stroke="currentColor" strokeDasharray="4 4" />
        {series.map(([k], j) => (
          <circle key={k} cx={x(idx)} cy={y(rows[idx][k])} r="4" fill={palette[j]} />
        ))}
      </svg>
      <div className="vl-track">
        <input
          type="range"
          aria-label={t('履歴の位置', 'History sample') + ' · ' + series[0][1]}
          min={0}
          max={rows.length - 1}
          value={idx}
          disabled={rows.length === 1}
          onChange={(e) => set(+e.target.value)}
        />
        <span>
          {strip
            ? 'Y ' + fmt(rows[idx].yM, 3) + ' m'
            : log
              ? 'Newton ' + rows[idx].newton
              : displacement
                ? fmt(rows[idx].maxDispMm, 4) + ' mm'
                : t('ステップ ', 'Step ') + rows[idx].stepFlow}
        </span>
      </div>
    </div>
  )
}
function Facts({ rows }: { rows: string[][] }) {
  return (
    <dl className="vl-facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Compare({
  rows,
  id,
  t,
  rerun,
  disabled,
}: {
  rows: Summary[]
  id: string
  t: T
  rerun: (s: Inputs) => void
  disabled: boolean
}) {
  if (rows.length < 2) return null
  const pressure = rows.some((r) => r.settings.mode === 'coupled')
  const thermal = rows.some((r) => r.settings.mode === 'heat')
  const titles = [
    t('条件', 'Case'),
    t('分割', 'Grid'),
    'α',
    'Re',
    'tU/L',
    t('余白', 'Margin'),
    ...(pressure ? ['q · Pa'] : []),
    'CL',
    'CD',
    ...(thermal ? [t('最高 °C', 'Peak °C')] : []),
    t('変位 mm', 'Disp. mm'),
    t('応力 MPa', 'Stress MPa'),
  ]
  return (
    <section className="vl-panel vl-compare">
      <div className="vl-panel-title">
        <h4>{t('この画面で計算した条件', 'Runs in this session')}</h4>
        <button data-volume-compare onClick={() => comparisonCSV(id, rows)}>
          <Download />
          CSV
        </button>
      </div>
      <div className="vl-over">
        <table>
          <thead>
            <tr>
              {titles.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ settings: s, stats: a, flowState }, i) => {
              const external = flowState === 'external',
                fluid = hasFlow(s) && !external,
                solid = hasSolid(s)
              return (
                <tr key={i}>
                  <th scope="row">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => rerun(s)}
                      title={t('再計算', 'Run again')}
                    >
                      {i + 1} ·{' '}
                      {external ? 'SU2' : fluid ? 'CFD' : s.mode === 'heat' ? t('熱', 'Heat') : ''}
                      {solid && (s.mode === 'coupled' || s.mode === 'heat') ? ' › ' : ''}
                      {solid
                        ? s.law === 'linear'
                          ? t('線形', 'Linear')
                          : s.law === 'j2'
                            ? 'J2' + (s.cycle === 'unload' ? ' ↘' : '')
                            : 'FEM'
                        : ''}
                      {flowState === 'snapshot' ? ' *' : ''}
                      <ArrowRight />
                    </button>
                  </th>
                  <td>{external && s.pressureGrid === 'tet4' ? 'TET4' : s.resolution}</td>
                  <td>{fluid || external ? s.angle + '°' : '—'}</td>
                  <td>{fluid ? s.reynolds : '—'}</td>
                  <td>{fluid ? fmt(a.flowTime, 2) : '—'}</td>
                  <td>{fluid ? s.margin : '—'}</td>
                  {pressure && <td>{s.mode === 'coupled' ? fmt(s.pressurePa, 1) : '—'}</td>}
                  <td>{external ? fmt(a.meanCpLift, 4) : fluid ? fmt(a.meanLift, 4) : '—'}</td>
                  <td>{external ? fmt(a.meanCpDrag, 4) : fluid ? fmt(a.meanDrag, 4) : '—'}</td>
                  {thermal && <td>{s.mode === 'heat' ? fmt(a.maxC) : '—'}</td>}
                  <td>{solid ? fmt(a.maxDispMm, 4) : '—'}</td>
                  <td>{solid ? fmt(a.maxMisesMPa, 4) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p>
        {t(
          '条件名を選ぶとその設定で再計算します。全設定はCSVに含めています。',
          'Select a run to repeat it. The CSV includes all inputs.',
        )}
        {rows.some((r) => r.settings.law === 'j2' && r.settings.cycle === 'unload') &&
          t(' ↘ 除荷後の値', ' ↘ Unloaded state')}
        {rows.some((r) => r.flowState === 'snapshot') &&
          t(' * 流れの変化あり', ' * Flow still changing')}
      </p>
    </section>
  )
}
function SpanProfiles({ r, t }: { r: Result; t: T }) {
  const curves: { title: string; series: [string, string][] }[] = []
  if (r.fields.SurfaceCp)
    curves.push({
      title: t('圧力による揚力・抗力への寄与', 'Pressure lift and drag contributions'),
      series: [
        ['pressureDCL', 'ΔCL'],
        ['pressureDCD', 'ΔCD'],
      ],
    })
  if (r.fields.Flow)
    curves.push(
      {
        title: t('揚力係数への寄与', 'Lift contribution'),
        series: [
          ['dCL', 'ΔCL'],
          ['pressureDCL', t('圧力成分', 'Pressure')],
        ],
      },
      {
        title: t('抗力係数への寄与', 'Drag contribution'),
        series: [
          ['dCD', 'ΔCD'],
          ['pressureDCD', t('圧力成分', 'Pressure')],
        ],
      },
      {
        title: t('横力係数への寄与', 'Side contribution'),
        series: [
          ['dCY', 'ΔCY'],
          ['pressureDCY', t('圧力成分', 'Pressure')],
        ],
      },
    )
  if (r.fields.Temperature)
    curves.push(
      { title: t('最高温度', 'Peak temperature'), series: [['maxC', '°C']] },
      {
        title: t('発熱と放熱', 'Heat transfer'),
        series: [
          ['inputW', t('発熱 W', 'Input W')],
          ['rejectedW', t('放熱 W', 'Rejected W')],
        ],
      },
    )
  if (r.fields.Disp)
    curves.push(
      { title: t('最大相当応力', 'Peak von Mises'), series: [['maxMisesMPa', 'MPa']] },
      { title: t('最大変位', 'Peak displacement'), series: [['maxDispMm', 'mm']] },
    )
  if (r.fields.Plastic)
    curves.push({
      title: t('最大相当塑性ひずみ', 'Peak plastic strain'),
      series: [['maxPlasticPct', '%']],
    })
  const [index, select] = useState(0)
  const curve = curves[index]
  return (
    <section className="vl-panel vl-span">
      <div className="vl-panel-title">
        <h4>{t('翼幅方向の分布', 'Spanwise profile')}</h4>
        <select
          aria-label={t('翼幅方向の表示量', 'Spanwise quantity')}
          value={index}
          data-span-select
          onChange={(e) => select(+e.target.value)}
        >
          {curves.map(({ title }, i) => (
            <option value={i} key={title}>
              {title}
            </option>
          ))}
        </select>
      </div>
      <PlotLine key={index} rows={r.sections} series={curve.series} t={t} strip />
      <p>
        {t(
          '左舷から右舷へ格子1列ごとに集計し、胴体や動力部も含めます。',
          'One strip per grid cell from port to starboard, including the body and pods.',
        )}
        {r.fields.Flow &&
          t(
            ' Δの合計は機体全体の平均係数と一致します。',
            ' The Δ terms sum to the mean aircraft coefficient.',
          )}
      </p>
    </section>
  )
}

export function Details({ r, t, id }: { r: Result; t: T; id: string }) {
  const { stats: a, settings: s, history } = r
  const solid = hasSolid(s),
    flow = !!r.fields.Flow,
    heat = s.mode === 'heat',
    external = !!r.fields.SurfaceCp
  const vector = (...v: number[]) => v.map((x) => fmt(x, 5)).join(' / ')
  const force = a.loadFactor * Math.hypot(a.fx, a.fy, a.fz),
    imbalance = Math.hypot(
      a.rx + a.loadFactor * a.fx,
      a.ry + a.loadFactor * a.fy,
      a.rz + a.loadFactor * a.fz,
    )
  const accepted = [
    { step: 0, maxDispMm: 0, loadFactor: 0 },
    ...history.solid.filter((row) => row.relative <= s.tolerance),
  ]
  const alert =
    flow &&
    (a.maxMach > 0.3 ||
      a.maxDensityChange > 0.05 ||
      a.blockage > 0.08 ||
      (a.chordCells > 0 && a.chordCells < 4) ||
      r.flowState === 'snapshot')
  return (
    <>
      <div className="vl-downloads">
        <button data-volume-trace onClick={() => traceCSV(id, r)}>
          <Download />
          {t('反復履歴', 'Iterations')} CSV
        </button>
        <button data-volume-span onClick={() => sectionCSV(id, r)}>
          <Download />
          {t('翼幅方向', 'Spanwise')} CSV
        </button>
        {solid && (
          <button data-vtk="solid" onClick={() => saveVTK(id, r, 'solid')}>
            <Download />
            FEM · VTK
          </button>
        )}
        {heat && (
          <button data-vtk="heat" onClick={() => saveVTK(id, r, 'heat')}>
            <Download />
            {t('温度', 'Heat')} · VTK
          </button>
        )}
        {(flow || external) && (
          <button data-vtk="skin" onClick={() => saveVTK(id, r, 'skin')}>
            <Download />
            {t('表面圧力', 'Skin')} · VTK
          </button>
        )}
        {flow && (
          <button data-vtk="flow" onClick={() => saveVTK(id, r, 'flow')}>
            <Download />
            CFD · VTK
          </button>
        )}
      </div>
      {flow && (
        <div className={'vl-message' + (alert ? ' is-alert' : '')} data-flow-state={r.flowState}>
          {alert ? <TriangleAlert /> : <Info />}
          <div>
            <b>
              {r.flowState === 'settled'
                ? t(
                    '流速と係数の時間変化は小さくなりました。',
                    'Small late-time changes in flow and forces.',
                  )
                : t('流れはまだ変化しています。', 'Flow is still changing.')}
            </b>{' '}
            {r.flowState === 'snapshot' &&
              t('計算時間を延ばして確認してください。', 'Try a longer flow duration. ')}
            {a.blockage > 0.08 &&
              t(
                '閉塞率が8%を超えています。外側の余白を増やしてください。',
                'Blockage exceeds 8%. Increase the margin. ',
              )}
            {(a.maxMach > 0.3 || a.maxDensityChange > 0.05) &&
              t(
                '局所マッハ数または密度の変化が大きいため注意してください。',
                'Check local Mach number or density variation. ',
              )}
            {a.chordCells > 0 &&
              a.chordCells < 4 &&
              t(
                '平均翼弦が4セル未満です。薄い翼の厚みや角度を十分に表せません。',
                'Under four cells across the mean chord. Wing thickness and incidence are poorly resolved. ',
              )}
            {t(
              '係数は低Reの模型条件です。実機の巡航性能には換算できません。',
              'These low-Re model coefficients do not predict full-scale cruise.',
            )}
          </div>
        </div>
      )}
      {solid && s.law !== 'neo' && a.peakGradient > 0.05 && (
        <p className="vl-message is-alert">
          {t(
            '変位勾配の最大ノルムが0.05を超えました。微小変形の仮定を確認してください。',
            'Peak displacement gradient exceeds 0.05. Check the small-strain assumption.',
          )}
        </p>
      )}
      {external && (
        <>
          <div className="vl-message is-alert" data-flow-state="external">
            <TriangleAlert />
            <div>
              <b>
                {t('SU2 Eulerで計算済みの圧力場です。', 'Precomputed SU2 Euler pressure field.')}
              </b>{' '}
              {t(
                '読み込んだ非粘性流の圧力を使い、構造を再計算します。格子と数値粘性は抗力や変形に影響します。',
                'The structure is recomputed under the imported inviscid pressure. Grid and numerical dissipation affect drag and deformation.',
              )}
            </div>
          </div>
          <section className="vl-panel vl-transfer" data-pressure-transfer>
            <h4>
              {t('圧力から構造への片方向転送', 'One-way pressure transfer')} ·{' '}
              {r.fields.Tets ? 'TET4' : 'HEX8'}
            </h4>
            <p>
              {t('各三角形の圧力係数 × 動圧', 'Triangle Cp × dynamic pressure')}{' '}
              {fmt(s.pressurePa, 2)} Pa ·{' '}
              {r.fields.Tets
                ? t('表面の共有節点に負荷します。', 'Loads act at shared boundary nodes.')
                : t('直交格子の8節点に配分します。', 'Distributed to eight grid nodes.')}
            </p>
            <Facts
              rows={[
                [
                  t('流体要素 / 反復', 'Flow cells / iterations'),
                  fmt(a.solverCells) + ' / ' + fmt(a.solverIterations),
                ],
                [
                  'Mach / α / β',
                  fmt(a.solverMach) + ' / ' + fmt(s.angle) + '° / ' + fmt(s.sideslip) + '°',
                ],
                [t('元の動圧', 'CFD dynamic pressure'), value(a.solverDynamicPa, 'Pa')],
                ['log₁₀ RMS ρ', fmt(a.solverLogRho, 4)],
                ['Fx, Fy, Fz · N', vector(a.fx, a.fy, a.fz)],
                ['Mx, My, Mz · N·m', vector(a.momentX, a.momentY, a.momentZ)],
                [t('合力の転送誤差', 'Force transfer error'), a.transferN.toExponential(3) + ' N'],
                [
                  t('モーメントの転送誤差', 'Moment transfer error'),
                  a.transferNm.toExponential(3) + ' N·m',
                ],
              ]}
            />
            {r.fields.Tets && (
              <p>
                {t('格子の体積', 'Mesh volume')} {value(a.meshVolume, 'm³')} ·{' '}
                {t('最小四面体品質', 'Minimum tet quality')} {fmt(a.minTetQuality, 4)} ·{' '}
                {t(
                  '一次要素の剛性と支持部付近の応力集中に注意してください。',
                  'Check first-order element stiffness and stress concentrations near restraints.',
                )}
              </p>
            )}
          </section>
        </>
      )}
      {s.mode === 'coupled' && !external && (
        <section className="vl-panel vl-transfer">
          <h4>{t('平均表面圧力からの荷重', 'Mean surface pressure → nodal load')}</h4>
          <p>
            {t('最後の', 'Last')} {a.samples} {t('ステップの平均Cp ×', 'steps · mean Cp ×')}{' '}
            {fmt(s.pressurePa)} Pa ·{' '}
            {t(
              '圧力だけを転送し、変形による流れの変化は扱いません。',
              'Pressure only. Flow is solved on the undeformed shape.',
            )}
          </p>
          <Facts
            rows={[
              [t('圧力による揚力係数', 'Pressure lift coefficient'), value(a.meanCpLift)],
              [t('圧力による抗力係数', 'Pressure drag coefficient'), value(a.meanCpDrag)],
              ['Fx, Fy, Fz · N', vector(a.fx, a.fy, a.fz)],
              ['Mx, My, Mz · N·m', vector(a.momentX, a.momentY, a.momentZ)],
            ]}
          />
        </section>
      )}
      {heat && a.maxC > 200 && (
        <p className="vl-message is-alert">
          {t(
            '最高温度が200 ℃を超えます。物性の温度依存性、放射、相変化は考慮していません。',
            'Peak temperature exceeds 200 °C. Properties are constant. Radiation and phase change are excluded.',
          )}
        </p>
      )}
      <div className="vl-cards">
        <SpanProfiles r={r} t={t} />
        {heat && (
          <section className="vl-panel" data-heat-balance>
            <div className="vl-panel-title">
              <h4>{t('定常熱収支', 'Steady heat balance')}</h4>
              <small>PCG · {a.conductionIterations}</small>
            </div>
            <p>
              {solid
                ? t(
                    '発熱時の定常温度を使って熱膨張と拘束応力を計算します。',
                    'The steady temperature rise drives thermal expansion and support stresses.',
                  )
                : t('温度のみの計算です。', 'Temperature only.')}
              {r.fields.Plastic &&
                s.cycle === 'unload' &&
                t(
                  ' 変位と応力の図は冷却後の値です。',
                  ' Stress and displacement show the cooled state.',
                )}
            </p>
            <Facts
              rows={[
                [t('発熱領域の要素数', 'Heated cells'), fmt(a.heatedCells)],
                [
                  t('発熱量 / 放熱量', 'Heat in / out'),
                  fmt(a.inputW) + ' / ' + value(a.rejectedW, 'W'),
                ],
                [t('最低 / 最高温度', 'Min / max'), fmt(a.minC) + ' / ' + value(a.maxC, '°C')],
                [t('平均温度', 'Mean temperature'), value(a.meanC, '°C')],
                [t('熱収支の相対誤差', 'Heat imbalance'), a.heatBalance.toExponential(2)],
                [t('熱方程式の相対残差', 'Conduction residual'), a.heatResidual.toExponential(2)],
              ]}
            />
          </section>
        )}
        {r.fields.Plastic && (
          <section className="vl-panel" data-plastic-curve>
            <div className="vl-panel-title">
              <h4>{t('荷重と変位', 'Load vs displacement')}</h4>
              <small>{t('等方硬化', 'Isotropic hardening')} · J2</small>
            </div>
            <PlotLine
              rows={accepted}
              t={t}
              series={[['loadFactor', t('荷重比', 'Load fraction')]]}
              displacement
            />
            <p>
              {t(
                '横軸は各段階の最大変位です。スライダーで荷重の順をたどれます。',
                'Horizontal axis is the largest displacement at each step. Drag the slider through the load sequence.',
              )}
            </p>
            <Facts
              rows={[
                [t('最大荷重時の変位', 'Peak-load displacement'), value(a.atLoadMm, 'mm')],
                [t('最大荷重時の相当応力', 'Peak-load von Mises'), value(a.atLoadMPa, 'MPa')],
                [t('降伏した体積の割合', 'Yielded volume'), value(a.plasticVolumePct, '%')],
                [t('最大相当塑性ひずみ', 'Peak plastic strain'), value(a.maxPlasticPct, '%')],
                [t('塑性散逸', 'Dissipation'), value(a.dissipatedJ, 'J')],
              ]}
            />
          </section>
        )}
        {solid && (
          <section className="vl-panel">
            <div className="vl-panel-title">
              <h4>{t('力の釣り合い', 'Force equilibrium')}</h4>
              <small>
                {t('収束', 'Converged')} · {a.newton} Newton
              </small>
            </div>
            <PlotLine
              t={t}
              rows={history.solid}
              series={[['relative', t('相対残差（対数）', 'Residual · log')]]}
              log
            />
            <Facts
              rows={[
                [
                  r.fields.Tets
                    ? t('四面体 / 節点', 'Tets / nodes')
                    : t('六面体 / 節点', 'Hexes / nodes'),
                  fmt(a.solidCells) + ' / ' + fmt(a.nodes),
                ],
                [
                  t('自由度 / 固定節点', 'DOFs / fixed nodes'),
                  fmt(a.dofs) + ' / ' + fmt(a.fixedNodes),
                ],
                [
                  t('合力 / 反力との不釣り合い', 'Load / imbalance'),
                  fmt(force) + ' / ' + value(imbalance, 'N'),
                ],
                [t('モーメントの不釣り合い', 'Moment imbalance'), value(a.balanceNm, 'N·m')],
                [t('ひずみエネルギー', 'Strain energy'), value(a.strainEnergyJ, 'J')],
                s.law === 'neo'
                  ? [
                      t('最小 J / 最大 J', 'Min / max det F'),
                      fmt(a.minJ, 7) + ' / ' + fmt(a.maxJ, 7),
                    ]
                  : [
                      t('変位勾配の最大ノルム', 'Peak displacement gradient'),
                      fmt(a.peakGradient, 6),
                    ],
              ]}
            />
          </section>
        )}
        {flow && (
          <section className="vl-panel">
            <div className="vl-panel-title">
              <h4>{t('流体力の推移', 'Momentum exchange')}</h4>
              <small>
                {a.stepFlow} {t('ステップ', 'steps')}
              </small>
            </div>
            <PlotLine
              rows={history.flow}
              t={t}
              series={[
                ['cl', 'CL'],
                ['cd', 'CD'],
                ['cy', 'CY'],
              ]}
            />
            <Facts
              rows={[
                [t('流体セル', 'Fluid cells'), fmt(a.gridCells - a.solidCells)],
                [
                  t('基準面積 / 閉塞率', 'Area / blockage'),
                  value(a.areaM2, 'm²') + ' / ' + value(100 * a.blockage, '%'),
                ],
                [
                  t('最大格子Ma / 密度変化', 'Max Mach / density change'),
                  fmt(a.maxMach) + ' / ' + value(100 * a.maxDensityChange, '%'),
                ],
                [t('流速の変化 RMS', 'Velocity change RMS'), a.flowResidual.toExponential(3)],
                [
                  t('平均区間 / 横力係数', 'Mean window / CY'),
                  a.samples + ' / ' + fmt(a.meanSide, 5),
                ],
              ]}
            />
          </section>
        )}
        {flow && (
          <section className="vl-panel" data-volume-moments>
            <div className="vl-panel-title">
              <h4>{t('機体軸のモーメント係数', 'Body-axis moments')}</h4>
              <small>M / (q S L)</small>
            </div>
            <PlotLine
              rows={history.flow}
              t={t}
              series={[
                ['cmX', t('ロール', 'Roll')],
                ['cmY', t('ピッチ', 'Pitch')],
                ['cmZ', t('ヨー', 'Yaw')],
              ]}
            />
            <Facts
              rows={[
                [t('全流体力の平均', 'Total mean'), vector(a.meanMx, a.meanMy, a.meanMz)],
                [t('圧力のみの平均', 'Pressure mean'), vector(a.meanCpMx, a.meanCpMy, a.meanCpMz)],
                [t('基準点 · m', 'Reference · m'), vector(a.refX, a.refY, a.refZ)],
                [t('基準長さ L', 'Length L'), value(a.extent, 'm')],
              ]}
            />
            <p>
              {t(
                'Xは後方、Yは右舷、Zは上向き。3軸とも最長辺で無次元化しています。',
                'X aft, Y starboard, Z up. All three coefficients use the longest dimension.',
              )}
            </p>
          </section>
        )}
      </div>
      <p className="vl-limit">
        <Info />
        {t(
          '格子幅は翼厚より大きくなる場合があります。格子を細かくして結果の差を確認してください。実機の強度、耐空性、運航の判断には使えません。',
          'Cells can be thicker than the wing. Compare resolutions. Exclude these results from strength, certification and flight decisions.',
        )}
      </p>
    </>
  )
}
