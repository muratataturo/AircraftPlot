import { SolidSetup } from './SolidSetup'
import type { Setup } from './structure'
import { ArrowRightLeft, Download, Square } from 'lucide-react'
import { csv, download } from '../../common'
import type { T } from '../types'
import type { Run } from './euler'
import type { Stage, Phase } from './elasticLoop'

export type Outer = Setup & {
  base: Run
  steps: Stage[]
  phase?: Phase
  index: number
}
type Props = {
  t: T
  state: Outer
  stale: boolean
  setup: Setup
  configure: (s: Setup) => void
  begin: () => void
  reset: () => void
  stop: () => void
}

export function ElasticPanel({ state, t, setup, configure, begin, stale, reset, stop }: Props) {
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
      structure: state.structure,
      support: state.structure.support,
      poisson: state.structure.poisson,
      ...(state.structure.support === 'clamp'
        ? { mountPct: state.structure.mountPct, clampPct: state.structure.clampPct }
        : {}),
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
        <SolidSetup t={t} setup={setup} configure={configure} begin={begin} stale={stale} />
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
            {state.structure.support === 'inertia'
              ? t('慣性リリーフ', 'Inertia relief')
              : t('中央固定', 'Centre clamp')}{' '}
            · {state.young} GPa · ν = {state.structure.poisson} · {t('緩和係数', 'Relaxation')}{' '}
            {state.relaxation} · {t('表面の相対差', 'Wall relative L₂')}{' '}
            {last.relativeL2.toExponential(2)}
          </p>
          {last.skinMassKg !== undefined && (
            <p data-outer-skin>
              {t('密着外板', 'Bonded skin')} {state.structure.skinThicknessMm} mm ·{' '}
              {last.skinMassKg.toFixed(2)} kg · {last.skinMisesMPa?.toFixed(3)} MPa
            </p>
          )}
          {last.inertialMassKg !== undefined && (
            <div className="el-inertia" data-outer-frame>
              <b>{t('機体と共に加速する座標系', 'Accelerating reference frame')}</b>
              <p>
                {t('総質量', 'Mass')} {last.inertialMassKg.toFixed(2)} kg · {t('搭載物', 'Payload')}{' '}
                {last.payloadKg?.toFixed(2)} kg · {t('重心', 'CG')} (
                {[last.cgX, last.cgY, last.cgZ].map((x) => x?.toFixed(3)).join(', ')}) m
              </p>
              <p>
                {t('並進加速度', 'Acceleration')} (
                {[last.accelX, last.accelY, last.accelZ].map((x) => x?.toFixed(4)).join(', ')}) m/s²
                · {t('角加速度', 'Angular acceleration')} (
                {[last.alphaX, last.alphaY, last.alphaZ].map((x) => x?.toExponential(3)).join(', ')}
                ) rad/s²
              </p>
              <p>
                {t('合力・モーメントの残差', 'Force and moment imbalance')}{' '}
                {last.balanceN?.toExponential(2)} N · {last.balanceNm?.toExponential(2)} N·m
              </p>
            </div>
          )}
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
