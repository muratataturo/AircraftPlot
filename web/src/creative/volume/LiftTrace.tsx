import { useState } from 'react'
import type { T } from '../types'
import type { WeightPoint, Search } from './weight'

const measured = (n: number) =>
  Math.abs(n) < 0.001 && n !== 0
    ? n.toExponential(2)
    : n.toLocaleString('en-US', { maximumSignificantDigits: 6 })
export function traceStatus(t: T, state: Search['state']) {
  return {
    sample: t('探索中', 'Searching'),
    matched: t('揚力が許容差内', 'Lift within tolerance'),
    unbracketed: t(
      '両端で揚力差が同符号です。探索範囲を変えてください。',
      'Same sign at both ends. Adjust the incidence range.',
    ),
    limit: t('回数上限です。採用した解はありません。', 'Trial limit reached without a match.'),
    resolution: t(
      '角度の分解能に達しました。未達です。',
      'Angle resolution reached without a match.',
    ),
    stopped: t('探索を停止しました。', 'Search stopped.'),
    failed: t(
      '連成に失敗したため、この迎角を採用できません。',
      'A trial failed to settle. No point selected.',
    ),
  }[state]
}

export function LiftTrace({ t, s, show = true }: { t: T; s: Search; show?: boolean }) {
  const [extended, expand] = useState(false)
  const { points, target, selected } = s
  if (!points.length) return null
  const chosen = selected === null ? undefined : points[selected]
  const lo = Math.min(target.targetCL, ...points.map((p) => p.cl))
  const hi = Math.max(target.targetCL, ...points.map((p) => p.cl))
  const x = (a: number) => 46 + (370 * (a - target.lower)) / (target.upper - target.lower)
  const y = (v: number) => 132 - (103 * (v - lo)) / Math.max(hi - lo, 1e-6)
  const y0 = y(target.targetCL)
  const order = [...points].sort((a, b) => a.angle - b.angle)
  return (
    <>
      <svg
        className="wt-trace"
        viewBox="0 0 460 169"
        role="img"
        aria-label={t(
          '各迎角での揚力係数と目標値',
          'Computed lift coefficient at each incidence and target',
        )}
      >
        <path stroke="currentColor" opacity=".3" fill="none" d="M46,18 V143 H416" />
        <text x={5} y={13}>
          CL
        </text>
        <text x={455} y={161} textAnchor="end">
          α
        </text>
        <text x={40} y={33} textAnchor="end">
          {hi.toFixed(2)}
        </text>
        <text x={40} y={136} textAnchor="end">
          {lo.toFixed(2)}
        </text>
        <text x={46} y={162} textAnchor="middle">
          {target.lower}°
        </text>
        <text x={416} y={162} textAnchor="middle">
          {target.upper}°
        </text>
        <path
          d={'M46,' + y0 + ' H416'}
          fill="none"
          stroke="#bc621c"
          strokeDasharray="6 4"
          strokeWidth={1.5}
        />
        <text fill="#a55719" x={231} y={y0 < 63 ? 122 : 18} textAnchor="middle">
          {t('目標', 'Target')} {target.targetCL.toFixed(5)}
        </text>
        <polyline
          points={order.map((r) => x(r.angle) + ',' + y(r.cl)).join(' ')}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeOpacity=".55"
        />
        {points.map((p) => (
          <circle
            key={p.index}
            r={p === chosen ? 5 : 3.5}
            fill="var(--accent)"
            stroke="var(--paper)"
            strokeWidth={1.3}
            cx={x(p.angle)}
            cy={y(p.cl)}
          >
            <title>
              {p.angle}° · CL {p.cl.toFixed(6)}
            </title>
          </circle>
        ))}
        {chosen && (
          <circle r={8} fill="none" stroke="var(--accent)" cx={x(chosen.angle)} cy={y(chosen.cl)} />
        )}
      </svg>
      <div className="wt-caption">
        <b>{t('試行ごとの揚力', 'Lift by trial')}</b>
        <button
          type="button"
          data-wt-more
          aria-expanded={extended}
          onClick={() => expand(!extended)}
        >
          {extended ? t('揚力のみ', 'Lift only') : t('変位・応力も表示', 'Show more fields')}
        </button>
      </div>
      <div className="el-table wt-history" data-extended={extended} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {[
                'α °',
                'CL',
                t('揚力 N', 'Lift N'),
                t('差 N', 'Error N'),
                'Δ %',
                t('最大変位 mm', 'Peak mm'),
                t('応力 MPa', 'Stress MPa'),
                t('圧力 CD', 'Pressure CD'),
                t('重心 My N·m', 'CG My N·m'),
                t('更新', 'Updates'),
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.index} data-wt-choice={p === chosen}>
                <th scope="row">{+p.angle.toFixed(6)}</th>
                <td>{p.cl.toFixed(6)}</td>
                <td>{p.liftN.toFixed(2)}</td>
                <td>{measured(p.deltaN)}</td>
                <td>{(100 * p.relative).toFixed(4)}</td>
                <td>{p.maxDispMm.toFixed(3)}</td>
                <td>{p.maxMisesMPa.toFixed(3)}</td>
                <td>{p.cd.toFixed(5)}</td>
                <td>{measured(p.pitchCgNm)}</td>
                <td>{p.updates}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {show && chosen && <Remaining t={t} p={chosen} />}
    </>
  )
}

export function Remaining({ t, p }: { t: T; p: WeightPoint }) {
  return (
    <div className="el-inertia" data-weight-moment>
      <b>{t('揚力以外の力とモーメント', 'Other forces and moments')}</b>
      <p>
        {t('圧力抗力', 'Pressure drag')} {measured(p.pressureDragN)} N · {t('横力', 'Side force')}{' '}
        {measured(p.sideN)} N · {t('重心まわりのピッチ', 'Pitch about CG')} {measured(p.pitchCgNm)}{' '}
        N·m
      </p>
      {p.cgShiftM !== null && (
        <p>
          {t(
            '空気力と重心高さを固定したとき、ピッチをゼロにする重心の移動量は',
            'With the load and CG height held fixed, zero pitch requires a CG shift of',
          )}{' '}
          Δx = {p.cgShiftM.toPrecision(4)} m
          {t(
            '（下流が正）。質量配置を変える場合は再計算してください。',
            ' (+ downstream). Recompute after changing the mass layout.',
          )}
        </p>
      )}
    </div>
  )
}
