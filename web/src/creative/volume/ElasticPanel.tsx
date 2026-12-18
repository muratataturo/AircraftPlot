import { useState } from 'react'
import { ArrowRightLeft, Download, Square } from 'lucide-react'
import { csv, download } from '../../common'
import type { T } from '../types'
import type { Run } from './euler'
import type { Stage, Phase } from './elasticLoop'

export type Outer = {
  base: Run
  steps: Stage[]
  phase?: Phase
  index: number
  young: number
  relaxation: number
}
type Props = {
  t: T
  state: Outer
  stale: boolean
  begin: (e: number, relax: number) => void
  reset: () => void
  stop: () => void
}

export function ElasticPanel({ state, t, begin, stale, reset, stop }: Props) {
  const [young, material] = useState(state.young)
  const [relax, fraction] = useState(1)
  const { steps, base, phase, index } = state
  const active = !!phase
  const last = steps.at(-1)
  const ready = !!last?.settled
  const phaseName =
    phase === 'motion'
      ? t('格子移動', 'Mesh motion')
      : phase === 'solid'
        ? t('非線形FEM', 'Nonlinear FEM')
        : t('圧縮性流れ', 'Euler flow')
  const title = t('変形後の流れを解き直す', 'Recompute flow on the deformed shape')
  function history() {
    if (!last) return
    const keys = Object.keys(last) as (keyof Stage)[]
    csv(
      [keys, ...steps.map((r) => keys.map((k) => (r[k] === null ? '' : String(r[k]))))],
      'coupling.csv',
    )
  }
  function audit() {
    const payload = {
      gridSHA256: base.grid.hash,
      inputs: base.inputs,
      youngGpa: state.young,
      relaxation: state.relaxation,
      structuralModel: 'TET4 neo-Hookean',
      poisson: 0.3,
      mountPct: 42,
      clampPct: 12,
      settled: ready,
      steps,
    }
    download(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
      'coupling.json',
    )
  }
  return (
    <section
      className="el-static"
      aria-label={title}
      data-outer={active ? phase : ready ? 'settled' : steps.length ? 'review' : 'idle'}
    >
      <div className="el-flex">
        <b>
          <ArrowRightLeft />
          {title}
        </b>
        <span>
          {active
            ? index + ' · ' + phaseName
            : ready
              ? t('静的連成が収束', 'Static equilibrium')
              : t('静的空力弾性', 'Static aeroelasticity')}
        </span>
      </div>
      <p>
        {t(
          '中実の機体を変形させ、外側の流体格子を動かして空気力を更新します。最大10回の形状更新を行うため、大きい格子では数分以上かかります。',
          'Nonlinear FEM moves the wall and the surrounding mesh. Up to ten flow updates may take several minutes on larger grids.',
        )}
      </p>
      {!active && !ready && (
        <div className="el-parameters">
          <label>
            {t('ヤング率', 'Young’s modulus')} (GPa)
            <input
              aria-label={t('連成のヤング率', 'Coupled modulus')}
              type="number"
              min=".001"
              max="1000"
              step="any"
              value={Number.isNaN(young) ? '' : young}
              onChange={(e) => material(e.target.valueAsNumber)}
              data-outer-young
            />
          </label>
          <label>
            {t('緩和係数', 'Relaxation')}
            <select
              aria-label={t('緩和係数', 'Relaxation')}
              value={relax}
              onChange={(e) => fraction(+e.target.value)}
            >
              <option value={1}>1</option>
              <option value={0.75}>0.75</option>
              <option value={0.5}>0.5</option>
            </select>
          </label>
          <button
            type="button"
            data-outer-run
            disabled={stale || !(young >= 0.001 && young <= 1000)}
            onClick={() => begin(young, relax)}
          >
            {t('双方向連成を実行', 'Run two-way coupling')}
          </button>
        </div>
      )}
      {active && (
        <button type="button" data-outer-stop onClick={stop}>
          <Square />
          {t('連成を停止', 'Stop coupling')}
        </button>
      )}
      {last && (
        <>
          <p>
            {state.young} GPa · ν = 0.30 · {t('緩和係数', 'Relaxation')} {state.relaxation} ·{' '}
            {t('表面の相対差', 'Wall relative L₂')} {last.relativeL2.toExponential(2)}
          </p>
          <div className="el-table">
            <table>
              <thead>
                <tr>
                  {[
                    t('更新', 'Step'),
                    'CL',
                    'CD',
                    t('最大変位 mm', '|u| mm'),
                    t('最大差 mm', 'Gap mm'),
                    t('応力 MPa', 'σ MPa'),
                    t('最小体積比', 'Min J fluid'),
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {steps.map((r) => (
                  <tr key={r.iteration}>
                    <th scope="row">{r.iteration}</th>
                    <td>{r.cl.toFixed(6)}</td>
                    <td>{r.cd.toFixed(6)}</td>
                    <td>{r.maxDispMm.toFixed(4)}</td>
                    <td>{r.gapMm.toFixed(5)}</td>
                    <td>{r.maxMisesMPa.toFixed(3)}</td>
                    <td>{r.minFluidJ.toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {t(
              '停止条件は最大差0.05 mm以下、相対差10⁻⁴以下、CL・CD・CMyの変化がすべて10⁻⁵以下です。',
              'All limits must hold. Wall gap ≤ 0.05 mm, relative L₂ ≤ 10⁻⁴ and changes in CL, CD and CMy ≤ 10⁻⁵.',
            )}
          </p>
          <div className="el-outputs">
            <button type="button" data-outer-csv onClick={history}>
              <Download />
              CSV
            </button>
            <button type="button" data-outer-audit onClick={audit}>
              <Download />
              JSON
            </button>
            {!active && (
              <button type="button" onClick={reset}>
                {t('変形前の流れに戻る', 'Restore initial flow')}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
