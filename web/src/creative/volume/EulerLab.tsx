import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Boxes,
  ChevronRight,
  Clipboard,
  Download,
  FileUp,
  Play,
  Square,
  TriangleAlert,
  Wind,
  X,
} from 'lucide-react'
import { csv, download, type Locale } from '../../common'
import { app } from '../../creativeHost'
import type { Draft, T } from '../types'
import { href } from '../catalog'
import type { LocalStudy } from './stl'
import { GridReport } from './GridReport'
import { RansPanel } from './RansPanel'
import { pairedGrid, resolutions, scales, type MeshReport } from './paired'
import type { Stats, Inputs } from './inputs'
import { mechanics, setupFromLink, shareSetup, type Setup } from './structure'
import meta from '../../generated/euler.json'
import {
  conditions,
  readGrid,
  surfaceFiles,
  wallFile,
  basePath,
  pressurePa,
  validConditions,
  vtk,
  type Body,
  type Conditions,
  type Frame,
  type Grid,
  type Run,
  type Scheme,
} from './euler'
import { EulerPlot } from './EulerPlot'
import {
  encodeBracket,
  goal,
  initialBracket,
  loadBracket,
  seekWeight,
  validBracket,
  type Progress,
  type Search,
} from './weight'
import { WeightPanel } from './WeightPanel'
import { couple } from './elasticLoop'
import { ElasticPanel, type Outer } from './ElasticPanel'
import './euler.css'

const models = Object.keys(meta.grids) as Body[]
const label = (k: Body, t: T) =>
  ({
    body: t('揚力胴体', 'Lifting body'),
    bwb: t('BWB・全翼機', 'Blended wing'),
    crm: 'CRM · WBNPT',
    fin: 'CRM · WBNPTV',
  })[k]
type Source = Body | 'local' | 'design' | 'surface'
const concept = (): Conditions => ({ ...conditions('body'), mach: 0.35, angle: 5, sideslip: 0 })
function initial(hasSurface: boolean) {
  const q = new URLSearchParams(location.search)
  if (q.get('case') !== 'euler' && hasSurface) return { body: 'surface' as const, s: concept() }
  const body =
    q.get('case') !== 'euler' || q.get('body') === 'design'
      ? 'design'
      : (models.find((x) => x === q.get('body')) ?? 'body')
  const s = body === 'design' ? concept() : conditions(body)
  if (q.get('case') !== 'euler') return { body: body as Source, s }
  const candidate = { ...s }
  for (const k of ['mach', 'angle', 'sideslip', 'staticPa'] as const)
    if (q.has(k)) candidate[k] = Number(q.get(k))
  if (meta.methods.includes(q.get('method') ?? '')) candidate.method = q.get('method') as Scheme
  return { body: body as Source, s: validConditions(candidate) ? candidate : s }
}
const fmt = (x: number, d = 5) => (Number.isFinite(x) ? x.toFixed(d) : '–')
const sci = (v: number) => v.toExponential(2)
function Convergence({ steps, t }: { steps: Stats[]; t: T }) {
  const [field, set] = useState('relative')
  if (steps.length === 0) return null
  const vals = steps.map((r) =>
    field === 'relative' ? Math.log10(Math.max(1e-14, r.relative)) : r[field],
  )
  const low = Math.min(...vals, field === 'relative' ? -6 : 0),
    high = Math.max(...vals, 0)
  const y = (v: number) => 98 - (95 * (v - low)) / Math.max(1e-10, high - low)
  const path = vals
    .map(
      (v, i) =>
        (i === 0 ? 'M' : 'L') +
        (((steps[i].iteration - 1) / Math.max(steps.at(-1)!.iteration - 1, 1)) * 500).toFixed(2) +
        ',' +
        y(v).toFixed(2),
    )
    .join(' ')
  return (
    <div className="el-trace">
      <div className="el-flex">
        <b>{t('収束履歴', 'Convergence')}</b>
        <select
          aria-label={t('履歴の指標', 'Trace quantity')}
          value={field}
          onChange={(e) => set(e.target.value)}
        >
          <option value="relative">log₁₀ {t('相対残差', 'relative RMS')}</option>
          <option value="cl">CL</option>
          <option value="cd">CD</option>
          <option value="cs">CS</option>
        </select>
      </div>
      <div className="el-line">
        <div>
          <span>{fmt(high, 2)}</span>
          <span>{fmt(low, 2)}</span>
        </div>
        <svg
          viewBox="0 0 500 102"
          preserveAspectRatio="none"
          role="img"
          aria-label={t('反復に伴う変化', 'Trend by iteration')}
        >
          {[3, 50, 98].map((v) => (
            <line key={v} x1="0" x2="500" y1={v} y2={v} stroke="currentColor" opacity=".18" />
          ))}
          {field === 'relative' && (
            <line x1="0" x2="500" y1={y(-6)} y2={y(-6)} stroke="#b97527" strokeDasharray="6 3" />
          )}
          <path
            d={path}
            stroke="var(--accent)"
            fill="none"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div className="el-flex">
        <span>1</span>
        <span>{t('反復', 'Iteration')}</span>
        <span>{steps.at(-1)!.iteration}</span>
      </div>
    </div>
  )
}

function Output({
  r,
  t,
  setup,
  transfer,
  stale,
  busy,
}: {
  r: Run
  t: T
  setup?: Setup
  transfer: (files: File[]) => void
  stale: boolean
  busy: boolean
}) {
  const [pending, set] = useState(false),
    [failed, error] = useState(false)
  const living = useRef(true)
  useEffect(() => {
    living.current = true
    return () => {
      living.current = false
    }
  }, [])
  const { grid: g, frame: f, inputs: s } = r,
    a = f.stats
  const available = g.key !== 'local' || g.stl
  async function send(save: boolean) {
    if (!f.history || !a.settled) return
    set(true)
    error(false)
    try {
      const { stl, tet } = await surfaceFiles(g)
      const json = await wallFile(r, tet, setup)
      if (!living.current) return
      if (save) download(json, 'loads.json')
      else if (stl) transfer(tet ? [stl, json, tet] : [stl, json])
    } catch {
      if (living.current) error(true)
    } finally {
      if (living.current) set(false)
    }
  }
  return (
    <>
      <div className="el-readouts">
        {[
          [t('揚力', 'Lift') + ' CL', fmt(a.cl, 6)],
          [t('抗力', 'Drag') + ' CD', fmt(a.cd, 6)],
          [t('横力', 'Side') + ' CS', fmt(a.cs, 6)],
          [t('最大マッハ数', 'Peak Mach'), fmt(a.maxMach, 3)],
          [t('相対残差', 'Relative RMS'), sci(a.relative)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {!busy && f.history && (
        <div className="el-outputs" data-euler-finished={a.settled ? 'ok' : 'review'}>
          {!!a.settled && available && (
            <button
              disabled={pending || stale}
              className="el-solid"
              data-euler-transfer
              onClick={() => void send(false)}
            >
              {pending
                ? t('準備中…', 'Preparing…')
                : r.elastic
                  ? t('連成後の変形と応力を見る', 'Inspect coupled deformation and stress')
                  : t('全機FEMで変形を解く', 'Solve airframe FEM')}
              <ChevronRight />
            </button>
          )}
          {!!a.settled && !available && (
            <p>
              {t(
                '構造に渡すにはEG3と対応するSTLを一緒に開きます。',
                'Open EG3 with its matching STL to transfer the loads.',
              )}
            </p>
          )}
          {!a.settled && (
            <p>
              {t(
                '反復上限で未収束です。荷重転送は行いません。',
                'Iteration cap reached. Loads are unavailable for this unsettled flow.',
              )}
            </p>
          )}
          <button data-euler-vtk onClick={() => download(vtk(r), 'flow.vtk')}>
            <Download />
            VTK
          </button>
          <button
            data-euler-csv
            onClick={() =>
              csv(
                [meta.columns, ...f.history!.map((x) => meta.columns.map((k) => x[k]))],
                'history.csv',
              )
            }
          >
            <Download />
            CSV
          </button>
          <button
            onClick={() =>
              download(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        inputs: { ...s, gridSHA256: g.hash, kernelSHA256: meta.kernelSHA256 },
                        stats: a,
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: 'application/json' },
                ),
                'report.json',
              )
            }
          >
            <Download />
            {t('条件', 'Report')}
          </button>
          {!!a.settled && (
            <button disabled={pending || stale} data-euler-pressure onClick={() => void send(true)}>
              <Download />
              loads.json
            </button>
          )}
          {g.key !== 'local' &&
            ['stl', 'tet'].map((ext) => (
              <a
                key={ext}
                download
                href={basePath + meta.grids[g.key as Body].path + '/loads.' + ext}
              >
                .{ext}
              </a>
            ))}
          {failed && (
            <p role="alert">
              {t(
                '格子・表面ファイルの照合に失敗しました。',
                'Could not match the surface and grid files.',
              )}
            </p>
          )}
        </div>
      )}
      {f.history && s.method === 'projected' && (
        <p className="el-gap" data-euler-gap>
          <strong>ΔC = {fmt(a.pressureGap, 6)}</strong>{' '}
          {t(
            '壁面圧力による力と数値反力の差です。FEMには壁面圧力を使います。鏡映壁との比較を推奨します。',
            'Pressure force and numerical reaction differ. FEM uses the pressure force. Check against a mirrored wall.',
          )}
        </p>
      )}
      <details className="el-audit">
        <summary>{t('保存則と壁面荷重を確認', 'Conservation and wall loads')}</summary>
        <dl>
          {[
            [t('質量の不釣り合い', 'Mass imbalance'), sci(a.massError)],
            [t('エネルギーの不釣り合い', 'Energy imbalance'), sci(a.energyError)],
            [t('運動量の不釣り合い', 'Momentum imbalance'), sci(a.momentumError)],
            [t('圧力と数値反力の差 ΔC', 'Pressure vs reaction ΔC'), sci(a.pressureGap)],
            ['CFx / CFy / CFz', [a.forceX, a.forceY, a.forceZ].map((x) => fmt(x)).join(' / ')],
            ['CMx / CMy / CMz', [a.cmx, a.cmy, a.cmz].map((x) => fmt(x)).join(' / ')],
            [t('壁面 Cp 範囲', 'Wall Cp range'), fmt(a.minWallCp, 3) + ' … ' + fmt(a.maxWallCp, 3)],
            [t('最小静圧 / 主流', 'Minimum p / p∞'), fmt(a.minPressure, 4)],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p>
          {s.method === 'projected'
            ? t(
                '壁面で速度を接平面に投影します。圧力から求めた力と離散式の反力には差があります。運動量の照合には反力を、FEMには静圧を使います。',
                'Velocity is projected onto the wall. The sampled pressure differs from the discrete reaction. Momentum uses the reaction. FEM uses the static pressure.',
              )
            : t(
                '鏡映した流れとの数値流束から壁面荷重を求めます。FEMには同じ面圧を渡します。',
                'The reflected numerical flux sets the wall pressure transferred to FEM.',
              )}
        </p>
      </details>
    </>
  )
}

type Props = {
  draft: Draft
  surface?: LocalStudy
  direct?: { mach: number; angle: number; sideslip: number; young: number; structure: Inputs }
  t: T
  lang: Locale
  close: () => void
  back: () => void
  transfer: (files: File[]) => void
}
export function EulerLab({ t, lang, close, back, transfer, draft, surface, direct }: Props) {
  const [start] = useState(() => {
    if (!direct) return initial(!!surface)
    const { mach, angle, sideslip } = direct
    return {
      body: (surface ? 'surface' : 'design') as Source,
      s: { ...concept(), mach, angle, sideslip },
    }
  })
  const [key, choose] = useState<Source>(start.body)
  const [resolution, refine] = useState<number>(
    () =>
      resolutions.find((n) => n === Number(new URLSearchParams(location.search).get('grid'))) ?? 32,
  )
  const [scale, extend] = useState<number>(
    () => scales.find((n) => n === Number(new URLSearchParams(location.search).get('domain'))) ?? 8,
  )
  const [report, describe] = useState<MeshReport>()
  const paired = key === 'design' || key === 'surface'
  const title =
    key === 'local'
      ? t('ローカル格子', 'Local grid')
      : key === 'design'
        ? draft.name
        : key === 'surface'
          ? surface?.name
          : label(key, t)
  const current = key === 'design' ? draft.d : undefined
  const upload = key === 'surface' ? surface : undefined
  const mesher = useRef<AbortController | null>(null)
  const [local, pick] = useState<File[]>()
  const [grid, setGrid] = useState<Grid>()
  const [s, set] = useState(start.s)
  const [busy, loading] = useState(false)
  const [outer, fsi] = useState<Outer>()
  function initialSetup(source: Source) {
    const entered = source === start.body ? direct : undefined
    const mass =
      source === 'design' ? draft.d.mass : source === 'surface' ? surface?.geometry.massKg : 0
    const defaults = {
      young: entered?.young ?? 70,
      relaxation: 1,
      structure: mechanics(entered?.structure, mass),
    }
    return source === start.body && !entered && source !== 'surface' && source !== 'local'
      ? setupFromLink(defaults, new URLSearchParams(location.search))
      : defaults
  }
  const [badSetup] = useState(() => {
    if (direct || start.body === 'surface' || start.body === 'local') return false
    const q = new URLSearchParams(location.search)
    const test = { young: 70, relaxation: 1, structure: mechanics() }
    return q.has('couple') && setupFromLink(test, q) === test
  })
  const [warnSetup, notify] = useState(badSetup)
  const [setup, editSettings] = useState<Setup>(() => initialSetup(start.body))
  const [fromBalance] = useState(() =>
    direct || start.body === 'surface'
      ? undefined
      : loadBracket(new URLSearchParams(location.search)),
  )
  const [warnBracket, dismissBracket] = useState(
    () =>
      !direct &&
      start.body !== 'surface' &&
      !fromBalance &&
      new URLSearchParams(location.search).has('balance'),
  )
  const [balancing, chooseBalance] = useState(!!fromBalance)
  const [range, updateRange] = useState(fromBalance ?? initialBracket)
  const [search, publish] = useState<Search>()
  const [active, track] = useState<Progress>()
  const matching = useRef<AbortController | null>(null)
  const floating = (s: Setup): Setup => ({
    ...s,
    structure: { ...s.structure, support: 'inertia' },
  })
  const selectedSetup = balancing ? floating(setup) : setup
  function resetSearch() {
    publish(undefined)
    track(undefined)
    result(undefined)
    draw([])
    fsi(undefined)
    if (grid) fail(0)
  }
  function changeMode(weight: boolean) {
    resetSearch()
    dismissBracket(false)
    if (!(s.angle >= -15 && s.angle <= 15)) set({ ...s, angle: 0 })
    chooseBalance(weight)
  }
  function updateFlow(s: Conditions) {
    if (balancing) resetSearch()
    set(s)
  }
  function stopMatching() {
    matching.current?.abort()
    matching.current = null
    loading(false)
    track(undefined)
    publish((old) => (old?.state === 'sample' ? { ...old, state: 'stopped', next: null } : old))
    fail(7)
  }
  async function balance() {
    if (!grid || !balancing || worker.current || coupled.current || matching.current || busy) return
    const c = new AbortController()
    const { signal } = c
    matching.current = c
    resetSearch()
    loading(true)
    panel.current?.scrollTo(0, 0)
    if (window.matchMedia('(max-width:800px)').matches)
      panel.current?.scrollIntoView({ block: 'start' })
    try {
      const selection = await seekWeight(
        grid,
        s,
        selectedSetup,
        range,
        signal,
        (value) => {
          if (!signal.aborted) publish(value)
        },
        (where) => {
          if (!signal.aborted) track(where)
        },
      )
      if (!signal.aborted && selection) {
        const { final, base, steps } = selection
        editSettings(selectedSetup)
        set(final.inputs)
        result(final)
        draw(final.frame.history ?? [])
        fsi({ ...selectedSetup, base, steps, index: steps.length - 1 })
      }
    } catch (error) {
      if (!signal.aborted) {
        const reason = error instanceof Error ? error.message : 'Flow'
        publish((old) =>
          old
            ? { ...old, state: 'failed', failedAngle: old.next ?? undefined, reason, next: null }
            : old,
        )
        fail(
          reason === 'Payload region'
            ? 18
            : reason === 'Mass budget'
              ? 19
              : reason === 'Force transfer'
                ? 9
                : reason === 'Solid solve'
                  ? 10
                  : reason === 'Invalid motion'
                    ? 11
                    : reason === 'Flow not settled'
                      ? 22
                      : reason === 'Outer limit'
                        ? 23
                        : reason === 'Free frame'
                          ? 24
                          : 21,
        )
      }
    } finally {
      if (matching.current === c) {
        matching.current = null
        loading(false)
        track(undefined)
      }
    }
  }
  function configure(next: Setup) {
    if (balancing) resetSearch()
    notify(false)
    editSettings(next)
  }
  function switchSource(source: Source) {
    choose(source)
    if (source === 'local') chooseBalance(false)
    configure(initialSetup(source))
  }
  const coupled = useRef<AbortController | null>(null)
  const [problem, fail] = useState(0)
  const [run, result] = useState<Run>()
  const [trace, draw] = useState<Stats[]>([])
  const [saved, shared] = useState(false)
  const [linkError, manual] = useState('')
  const [generation, reload] = useState(0)
  const worker = useRef<Worker | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const controller = new AbortController()
    mesher.current = controller
    fail(0)
    setGrid(undefined)
    describe(undefined)
    publish(undefined)
    track(undefined)
    result(undefined)
    draw([])
    fsi(undefined)
    async function prepare() {
      const signal = controller.signal
      if (key === 'design' || key === 'surface') {
        if (!(current || upload)) throw 16
        const source = current
          ? { d: current }
          : { triangles: upload!.triangles, area: upload!.geometry.areaM2 }
        const data = await pairedGrid({ ...source, resolution, scale }, signal)
        if (signal.aborted) return
        setGrid(data.grid)
        describe(data.report)
      } else {
        const data = await readGrid(key, local, signal)
        if (!signal.aborted) setGrid(data)
      }
    }
    void prepare().catch((error) => {
      if (!controller.signal.aborted) fail(typeof error === 'number' ? error : 6)
    })
    return () => controller.abort()
  }, [key, local, generation, resolution, scale, current, upload])
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
      coupled.current?.abort()
      matching.current?.abort()
    },
    [],
  )
  useEffect(() => {
    shared(false)
    manual('')
  }, [key, s, resolution, scale, setup, balancing, range])
  function restore() {
    if (balancing) {
      chooseBalance(false)
      publish(undefined)
    }
    if (!outer) return
    result(outer.base)
    draw(outer.base.frame.history ?? [])
    fail(0)
    fsi({ ...outer, steps: [], index: 0, phase: undefined })
  }
  function endCoupling() {
    coupled.current?.abort()
    coupled.current = null
    loading(false)
    fsi((state) => (state ? { ...state, phase: undefined } : undefined))
    if (outer) {
      result(outer.base)
      draw(outer.base.frame.history ?? [])
    }
  }
  async function loop() {
    const { young, relaxation, structure } = setup
    if (!outer || worker.current || coupled.current || busy) return
    const controller = new AbortController()
    const { signal } = controller
    coupled.current = controller
    const base = outer.base
    fail(0)
    loading(true)
    result(base)
    fsi({ base, ...setup, steps: [], index: 0, phase: 'solid' })
    try {
      const final = await couple(
        base,
        young,
        relaxation,
        signal,
        ({ phase, index, run, stage }) => {
          if (signal.aborted) return
          fsi((old) =>
            old
              ? { ...old, phase, index, steps: stage ? [...old.steps, stage] : old.steps }
              : undefined,
          )
          if (run) {
            result(run)
            draw((list) =>
              run.frame.stats.iteration === 1 ? [run.frame.stats] : [...list, run.frame.stats],
            )
          }
        },
        structure,
      )
      if (signal.aborted) return
      result(final)
      draw(final.frame.history ?? [])
      coupled.current = null
      fsi((old) => (old ? { ...old, phase: undefined } : undefined))
      loading(false)
    } catch (err) {
      if (!signal.aborted) {
        endCoupling()
        const msg = err instanceof Error ? err.message : ''
        fail(
          msg === 'Payload region'
            ? 18
            : msg === 'Mass budget'
              ? 19
              : msg === 'Free frame'
                ? 20
                : msg === 'Force transfer' || msg.includes('interface')
                  ? 9
                  : msg === 'Solid solve'
                    ? 10
                    : msg === 'Invalid motion'
                      ? 11
                      : msg === 'Flow not settled'
                        ? 12
                        : msg === 'Outer limit'
                          ? 13
                          : 8,
        )
      }
    }
  }
  function stop() {
    if (matching.current) {
      stopMatching()
      return
    }
    if (coupled.current) {
      endCoupling()
      return
    }
    worker.current?.terminate()
    worker.current = null
    loading(false)
  }
  const valid = validConditions(s)
  function begin() {
    if (!grid || worker.current || coupled.current || busy || !valid) return
    fail(0)
    result(undefined)
    draw([])
    fsi(undefined)
    if (window.matchMedia('(max-width:800px)').matches)
      panel.current?.scrollIntoView({ block: 'start' })
    else panel.current?.scrollTo(0, 0)
    const w = new Worker(new URL('./euler.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    loading(true)
    w.onerror = () => {
      if (worker.current === w) {
        stop()
        fail(5)
      }
    }
    w.onmessage = ({ data }: { data: { code?: number; frame?: Frame } }) => {
      if (worker.current !== w) return
      if (!data.frame) {
        stop()
        fail(data.code ?? 5)
        return
      }
      const f = data.frame
      result({ grid, frame: f, inputs: s })
      draw((prev) => f.history ?? [...prev, f.stats])
      if (f.history) {
        stop()
        if (f.stats.settled && (grid.key !== 'local' || grid.tet))
          fsi({
            base: { grid, frame: f, inputs: s },
            steps: [],
            index: 0,
            ...setup,
          })
      }
    }
    w.postMessage({ raw: grid.raw, inputs: s })
  }
  const parameters =
    balancing && (!validBracket(range) || !(selectedSetup.structure.inertiaKg > 0))
      ? undefined
      : shareSetup(selectedSetup)
  async function copy() {
    if (key === 'local' || key === 'surface' || !parameters) return
    const url =
      key === 'design' ? new URL(href(draft, lang)) : new URL(location.pathname, location.origin)
    if (key !== 'design') {
      url.searchParams.set('creative', 'bwb')
      url.searchParams.set('lang', lang)
    }
    url.searchParams.set('show', 'volume')
    url.searchParams.set('case', 'euler')
    url.searchParams.set('body', key)
    url.searchParams.set('couple', parameters)
    if (balancing) url.searchParams.set('balance', encodeBracket(range))
    else url.searchParams.delete('balance')
    if (key === 'design') {
      url.searchParams.set('grid', String(resolution))
      url.searchParams.set('domain', String(scale))
    }
    for (const [name, value] of Object.entries(s)) url.searchParams.set(name, String(value))
    try {
      await navigator.clipboard.writeText(url.href)
      shared(true)
    } catch {
      manual(url.href)
    }
  }
  const stale = run && JSON.stringify(run.inputs) !== JSON.stringify(s)
  const string = (
    field: keyof Omit<Conditions, 'method'>,
    title: string,
    min: number,
    max: number,
    step: number,
    unit = '',
  ) => (
    <label className="vl-input">
      {title}
      <span className="vl-num">
        <input
          aria-label={title}
          type="number"
          data-euler-field={field}
          value={Number.isNaN(s[field]) ? '' : s[field]}
          min={min}
          max={max}
          step={step}
          onChange={(e) => updateFlow({ ...s, [field]: e.target.valueAsNumber })}
        />
        <small>{unit}</small>
      </span>
    </label>
  )
  const status = busy
    ? t('計算中', 'Solving')
    : problem
      ? t('要確認', 'Review')
      : run?.elastic
        ? t('連成収束', 'Coupled')
        : run?.frame.stats.settled
          ? t('収束', 'Settled')
          : run
            ? t('未収束', 'Unsettled')
            : grid
              ? t('準備完了', 'Ready')
              : paired
                ? t('格子生成中', 'Meshing')
                : t('読込中', 'Loading')
  const problems = [
    t('入力値を確認してください。', 'Check inputs.'),
    t('格子または入力が不正です。', 'Check grid and inputs.'),
    t('計算用メモリが不足しています。', 'Euler memory limit.'),
    t('格子の接続・体積を確認してください。', 'Inspect grid connectivity and volumes.'),
    t(
      '密度または静圧が不正になりました。条件か格子を見直してください。',
      'Invalid density or pressure. Review conditions or grid.',
    ),
    t('計算コードを読み込めません。', 'Solver unavailable.'),
    t(
      '格子を読み込めません。EG3・STL・TETの組合せを確認してください。',
      'Cannot load grid. Check that EG3, STL and TET correspond.',
    ),
    t('計算を停止しました。', 'Solver stopped.'),
    t(
      '連成を中断しました。格子または入力を点検してください。初期の流れを表示します。',
      'Coupling stopped. Inspect the grids and inputs. Initial flow restored.',
    ),
    t(
      '界面での荷重またはメッシュの照合に失敗しました。',
      'Interface or load check failed. Initial flow restored.',
    ),
    t(
      '構造の収束を確認できません。剛性と荷重を点検してください。',
      'No structural convergence. Check stiffness and load.',
    ),
    t(
      '流体格子を更新できません。緩和係数を下げてください。',
      'Mesh update failed. Reduce relaxation.',
    ),
    t(
      '更新後の流れは未収束です。初期の流れに戻しました。',
      'Updated CFD did not settle. Restored the initial flow.',
    ),
    t(
      '10回の更新で連成が収束せず、初期の流れに戻しました。',
      'Outer limit reached. Initial flow restored.',
    ),
    t(
      '格子を生成できません。形状と単位を確認し、分割数を変えてください。',
      'Mesh generation failed. Check shape and units or change resolution.',
    ),
    t(
      '分離した部品があります。接合部の形状や分割数を確認してください。',
      'Disconnected parts. Check joints and resolution.',
    ),
    t(
      '全機3D解析に戻り、STLの基準面積を入力してください。',
      'Enter the STL reference area in the 3D lab first.',
    ),
    t(
      '格子の上限に達しました。分割数を減らしてください。',
      'Grid size limit reached. Choose a lower resolution.',
    ),
    t(
      '搭載位置に節点がありません。位置を機体に近づけるか、分布半径を広げてください。',
      'No nodes in the payload region. Move it towards the airframe or increase its radius.',
    ),
    t(
      '外板と搭載物の合計が総質量以上です。外板を薄くするか質量の配分を変更してください。',
      'Skin and payload leave no mass for the core. Adjust the total or reduce their mass.',
    ),
    t(
      '自由支持の座標系を確認できないため初期の流れに戻しました。',
      'Free-body frame check failed. Restored the initial flow.',
    ),
    t(
      '探索を中断しました。格子と連成条件を確認してください。',
      'Search stopped. Check grids and coupling settings.',
    ),
    t(
      '迎角探索中の流れが収束しませんでした。',
      'A flow calculation failed to converge during the search.',
    ),
    t(
      '10回の格子更新で連成が収束しませんでした。',
      'Coupling did not settle in ten shape updates.',
    ),
    t(
      '自由支持の質量または慣性力を照合できませんでした。',
      'Inertia relief or mass verification failed.',
    ),
  ]
  return (
    <div className="vl-layout el-lab" data-euler-lab>
      <header className="vl-head">
        <button className="el-back" type="button" onClick={back}>
          <ArrowLeft />
          {t('全機3D解析', '3D lab')}
        </button>
        <div className="vl-id">
          <span>
            {app} · {t('圧縮性流れ', 'Compressible flow')}
          </span>
          <h2 id="el-title">Euler 3D</h2>
        </div>
        <div className="vl-actions">
          {key !== 'local' && key !== 'surface' && (
            <button
              type="button"
              aria-label={t('条件を共有', 'Copy conditions')}
              disabled={!valid || !parameters}
              onClick={() => void copy()}
              data-euler-share
            >
              {saved ? <Check /> : <Clipboard />}
              <span>{saved ? t('コピー済み', 'Copied') : t('条件を共有', 'Copy conditions')}</span>
            </button>
          )}
          <button type="button" aria-label={t('閉じる', 'Close')} onClick={close}>
            <X />
          </button>
        </div>
      </header>
      <div className="el-grid">
        <aside className="el-side">
          <fieldset disabled={busy}>
            <h3>{t('機体と流体格子', 'Airframe and mesh')}</h3>
            {(['design', 'surface'] as const).map((k) =>
              k === 'surface' && !surface ? null : (
                <button
                  key={k}
                  type="button"
                  className="el-source"
                  data-euler-grid={k}
                  aria-pressed={key === k}
                  onClick={() => {
                    if (key !== k) {
                      switchSource(k)
                      pick(undefined)
                      set(concept())
                    } else if (!grid) reload((x) => x + 1)
                  }}
                >
                  <Boxes />
                  <span>
                    {k === 'design'
                      ? t('この設計', 'Current design') + ' · ' + draft.name
                      : 'STL · ' + surface!.name}
                  </span>
                </button>
              ),
            )}
            {paired && (
              <>
                <div className="el-pair">
                  <label>
                    {t('最長辺の分割数', 'Longest edge')}
                    <select
                      data-paired-resolution
                      value={resolution}
                      onChange={(e) => refine(Number(e.target.value))}
                    >
                      {resolutions.map((n) => (
                        <option key={n} value={n}>
                          {n} {t('分割', 'cells')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t('遠方境界の倍率', 'Domain scale')}
                    <select
                      data-paired-scale
                      value={scale}
                      onChange={(e) => extend(Number(e.target.value))}
                    >
                      {scales.map((n) => (
                        <option key={n} value={n}>
                          × {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p>
                  {key === 'design'
                    ? t(
                        '回転翼を除き、表示中の設計から流体と中実構造の四面体格子を生成します。',
                        'Generates air and solid tetrahedra from this design. Rotating blades are omitted.',
                      )
                    : t(
                        'STLの外形と基準面積を使います。元の格子・荷重は引き継ぎません。',
                        'Uses only the local STL and reference area. Grids and loads are regenerated.',
                      )}
                </p>
                <p>
                  {t(
                    'まず24〜32分割で試してください。細かい格子では数分かかります。',
                    'Try 24–32 first. Finer runs can take several minutes.',
                  )}
                </p>
              </>
            )}
            <div className="el-models">
              {models.map((k) => (
                <button
                  key={k}
                  type="button"
                  data-euler-grid={k}
                  aria-pressed={key === k}
                  onClick={() => {
                    if (key !== k) {
                      pick(undefined)
                      switchSource(k)
                    } else if (!grid) reload((x) => x + 1)
                    updateFlow(conditions(k))
                  }}
                >
                  <span>{label(k, t)}</span>
                  <small>{meta.grids[k].cells.toLocaleString('en-US')} TET</small>
                </button>
              ))}
            </div>
            <input
              hidden
              type="file"
              accept=".eg3,.stl,.tet"
              multiple
              ref={file}
              data-euler-files
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                if (files.length) {
                  switchSource('local')
                  pick(files)
                }
                e.target.value = ''
              }}
            />
            <button
              className="el-file"
              aria-pressed={key === 'local'}
              type="button"
              onClick={() => file.current?.click()}
            >
              <FileUp />
              {t('自分のEG3格子を開く', 'Open a local EG3 grid')}
            </button>
            <h3>{t('主流条件', 'Freestream')}</h3>
            <label className="vl-input wt-choice">
              {t('計算方法', 'Analysis')}
              <select
                data-wt-mode
                value={balancing ? 'weight' : 'fixed'}
                onChange={(e) => changeMode(e.currentTarget.value === 'weight')}
              >
                <option value="fixed">{t('迎角を指定', 'Fixed incidence')}</option>
                <option value="weight" disabled={!!grid && grid.key === 'local' && !grid.tet}>
                  {t('揚力を重量に合わせる', 'Match lift to weight')}
                </option>
              </select>
            </label>
            {string('mach', t('マッハ数', 'Mach'), 0.2, 0.95, 0.01)}
            {!balancing && string('angle', t('迎角', 'Incidence'), -15, 15, 0.5, '°')}
            {string('sideslip', t('横滑り角', 'Sideslip'), -10, 10, 0.5, '°')}
            {string('staticPa', t('静圧', 'Pressure'), 1000, 130000, 100, 'Pa')}
            <p>
              {valid
                ? 'q = ' + fmt(pressurePa(s), 1) + ' Pa'
                : t(
                    'M 0.2〜0.95、迎角 ±15°、横滑り ±10°、静圧 1〜130 kPa',
                    'M 0.2–0.95, α ±15°, β ±10°, p 1–130 kPa',
                  )}
            </p>
            <h3>{t('計算法', 'Numerical method')}</h3>
            <select
              data-euler-scheme
              aria-label={t('計算法', 'Numerical method')}
              value={s.method}
              onChange={(e) => updateFlow({ ...s, method: e.target.value as Scheme })}
            >
              <option value="mirror">{t('Roe 一次・鏡映壁', 'Roe first order · mirror')}</option>
              <option value="limited">MUSCL · {t('鏡映壁', 'mirror')}</option>
              <option value="projected">
                {t('Roe 一次・速度投影', 'Roe first order · projection')}
              </option>
            </select>
            <p>
              {s.method === 'limited'
                ? t(
                    '勾配を使って流束を再構成します。反復225で制限係数を固定します。',
                    'Reconstructs face states with limited slopes. Limiter coefficients freeze at update 225.',
                  )
                : s.method === 'projected'
                  ? t(
                      'SU2の一次精度と比較できます。壁面圧力と数値反力には差が出ます。',
                      'Compare with first-order SU2. The numerical reaction differs from static wall pressure.',
                    )
                  : t(
                      '左右の状態を鏡映し、壁を通る質量とエネルギーの流束をゼロにします。',
                      'Reflection gives zero mass and energy flux at the wall.',
                    )}
            </p>
          </fieldset>
          <div className="el-action">
            {paired && !grid && !problem ? (
              <button
                type="button"
                data-cancel-mesh
                onClick={() => {
                  mesher.current?.abort()
                  fail(7)
                }}
              >
                <Square />
                {t('格子生成を停止', 'Stop meshing')}
              </button>
            ) : busy ? (
              <button
                type="button"
                data-euler-stop
                onClick={() => {
                  stop()
                  fail(7)
                }}
              >
                <Square />
                {t('停止', 'Stop')}
              </button>
            ) : balancing ? (
              <button
                type="button"
                data-wt-run
                disabled={!grid || !valid || !parameters}
                onClick={() => void balance()}
              >
                <Play />
                {t('迎角を探索', 'Find incidence')}
              </button>
            ) : (
              <button type="button" data-euler-run disabled={!valid || !grid} onClick={begin}>
                <Play />
                {t('流れを計算', 'Solve flow')}
              </button>
            )}
          </div>
        </aside>
        <section
          ref={panel}
          className="el-main"
          aria-label={t('流れ場と計算履歴', 'Flow field and history')}
        >
          <div className="el-top">
            <div>
              <Wind />
              <b>{title}</b>
              {grid && (
                <span>
                  {grid.count.toLocaleString('en-US')} {t('節点', 'nodes')} · {fmt(grid.area, 2)} m²
                </span>
              )}
            </div>
            <strong
              role="status"
              data-state={busy ? 'busy' : !problem && run?.frame.stats.settled ? 'ok' : 'idle'}
            >
              {status} {run && ' · ' + run.frame.stats.iteration}
            </strong>
          </div>
          {grid && !balancing && (grid.key !== 'local' || grid.tet) && (
            <div className="wt-quick">
              <div>
                <b>{t('重量を支える迎角', 'Incidence to support the weight')}</b>
                <small>
                  {valid && setup.structure.inertiaKg > 0
                    ? fmt(setup.structure.inertiaKg, 1) +
                      ' kg · ' +
                      t('目標 CL ', 'Target CL ') +
                      fmt(goal(grid, s, setup.structure.inertiaKg).targetCL, 5)
                    : t(
                        '総質量を指定して、たわみと揚力を計算',
                        'Set the gross mass to solve deflection and lift',
                      )}
                </small>
              </div>
              <button
                disabled={busy}
                type="button"
                data-wt-open
                onClick={() => {
                  changeMode(true)
                  panel.current?.scrollTo(0, 0)
                }}
              >
                {t('探索条件を設定', 'Set up search')}
                <ChevronRight />
              </button>
            </div>
          )}
          {warnBracket && (
            <div className="el-bad" role="alert" data-wt-warning>
              <TriangleAlert />
              {t(
                'リンクの迎角の探索条件が範囲外です。迎角指定に戻しました。',
                'Invalid lift search link. The fixed incidence option was restored.',
              )}
            </div>
          )}
          {warnSetup && (
            <div role="alert" className="el-bad" data-coupling-warning>
              <TriangleAlert />
              {t(
                'リンクの構造条件が正しくないため、既定値を読み込みました。計算前に支持条件と材料を確認してください。',
                'Invalid structural link. Loaded defaults. Review supports and material before solving.',
              )}
            </div>
          )}
          {linkError && (
            <input
              aria-label={t('共有リンク', 'Share link')}
              readOnly
              value={linkError}
              onFocus={(e) => e.target.select()}
            />
          )}
          {problem > 0 && (
            <div className="el-bad" role="alert">
              <TriangleAlert />
              {problems[problem]}
            </div>
          )}
          {stale && (
            <div className="el-bad" data-euler-stale>
              {t(
                '条件変更前の結果を表示しています。再計算してください。',
                'Showing previous conditions. Run again to apply edits.',
              )}
            </div>
          )}
          {grid && balancing && (
            <WeightPanel
              t={t}
              grid={grid}
              s={s}
              setup={selectedSetup}
              configure={configure}
              p={range}
              change={(v) => {
                resetSearch()
                updateRange(v)
              }}
              search={search}
              active={active}
              busy={busy}
              valid={valid}
              begin={() => void balance()}
              stop={stopMatching}
              reset={resetSearch}
            />
          )}
          {grid && <EulerPlot key={grid.hash} grid={run?.grid ?? grid} run={run} t={t} />}
          {grid && report && <GridReport t={t} grid={grid} report={report} />}
          {grid && (!balancing || !!run) && (
            <RansPanel
              draft={key === 'design' ? draft : undefined}
              resolution={resolution}
              scale={scale}
              key={key + grid.hash}
              t={t}
              grid={grid}
              flow={s}
              setup={setup}
              busy={busy}
            />
          )}
          {run && (
            <Output
              key={'output-' + run.grid.hash}
              r={run}
              t={t}
              transfer={transfer}
              setup={outer ? setup : undefined}
              busy={busy}
              stale={!!stale || (!!outer && !parameters)}
            />
          )}
          {outer && (
            <ElasticPanel
              state={outer}
              t={t}
              stale={!!stale}
              setup={setup}
              configure={configure}
              begin={() => void loop()}
              reset={restore}
              stop={() => {
                stop()
                fail(7)
              }}
            />
          )}
          <Convergence steps={trace} t={t} />
          <div className="el-note">
            <b>{t('定常・非粘性・推力なし', 'Steady · inviscid · unpowered')}</b>
            <p>
              {t(
                '全機の外部流れをブラウザ内で計算します。粗い格子では数値粘性による抗力が大きく、実機の燃費や強度の判断には使えません。',
                'Solves the full exterior flow in this browser. Numerical drag can dominate on coarse grids. Do not use for fuel burn or strength decisions.',
              )}
            </p>
            <a
              href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/euler'}
              target="_blank"
              rel="noreferrer"
            >
              {t('解法・照合結果・格子の作り方', 'Methods, comparisons and custom grids')} ↗
            </a>
            <a download href={basePath + 'euler-airframe.zip'}>
              {t('4格子を保存', 'Download four grids')} ZIP
            </a>
          </div>
        </section>
      </div>
    </div>
  )
}
