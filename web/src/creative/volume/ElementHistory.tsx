import { Download } from 'lucide-react'
import { csv } from '../../common'
import type { T } from '../types'
import type { Result } from './inputs'

type Props = {
  id: string
  result: Result
  cell: number
  step: number
  choose: (index: number) => void
  t: T
}

function MiniTrace({
  values,
  x,
  steps,
  focus,
  caption,
  unit,
  color,
}: {
  values: number[]
  x: number[]
  steps: number[]
  focus: number
  caption: string
  unit: string
  color: string
}) {
  const max = Math.max(...values)
  const y = (n: number) => 86 - (max ? (80 * n) / max : 0)
  return (
    <div>
      <div>
        <span>{caption}</span>
        <b>
          {+values[focus].toPrecision(6)} {unit}
        </b>
      </div>
      <svg viewBox="0 0 300 96" aria-hidden="true">
        <path
          d="M5 86H295 M5 46H295 M5 6H295"
          stroke="var(--border)"
          strokeWidth=".8"
          fill="none"
        />
        <path
          d={'M' + x[focus] + ' 3V90'}
          stroke="currentColor"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {values.map((v, i) => (
          <g key={i}>
            {i > 0 && (
              <line
                x1={x[i - 1]}
                x2={x[i]}
                y1={y(values[i - 1])}
                y2={y(v)}
                stroke={color}
                strokeWidth="2"
                strokeDasharray={steps[i] - steps[i - 1] > 1 ? '3 4' : undefined}
              />
            )}
            <circle
              cx={x[i]}
              cy={y(v)}
              r={focus === i ? 4.6 : 2.4}
              stroke={focus === i ? 'var(--paper)' : color}
              strokeWidth={focus === i ? 1.5 : 0}
              fill={color}
            />
          </g>
        ))}
      </svg>
      <small>
        0 – {+max.toPrecision(5)} {unit}
      </small>
    </div>
  )
}

/** A fixed element, even when the global maximum moves elsewhere. */
export function ElementHistory({ id, result, cell, step, choose, t }: Props) {
  if (!result.path?.length) return null
  const states = [...result.path, result]
  const focus = states.findIndex((r) => r.stats.step === step)
  if (focus < 0) return null
  const plastic = !!result.fields.Plastic
  const data = states.map((r) => [
    r.stats.step,
    r.stats.loadFactor,
    cell,
    r.fields.Mises![cell],
    ...(plastic ? [r.fields.Plastic![cell]] : []),
  ])
  const steps = data.map((r) => r[0])
  const x = data.map((r) => 5 + (290 * (r[0] - 1)) / (result.stats.step - 1))
  const fields = ['step', 'factor', 'cell', 'mises_MPa', ...(plastic ? ['plastic_pct'] : [])]
  return (
    <section
      className="vl-cell-path"
      data-cell-trace={cell}
      aria-label={t('選択要素の履歴', 'Selected element history')}
    >
      <div className="vl-cut-slider">
        <strong>
          {t('要素', 'Element')} #{cell}
        </strong>
        <span data-cell-stage>
          {t('段階 ', 'Step ')}
          {step}/{result.stats.step} · λ = {+data[focus][1].toPrecision(5)}
        </span>
        <input
          aria-label={t('同じ要素で段階を変更', 'Change step at the same cell')}
          value={focus}
          type="range"
          min="0"
          max={states.length - 1}
          step="1"
          data-cell-slider
          aria-valuetext={step + ' / ' + result.stats.step}
          onChange={(e) => choose(e.target.valueAsNumber)}
        />
        <button data-cell-csv onClick={() => csv([fields, ...data], id + '-element-' + cell)}>
          <Download />
          {t('履歴', 'History')} CSV
        </button>
      </div>
      <div className="vl-cell-graphs">
        <MiniTrace
          values={data.map((d) => d[3])}
          steps={steps}
          x={x}
          focus={focus}
          caption={t('ミーゼス応力', 'von Mises')}
          color="var(--accent)"
          unit="MPa"
        />
        {plastic && (
          <MiniTrace
            values={data.map((d) => d[4])}
            steps={steps}
            x={x}
            focus={focus}
            caption={t('相当塑性ひずみ', 'Plastic strain')}
            color="#cb773e"
            unit="%"
          />
        )}
      </div>
      <small>
        {t(
          '横軸は荷重段階です。スライダーを動かすと、同じ要素を選択したまま全機の表示も切り替わります。',
          'The horizontal axis shows static load steps. Move this slider to keep the element selected as the 3D view changes.',
        )}{' '}
        {states.length < result.stats.step &&
          t(
            '保存した段階だけを掲載し、間の省略を破線で示します。',
            'Only retained states are included. Dashed lines span omitted steps.',
          )}
      </small>
    </section>
  )
}
