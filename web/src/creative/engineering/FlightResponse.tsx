import { useEffect, useRef, useState } from 'react'
import { Download, Play, Square } from 'lucide-react'
import { download } from '../../common'
import type { T } from '../types'
import { SolidPlane } from '../volume/SolidPlane'
import { saveVTK } from '../volume/export'
import { studyName } from '../volume/viscous'
import { matches, response, type ResponseCase } from './cruiseResponse'
import { Stats } from './Pieces'
import { fmt, legLabel } from './format'
import type { Source, Options, Output } from './flightHeat'

type Props = {
  source: Source
  data: Output
  bc: Options
  t: T
  ends: { frame: number; leg: number; seconds: number }[]
  select: (i: number) => void
}
export function FlightResponse({ source, data, bc, t, ends, select }: Props) {
  const catalog = matches(source, data)
  const cruise = (i: number) => source.legs[ends[i].leg].kind === 'cruise'
  const replay = data.frames.findIndex((f) => f.index === data.request.keepStep)
  const [frame, setFrame] = useState(
    replay > 0
      ? replay
      : ends[
          Math.max(
            0,
            ends.findIndex((_, i) => cruise(i)),
          )
        ].frame,
  )
  const row = data.trace[data.frames[frame].index]
  const leg = row.leg
  const index = ends.findIndex((end) => end.frame === frame)
  const canFly = index >= 0 && cruise(index)
  const [key, choose] = useState<string>((replay < 1 && canFly && catalog[0]?.id) || 'thermal')
  const [custom, setFile] = useState<File>()
  const [expansion, setExpansion] = useState(true)
  const [out, show] = useState<ResponseCase>()
  const [busy, wait] = useState(false)
  const [issue, warn] = useState('')
  const run = useRef<AbortController | null>(null)
  useEffect(() => () => run.current?.abort(), [])
  const reset = () => {
    run.current?.abort()
    wait(false)
    show(undefined)
    warn('')
  }
  const changeFrame = (next: number) => {
    reset()
    setFrame(next)
    if (!ends.some((v, i) => v.frame === next && cruise(i))) choose('thermal')
    select(next)
  }
  const E = source.s.youngGpa
  const alpha = expansion ? source.s.alphaMicro : 0
  const local = key === 'local'
  const free = key === 'thermal'
  const label = (i: number) => legLabel(source.legs[i].kind, t, i)
  const solve = async () => {
    if (local && !custom) return
    reset()
    const controller = new AbortController()
    run.current = controller
    select(frame)
    wait(true)
    try {
      const r = await response(
        source,
        data,
        bc,
        leg,
        free ? null : local ? custom! : key,
        controller.signal,
        E,
        alpha,
        frame,
      )
      if (!controller.signal.aborted) show(r)
    } catch (e) {
      if (!controller.signal.aborted) warn(e instanceof Error ? e.message : 'geometry')
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  const a = out?.result.stats
  return (
    <div className="en-response" data-flight-response>
      <h4>{t('時刻を選んで応力と変位を求める', 'Stress and deformation at a selected time')}</h4>
      <p>
        {free
          ? t(
              '空力荷重をゼロにして、機体の温度差が生む応力と自由な熱膨張を3D非線形FEMで求めます。電池を含む重心を基準にします。',
              'Compute thermal stress and free expansion with zero aerodynamic load in the nonlinear 3D solid. Motion is relative to the center of mass, including the battery.',
            )
          : t(
              '巡航時の圧力・摩擦・粘性法線応力を固定して、電池の質量分布と温度場を3D非線形FEMに渡します。',
              'Hold cruise pressure, skin friction and normal viscous stress fixed. Apply the pack mass distribution and thermal field to the 3D nonlinear solid.',
            )}
      </p>
      <div className="en-flight-inputs">
        <label>
          {t('終了時点', 'Segment end')}
          <select
            data-response-segment
            value={index}
            onChange={(e) => changeFrame(ends[Number(e.target.value)].frame)}
          >
            {index < 0 && (
              <option value="-1" disabled>
                {t('区間内', 'Within segment')} · {fmt(row.seconds, 2)} s
              </option>
            )}
            {ends.map((v, i) => (
              <option key={v.leg} value={i}>
                {label(v.leg)} · {fmt(v.seconds, 1)} s
              </option>
            ))}
          </select>
        </label>
        <label className="en-free-time">
          <span data-response-time>
            {label(leg)} · {fmt(row.seconds, 2)} s · {fmt(row.cellC, 3)} °C
          </span>
          <input
            type="range"
            min={1}
            max={data.frames.length - 1}
            step={1}
            value={frame}
            aria-label={t('機体温度を渡す時刻', 'Thermal response time')}
            data-response-time-step
            onChange={(e) => changeFrame(Number(e.target.value))}
          />
        </label>
        <label>
          {t('空力荷重', 'Aerodynamic loads')}
          <select
            data-flight-wall
            value={key}
            onChange={(e) => {
              reset()
              choose(e.target.value)
            }}
          >
            <option value="thermal">{t('なし・熱のみ', 'None, thermal only')}</option>
            {canFly &&
              catalog.map((c) => (
                <option key={c.id} value={c.id}>
                  {studyName(c, t)} · α {c.angle}°
                </option>
              ))}
            {canFly && <option value="local">{t('手元の解析結果', 'Local result')}</option>}
          </select>
        </label>
        {local && (
          <label>
            {t('同じ格子・巡航条件でのSU2計算結果', 'SU2 result for this mesh and cruise state')} ·
            loads.json
            <input
              data-response-file
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                reset()
                setFile(e.target.files?.[0])
              }}
            />
            {custom && <span>{custom.name}</span>}
          </label>
        )}
        <label>
          {t('熱膨張', 'Thermal expansion')}
          <select
            data-response-expansion
            value={Number(expansion)}
            onChange={(e) => {
              reset()
              setExpansion(e.target.value === '1')
            }}
          >
            <option value="1">α = {source.s.alphaMicro} µm/(m·K)</option>
            <option value="0">{t('熱ひずみなし', 'No thermal strain')}</option>
          </select>
        </label>
      </div>
      <div className="en-flight-tools">
        {busy ? (
          <button type="button" onClick={reset}>
            <Square size={13} />
            {t('停止', 'Stop')}
          </button>
        ) : (
          <button
            type="button"
            data-run-response
            onClick={() => void solve()}
            disabled={local && !custom}
          >
            <Play size={13} />
            {free
              ? t('熱変形を計算', 'Solve thermal deformation')
              : t('巡航終了時のFEMを実行', 'Run cruise-end FEM')}
          </button>
        )}
        <span>
          {source.pack.series}S × {source.pack.parallel}P · {fmt(source.pack.kg, 2)} kg · E {E} GPa
          · ν 0.3 · {t('無応力温度', 'Stress-free at')} {source.s.initialC} °C
        </span>
      </div>
      {issue && (
        <p role="alert">
          {issue === 'solve'
            ? t(
                '静的な釣り合いを確認できません。荷重と電池の配置を確認してください。',
                'Static equilibrium failed. Check loads and battery placement.',
              )
            : issue === 'cruise'
              ? t(
                  '同じ巡航速度・高度の収束済みRANS荷重を選んでください。',
                  'Select a converged RANS result at this cruise speed and altitude.',
                )
              : issue === 'fetch'
                ? t('荷重の通信に失敗しました。', 'Could not download the wall loads.')
                : free
                  ? t(
                      '温度場と構造格子を確認できません。過渡熱解析を計算し直してください。',
                      'Could not match the temperature field to the grid. Repeat the transient solve.',
                    )
                  : t(
                      '機体形状・格子・荷重の一致を確認できません。対応する loads.json を選んでください。',
                      'Check the geometry and mesh. Select the matching loads.json.',
                    )}
        </p>
      )}
      {a && out && (
        <div data-response-ready>
          <Stats
            items={[
              [t('最大変位', 'Max displacement'), a.maxDispMm, 'mm', false, 5],
              [t('ミーゼス応力最大', 'Peak von Mises'), a.maxMisesMPa, 'MPa', false, 5],
              [t('体積基準の応力 P99', 'Volume P99 stress'), a.misesP99MPa, 'MPa', false, 5],
              [t('セル群温度', 'Cell temperature'), row.cellC, '°C', false, 3],
              [t('機体最高温度', 'Peak solid temperature'), a.maxC, '°C', false, 3],
              [t('相対残差', 'Relative residual'), a.relative.toExponential(2)],
            ]}
          />
          <p>
            {label(leg)} · {fmt(out.info.seconds, 2)} s ·{' '}
            {free ? (
              t('熱のみ', 'Thermal only')
            ) : (
              <>
                M {fmt(a.solverMach, 4)} · α {out.info.settings.angle}° · β{' '}
                {out.info.settings.sideslip}° · {fmt(a.solverDynamicPa, 2)} Pa
              </>
            )}{' '}
            · TET4 × {a.solidCells.toLocaleString('en-US')} · min J {fmt(a.minJ, 6)}
          </p>
          <SolidPlane id="cruise-end" scene={out.result} result={out.result} t={t} />
          <div className="en-flight-tools">
            {(['solid', 'skin'] as const)
              .filter((k) => !free || k === 'solid')
              .map((k) => (
                <button
                  type="button"
                  key={k}
                  data-response-vtk={k}
                  onClick={() => saveVTK('response', out.result, k)}
                >
                  <Download size={13} />
                  {k === 'solid' ? t('構造', 'Solid') : t('表面', 'Surface')} VTK
                </button>
              ))}
            <button
              type="button"
              data-response-json
              onClick={() =>
                download(
                  new Blob([JSON.stringify(out.info, null, 2)], { type: 'application/json' }),
                  'response.json',
                )
              }
            >
              JSON
            </button>
          </div>
        </div>
      )}
      <p className="en-flight-note">
        {free
          ? t(
              '選んだ時刻を独立に解く静的な計算です。機体の拘束と飛行中の振動は含みません。巡航終了時には同じ格子の空力荷重も加えられます。',
              'Each recorded time is an independent static solve on a free body. Flight vibrations are omitted. At the end of cruise you can also apply loads from a matching wall.',
            )
          : t(
              '慣性リリーフを使った準静的な1時刻の計算です。荷重を3段階で加えます。温度は区間終了時の値で、変形後の流れや飛行中の振動は再計算しません。',
              'This is a quasi-static snapshot with inertia relief and three load increments. It uses the temperature at the end of the segment. The flow stays fixed and flight vibrations are omitted.',
            )}
      </p>
    </div>
  )
}
