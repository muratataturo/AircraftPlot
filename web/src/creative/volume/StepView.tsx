import { useMemo, useState, useCallback, useEffect } from 'react'
import { Download } from 'lucide-react'
import { download } from '../../common'
import type { Design, T } from '../types'
import type { Demo } from './stl'
import type { Result, Inputs } from './inputs'
import type { Scene } from './surface'
import { SolidPlane } from './SolidPlane'
import { SectionPanel } from './SectionChart'
import { Figure, fmt } from './Figure'
import { vtkData } from './export'
import './steps.css'

type Props = {
  id: string
  d: Design
  result: Result | { preview: Scene; settings: Inputs }
  t: T
  demo?: Demo
  localFlow?: import('./fieldImport').LocalField
  triangles?: Float64Array
  onPlot: (plot: string) => void
  initialStep: number
  onStep: (step?: number) => void
}

/** Choose an actual accepted solution. The case export, comparison and load
 * histories always refer to the original solve, never an intermediate preview. */
export function StepView({
  id,
  d,
  result: state,
  t,
  demo,
  localFlow,
  triangles,
  onPlot,
  initialStep,
  onStep,
}: Props) {
  const result = 'preview' in state ? undefined : state
  const path = result?.path
  const last = path?.length ?? 0
  // The solver can finish after the external-pressure preview has mounted.
  // Defer selecting the first frame until its accepted steps are available.
  const [manual, select] = useState<number>()
  const match = path?.findIndex((r) => r.stats.step === initialStep)
  const index = manual ?? (match != null && match >= 0 ? match : last)
  const [structural, show] = useState(true)
  const peak = path?.findIndex((r) => r.stats.loadFactor === 1) ?? -1
  const shown = structural ? path?.[index] : undefined
  const scene = useMemo<Result | undefined>(
    () =>
      shown && result
        ? {
            ...result,
            // The final reaction, stress tensor and volume quantiles do not belong to the selected increment.
            fields: {
              ...result.fields,
              ...shown.fields,
              Reaction: undefined,
              Inertia: undefined,
              J: undefined,
              Stress: undefined,
              SkinStress: undefined,
              SkinStretch: undefined,
            },
            stats: {
              ...result.stats,
              ...shown.stats,
              misesP99MPa: 0,
              skinP99MPa: 0,
            },
          }
        : result,
    [result, shown],
  )
  const displayed = scene ?? ('preview' in state ? state.preview : state)
  const a = displayed.stats
  const end = result?.stats.step ?? 0
  const name = id + (shown ? '-step-' + a.step : '')
  const heightScale = useMemo(
    () =>
      result
        ? Math.max(result.stats.maxDispMm, ...(path ?? []).map((v) => v.stats.maxDispMm))
        : undefined,
    [result, path],
  )
  const visible = !!last && structural
  useEffect(() => onStep(shown?.stats.step), [shown, onStep])
  const pick = useCallback(
    (plot: string) => {
      show(['stress', 'movement', 'plastic', 'membrane'].includes(plot))
      onPlot(plot)
    },
    [onPlot],
  )
  return (
    <>
      <Figure
        id={name}
        triangles={triangles}
        demo={demo}
        localFlow={localFlow}
        scene={displayed}
        onPlot={result ? pick : undefined}
        d={d}
        settings={state.settings}
        t={t}
        maxMovement={heightScale}
      />
      {visible && result && scene && (
        <section
          className="vl-step-path"
          data-load-step={a.step}
          aria-label={t('荷重段階の確認', 'Inspect load steps')}
        >
          <div>
            <strong>
              {t('静的荷重段階', 'Static load step')} {a.step} / {end}
            </strong>
            <span aria-live="polite" data-step-state>
              {result.fields.NodeTemp
                ? t('空気力と熱膨張', 'Aero + thermal')
                : result.settings.mode === 'heat'
                  ? t('熱膨張', 'Thermal expansion')
                  : a.step > result.settings.steps
                    ? t('除荷', 'Unloading')
                    : t('負荷', 'Loading')}{' '}
              {fmt(100 * a.loadFactor, 2)}%{' · '}
              {fmt(a.maxDispMm, 4)} mm · {fmt(a.maxMisesMPa, 4)} MPa
              {scene.fields.Plastic && <> · εᵖ {fmt(a.maxPlasticPct, 5)}%</>}
            </span>
          </div>
          <div>
            <input
              type="range"
              min={0}
              max={last}
              step="1"
              data-step-picker
              aria-label={t('3D表示の荷重段階', '3D load step')}
              aria-valuetext={a.step + ' / ' + end}
              value={index}
              onChange={(event) => select(event.target.valueAsNumber)}
            />
            {peak >= 0 && (
              <button data-step-peak aria-pressed={peak === index} onClick={() => select(peak)}>
                {t('最大荷重', 'Peak load')}
              </button>
            )}
            <button data-step-final aria-pressed={last === index} onClick={() => select(last)}>
              {peak >= 0 ? t('除荷後', 'Unloaded') : t('最終', 'Final')}
            </button>
            <button
              data-step-vtk
              onClick={() => download(vtkData(scene, 'step'), id + '-step-' + a.step + '.vtk')}
            >
              <Download />
              {t('表示段階', 'This step')} VTK
            </button>
          </div>
          <small>
            {last + 1 < end
              ? t(
                  'メモリに合わせて一部の段階を表示します。',
                  'Only selected increments fit in memory. ',
                )
              : ''}
            {t(
              '収束した荷重段階を表示します。変形倍率は全段階で共通。色の上限は表示段階ごとに変わります。',
              'Converged static increments share a displacement scale. Color limits follow the selected step.',
            )}
            {shown &&
              t(
                ' 3D・断面と表示段階VTKのみが切り替わります。集計と通常の出力は最終結果です。',
                ' Only the 3D view, sections and this step’s VTK change. Summary and standard exports keep the final result.',
              )}
          </small>
        </section>
      )}
      {result?.solidState === 'converged' && scene && (
        <SolidPlane
          scene={scene}
          t={t}
          id={name}
          result={result}
          choose={visible ? select : undefined}
        />
      )}
      {result?.solidState === 'converged' && scene && result.fields.Tets && (
        <SectionPanel t={t} fields={scene.fields} id={name} step={visible ? a.step : undefined} />
      )}
    </>
  )
}
