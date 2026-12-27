import { ArrowRight } from 'lucide-react'
import { pct, show, signed, sci } from './data'
import type { T } from '../types'
import { dominant, type WithRecords, type Settings, type Match } from './motionData'
import { bounds, evenly, Plot } from './Plots'
import { ModeCycle } from './Playback'

const midpoint = (r: Match) =>
  r.simulation.hiPa == null ? undefined : (r.simulation.loPa! + r.simulation.hiPa) / 2
const color = ['#496585', '#006d73', '#a7510c']
const names = (t: T) => [t('カメラ', 'Camera'), t('ジャイロ', 'Gyroscope'), t('ひずみ', 'Strain')]

function Readings({ r, t }: { r: Match; t: T }) {
  const v = r.test
  const sensors = names(t)
  return (
    <div>
      <h3>{t('実測の開始時刻', 'Onset annotations')}</h3>
      <div className="s10-table-wrap">
        <table data-s10-windows className="s10-table">
          <thead>
            <tr>
              <th>{t('記録', 'Signal')}</th>
              <th>{t('開始 s', 'Start s')}</th>
              <th>{t('終了 s', 'End s')}</th>
              <th>q (Pa)</th>
            </tr>
          </thead>
          <tbody>
            {v.timesS.map(([a, b], i) => (
              <tr key={i} data-current={v.referenceS === a || undefined}>
                <th>{sensors[i]}</th>
                <td>{show(a, 3)}</td>
                <td>{show(b, 3)}</td>
                <td>{show(v.bySensor[i].qPa, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="s10-note">
        {t('開始時刻の中央値', 'Median start')} {show(v.referenceS, 3)} s.{' '}
        {t(
          '各開始時刻の前後0.1秒で動圧を平均しました。色付きの行を比較に使います。',
          'Pressure is averaged within ±0.1 s of each start. The shaded row is used for comparison.',
        )}
      </p>
      <div className="s10-reading">
        <span>
          {t('翼根迎角', 'Root angle')}
          <b>{show(v.alphaDeg, 3)}°</b>
        </span>
        <span>
          {t('風速', 'Speed')}
          <b>{show(v.speedMps)} m/s</b>
        </span>
        <span>
          {t('動圧の標準偏差', 'Pressure SD')}
          <b>{show(v.qStdPa)} Pa</b>
        </span>
      </div>
      {v.columnF !== v.side && (
        <p className="s10-caution">
          {t(
            '試験4024は実験一覧のF列だけがLEです。ファイル名、実験メモと実データが一致するTEを採用しました。',
            'Run 4024 has LE in workbook column F. We use TE as recorded in the file name, notes and raw data.',
          )}
        </p>
      )}
    </div>
  )
}

function TracePlot({ r, p }: { r: Match; p: WithRecords }) {
  const { t, c, set } = p
  const d = r.simulation,
    v = r.test
  const at = d.samples[c.station]?.qPa ?? d.hiPa ?? d.samples[d.samples.length - 1].qPa
  const pick = (q: number) => set({ station: d.samples.findIndex((s) => s.qPa === q) })
  const selected = d.samples.find((s) => s.qPa === at)!
  const dom = dominant(selected.roots)
  const rows = [0, 1, 2].map((i) => ({
    values: d.samples.map((s) => ({ x: s.qPa, y: s.roots[i]?.growth ?? null, id: String(s.qPa) })),
    label: t(i + 1 + '次から', 'Mode ' + (i + 1)),
    color: color[i],
    dash: i === 0,
    dots: i === 2,
  }))
  const end = 500 * Math.ceil((Math.max(v.qPa, ...d.samples.map((s) => s.qPa)) + 40) / 500)
  const q = { lo: 0, hi: end, ticks: evenly(0, end, 4).ticks }
  const y = bounds([0, ...rows.flatMap((z) => z.values.flatMap((p) => (p.y == null ? [] : [p.y])))])
  return (
    <div className="s10-trace">
      <h3>{t('動圧ごとの振動の成長率', 'Growth with pressure')} σ (1/s)</h3>
      <Plot
        x={q}
        y={y}
        rows={rows}
        label={t('動圧', 'Dynamic pressure') + ' (Pa)'}
        desc={t('3モードの成長率', 'Growth rates of three branches')}
        id={String(at)}
        choose={(s) => pick(Number(s))}
        guides={[{ value: v.qPa, color: '#a7510c', dashed: true }]}
      />
      <label className="s10-knob">
        <span>{t('計算した動圧', 'Computed pressure')}</span>
        <select value={at} data-s10-pressure onChange={(e) => pick(Number(e.target.value))}>
          {d.samples.map((s) => (
            <option key={s.qPa} value={s.qPa}>
              {show(s.qPa, 2)} Pa{' '}
              {s.qPa === d.hiPa
                ? t('· 上端', '· Upper')
                : s.qPa === d.loPa
                  ? t('· 下端', '· Lower')
                  : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="s10-reading">
        <span>
          {t('最大成長率', 'Max growth')}
          <b data-s10-trace-growth>{dom ? signed(dom.growth, 4) + ' /s' : '—'}</b>
        </span>
        <span>
          {t('その振動数', 'Frequency')}
          <b>{dom ? show(dom.hz, 3) + ' Hz' : '—'}</b>
        </span>
        <span>
          {t('たわみ比', 'Tip ratio')}
          <b>{pct(selected.tipRatio)}</b>
        </span>
      </div>
      <p className="s10-note">
        {t(
          'オレンジの縦破線は試験から求めた開始動圧です。各点で変形と空気力を解き直します。線は計算点の目安で、成長率が正の点では微小振動が増幅します。',
          'The orange vertical dashed line marks the experimental reference. Each station uses a new equilibrium. Curves join samples. Positive growth indicates local amplification.',
        )}
      </p>
    </div>
  )
}

function Checks({ r, t }: { r: Match; t: T }) {
  const d = r.simulation
  if (!d.checks || d.hiPa == null) return null
  const base = dominant(d.checks.roots)!
  const variants: [Settings, string][] = [
    ['roots', t('600パネル・24モード', '600 panels, 24 modes')],
    ['fewer', t('12モードに削減', '12 modes')],
    ['long', t('後流の長さと分割密度を2倍', 'Longer, denser wake')],
    ['lowerGrid', t('96パネルに変更', '96 panels')],
    ['damped', t('構造減衰比を1%に設定', '1% structural damping')],
  ]
  return (
    <div>
      <h3>{t('同じ動圧で仮定を変える', 'Sensitivity at one pressure')}</h3>
      <p className="s10-note">
        {t('探索区間の上端', 'Upper endpoint')} {show(d.hiPa, 2)} Pa.{' '}
        {t(
          '最大成長率と、そのモードの振動数を示します。',
          'Largest growth rate and the corresponding frequency.',
        )}
      </p>
      <div className="s10-table-wrap">
        <table className="s10-table" data-s10-sensitivity>
          <thead>
            <tr>
              <th>{t('計算条件', 'Assumption')}</th>
              <th>Hz</th>
              <th>σ (1/s)</th>
              <th>{t('傾向', 'Trend')}</th>
            </tr>
          </thead>
          <tbody>
            {variants.map(([k, name]) => {
              const a = dominant(d.checks![k])
              return (
                <tr key={k} data-current={k === 'roots' || undefined}>
                  <th>{name}</th>
                  <td>{show(a?.hz, 3)}</td>
                  <td>{a ? signed(a.growth, 4) : '—'}</td>
                  <td data-bad={(a && a.growth * base.growth < 0) || undefined}>
                    {!a
                      ? '—'
                      : a.growth > 0
                        ? t('増幅', 'Growth')
                        : a.growth < 0
                          ? t('減衰', 'Decay')
                          : t('中立', 'Neutral')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="s10-note">
        {t(
          'この表で成長率の符号が変わる条件があります。',
          'Growth can change sign with the assumptions. ',
        )}
        {t(
          '探索区間の幅は数値計算の停止条件で、実機の誤差幅ではありません。',
          'The interval width is a numerical search tolerance. It does not bound physical uncertainty.',
        )}
      </p>
    </div>
  )
}

function Overview({ p }: { p: WithRecords }) {
  const { data, t, c, set } = p
  const rows = data.flutter
  const tests = rows.filter((r) => r.differencePct != null)
  const mae = tests.length
    ? tests.reduce((s, v) => s + Math.abs(v.differencePct!), 0) / tests.length
    : null
  return (
    <div className="s10-overview">
      <div className="s10-headline">
        <h3>{t('翼端の重りと迎角を変えた試験', 'Test matrix by tip mass and incidence')}</h3>
        <p className="s10-note">
          {t('比較可能', 'Matched')} {tests.length} / {rows.length} ·{' '}
          {t('絶対百分率誤差の平均', 'Mean absolute % error')} {show(mae, 1)}%
        </p>
      </div>
      <div className="s10-table-wrap">
        <table className="s10-table" data-s10-all-runs>
          <thead>
            <tr>
              <th>Run</th>
              <th>{t('配置', 'Mass')}</th>
              <th>{t('迎角', 'Angle')}</th>
              <th>{t('試験 Pa', 'Test Pa')}</th>
              <th>{t('解析 Pa', 'Model Pa')}</th>
              <th>{t('差', 'Error')}</th>
              <th>{t('解析 Hz', 'Model Hz')}</th>
              <th>{t('測定比', 'Test q/q₀')}</th>
              <th>{t('著者の比', 'Published q/q₀')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const x = r.test,
                d = r.simulation
              return (
                <tr key={x.run} data-current={x.run === c.run || undefined}>
                  <td>
                    <button
                      aria-pressed={x.run === c.run}
                      data-s10-run={x.run}
                      onClick={() => set({ run: x.run, station: -1 })}
                    >
                      {x.run}
                    </button>
                  </td>
                  <td>{x.side}</td>
                  <td>{x.angle}°</td>
                  <td>{show(x.qPa, 1)}</td>
                  <td>{show(midpoint(r), 1)}</td>
                  <td>{r.differencePct == null ? '—' : signed(r.differencePct, 1) + '%'}</td>
                  <td>{show(d.modeHi ? d.checks?.roots[d.modeHi - 1]?.hz : null)}</td>
                  <td>{show(x.annotatedRelativeQ, 3)}</td>
                  <td>{show(x.publishedRelativeQ, 3)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="s10-note">
        {t(
          '解析値は区間中央の動圧です。最後の2列はそれぞれの配置で迎角0°を1とした実験値で、時刻から求めた比と著者の図にある比を分けました。番号で試験を切り替えられます。',
          'Model pressure uses the bracket midpoint. The last two columns normalize each mass configuration by its 0° pressure, first using annotated times and then the published curve. Select a run number to switch.',
        )}
      </p>
    </div>
  )
}

export function Crossings(p: WithRecords) {
  const { data, c, set, t, app } = p
  const r = data.flutter.find((a) => a.test.run === c.run) ?? data.flutter[0]
  const v = r.test,
    d = r.simulation
  const q = midpoint(r)
  const options = data.flutter.filter((a) => a.test.side === v.side)
  const mode = d.modeHi != null ? d.checks?.roots[d.modeHi - 1] : null
  const isLE = v.side === 'LE'
  return (
    <div data-s10-onset={v.run}>
      <p className="s10-lead">
        {t(
          '風速を上げたとき、振動はどこから増幅する？ 動圧ごとに翼の大変形を解き直し、実験で振動が始まった時点と比較します。',
          'As speed rises, where do small oscillations start to grow? The model solves for the deflected wing at each pressure. Compare its change of sign against tunnel annotations.',
        )}
      </p>
      <div className="s10-inputs">
        <div className="s10-knob">
          <span>{t('翼端の重り', 'Tip instruments')}</span>
          <div className="s10-choice">
            {(['TE', 'LE'] as const).map((s) => (
              <button
                key={s}
                data-s10-side={s}
                aria-pressed={v.side === s}
                onClick={() =>
                  set({
                    station: -1,
                    run: data.flutter.find(
                      (x) =>
                        x.test.side === s &&
                        x.test.angle === (s === 'TE' ? Math.min(v.angle, 7) : v.angle),
                    )!.test.run,
                  })
                }
              >
                {s === 'LE' ? t('前縁側', 'Leading edge') : t('後縁側', 'Trailing edge')}
              </button>
            ))}
          </div>
        </div>
        <div className="s10-knob">
          <span>{t('翼根迎角', 'Root angle')}</span>
          <div className="s10-choice">
            {options.map(({ test: x }) => (
              <button
                data-s10-angle={x.angle}
                key={x.run}
                aria-pressed={x.run === v.run}
                onClick={() => set({ run: x.run, station: -1 })}
              >
                {x.angle}°
              </button>
            ))}
          </div>
        </div>
        <span className="s10-note">
          Run {v.run} · {v.side} · 2.25 mm
        </span>
      </div>
      <dl className="s10-numbers">
        <div>
          <dt>{t('記録から求めた動圧', 'Test reference')}</dt>
          <dd data-s10-number="0">{show(v.qPa, 1)} Pa</dd>
        </div>
        <div>
          <dt>{t('解析の区間中央', 'Model midpoint')}</dt>
          <dd data-s10-number="1">{q == null ? '—' : show(q, 1) + ' Pa'}</dd>
        </div>
        <div>
          <dt>{t('動圧の差', 'Pressure error')}</dt>
          <dd data-s10-number="2">
            {r.differencePct == null ? '—' : signed(r.differencePct, 1) + '%'}
          </dd>
        </div>
        <div>
          <dt>{t('増幅したモード', 'Growing mode')}</dt>
          <dd data-s10-number="3">
            {mode ? d.modeHi + t('次 · ', ' · ') + show(mode.hz) + ' Hz' : '—'}
          </dd>
        </div>
      </dl>
      <div className="s10-grid" key={v.run}>
        <div>
          {d.centersM && mode?.shape ? (
            <ModeCycle p={p} reference={d.centersM} shape={mode.shape} hz={mode.hz} />
          ) : (
            <p className="s10-caution">
              {t(
                'この範囲では追跡した3つのモードで符号が変わる区間を確定できません。',
                'No verified sign change among the three tracked branches in this search.',
              )}
            </p>
          )}
          {d.hiPa != null && (
            <p className="s10-run" data-s10-interval>
              {t('符号が変わる区間', 'Sign change')} {show(d.loPa)} – {show(d.hiPa)} Pa ·{' '}
              {t('両端での振動形の一致度', 'Shape MAC across bracket')} {show(d.agreement, 5)}
            </p>
          )}
        </div>
        <TracePlot r={r} p={p} />
      </div>
      <div className="s10-inset">
        <Readings r={r} t={t} />
        <Checks r={r} t={t} />
      </div>
      <div className="s10-view-actions">
        <button data-s10-signals onClick={() => set({ view: 'signals', run: v.run })}>
          {t('この試験のセンサー信号を解析', 'Inspect sensors from this run')}
          <ArrowRight size={15} />
        </button>
      </div>
      <Overview p={p} />
      <p className="s10-caution">
        {t(
          '3つの局所モードを調べる試算です。調べた点の間に別の不安定領域がある可能性もあります。飛行の可否や安全な風速は決められません。',
          'A three-branch local study can miss an instability between stations or on a different mode. It cannot determine a safe operating speed.',
        )}
      </p>
      <details className="s10-audit">
        <summary>
          {t('仮定・検証・Pythonでの再計算', 'Assumptions, checks and Python reproduction')}
        </summary>
        <p>
          {t(
            '2.25 mmの桁、密度1.225 kg/m³、公称迎角で、実験の開始動圧を探索に使わずに解きます。各動圧で39,798自由度の幾何学的非線形FEMと渦格子法を連成し、変形後の24モードに非定常空気力を加えます。',
            'The search uses the 2.25 mm spar, 1.225 kg/m³ density and nominal incidence. No measured onset enters the solver. A nonlinear 39,798-DOF structure and vortex lattice equilibrate at each pressure. Unsteady loads act on 24 tangent modes.',
          )}
        </p>
        <p>
          {t(
            '構造減衰ゼロで、成長率の最大値が負から正に変わる最初の区間を5 Pa以下に絞ります。両端で振動形と振動数を確認し、モードが未追跡の場合は判定を保留します。',
            'With zero structural damping, refine the first sampled change in maximum growth to within 5 Pa. The two endpoints must agree in shape and frequency. An unresolved pole blocks a crossing.',
          )}
          {mode && (
            <>
              {' '}
              {t('上端での固有値方程式の相対残差', 'Upper-end direct residual')}{' '}
              {sci(mode.residual)}.
            </>
          )}
        </p>
        <p>
          {t(
            '各区間でのスペクトルの最大ピークは、振動数の参考値です。',
            'The largest peaks inside the annotated windows are descriptive only.',
          )}{' '}
          {names(t)[0]} {show(v.camera?.peakHz)} Hz · {names(t)[2]} {show(v.strain?.peakHz)} Hz.
        </p>
        <code>
          python -m {app.toLowerCase()}.creative.volume.s10.boundary sweep-{v.run} --configuration{' '}
          {v.side} --angle {v.angle}
        </code>
      </details>
      {isLE && v.angle === 10 && (
        <div className="s10-view-actions">
          <button onClick={() => set({ view: 'motion' })}>
            {t('別試験の持続振動を見る', 'Replay a separate oscillation test')}
            <ArrowRight size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
