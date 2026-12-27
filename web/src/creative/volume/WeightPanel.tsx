import { Download, Scale, Square } from 'lucide-react'
import { csv, download } from '../../common'
import type { T } from '../types'
import type { Grid, Conditions } from './euler'
import { SolidSetup } from './SolidSetup'
import type { Setup } from './structure'
import {
  goal,
  validBracket,
  type Bracket,
  type Search,
  type Progress,
  type WeightPoint,
} from './weight'
import { LiftTrace, traceStatus } from './LiftTrace'
import './weight.css'

type Props = {
  t: T
  grid: Grid
  s: Conditions
  setup: Setup
  configure: (s: Setup) => void
  p: Bracket
  change: (p: Bracket) => void
  search?: Search
  active?: Progress
  busy: boolean
  valid: boolean
  begin: () => void
  stop: () => void
  reset: () => void
}

export function WeightPanel({
  t,
  grid,
  s,
  setup,
  configure,
  p,
  change,
  search,
  active,
  busy,
  valid,
  begin,
  stop,
  reset,
}: Props) {
  const scale = goal(grid, s, setup.structure.inertiaKg)
  const matched = search?.state === 'matched'
  const enabled = valid && validBracket(p) && scale.targetCL > 0 && Number.isFinite(scale.targetCL)
  function field(k: keyof Bracket, label: string, min: number, max: number) {
    return (
      <label>
        {label}
        <input
          data-wt-field={k}
          type="number"
          step={k === 'trials' ? 1 : 'any'}
          min={min}
          max={max}
          required
          value={Number.isNaN(p[k]) ? '' : p[k]}
          aria-invalid={
            !(p[k] >= min && p[k] <= max) ||
            (k === 'trials' && !Number.isInteger(p[k])) ||
            ((k === 'upper' || k === 'lower') && !(p.lower < p.upper))
          }
          onChange={(e) => change({ ...p, [k]: e.currentTarget.valueAsNumber })}
        />
      </label>
    )
  }
  function save() {
    if (!search?.points.length) return
    const keys = Object.keys(search.points[0]) as (keyof WeightPoint)[]
    csv([keys, ...search.points.map((r) => keys.map((k) => String(r[k] ?? '')))], 'balance.csv')
  }
  const selected = search?.selected != null ? search.points[search.selected] : undefined
  return (
    <section
      aria-label={t('揚力と重量', 'Lift and weight')}
      className="el-static wt-panel"
      data-weight={search?.state ?? (busy ? 'loading' : 'ready')}
    >
      <div className="el-flex">
        <b>
          <Scale />
          {t('揚力を重量に合わせる', 'Match lift to weight')}
        </b>
        <span>{t('自由支持', 'Inertia relief')} · Euler ↔ TET4</span>
      </div>
      <p>
        {t(
          '迎角を変えるたび、元の形から流れと非線形変形を解き直します。静圧とマッハ数は固定です。格子によっては数分以上かかります。',
          'Each incidence starts on the original airframe. The flow and nonlinear structure converge together at fixed pressure and Mach. This can take several minutes.',
        )}
      </p>
      <div className="wt-metrics">
        <div>
          <small>{t('重量', 'Weight')} · N</small>
          <strong>{Number.isFinite(scale.weightN) ? scale.weightN.toFixed(2) : '–'}</strong>
        </div>
        <div>
          <small>{t('目標 CL', 'Target CL')}</small>
          <strong data-wt-target>
            {scale.targetCL > 0 && Number.isFinite(scale.targetCL)
              ? scale.targetCL.toFixed(6)
              : '–'}
          </strong>
        </div>
        <div>
          <small>{t('採用した迎角', 'Matched angle')}</small>
          <strong data-wt-answer>{selected ? selected.angle.toFixed(5) + '°' : '–'}</strong>
        </div>
        <div>
          <small>{t('揚力 − 重量', 'Lift − weight')} · N</small>
          <strong>{selected?.deltaN.toPrecision(5) ?? '–'}</strong>
        </div>
      </div>
      {search && (
        <>
          <p role="status" data-wt-status>
            {traceStatus(t, search.state)}
            {active && (
              <>
                {' '}
                · {active.index + 1} / {p.trials} · α {active.angle}° ·{' '}
                {active.phase === 'flow'
                  ? 'Euler'
                  : active.phase === 'solid'
                    ? 'FEM'
                    : t('格子移動', 'Mesh motion')}{' '}
                {active.step}
                {active.inner ? ' / ' + active.inner : ''}
              </>
            )}
          </p>
          <LiftTrace t={t} s={search} />
          {search.points.length > 0 && (
            <div className="el-outputs">
              <button
                type="button"
                data-wt-json
                onClick={() =>
                  download(
                    new Blob([JSON.stringify(search, null, 2)], { type: 'application/json' }),
                    'balance.json',
                  )
                }
              >
                <Download /> JSON
              </button>
              <button type="button" data-wt-csv onClick={save}>
                <Download /> CSV
              </button>
              {matched && (
                <button type="button" data-wt-reset onClick={reset}>
                  {t('条件を調整', 'Edit search')}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {busy ? (
        <button type="button" data-wt-stop onClick={stop}>
          <Square />
          {t('探索を停止', 'Stop search')}
        </button>
      ) : (
        !matched && (
          <>
            <div className="el-setup">
              <div className="el-parameters">
                {field('lower', t('迎角の下限 °', 'Lower angle °'), -15, 15)}
                {field('upper', t('迎角の上限 °', 'Upper angle °'), -15, 15)}
                {field('tolerancePct', t('揚力の許容差 %', 'Lift tolerance %'), 0.001, 5)}
                {field('trials', t('最大試行数', 'Maximum trials'), 2, 16)}
              </div>
            </div>
            {!validBracket(p) && (
              <p className="el-gap">
                {t(
                  '下限を上限より小さくし、迎角 ±15°、許容差 0.001〜5%、試行数 2〜16 の範囲にしてください。',
                  'Use an increasing range within ±15°, tolerance 0.001–5% and 2–16 trials.',
                )}
              </p>
            )}
            {!(scale.massKg > 0) && (
              <p className="el-gap">
                {t('正の総質量を kg で指定してください。', 'Provide a positive gross mass in kg.')}
              </p>
            )}
            <SolidSetup
              t={t}
              match
              setup={setup}
              configure={configure}
              begin={begin}
              stale={!enabled}
            />
          </>
        )
      )}
      <p className="el-gap">
        {t(
          '揚力だけを合わせます。推力と舵角は調整しません。粗い格子では圧力抗力と必要迎角が大きく変わるため、格子を変えて比較してください。',
          'Only lift is matched. Thrust and controls stay unchanged. Pressure drag and incidence can be very sensitive to the grid. Compare several resolutions.',
        )}
      </p>
    </section>
  )
}
