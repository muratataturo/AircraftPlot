import { Download } from 'lucide-react'
import { bounds, Plot } from './Plots'
import { show, signed, type Panel } from './data'
import type { Pair } from './tracks3d'

type Comparison = { p: Panel; opt: Pair }
export function OpticalSummary({ p, opt }: Comparison) {
  const { t, c, row, set } = p
  const { active: x, from, others, kept } = opt
  const j = c.axis
  const channel = ['X', 'Y', 'Z'][j]
  const label = t('翼根からの距離', 'Span station') + ' (mm)'
  const quantity = t('変位の変化', 'Change in displacement')
  const measure = t('計測', 'Optical')
  const coupling = t('連成', 'Coupled')
  const rows = (['coupled', 'measured', 'linear'] as const).flatMap((k, i) =>
    (!c.linear && i === 2) || (c.residual && i === 1)
      ? []
      : [
          {
            label: [coupling, measure, t('線形', 'Linear')][i],
            color: ['#007370', '#b04c00', '#526586'][i],
            only: true,
            dots: i === 1 || (i === 2 && c.residual),
            values: kept.map((v) => ({
              x: v.y,
              y: v[k][j] - (c.residual ? v.measured[j] : 0),
              id: String(v.i),
            })),
          },
        ],
  )
  const component = t('解析 − 計測', 'Model − optical')
  const readout = c.residual ? component : quantity
  const gap = Math.max(x.m.maxStep, x.v.maxStep)
  const repeat = Math.max(x.m.repeatRate, x.v.repeatRate)
  return (
    <div className="s10-marker-chart">
      <div className="s10-inputs">
        <label className="s10-knob">
          <span>{t('比較元の風速', 'From')}</span>
          <select
            data-s10-origin
            value={from.nominalMps}
            onChange={(e) => set({ origin: Number(e.target.value) })}
          >
            {others.map((r) => (
              <option key={r.id} value={r.nominalMps}>
                {r.nominalMps} m/s
              </option>
            ))}
          </select>
        </label>
        <b>→ {row.nominalMps} m/s</b>
        <div role="group" aria-label={t('方向', 'Direction')} className="s10-choice">
          {['X', 'Y', 'Z'].map((v, i) => (
            <button
              key={v}
              data-s10-axis={i}
              aria-pressed={i === j}
              onClick={() => set({ axis: i })}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <h3>
        {readout} · {channel} (mm)
      </h3>
      <Plot
        x={{ lo: 0, hi: 570, ticks: [0, 100, 200, 300, 400, 500] }}
        y={bounds([0, ...rows.flatMap((r) => r.values.map((a) => a.y))])}
        rows={rows}
        label={label}
        desc={readout}
        id={String(x.i)}
        choose={(s) => set({ marker: Number(s) })}
      />
      <div className="s10-checks">
        <label className="s10-check">
          <input
            type="checkbox"
            checked={c.residual}
            data-s10-errors
            onChange={(e) => set({ residual: e.target.checked })}
          />
          {t('誤差を表示', 'Show error')}
        </label>
        <label className="s10-check">
          <input
            type="checkbox"
            checked={c.linear}
            data-s10-linear
            onChange={(e) => set({ linear: e.target.checked })}
          />
          {t('線形解を追加', 'Add linear solve')}
        </label>
      </div>
      <div className="s10-marker-control">
        <label className="s10-knob">
          <span>{t('地上試験の点', 'Ground ID')}</span>
          <select
            data-s10-optical-marker
            value={x.i}
            onChange={(e) => set({ marker: Number(e.target.value) })}
          >
            {kept.map((v) => (
              <option key={v.i} value={v.i}>
                {'G' + String(v.i + 1).padStart(2, '0')} · {show(v.y, 1)} mm
              </option>
            ))}
          </select>
        </label>
        <button data-s10-max-error onClick={() => set({ marker: opt.worst.i })}>
          {t('3D誤差が最大の点', 'Largest 3D error')}
        </button>
      </div>
      <div className="s10-table-wrap">
        <table className="s10-table" data-s10-axes>
          <thead>
            <tr>
              <th>mm</th>
              <th>{measure}</th>
              <th>{coupling}</th>
              <th>{t('差', 'Error')}</th>
              <th>{t('線形', 'Linear')}</th>
            </tr>
          </thead>
          <tbody>
            {['X', 'Y', 'Z'].map((v, k) => (
              <tr key={v} data-current={j === k || undefined}>
                <th>{v}</th>
                <td>{show(x.measured[k], 3)}</td>
                <td>{show(x.coupled[k], 3)}</td>
                <td>{signed(x.e[k], 3)}</td>
                <td>{show(x.linear[k], 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="s10-note">
        {t('カメラ番号', 'Camera tracks')} {x.v.track + 1} → {x.m.track + 1} ·{' '}
        {t('節点までの距離', 'FE offset')} {show(x.extension * 1000)} mm · {t('3D誤差', '3D error')}{' '}
        {show(x.err)} mm.
      </p>
      {!x.guarded && (
        <p className="s10-caution" data-s10-jump>
          {t('2試験のうち大きい値', 'Larger value across both tests')} ·{' '}
          {t('1コマの移動距離', 'Step')} {show(1000 * gap)} mm ·{' '}
          {t('同じ座標の繰り返し', 'Repeated')} {show(100 * repeat)}%.
        </p>
      )}
    </div>
  )
}

export function OpticalChecks({ p, opt }: Comparison) {
  const { t, c, set, row } = p
  const { from, kept, scores } = opt
  const label = t('変位差の比較', 'Displacement increments')
  const saveURL = './s10/optical.csv'
  const policies = [
    ['all', t('対応した全点', 'All matched points')],
    ['guarded', t('飛び・反復を除外', 'Exclude jumps and repeats')],
    ['near', t('さらに節点まで15 mm以内', 'Also require ≤ 15 mm FE offset')],
  ] as const
  return (
    <div className="s10-marker-options">
      <p className="s10-note">
        {t(
          '白丸は、比較元の解析位置に実測した変化量を足した点です。青い四角は連成解析の位置です。黄色の点は記録の飛びや反復を含みます。',
          'White circles add the measured change to the modeled starting position. Blue squares show coupled predictions. Yellow points have jumps or repeats.',
        )}
      </p>
      <label className="s10-knob">
        <span>{t('使う点', 'Include')}</span>
        <select
          data-s10-optical-policy
          value={c.quality}
          onChange={(e) => set({ quality: e.target.value as typeof c.quality })}
        >
          {policies.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <h3>
        {label} · {from.nominalMps} → {row.nominalMps} m/s
      </h3>
      <div className="s10-reading" data-s10-pair-errors>
        <span>
          {t('計測点', 'Points')}
          <b>{kept.length} / 29</b>
        </span>
        <span>
          {t('連成 RMS', 'Coupled RMS')}
          <b>{show(opt.rms)} mm</b>
        </span>
        <span>
          {t('線形 RMS', 'Linear RMS')}
          <b>{show(opt.linear)} mm</b>
        </span>
      </div>
      <p className="s10-note" data-s10-optical-global>
        {t('全29条件を同じ迎角の20 m/sと比較', '29 cases relative to 20 m/s at each incidence')}
        {' · '}
        {scores.count}
        {t('組', ' pairs')} · {t('連成', 'Coupled')} {show(scores.coupled.rms[3])} mm /{' '}
        {t('線形', 'Linear')} {show(scores.linear.rms[3])} mm.
      </p>
      <details className="s10-audit">
        <summary>{t('座標の合わせ方と除外条件', 'Registration and exclusion rules')}</summary>
        <p>
          {t(
            '35試験のカメラ座標を時間平均し、実測した翼根迎角を戻して翼根3点の重心を合わせます。翼弦方向と翼根からの半径を使い、地上試験の点を探します。対応付けに解析変位は使いません。',
            'Average positions over each test, undo the measured root angle and align three root centroids. Match by chord coordinate and radial distance to ground-test markers. Predictions do not enter registration.',
          )}
        </p>
        <p>
          {t(
            '両試験で全コマに値があり、固定値でなく、距離15 mm未満、次の候補より5 mm超近い点を使います。重複と翼根3点は除きます。非線形解は最寄りの節点からの剛体回転を含みます。',
            'Both tracks must be complete and nonconstant. The nearest match must be closer than 15 mm and beat the next by more than 5 mm. Remove duplicates and root points. The coupled prediction rotates each offset from its nearest node.',
          )}
        </p>
        <p>
          {t(
            '各試験で1コマ5 mm超の移動や1%超の反復がある点を除外する設定です。RMSは同じ計測点で得た変位差の誤差を3方向で二乗和し、点ごとに平均して平方根を取ります。',
            'The optional filter drops tracks with a step over 5 mm or more than 1% repeated positions in either test. RMS is the square root of the mean squared 3D error in changes of position.',
          )}
        </p>
        <p>
          {t(
            '異なる風速の平均位置を比較しています。時刻ごとの変形や、無風時からの絶対変位の測定ではありません。',
            'Each pair compares mean positions at different speeds. The measurements do not establish absolute displacement from rest.',
          )}
        </p>
      </details>
      <div className="s10-files">
        <a download href={saveURL}>
          <Download size={14} />
          {t('20 m/sからの変化', 'Changes from 20 m/s')} CSV
        </a>
        <a download href="./s10/optical.json">
          <Download size={14} />
          {t('全35条件', '35 cases')} JSON
        </a>
        {from.nominalMps !== 20 && row.nominalMps !== 20 && (
          <button onClick={() => set({ origin: 20 })}>
            {t('20 m/sに戻す', 'Use 20 m/s baseline')}
          </button>
        )}
      </div>
    </div>
  )
}
