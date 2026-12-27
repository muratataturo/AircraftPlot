import { isViscous, viscousCases, studyName, publishedWall } from './viscous'
import { hasPlastic } from './inputs'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowUpRight,
  ArrowRightLeft,
  Boxes,
  Check,
  Clipboard,
  FileJson,
  Grid3X3,
  Layers,
  Menu,
  SlidersHorizontal,
  Square,
  Thermometer,
  TriangleAlert,
  Wind,
  X,
} from 'lucide-react'
import { IconButton, type Locale } from '../../common'
import { app, destination } from '../../creativeHost'
import { Mini } from '../Drawing'
import { href } from '../catalog'
import type { Draft, Entry, T, View } from '../types'
import {
  cases,
  defaults,
  hasSolid,
  signature,
  stepsFor,
  volume,
  webLimit,
  type Inputs,
  type Summary,
  type Result,
  type Stats,
  type EventData,
} from './inputs'
import { Controls } from './Controls'
import { EulerLab } from './EulerLab'
import { Figure, fmt } from './Figure'
import { Evidence, referencePressure } from './Evidence'
import { caution, review } from './review'
import { Compare, Details, ExternalHistory, StatsLine } from './Results'
import { StepView } from './StepView'
import type { Scene } from './surface'
import { exportJSON, exportStudy } from './export'
import {
  localDefaults,
  crmCases,
  tractionOwners,
  wallMotion,
  transportInput,
  researchLink,
  isResearch,
  meshCounts,
  rescale,
  type SurfaceFields,
  type Demo,
  type LocalStudy,
  type Request,
} from './stl'
import { flowReference } from './tetSlice'
import './volume.css'
const LiveTetra = lazy(() => import('../airframes/Live'))

type Props = {
  draft: Draft
  record: Entry
  t: T
  lang: Locale
  view: View
  pins: Draft[]
  close: () => void
  engineering: () => void
  change: (next: Draft, group: string) => void
}
const modes = [
  ['solid', Boxes, '非線形FEM', 'Solid FEM'],
  ['flow', Wind, '流体 CFD', 'Flow CFD'],
  ['coupled', Layers, 'CFD → FEM', 'CFD → FEM'],
  ['heat', Thermometer, '熱伝導', 'Thermal'],
] as const
const reasons: Record<number, [string, string]> = {
  0: [
    '計算モジュールを読み込めません。再読み込みしてください。',
    'Solver unavailable. Reload and retry.',
  ],
  1: ['計算条件を確認してください。', 'Check model inputs.'],
  2: [
    'メモリ上限に達しました。分割数か外側の余白を小さくしてください。',
    'Memory limit. Reduce resolution or margin.',
  ],
  3: ['立体要素を作れませんでした。', 'Could not form solid cells.'],
  4: [
    '独立した部品があります。形状や分割数を見直すか、回転翼を省略してください。',
    'Disconnected parts. Change geometry or resolution, or omit blades.',
  ],
  5: [
    '固定節点が足りません。支持位置や支持幅を変更してください。',
    'Insufficient restraints. Move or widen the mount.',
  ],
  6: [
    '有効な荷重がありません。荷重倍数、翼や支持位置を確認してください。',
    'No effective load. Check load, wings and mount.',
  ],
  7: [
    '接線剛性を分解できません。荷重を小さくするか支持を広げてください。',
    'Tangent is not positive definite. Reduce load or enlarge the support.',
  ],
  8: ['過大な変形です。荷重を下げてください。', 'Invalid deformation gradient. Reduce the load.'],
  9: [
    '釣り合いに近づきませんでした。荷重の分割数を増やしてください。',
    'Line search failed. Increase load steps.',
  ],
  10: [
    '力の残差が許容値を超えています。荷重や荷重分割数を見直してください。',
    'Newton limit. Review loads and increments.',
  ],
  11: [
    '流れが不安定です。Reを下げるか分割数を増やしてください。',
    'Unstable flow. Lower Re or refine the grid.',
  ],
  12: ['圧力分布がありません。', 'Missing pressure field.'],
  13: [
    'この格子は大きすぎます。分割数や余白を小さくしてください。',
    'Grid too large. Reduce resolution or margin.',
  ],
  14: [
    '指定した発熱領域が格子にありません。発熱領域や分割数を変更してください。',
    'No cells for this heat source. Change source or resolution.',
  ],
  15: [
    '熱収支が許容値に達しませんでした。熱伝導率・熱伝達率を確認してください。',
    'Heat balance did not converge. Check conductivity and cooling.',
  ],
  16: [
    '温度が計算範囲外です。発熱量か冷却条件を見直してください。',
    'Temperature outside the model range. Review heat or cooling.',
  ],
  17: [
    '空のファイルか上限超過です。STLは32 MiB・15万面、JSONは16 MiBまでです。',
    'Empty input or file too large. STL up to 32 MiB and 150,000 faces. JSON up to 16 MiB.',
  ],
  18: [
    'STLの座標・面・形式または単位を確認してください。',
    'Invalid STL. Check coordinates, triangles, format and units.',
  ],
  19: [
    '各辺を2枚の面で共有する閉じたSTLが必要です。',
    'STL must be closed. Each edge needs two incident faces.',
  ],
  20: [
    'STLを1点と、必要なら対応する解析条件のJSONを1点選択してください。',
    'Choose one STL and optionally its matching analysis JSON.',
  ],
  21: [
    '保存した条件とSTLのSHA-256が一致しません。元のSTLを選択してください。',
    'STL digest mismatch. Select the original file.',
  ],
  22: [
    '荷重倍数から力を計算するため、STLの総質量をkgで指定してください。',
    'Enter gross mass in kg to apply a distributed g-load to this STL.',
  ],
  23: [
    '全翼機の例を読み込めません。接続を確認してください。',
    'Could not load the lifting-body example. Check your connection.',
  ],
  24: [
    '四面体格子が必要です。対応するSTL・JSON・TETの3ファイルを一緒に選択してください。',
    'Choose the matching STL, pressure JSON and TET mesh together.',
  ],
  26: [
    '質量を配分する領域に4節点以上必要です。中心を動かすか、範囲を広げてください。',
    'Each mass region needs at least four nodes. Move its centre or increase the radius.',
  ],
  28: [
    '流れ場と壁面が一致しません。hybridの同じresultにある3つのloadsファイルとflow.fields.json・flow.vtk.gzを選択してください。',
    'The flow and wall do not match. Select all three loads files with flow.fields.json and flow.vtk.gz from one hybrid result.',
  ],
  27: [
    '総質量は外板と搭載質量の合計より大きくしてください。',
    'Gross mass must exceed the combined skin and payload masses.',
  ],
  25: [
    '外部圧力のデータまたは基準面積を確認してください。',
    'Invalid external pressure field or reference area.',
  ],
}
type Progress = {
  stage: 'stl' | 'mesh' | 'heat' | 'flow' | 'solid'
  stats: Stats
}
type Issue = { code: number; info?: Stats }
export default function VolumeLab({
  draft,
  record,
  lang,
  t,
  pins,
  view,
  close,
  change,
  engineering,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null),
    scroll = useRef<HTMLDivElement>(null)
  const solver = useRef<Worker | null>(null)
  const [automatic, setAutoMach] = useState<number>()
  const [query] = useState(() => new URLSearchParams(location.search))
  const initialCase = query.get('case')
  const importCase =
    !query.has('draft') &&
    (initialCase === 'stl' || initialCase === 'su2' || isResearch(initialCase))
      ? initialCase
      : undefined
  const [euler, openEuler] = useState(initialCase === 'euler')
  const [version, revise] = useState(0),
    [edit, editing] = useState(false),
    [copied, shared] = useState(false)
  const [error, fail] = useState<Issue>()
  const [stopped, stop] = useState(false)
  // A linked surface must be resolved before the run button can start an analysis.
  const [progress, report] = useState<Progress | undefined>(
    importCase ? { stage: 'stl', stats: {} } : undefined,
  )
  const [preview, show] = useState<Scene>()
  const [rows, save] = useState<Summary[]>([])
  const [result, finish] = useState<Result>()
  const [serial, advance] = useState(0)
  const [local, select] = useState<LocalStudy>()
  const [displayedPlot, displayPlot] = useState<string>()
  const [displayedStep, displayStep] = useState<number>()
  const increment = Number(query.get('increment'))
  const s = local?.settings ?? defaults(draft)
  const id = local
    ? isResearch(local.demo)
      ? local.demo
      : 'stl-' + local.geometry.sha256.slice(0, 12)
    : draft.id
  const busy = !!progress
  const stale = result && signature(s) !== signature(result.settings)
  function patch(data: Partial<Inputs>, replace = false) {
    const settings = replace ? data : { ...draft.volume?.settings, ...data }
    if (local) {
      const next = { ...(replace ? localDefaults : s), ...data }
      if (local.pressure && next.mode === 'coupled') {
        next.angle = local.pressure.angle
        next.sideslip = local.pressure.sideslip
        if (replace && data.pressurePa == null) next.pressurePa = local.pressure.dynamicPa
        if (replace && data.pressureGrid == null && local.tetra) next.pressureGrid = 'tet4'
      }
      if (next.mode !== 'coupled' || next.pressureGrid !== 'tet4') {
        next.skinThicknessMm = 0
        next.thermalLoad = 'off'
      }
      select({ ...local, settings: next })
    } else
      change(
        { ...draft, volume: volume(settings) },
        replace ? '' : 'volume.' + Object.keys(data)[0],
      )
    if (replace) revise((v) => v + 1)
    fail(undefined)
    stop(false)
  }
  function cancel() {
    solver.current?.terminate()
    solver.current = null
    report(undefined)
    show(undefined)
    stop(true)
  }
  function discard() {
    show(undefined)
    finish(undefined)
    save([])
    stop(false)
    fail(undefined)
  }
  function leave() {
    if (solver.current) return
    discard()
    select(undefined)
    revise((v) => v + 1)
    editing(true)
  }
  function update(changes: Partial<SurfaceFields>) {
    if (!local || solver.current) return
    const next = rescale(local, changes)
    if (next.geometry.unit !== local.geometry.unit) {
      for (let i = 0; i < next.triangles.length; i++)
        if (Math.abs(next.triangles[i]) >= 100000) {
          fail({ code: 18 })
          editing(false)
          return
        }
    }
    discard()
    select(next)
  }
  function auto(settings: Inputs) {
    return (
      settings.resolution <= 36 &&
      settings.margin <= 0.5 &&
      settings.lengths <= (settings.resolution <= 24 ? 5 : 3) &&
      (settings.steps <= 5 ||
        (draft.id === 'box' &&
          !local &&
          hasPlastic(settings) &&
          settings.mode === 'solid' &&
          settings.steps <= 8)) &&
      !webLimit(settings)
    )
  }
  async function attach(files?: File[], demo: Demo = 'stl', fem?: string, fromEuler = false) {
    const research = isResearch(demo)
    const su2 = demo !== 'stl'
    if (solver.current) return
    editing(false)
    stop(false)
    fail(undefined)
    scroll.current?.scrollTo(0, 0)
    const worker = new Worker(new URL('./stl.worker.ts', import.meta.url), {
      type: 'module',
    })
    solver.current = worker
    report({ stage: 'stl', stats: {} })
    const end = () => {
      worker.terminate()
      solver.current = null
      report(undefined)
    }
    const failed = (code: number) => {
      if (solver.current !== worker) return
      end()
      fail({ code })
    }
    worker.onerror = () => failed(0)
    try {
      let field: Blob | undefined, fieldIndex: Blob | undefined
      let stl: Blob,
        recipe: Blob | undefined,
        tetra: Blob | undefined,
        name = research
          ? isViscous(demo)
            ? studyName(viscousCases[demo], t)
            : demo === 'bwb35'
              ? 'BWB · FSI · M 0.35'
              : demo === 'flex85'
                ? 'CRM + VTP · FSI · M 0.85'
                : demo === 'rans'
                  ? 'CRM · WB · RANS'
                  : (crmCases[demo].folder === 'vertical' ? 'CRM + VTP' : 'CRM') +
                    ' · M ' +
                    crmCases[demo].mach +
                    (crmCases[demo].folder === 'vertical' || crmCases[demo].beta
                      ? ' · β ' + (crmCases[demo].beta > 0 ? '+' : '') + crmCases[demo].beta + '°'
                      : crmCases[demo].muscl
                        ? ' · MUSCL'
                        : ' · Roe 1')
          : su2
            ? 'SU2 · ' + t('全翼機', 'Lifting body')
            : 'lifting-body.stl'
      if (!files) {
        const fetchInput = async (ext: string) => {
          if (ext === 'json' && isViscous(demo)) return publishedWall(viscousCases[demo])
          const base = research ? transportInput(demo, ext) : su2 ? 'su2/loads' : 'lifting-body'
          const response = await fetch('./examples/volume/' + base + '.' + ext)
          if (!response.ok) throw Error('Demo unavailable')
          return response.blob()
        }
        ;[stl, recipe, tetra] = await Promise.all([
          fetchInput('stl'),
          fetchInput('json'),
          su2 ? fetchInput('tet') : undefined,
        ])
      } else {
        const model = files.find((f) => /\.stl$/i.test(f.name))
        field = files.find((f) => /\.vtk(\.gz)?$/i.test(f.name))
        fieldIndex = files.find((f) => /\.fields\.json$/i.test(f.name))
        recipe = files.find((f) => f !== fieldIndex && /\.json$/i.test(f.name))
        tetra = files.find((f) => /\.tet$/i.test(f.name))
        if (!!field !== !!fieldIndex || (field && (!recipe || !tetra))) {
          failed(28)
          return
        }
        if (!model || files.length !== 1 + Number(!!recipe) + Number(!!tetra) + (field ? 2 : 0)) {
          failed(20)
          return
        }
        stl = model
        name = model.name
      }
      if (solver.current !== worker) return
      worker.onmessage = ({
        data,
      }: MessageEvent<{ study?: Omit<LocalStudy, 'name'>; code?: number }>) => {
        if (solver.current !== worker) return
        if (!data.study) {
          failed(data.code ?? 18)
          return
        }
        const next = { ...data.study, name, demo: files ? undefined : demo }
        end()
        discard()
        select(next)
        revise((v) => v + 1)
        if (
          recipe &&
          auto(next.settings) &&
          (research || fromEuler || next.triangles.length <= 300000) &&
          (!tetra || fromEuler || su2 || tetra.size < 1600000)
        )
          solve(next.settings, next)
        else editing(true)
      }
      worker.postMessage({
        stl,
        recipe,
        recipeSHA256: files ? undefined : flowReference(demo)?.recipeSHA256,
        field,
        fieldIndex,
        fem: !files && research ? fem : undefined,
        tetra,
        unit: 'm',
        areaM2: 0,
        massKg: 0,
        settings: localDefaults,
      } satisfies Request)
    } catch {
      failed(23)
    }
  }
  function solve(settings = s, study = local) {
    if (webLimit(settings) || solver.current) return
    editing(false)
    fail(undefined)
    stop(false)
    show(undefined)
    scroll.current?.scrollTo(0, 0)
    if (
      study &&
      !study.geometry.massKg &&
      settings.mode === 'solid' &&
      !(settings.support === 'inertia' && settings.inertiaKg)
    ) {
      fail({ code: 22 })
      return
    }
    const worker = new Worker(new URL('./volume.worker.ts', import.meta.url), {
      type: 'module',
    })
    solver.current = worker
    report({ stage: 'mesh', stats: {} })
    const terminate = () => {
      solver.current = null
      worker.terminate()
      report(undefined)
      show(undefined)
    }
    worker.onmessage = ({ data }: MessageEvent<EventData>) => {
      if (solver.current !== worker) return
      if (data.kind === 'preview') {
        if (study?.pressure && settings.mode === 'coupled') {
          data.fields.SurfaceCp = Float64Array.from(study.pressure.cp)
          data.fields.Triangles = study.triangles
          if (study.pressure.motionM)
            data.fields.CFDMotion = wallMotion(study.triangles, study.pressure.motionM)
          if (study.pressure.vectors) {
            data.fields.Tractions = Float64Array.from(study.pressure.vectors)
            data.fields.Owners = tractionOwners(study.triangles, data.fields.Tractions)
          }
        }
        show({ stats: data.stats, fields: data.fields })
        report({
          stage:
            settings.mode === 'solid' || (study?.pressure && settings.mode === 'coupled')
              ? 'solid'
              : settings.mode === 'heat'
                ? 'heat'
                : 'flow',
          stats: data.stats,
        })
      } else if (data.kind === 'progress') report({ stage: data.stage, stats: data.stats })
      else if (data.kind === 'error') {
        // File import uses codes 17–25 in a separate namespace.
        fail({
          code: data.code === -17 ? 26 : data.code === -18 ? 27 : -data.code,
          info: data.stats,
        })
        terminate()
      } else {
        const r = data.result
        const item = {
          settings: r.settings,
          stats: r.stats,
          heatState: r.heatState,
          flowState: r.flowState,
          solidState: r.solidState,
        }
        save((all) =>
          [...all.filter((v) => signature(v.settings) !== signature(r.settings)), item].slice(-8),
        )
        finish(r)
        advance((i) => i + 1)
        terminate()
      }
    }
    worker.onerror = () => {
      if (solver.current === worker) {
        fail({ code: 0 })
        terminate()
      }
    }
    worker.postMessage({
      increment,
      d: draft.d,
      s: settings,
      surface: study
        ? {
            triangles: study.triangles,
            geometry: study.geometry,
            pressure: study.pressure,
            tetra: study.tetra,
          }
        : undefined,
    })
  }
  function repeat(next: Inputs) {
    if (busy) return
    patch(next, true)
    solve(next)
  }
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    // Known examples may run on open. Large user imports require an explicit click.
    if (importCase) void attach(undefined, importCase, query.get('fem') ?? undefined)
    else if (initialCase !== 'euler' && auto(s)) solve()
    return () => {
      solver.current?.terminate()
      solver.current = null
      dialog.close()
    }
  }, [])
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => shared(false), 1800)
    return () => clearTimeout(id)
  }, [copied])
  const link = (to?: string) => {
    const url = new URL(
      local?.pressure && isResearch(local.demo)
        ? researchLink(local.demo, s, local.pressure, lang, to, displayedPlot)
        : href({ ...draft, volume: volume(s) }, lang, pins, to, view),
    )
    url.searchParams.set('show', 'volume')
    if (displayedStep && result && !stale) url.searchParams.set('increment', String(displayedStep))
    else url.searchParams.delete('increment')
    return url.href
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link())
      shared(true)
    } catch {
      window.prompt(t('条件を共有', 'Share inputs'), link())
    }
  }
  const grid = preview?.stats ?? (!busy ? result?.stats : undefined)
  const stage = progress?.stage,
    active = progress?.stats
  const increments = s.steps * (hasPlastic(s) && s.cycle === 'unload' ? 2 : 1)
  const external = s.mode === 'coupled' && !!local?.pressure
  const fitted = external && s.pressureGrid === 'tet4'
  const fitting = busy && fitted && local?.tetra ? meshCounts(local.tetra) : undefined
  const flow = stage === 'flow',
    ratio =
      stage === 'mesh' || stage === 'stl'
        ? 0
        : flow
          ? (active!.stepFlow / stepsFor(s)) * (s.mode === 'coupled' ? 0.78 : 1)
          : (s.mode === 'coupled' && !external ? 0.78 : 0) +
            ((active?.step || 0) / increments) * (s.mode === 'coupled' && !external ? 0.22 : 1)
  const changed = result && !busy && !error && stale
  const refine = result && Math.min(64, Math.ceil(result.settings.resolution / 8) * 8 + 8)
  const prompt = t(
    '条件を確認し「計算を実行」を押してください。',
    'Review the settings and choose Run analysis.',
  )
  return (
    <dialog
      className="vl-window"
      data-mode={s.mode}
      data-busy={busy}
      aria-labelledby={euler ? 'el-title' : 'vl-title'}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      {euler ? (
        <EulerLab
          draft={draft}
          direct={
            automatic === undefined
              ? undefined
              : {
                  mach: automatic,
                  angle: s.angle,
                  sideslip: s.sideslip,
                  young: s.youngGpa,
                  structure: s,
                }
          }
          surface={local && (!local.demo || local.demo === 'stl') ? local : undefined}
          lang={lang}
          t={t}
          close={close}
          back={() => openEuler(false)}
          transfer={(files) => {
            openEuler(false)
            void attach(files, 'stl', undefined, true)
          }}
        />
      ) : (
        <div className="vl-layout" data-edit={edit}>
          <header className="vl-head">
            {local ? <Boxes className="vl-stl-logo" /> : <Mini d={draft.d} paint={draft.paint} />}
            <div className="vl-id">
              <span>
                {app} · {t('全機3D解析', 'Full airframe · 3D lab')}
              </span>
              <h2 id="vl-title">{local?.name ?? draft.name}</h2>
            </div>
            <div className="vl-actions">
              {!local && (
                <button
                  onClick={engineering}
                  title={t('熱、翼、電池の工学解析へ', 'Thermal, wing and battery studies')}
                  aria-label={t('工学解析', 'Engineering')}
                >
                  <Activity />
                  <span>{t('工学解析', 'Engineering')}</span>
                </button>
              )}
              <button
                data-volume-json
                title={t('条件と一致する計算結果を保存', 'Save inputs and matching results')}
                aria-label={t('条件をJSONで保存', 'Save inputs as JSON')}
                onClick={() =>
                  local
                    ? exportStudy(local, stale ? undefined : result)
                    : exportJSON(
                        { ...draft, volume: volume(s) },
                        record,
                        stale ? undefined : result,
                      )
                }
              >
                <FileJson />
                <span>JSON</span>
              </button>
              {(!local || (isResearch(local.demo) && s.mode === 'coupled')) && (
                <>
                  <button
                    onClick={copy}
                    aria-label={
                      copied ? t('コピー済み', 'Copied') : t('共有リンクをコピー', 'Share link')
                    }
                  >
                    {copied ? <Check /> : <Clipboard />}
                    <span>{copied ? t('コピー済み', 'Copied') : t('共有', 'Share')}</span>
                  </button>
                  <a
                    className="vl-cross"
                    href={link(destination)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t(destination + 'で開く', 'Open in ' + destination)}
                  >
                    {destination}
                    <ArrowUpRight />
                  </a>
                </>
              )}
            </div>
            <IconButton className="vl-close" title={t('閉じる', 'Close')} onClick={close}>
              <X />
            </IconButton>
          </header>
          <nav className="vl-modes" aria-label={t('全機解析の種類', 'Analysis type')}>
            {modes.map(([m, Icon, ja, en]) => (
              <button
                type="button"
                key={m}
                data-volume-mode={m}
                aria-pressed={s.mode === m}
                disabled={busy}
                onClick={() => {
                  patch({ mode: m })
                  editing(true)
                }}
              >
                <Icon />
                {m === 'coupled' && local?.pressure
                  ? local.pressure.solver === 'Euler 3D'
                    ? 'Euler → FEM'
                    : 'SU2 → FEM'
                  : s.law === 'linear' && m === 'solid'
                    ? t('線形FEM', 'Linear FEM')
                    : s.law === 'finiteJ2' && m === 'solid'
                      ? t('有限ひずみJ2', 'Finite J2')
                      : s.law === 'j2' && m === 'solid'
                        ? t('弾塑性FEM', 'J2 FEM')
                        : t(ja, en)}
              </button>
            ))}
            <button
              type="button"
              disabled={busy}
              data-open-euler
              aria-pressed={false}
              aria-label={t('Euler 3D 圧縮性流れ', 'Euler 3D compressible flow')}
              onClick={() => {
                setAutoMach(undefined)
                openEuler(true)
              }}
            >
              <Wind />
              Euler 3D
            </button>
            <span>
              {t('概念設計用', 'Concept study')} ·{' '}
              {s.support === 'inertia' && s.inertiaKg && s.mode !== 'flow'
                ? fmt(s.inertiaKg, 2) + ' kg'
                : local && !local.geometry.massKg
                  ? 'STL'
                  : fmt(local?.geometry.massKg ?? draft.d.mass, 2) + ' kg'}
            </span>
          </nav>
          <button className="vl-mobile" onClick={() => editing(!edit)} aria-expanded={edit}>
            {edit ? <Menu /> : <SlidersHorizontal />}
            {edit ? t('結果に戻る', 'See results') : t('条件を編集', 'Edit inputs')}
          </button>
          <div className="vl-body">
            <Controls
              auto={(mach) => {
                setAutoMach(mach)
                openEuler(true)
              }}
              surface={{ local, leave, attach, update }}
              s={s}
              busy={busy}
              draft={draft}
              t={t}
              patch={patch}
              reset={(example) => patch(example ? cases[example] : {}, true)}
              run={() => solve()}
              cancel={cancel}
              version={version}
            />
            <div className="vl-results" ref={scroll}>
              {!local &&
                review(draft.id) &&
                (draft.snapshot || review(draft.id) !== 'historical-rotor') && (
                  <div className="vl-message is-alert" data-model-review={review(draft.id)}>
                    {caution(draft.id, t)}
                  </div>
                )}
              {busy && (
                <section className="vl-progress" role="status">
                  <div>
                    <strong>
                      {stage === 'stl'
                        ? t('STLを検証中', 'Checking STL')
                        : stage === 'mesh'
                          ? t('立体格子を生成中', 'Meshing solids')
                          : stage === 'heat'
                            ? t('温度分布を計算中', 'Solving conduction')
                            : flow
                              ? t('CFDを計算中', 'Solving flow')
                              : t('FEMを計算中', 'Solving solid')}
                    </strong>
                    {stage !== 'stl' && stage !== 'mesh' && stage !== 'heat' && (
                      <span>
                        {flow
                          ? (active?.stepFlow || 0) + ' / ' + stepsFor(s)
                          : t('荷重 ', 'Load ') +
                            (active?.step || 1) +
                            ' / ' +
                            increments +
                            ' · Newton ' +
                            (active?.newton || 0)}
                      </span>
                    )}
                    <button onClick={cancel} data-stop-solve>
                      <Square />
                      {t('停止', 'Stop')}
                    </button>
                  </div>
                  <progress max={1} value={Math.min(0.995, ratio)} />
                </section>
              )}
              {error && (
                <div role="alert" data-volume-error={error.code} className="vl-message is-alert">
                  <TriangleAlert />
                  <span>
                    {t(...(reasons[error.code] ?? reasons[0]))}
                    {error.code === 4 && error.info
                      ? ' ' + t('領域の数 ', 'Regions ') + error.info.components
                      : ''}
                    {error.info?.relative
                      ? ' · ' + t('残差 ', 'Residual ') + error.info.relative.toExponential(2)
                      : ''}
                  </span>
                </div>
              )}
              {stopped && (
                <p className="vl-message" role="status">
                  {t(
                    '停止しました。途中の計算値は採用していません。',
                    'Stopped. Partial results were discarded.',
                  )}
                </p>
              )}
              {result && !busy && (changed || error || stopped) && (
                <p className="vl-message is-alert" data-stale>
                  {t(
                    '以下は前回完了した計算です。新しい条件は未反映です。',
                    'Last completed run shown below. New inputs are pending.',
                  )}
                </p>
              )}
              {grid && (
                <div className="vl-gridline" data-volume-grid>
                  <b>
                    <Grid3X3 />
                    {fmt(fitting?.e ?? grid.solidCells)} {t('立体要素', 'solid cells')}
                  </b>
                  {grid.stepFlow > 0 && (
                    <span>
                      {fmt(grid.gridCells - grid.solidCells)} {t('流体セル', 'fluid cells')}
                    </span>
                  )}
                  {(busy ? fitted : result?.fields.Tets) ? (
                    <span>
                      TET4 · {fmt(fitting?.n ?? grid.nodes)} {t('節点', 'nodes')}
                    </span>
                  ) : (
                    <span>Δx {fmt(grid.h, 4)} m</span>
                  )}
                  {grid.chordCells > 0 && (
                    <span
                      title={t(
                        '主翼面積 ÷ 翼幅 ÷ 格子幅。複葉と箱翼は片面の面積。',
                        'Wing area / span / cell size. Half the area for biplanes and box wings.',
                      )}
                    >
                      {t('平均翼弦', 'Mean chord')} {fmt(grid.chordCells, 2)} {t('セル', 'cells')}
                    </span>
                  )}
                  {(busy ? fitted : result?.fields.Tets) ? (
                    <span>{t('外形に沿う四面体', 'Boundary-fitted tetrahedra')}</span>
                  ) : (
                    <span>
                      {grid.nx} × {grid.ny} × {grid.nz}
                    </span>
                  )}
                </div>
              )}
              {busy ? (
                preview ? (
                  <div className="vl-complete" key={serial + 1}>
                    {external ? (
                      <StepView
                        key="field"
                        id={id}
                        triangles={local?.triangles}
                        demo={local?.demo}
                        localFlow={local?.flow}
                        result={{ preview, settings: s }}
                        onPlot={displayPlot}
                        initialStep={increment}
                        onStep={displayStep}
                        d={draft.d}
                        t={t}
                      />
                    ) : (
                      <Figure
                        key="preview"
                        id={id}
                        triangles={local?.triangles}
                        demo={local?.demo}
                        localFlow={local?.flow}
                        scene={preview}
                        d={draft.d}
                        settings={s}
                        t={t}
                      />
                    )}
                  </div>
                ) : (
                  <div className="vl-loading">{t('数値計算を準備中…', 'Preparing solver…')}</div>
                )
              ) : result ? (
                <div className="vl-complete" key={serial} data-volume-ready={serial}>
                  <StatsLine r={result} t={t} />
                  <StepView
                    key="field"
                    id={id}
                    triangles={local?.triangles}
                    demo={local?.demo}
                    localFlow={local?.flow}
                    result={result}
                    onPlot={displayPlot}
                    initialStep={increment}
                    onStep={displayStep}
                    d={draft.d}
                    t={t}
                  />
                  <div className="vl-row">
                    {!local && (
                      <a
                        className="vl-batch-link"
                        target="_blank"
                        rel="noreferrer"
                        href={'./?creative=' + draft.id + '&lang=' + lang + '&show=volume-data'}
                      >
                        {t('全機の結果一覧', 'All 3D results')}
                        <ArrowUpRight />
                      </a>
                    )}
                    <p>
                      {t(
                        'ドラッグで回転・断面移動 · 指した位置の値を表示',
                        'Drag to rotate or pan slices · point to inspect',
                      )}
                    </p>
                    {!stale &&
                      (local?.demo === 'crm85' ||
                        local?.demo === 'crm85m' ||
                        local?.demo === 'fin85') &&
                      external &&
                      local.pressure && (
                        <button
                          data-equal-pressure
                          onClick={() =>
                            repeat({
                              ...result.settings,
                              pressurePa:
                                s.pressurePa === referencePressure
                                  ? local.pressure!.dynamicPa
                                  : referencePressure,
                            })
                          }
                        >
                          <ArrowRightLeft />
                          {s.pressurePa === referencePressure
                            ? t('M 0.85の動圧に戻す', 'Restore M 0.85 q')
                            : t('動圧をM 0.35にそろえる', 'Match M 0.35 q')}
                        </button>
                      )}
                    {!stale && result.fields.Tractions && external && (
                      <button
                        data-switch-load
                        onClick={() =>
                          repeat({
                            ...result.settings,
                            wallLoad: s.wallLoad === 'total' ? 'pressure' : 'total',
                          })
                        }
                      >
                        <ArrowRightLeft />
                        {s.wallLoad === 'total'
                          ? t('圧力のみと比較', 'Compare pressure only')
                          : t('壁面摩擦を含める', 'Include wall shear')}
                      </button>
                    )}
                    {!stale && fitted && (
                      <button
                        data-switch-skin
                        onClick={() =>
                          repeat({
                            ...result.settings,
                            skinThicknessMm: s.skinThicknessMm > 0 ? 0 : 2,
                          })
                        }
                      >
                        <ArrowRightLeft />
                        {s.skinThicknessMm > 0
                          ? t('外板を外して比較', 'Compare without skin')
                          : t('外板2 mmを追加', 'Add 2 mm skin')}
                      </button>
                    )}
                    {!stale &&
                      local?.tetra &&
                      external &&
                      !s.skinThicknessMm &&
                      s.thermalLoad === 'off' && (
                        <button
                          data-switch-mesh
                          onClick={() =>
                            repeat({
                              ...result.settings,
                              pressureGrid: fitted ? 'hex8' : 'tet4',
                            })
                          }
                        >
                          <ArrowRightLeft />
                          {fitted
                            ? t('六面体と比較', 'Compare HEX8')
                            : t('四面体と比較', 'Compare TET4')}
                        </button>
                      )}
                    {!stale &&
                      !result.fields.Tets &&
                      refine &&
                      refine > result.settings.resolution && (
                        <button
                          data-refine
                          onClick={() => repeat({ ...result.settings, resolution: refine })}
                        >
                          <Grid3X3 />
                          {t('格子比較', 'Refine')} {result.settings.resolution} → {refine}
                        </button>
                      )}
                    {!stale && result.fields.Flow && s.lengths < 8 && (
                      <button
                        data-extend-time
                        onClick={() =>
                          repeat({
                            ...result.settings,
                            lengths: Math.min(8, 2 * s.lengths),
                          })
                        }
                      >
                        <Wind />
                        {t('時間を延長', 'Run longer')} {fmt(Math.min(8, 2 * s.lengths))} L/U
                      </button>
                    )}
                    {!stale && hasSolid(result.settings) && (
                      <button
                        data-law-compare
                        onClick={() =>
                          repeat({
                            ...result.settings,
                            law: s.law === 'neo' ? 'linear' : 'neo',
                          })
                        }
                      >
                        <ArrowRightLeft />
                        {s.law === 'neo'
                          ? t('線形と比較', 'Compare linear')
                          : t('超弾性と比較', 'Compare hyperelastic')}
                      </button>
                    )}
                  </div>
                  {!stale && !busy && result.fields.Tets && result.solidState === 'converged' && (
                    <Suspense fallback={null}>
                      <LiveTetra
                        r={result}
                        t={t}
                        lang={lang}
                        demo={local?.demo}
                        focus={query.get('order') === '10'}
                      />
                    </Suspense>
                  )}
                  <Compare rows={rows} t={t} id={id} rerun={repeat} disabled={busy} />
                  {result.fields.SurfaceCp && local?.demo && local.demo !== 'stl' && (
                    <ExternalHistory key={local.demo} demo={local.demo} t={t} />
                  )}
                  {(result.fields.Flow || (result.fields.SurfaceCp && local?.demo)) && (
                    <Evidence
                      key={id}
                      demo={result.fields.SurfaceCp ? local?.demo : undefined}
                      t={t}
                      initial={id}
                    />
                  )}
                  <Details r={result} t={t} id={id} fullSpan={local?.pressure?.domain === 'full'} />
                </div>
              ) : (
                <div className="vl-loading">
                  {local ? <Boxes /> : <Mini d={draft.d} paint={draft.paint} />}
                  <p>{prompt}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </dialog>
  )
}
