import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Download, Play, Square, RotateCcw } from 'lucide-react'
import type { Translator } from '../../common'
import type { Result } from '../volume/inputs'
import { format, type Component, type Step } from '../quadratic/model'
import { download } from '../quadratic/Recompute'
import index from '../../generated/quadratic-index.json'
import { readArtifact } from '../artifacts'
import { Compare, Order, planeTable } from './Compare'
import type { Axis, Bounds, Plane, Slice } from './planes'
import type { Analysis, Job, Reply } from './lab'
import { cases, componentOf } from './data'

type Props = { t: Translator; r: Result; lang: string; demo?: string; focus: boolean }
type Track = { axis: Axis; side: -1 | 1; lo: number; hi: number }

function options(b: Bounds) {
  const list: Track[] = []
  const axes: Axis[] = ['y', 'x', 'z']
  for (const axis of axes) {
    const k = 'xyz'.indexOf(axis)
    for (const side of [1, -1] as const) {
      const fixed = side === 1 ? b.fixedHigh[k] : b.fixedLow[k]
      const end = side === 1 ? b.high[k] : b.low[k]
      const margin = 1e-5 * Math.abs(end - fixed)
      if (margin > 1e-10)
        list.push({
          axis,
          side,
          lo: Math.min(end, fixed) + margin,
          hi: Math.max(end, fixed) - margin,
        })
    }
  }
  return list
}
function initial(a: Track, b: Bounds) {
  const i = 'xyz'.indexOf(a.axis)
  const half = (a.side > 0 ? b.high[i] : b.low[i]) / 2
  return a.axis === 'y' && a.lo <= half && half <= a.hi ? half : (a.hi + a.lo) * 0.5
}

function message(error: string, t: Translator) {
  if (error === '-2' || error === 'memory' || error === 'budget')
    return t(
      '計算に使えるメモリの上限を超えました。小さい体積メッシュで試してください。',
      'Mesh exceeds the memory budget. Try a smaller tetrahedral model.',
    )
  if (error === 'body')
    return t(
      '内部節点への荷重があるため、表面荷重として移せません。',
      'Interior nodal loads cannot be transferred as surface tractions.',
    )
  if (error === 'empty' || error === 'station')
    return t(
      'この位置には切断面がありません。別の位置を選んでください。',
      'No cut at this coordinate. Choose another location.',
    )
  if (error === 'solver')
    return t(
      '計算ファイルを確認できません。接続を確認してやり直してください。',
      'Could not verify the solver. Check your connection and retry.',
    )
  return (
    t('10節点の計算を確認できませんでした。', 'Could not verify the TET10 result.') +
    ' (' +
    error +
    ')'
  )
}

function Position({
  t,
  analysis: a,
  peak4,
  plane,
  choose,
  query,
  show,
  waiting,
  err,
}: {
  t: Translator
  analysis: Analysis
  peak4: number
  plane: Plane
  choose: (p: Plane) => void
  query?: Slice
  show: () => void
  waiting: boolean
  err: string
}) {
  const b = a.bounds,
    tracks = options(b)
  const index = tracks.findIndex((x) => x.axis === plane.axis && x.side === plane.side)
  const current = tracks[index]
  const [four, set] = useState(false)
  const [k, change] = useState<Component>(componentOf(plane.axis))
  const [text, setText] = useState(plane.stationM.toFixed(6))
  const labels = {
    x: t('後方 / 前方', 'Aft / fore'),
    y: t('右翼 / 左翼', 'Right / left'),
    z: t('上部 / 下部', 'Upper / lower'),
  }
  const apply = (i: number, x: number, format = true) => {
    const next = tracks[i]
    const at = Math.max(next.lo, Math.min(next.hi, x))
    if (next.axis !== current.axis) change(componentOf(next.axis))
    if (format) setText(at.toFixed(6))
    choose({ axis: next.axis, side: next.side, stationM: at })
  }
  const select = (_: number, v: number) => {
    const n = tracks.findIndex((x) => x.axis === plane.axis && x.lo <= v && v <= x.hi)
    if (n >= 0) apply(n, v)
  }
  const visible =
    query?.row.axis === plane.axis &&
    query.row.stationM === plane.stationM &&
    query.row.side === plane.side
  return (
    <div>
      <div className="q-line af-controls">
        <label>
          {t('切り出す側', 'Selected region')}
          <select
            data-live-side
            value={index}
            onChange={(e) => {
              const i = +e.target.value
              apply(i, initial(tracks[i], b))
            }}
          >
            {tracks.map(({ axis, side }, i) => (
              <option key={i} value={i}>
                {axis} {side === 1 ? '+' : '−'} · {labels[axis].split(' / ')[side === 1 ? 0 : 1]}
              </option>
            ))}
          </select>
        </label>
        <Order four={four} choose={set} t={t} />
      </div>
      <div className="af-probe">
        <span>
          {plane.axis} {plane.side === 1 ? '>' : '<'} {format(plane.stationM, 4)} m
        </span>
        <input
          aria-label={t('断面のスライダー', 'Move the cut')}
          style={
            {
              '--pct': (100 * (plane.stationM - current.lo)) / (current.hi - current.lo) + '%',
            } as CSSProperties
          }
          data-live-slider
          type="range"
          min={current.lo}
          max={current.hi}
          step="any"
          value={plane.stationM}
          onChange={(e) => apply(index, +e.target.value)}
        />
        <input
          aria-label={t('断面位置 m', 'Cut location m')}
          data-live-x
          type="number"
          min={current.lo}
          max={current.hi}
          step="any"
          value={text}
          onChange={(e) => {
            const val = e.target.value
            setText(val)
            if (val !== '' && Number.isFinite(+val) && +val >= current.lo && +val <= current.hi)
              apply(index, +val, false)
          }}
          onBlur={() => setText(plane.stationM.toFixed(6))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      </div>
      <p className="q-note">
        {t('固定範囲の外側', 'Outside the support region')} · {format(current.lo, 4)} …{' '}
        {format(current.hi, 4)} m
      </p>
      <div role="status">
        {err ? message(err, t) : waiting ? t('断面を積分中…', 'Integrating the cut…') : ''}
      </div>
      {query && (
        <div aria-busy={!visible} className={visible ? '' : 'af-updating'}>
          {!visible && (
            <p>
              {t('前の断面', 'Previous cut')} · {query.row.axis} = {format(query.row.stationM, 4)} m
            </p>
          )}
          <Compare
            t={t}
            rows={[query.row]}
            index={0}
            four={four}
            view={{ ...a.view, ...query }}
            limit={Math.max(a.peakMm, peak4)}
            select={select}
            component={k}
            change={change}
          />
        </div>
      )}
      <div className="af-actions">
        <button
          data-live-vtk
          onClick={() => download(a.finer ? 'refined-tet10.vtk' : 'airframe-tet10.vtk', a.vtk)}
        >
          {t('3D応力と変位', '3D stress and displacement')} · VTK <Download />
        </button>
        <button
          data-live-csv
          disabled={!visible}
          onClick={() =>
            query &&
            download(
              a.finer ? 'refined-section.csv' : 'section.csv',
              planeTable([query.row], a.rule),
            )
          }
        >
          {t('この断面', 'This cut')} · CSV <Download />
        </button>
        <button data-live-clear onClick={show}>
          {t('解放', 'Release fields')} <RotateCcw />
        </button>
      </div>
    </div>
  )
}

export default function Live({ t, r, focus, lang, demo }: Props) {
  const target = useRef<HTMLElement>(null)
  const worker = useRef<Worker | null>(null),
    abort = useRef<AbortController | null>(null)
  const [rule, setRule] = useState<4 | 14>(4)
  const [data, finish] = useState<Analysis>()
  const [step, report] = useState<Step & { reference?: boolean }>()
  const [running, busy] = useState(false)
  const [error, fail] = useState('')
  const [plane, choose] = useState<Plane>()
  const [cut, receive] = useState<Slice>()
  const [pending, wait] = useState(false)
  const [issue, warn] = useState('')
  const serial = useRef(0)
  const s = r.settings,
    f = r.fields
  const ok =
    s.law === 'neo' &&
    s.support === 'clamp' &&
    s.thermalLoad === 'off' &&
    !s.skinThicknessMm &&
    r.heatState === 'off' &&
    r.stats.loadFactor === 1 &&
    r.solidState === 'converged' &&
    !f.NodeTemp &&
    !f.Inertia &&
    !f.SkinStress
  const source = cases.find((c) => 'sa-' + c.id === demo)
  const fits = !!f.Tets && f.Tets.length * 2 <= 250000 && (source?.nodes ?? 0) <= 55000
  const [requested, refine] = useState(
    () => new URLSearchParams(location.search).get('mesh') === 'refined',
  )
  const refined = fits && requested
  const peak4 = data?.finer?.peakMm ?? r.stats.maxDispMm

  function release() {
    worker.current?.terminate()
    abort.current?.abort()
    worker.current = null
    abort.current = null
    serial.current++
  }
  useEffect(() => {
    if (focus) target.current?.scrollIntoView({ block: 'start' })
    return release
  }, [focus])
  useEffect(() => {
    if (!plane || !data || !worker.current) return
    const id = ++serial.current
    warn('')
    wait(true)
    const timer = setTimeout(
      () => worker.current?.postMessage({ query: plane, id } satisfies Job),
      65,
    )
    return () => clearTimeout(timer)
  }, [plane, data])
  function reset(reason = '') {
    release()
    finish(undefined)
    receive(undefined)
    choose(undefined)
    report(undefined)
    busy(false)
    wait(false)
    warn('')
    fail(reason)
  }
  async function solve() {
    if (running) return
    reset()
    const { Points, Tets, Held, Load, Boundary, Disp } = f
    if (!ok || !Points || !Tets || !Held || !Load || !Boundary || !Disp) {
      fail('geometry')
      return
    }
    const ctrl = (abort.current = new AbortController())
    busy(true)
    try {
      const wasm = await readArtifact('examples/quadratic', index.quadratic, ctrl.signal)
      if (ctrl.signal.aborted) return
      const instance = new Worker(new URL('./lab.worker.ts', import.meta.url), { type: 'module' })
      worker.current = instance
      instance.onerror = () => {
        if (worker.current === instance) reset('worker')
      }
      instance.onmessage = ({ data: v }: MessageEvent<Reply>) => {
        if (worker.current !== instance) return
        if ('step' in v) report({ ...v.step, reference: v.reference })
        else if ('analysis' in v) {
          const a = v.analysis
          const first = options(a.bounds)[0]
          if (!first) {
            reset('support')
            return
          }
          finish(a)
          busy(false)
          choose({ axis: first.axis, side: first.side, stationM: initial(first, a.bounds) })
        } else if ('error' in v) {
          if (v.id === undefined) reset(v.error)
          else if (v.id === serial.current) {
            warn(v.error)
            wait(false)
          }
        } else if (v.id === serial.current) {
          receive(v.slice)
          wait(false)
        }
      }
      // Structured clone keeps the TET4 scene intact across cancellation.
      instance.postMessage(
        {
          input: { Points, Tets, Held, Load, Boundary, Disp },
          wasm,
          young: s.youngGpa,
          poisson: s.poisson,
          rule,
          refined,
        } satisfies Job,
        [wasm],
      )
    } catch {
      if (!ctrl.signal.aborted) reset('solver')
    }
  }
  return (
    <section
      className="af-lab q-study"
      ref={target}
      data-tet10-lab
      aria-label={t('10節点の非線形解析', 'Nonlinear TET10 analysis')}
    >
      <div className="q-line">
        <h3>{t('辺の中点を加えて解く', 'Add mid-edge nodes and solve')} · TET10</h3>
        {source && (
          <a
            data-live-case
            href={
              './examples/?study=airframes&airframe=' +
              source.id +
              '&lang=' +
              lang +
              (refined ? '&mesh=refined' : '')
            }
          >
            {t('基準の断面と比較', 'See reference cuts')} ↗
          </a>
        )}
      </div>
      {!ok ? (
        <p data-live-unsupported>
          {t(
            '固定支持、熱荷重なし、膜厚ゼロのNeo-Hookeanモデルで全荷重まで解くと、10節点でも比較できます。慣性リリーフや塑性の条件は引き継げません。',
            'Solve to full load using a clamped neo-Hookean solid without heat loads or membranes. The comparison does not support inertia relief or plasticity.',
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              '表示中の解析の最終荷重・材料・固定位置を使います。流体は再計算せず、変位を二次関数で近似します。',
              'Keep the final forces, material and clamps. Fit a quadratic displacement field without rerunning the flow.',
            )}
          </p>
          <div className="af-summary">
            {format(r.stats.solidCells, 0)}{' '}
            {refined ? ' → ' + format(r.stats.solidCells * 8, 0) : ''} TET4 · E {s.youngGpa} GPa · ν{' '}
            {s.poisson} · {t('計算用メモリ上限', 'Solver budget')} {refined ? 512 : 384} MiB
          </div>
          <div className="af-run">
            <label>
              {t('構造メッシュ', 'Structural mesh')}
              <select
                data-live-mesh
                value={refined ? 'refined' : 'original'}
                disabled={!fits || running || !!data}
                onChange={(e) => refine(e.target.value === 'refined')}
              >
                <option value="original">{t('元の分割', 'Original')}</option>
                <option value="refined">{t('各要素を8分割', '8 per tetrahedron')}</option>
              </select>
            </label>
            <label>
              {t('要素の積分点数', 'Volume points')}
              <select
                data-live-rule
                disabled={running || !!data}
                value={rule}
                onChange={(e) => setRule(+e.target.value === 14 ? 14 : 4)}
              >
                <option value="4">4</option>
                <option value="14">14</option>
              </select>
            </label>
            {running ? (
              <button data-live-stop onClick={() => reset()}>
                <Square />
                {t('計算を停止', 'Stop solve')}
              </button>
            ) : data ? (
              <button data-live-reset onClick={() => reset()}>
                <RotateCcw />
                {t('計算条件を選び直す', 'Change settings')}
              </button>
            ) : (
              <button data-live-run className="af-primary" onClick={solve}>
                <Play />
                {refined
                  ? t('8分割して両方を解く', 'Split and solve both')
                  : t('10節点で再計算', 'Solve TET10')}
              </button>
            )}
            <span className="af-summary">{t('この端末で計算', 'Runs on this device')}</span>
          </div>
          {!fits ? (
            <p className="q-note" data-live-large>
              {t(
                'この規模では元の分割でのみ計算できます。8分割には元の四面体が31,250個以下で、中点を含む節点が55,000点以下のモデルが必要です。',
                'This model is too large to subdivide here. Refinement needs at most 31,250 original tetrahedra and 55,000 nodes including midpoints.',
              )}
            </p>
          ) : (
            refined &&
            !data && (
              <p className="q-note" data-live-split>
                {t(
                  '元の形状と表面荷重を保ち、細かいメッシュで4節点、10節点の順に解き直します。計算に数分かかる場合があります。メモリに余裕のあるPCをお勧めします。',
                  'Shape and surface traction stay fixed. The refined TET4 and TET10 solves run in sequence. Allow several minutes on a computer with spare memory.',
                )}
              </p>
            )
          )}
          {running && (
            <div className="af-pending" role="status" data-live-status>
              <progress aria-label={t('計算中', 'Computing')} />
              {step ? (
                <span data-live-step>
                  {step.reference ? 'TET4' : 'TET10'} · Newton {step.newton} · PCG {step.iterations}{' '}
                  · {t('相対残差', 'Relative residual')} {step.relative.toExponential(3)} ·{' '}
                  {format(step.memoryMiB, 1)} MiB
                </span>
              ) : (
                t(
                  '辺と表面荷重を組み立てています…',
                  'Building edges and transferring surface loads…',
                )
              )}
            </div>
          )}
          {error && (
            <p role="alert" data-live-failed>
              {message(error, t)}
            </p>
          )}
          {data && plane && (
            <div className="af-analysis" data-live-ready>
              <div className="q-summary">
                <div>
                  <span>{t('最大変位', 'Peak')} · TET4</span>
                  <strong>
                    {format(peak4, 5)} <small>mm</small>
                  </strong>
                </div>
                <div>
                  <span>{t('最大変位', 'Peak')} · TET10</span>
                  <strong>
                    {format(data.peakMm, 5)} <small>mm</small>
                  </strong>
                </div>
                <div>
                  <span>{t('積分点の最大相当応力', 'Peak sampled von Mises')}</span>
                  <strong>
                    {format(data.maximum, 5)} <small>MPa</small>
                  </strong>
                </div>
              </div>
              {data.finer && (
                <p className="af-summary" data-live-transfer>
                  {t('8分割後', 'After subdivision')} · {format(data.elements, 0)}{' '}
                  {t('四面体', 'tetrahedra')} · {t('元の4節点の最大変位', 'Original TET4 peak')}{' '}
                  {format(r.stats.maxDispMm, 5)} mm ·{' '}
                  {t('荷重を戻したときの最大成分差', 'Max restricted load difference')}{' '}
                  {data.finer.mismatch.toExponential(3)} N
                </p>
              )}
              <p className="af-summary">
                {t('収束', 'Converged')} · {format(data.nodes, 0)} {t('節点', 'nodes')} ·{' '}
                {format((data.nodes - data.clamped) * 3, 0)} DOF · Newton{' '}
                {data.history.at(-1)!.newton} · PCG {data.history.at(-1)!.iterations} · min J{' '}
                {format(data.history.at(-1)!.minJ, 7)}
              </p>
              <details>
                <summary>
                  {t('収束履歴と荷重の復元', 'Equilibrium and load reconstruction')}
                </summary>
                {data.finer && (
                  <p>
                    TET4 · Newton {data.finer.stats.newton} · PCG {data.finer.stats.iterations} ·{' '}
                    {t('相対残差', 'Relative residual')}{' '}
                    {data.finer.stats.relative.toExponential(3)} · min J{' '}
                    {format(data.finer.stats.minJ, 7)}
                  </p>
                )}
                <p>
                  {t('頂点荷重の最大成分差', 'Largest vertex load discrepancy')}{' '}
                  {data.gap.toExponential(3)} N · {t('最大変位の位置', 'Peak at')} (
                  {data.atM.map((x) => format(x, 3)).join(', ')}) m
                </p>
                <div
                  className="af-table"
                  role="region"
                  aria-label={t('反復履歴', 'Iterations')}
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Newton</th>
                        <th>PCG</th>
                        <th>{t('相対残差', 'Relative residual')}</th>
                        <th>{t('ひずみエネルギー', 'Strain energy')} · J</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.history.map((v) => (
                        <tr key={v.newton}>
                          <td>{v.newton}</td>
                          <td>{v.iterations}</td>
                          <td>{v.relative.toExponential(4)}</td>
                          <td>{format(v.strainEnergyJ, 5)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
              <Position
                peak4={peak4}
                t={t}
                analysis={data}
                plane={plane}
                choose={choose}
                query={cut}
                show={() => reset()}
                waiting={pending}
                err={issue}
              />
              <p className="q-note">
                {t(
                  '均質な中実モデルです。差が大きい断面では荷重やメッシュを確認してください。色の尺度は両要素で共通です。',
                  'Homogeneous solid. Inspect the mesh and loading where discrepancies are large. Both element orders share a color scale.',
                )}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  )
}
