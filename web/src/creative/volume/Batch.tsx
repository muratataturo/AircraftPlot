import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Download,
  Search,
  X,
} from 'lucide-react'
import { IconButton, csv, download as saveFile, query, type Locale } from '../../common'
import { app } from '../../creativeHost'
import { variations } from '../../generated/kernel'
import { matches, queryTerms, fresh, archived, href, type Atlas } from '../catalog'
import { gradeName, originLabel } from '../Library'
import { Mini } from '../Drawing'
import { number, safeCell, type T, type Entry, type Draft, type Design } from '../types'
import { volume } from './inputs'
import { review, caution } from './review'
import {
  GridSurvey,
  type Survey,
  matchesSurvey,
  fields,
  screenings,
  surveyName,
} from './GridSurvey'
import './batch.css'

type Row = [
  string | number,
  number,
  number | string,
  number | string,
  number | string,
  ...(number | null)[],
]
type Dataset = {
  survey?: Survey
  schema: string
  fields: string[]
  all: Row[]
  table6: Row[]
  all_5L: Row[]
  table6_5L: Row[]
}
type Item = {
  hz?: number[] | null
  row: Row
  record: Entry
  index: number
  d: Design
  title: string
}
type Props = { atlas: Atlas; t: T; lang: Locale; close: () => void }
const labels = [
  'solidCells',
  'meanLift',
  'meanDrag',
  'coupled_maxDispMm',
  'coupled_maxMisesMPa',
  'vertical_maxDispMm',
  'vertical_maxMisesMPa',
  'flowResidual',
  'blockage',
  'maxMach',
  'maxDensityChange',
]
const expected = ['id', 'shape', 'flowState', 'coupledState', 'verticalState', ...labels]
const format = (v: number | null) =>
  v == null
    ? '—'
    : v !== 0 && (Math.abs(v) < 0.001 || Math.abs(v) > 1e5)
      ? v.toExponential(2)
      : number(v, Math.abs(v) < 0.1 ? 6 : 4)
const source = (r: Entry, t: T) =>
  r.origin === 'studies'
    ? t('研究例', 'Study')
    : r.origin === 'new'
      ? t('基本形状', 'Template')
      : originLabel(r.origin)
const label = (v: string | number) => (v === 1 ? 'settled' : v === 0 ? 'snapshot' : v)
const state = (v: string | number) => (v === 1 ? 'converged' : v)
const status = (r: Row, t: T) =>
  r[2] === 1
    ? t('変化小', 'Small change')
    : r[2] === 0
      ? t('変化あり', 'Changing')
      : t('停止', 'Stopped')
const flagged = (r: Row) => (r[13] ?? 0) > 0.08 || (r[14] ?? 0) > 0.3 || (r[15] ?? 0) > 0.05
const perPage = 24

function scatter(items: Item[], mode: number, log: boolean) {
  const [xKey, yKey] = [
    [7, 6],
    [8, 9],
    [10, 11],
    [0, 0],
    [0, 0],
  ][mode]
  const points: { item: Item; x: number; y: number }[] = []
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const item of items) {
    const x = mode === 3 ? item.d.span : mode === 4 ? item.d.mass : item.row[xKey],
      y = mode >= 3 ? item.hz?.[0] : item.row[yKey]
    if (typeof x !== 'number' || typeof y !== 'number') continue
    points.push({ item, x, y })
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  const norm = (a: number, b: number, v: number) => (a === b ? 0.5 : (v - a) / (b - a))
  const xlog = log && minX > 0 && maxX > minX,
    ylog = log && minY > 0 && maxY > minY
  const project = (a: number, b: number, v: number, apply: boolean) =>
    apply ? norm(Math.log(a), Math.log(b), Math.log(v)) : norm(a, b, v)
  for (const p of points) {
    p.x = project(minX, maxX, p.x, xlog)
    p.y = 1 - project(minY, maxY, p.y, ylog)
  }
  return { points, minX, minY, maxX, maxY, xlog, ylog }
}
function Plot({
  items,
  chosen,
  mode,
  onPick,
  t,
  log,
}: {
  log: boolean
  items: Item[]
  chosen: Item
  mode: number
  onPick: (i: Item) => void
  t: T
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { points, minX, minY, maxX, maxY, xlog, ylog } = useMemo(
    () => scatter(items, mode, log),
    [items, mode, log],
  )
  const [size, resize] = useState([460, 144])
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => resize([e.contentRect.width, e.contentRect.height]))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const [w, h] = size
  const pos = (x: number, y: number) => [9 + x * (w - 18), 9 + y * (h - 18)]
  useEffect(() => {
    const c = ref.current!,
      ratio = 2
    c.width = w * ratio
    c.height = h * ratio
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.strokeStyle = '#ffffff21'
    ctx.lineWidth = 1
    for (let i = 0; i <= 4; i++) {
      const [x, y] = pos(i / 4, i / 4)
      ctx.beginPath()
      ctx.moveTo(x, 9)
      ctx.lineTo(x, h - 9)
      ctx.moveTo(9, y)
      ctx.lineTo(w - 9, y)
      ctx.stroke()
    }
    const radius = points.length > 2000 ? 1.85 : points.length > 120 ? 2.5 : 3.5
    for (const p of points) {
      const [x, y] = pos(p.x, p.y)
      ctx.fillStyle = mode >= 3 || p.item.row[2] === 1 ? '#58dfc7bb' : '#ffb569bb'
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    const selected = points.find((p) => p.item === chosen)
    if (selected) {
      const [x, y] = pos(selected.x, selected.y)
      ctx.strokeStyle = '#091b30'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }, [points, chosen, w, h, mode])
  const x =
    (mode === 3
      ? t('翼幅 m', 'Span m')
      : mode === 4
        ? t('総質量 kg', 'Gross mass kg')
        : mode
          ? t('最大変位 mm', 'Peak displacement mm')
          : 'CD') + (xlog ? ' · log' : '')
  const y =
    (mode >= 3 ? t('1次 Hz', 'First mode Hz') : mode ? t('相当応力 MPa', 'von Mises MPa') : 'CL') +
    (ylog ? ' · log' : '')
  return (
    <div className="vb-plot">
      <div>
        <strong>{y}</strong>
        <span>{points.length ? format(maxY) : '—'}</span>
        <span>{points.length ? format(minY) : '—'}</span>
      </div>
      <canvas
        ref={ref}
        role="img"
        aria-label={
          y + ' / ' + x + ' · ' + t('表でも同じ数値を選べます', 'Also available in the table')
        }
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          let best: Item | undefined,
            dist = 18
          for (const p of points) {
            const [x, y] = pos(p.x, p.y)
            const d = Math.hypot(e.clientX - rect.x - x, e.clientY - rect.y - y)
            if (d < dist) {
              dist = d
              best = p.item
            }
          }
          if (best) onPick(best)
        }}
      />
      <div className="vb-axis">
        <span>{points.length ? format(minX) : '—'}</span>
        <strong>{x}</strong>
        <span>{points.length ? format(maxX) : '—'}</span>
      </div>
    </div>
  )
}

const sizingFields = [
  'series',
  'parallel',
  'kg',
  'peakCellC',
  'marginK',
  'previousPeakC',
  'evaluations',
] as const

export default function Batch({ atlas, t, lang, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [data, load] = useState<Dataset>()
  const [bad, fail] = useState(false),
    [attempt, retry] = useState(0)
  const [preferLong, extend] = useState(query.get('time') !== '2.5'),
    [log, setLog] = useState(true)
  const [table, choose] = useState(query.get('batch') === 'table6')
  const [q, find] = useState(query.get('q') ?? '')
  const [audit, screen] = useState(screenings.find((v) => v === query.get('survey')) ?? '')
  const [origin, filter] = useState(''),
    [flow, restrict] = useState('')
  const [sort, order] = useState(0),
    [reverse, flip] = useState(false)
  const [chart, axis] = useState(
      query.get('plot') === 'frequency' ? (query.get('against') === 'mass' ? 4 : 3) : 0,
    ),
    [page, go] = useState(0),
    [id, select] = useState<number>()
  const [match, group] = useState<number>()
  const gridRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    const task = new AbortController()
    fail(false)
    fetch('./examples/volume/baselines.json', { signal: task.signal })
      .then(async (res) => {
        if (!res.ok) throw Error('dataset')
        const payload = (await res.json()) as Dataset
        if (payload.schema !== 'volume-batch/1' || payload.fields.join() !== expected.join())
          throw Error('schema')
        if (
          payload.survey &&
          (payload.survey.fields.join() !== fields ||
            payload.survey.rows.length !== payload.all.length)
        )
          throw Error('survey')
        if (!task.signal.aborted) load(payload)
      })
      .catch(() => {
        if (!task.signal.aborted) fail(true)
      })
    return () => task.abort()
  }, [attempt])
  const hasLong = !!(table ? data?.table6_5L.length : data?.all_5L.length)
  const long = preferLong && hasLong
  const trials = useMemo(
    () => variations(atlas.entries.get('box')!.base, 'table6', 1),
    [atlas.entries],
  )
  const elastic = table ? data?.survey?.boxModes : data?.survey?.modes
  const mode = chart >= 3 && !elastic ? 0 : chart
  const rows = useMemo(() => {
    const items: Item[] = []
    if (data) {
      const payload = table ? (long ? data.table6_5L : data.table6) : long ? data.all_5L : data.all
      for (const [index, row] of payload.entries()) {
        const id = table ? 'box' : String(row[0])
        const record = archived(id) ?? atlas.entries.get(id)
        if (!record) continue
        const d = table ? { ...record.base, ...trials[index] } : record.base
        const title = table ? 'DOXWING · ' + (index + 1).toString().padStart(3, '0') : record.name
        items.push({ row, record, index, d, title, hz: elastic?.[index] })
      }
    }
    return items
  }, [atlas.entries, data, trials, table, long, elastic])
  const filtered = useMemo(() => {
    const keys = queryTerms(q)
    const visible = rows.filter(({ row, record, index }) => {
      if (
        !table &&
        audit &&
        data?.survey &&
        !matchesSurvey(
          audit,
          data.survey.rows[index],
          data.survey.baseline?.[record.id],
          data.survey.margin?.[record.id],
        )
      )
        return false
      if (!table && (!matches(record, keys) || (origin && origin !== record.origin))) return false
      if (match != null && row[1] !== match) return false
      if (flow === 'review') return !!review(record.id)
      if (flow === 'screened')
        return !review(record.id) && !flagged(row) && row[2] === 1 && row[3] === 1 && row[4] === 1
      if (flow === 'flagged') return flagged(row)
      if (flow === 'stop') return typeof row[2] === 'string' || row[3] !== 1 || row[4] !== 1
      return flow === '' || String(row[2]) === flow
    })
    if (sort)
      visible.sort((a, b) => {
        const x = sort === -1 ? a.hz?.[0] : a.row[sort],
          y = sort === -1 ? b.hz?.[0] : b.row[sort]
        if (typeof x !== 'number' || typeof y !== 'number')
          return Number(typeof x !== 'number') - Number(typeof y !== 'number')
        return (x - y) * (reverse ? -1 : 1)
      })
    return visible
  }, [rows, sort, reverse, table, q, flow, origin, match, audit, data?.survey])
  const ready = useMemo(() => {
    const survey = data?.survey
    if (table || !survey?.jobs) return []
    return filtered.flatMap(({ index, record }) => {
      const row = survey.rows[index],
        fingerprints = survey.jobs[record.id]
      if (row[2] !== 'ready' || !fingerprints || !row[8]) return []
      const [gridSHA256, tetraSHA256] = fingerprints
      return [
        { id: record.id, cells: row[8], mach: row[5], reynolds: row[6], gridSHA256, tetraSHA256 },
      ]
    })
  }, [data?.survey, table, filtered])
  const total = filtered.length,
    pages = Math.max(1, Math.ceil(total / perPage))
  const display = Math.min(page, pages - 1)
  const visible = filtered.slice(display * perPage, (display + 1) * perPage)
  const selected = visible.find((item) => item.index === id) ?? visible[0]
  const initial = selected ? (table ? data?.table6 : data?.all)?.[selected.index] : undefined
  const extended = selected ? (table ? data?.table6_5L : data?.all_5L)?.[selected.index] : undefined
  const distinct = useMemo(() => new Set(filtered.map((x) => x.row[1])).size, [filtered])
  const settled = useMemo(
    () => filtered.reduce((n, { row }) => n + Number(row[2] === 1), 0),
    [filtered],
  )
  const reset = () => {
    go(0)
    select(undefined)
    gridRef.current?.scrollTo(0, 0)
  }
  function open(item: Item, vertical: boolean) {
    const draft: Draft = {
      ...fresh(item.record),
      name: item.title,
      d: item.d,
      volume: volume({
        resolution: 24,
        lengths: long && !vertical ? 5 : 2.5,
        mode: vertical ? 'solid' : 'coupled',
      }),
    }
    return href(draft, lang) + '&show=volume' + (vertical ? '' : '&plot=pressure')
  }
  function download() {
    csv(
      [
        [
          'index',
          'id',
          'name',
          'source',
          'coverage',
          'modelReview',
          'omitted',
          'lengths',
          'area_m2',
          'span_m',
          'mass_kg',
          'taper',
          ...expected.slice(1),
          ...(elastic ? ['free_hz1', 'free_hz2', 'free_hz3', 'free_hz4'] : []),
          ...(!table && data?.survey ? data.survey.fields.map((k) => 'survey_' + k) : []),
          ...(!table && data?.survey?.sizing ? sizingFields.map((k) => 'resized_' + k) : []),
          ...(!table && data?.survey?.baseline
            ? [
                'initial_worstC',
                'initial_above50',
                'margin_state',
                'margin_kg',
                'margin_series',
                'margin_parallel',
                'margin_worstC',
                'margin_targetC',
                'margin_counts',
              ]
            : []),
        ],
        ...filtered.map(({ index, row, record, title, d }) => [
          index,
          record.id,
          safeCell(title),
          safeCell(record.link ?? ''),
          record.grade,
          review(record.id) ?? '',
          safeCell(record.omitted ?? ''),
          long ? 5 : 2.5,
          d.area,
          d.span,
          d.mass,
          d.taper,
          row[1],
          label(row[2]),
          state(row[3]),
          state(row[4]),
          ...row.slice(5).map((x) => x ?? ''),
          ...(elastic ? (elastic[index] ?? ['', '', '', '']) : []),
          ...(!table && data?.survey ? data.survey.rows[index].map((x) => x ?? '') : []),
          ...(!table && data?.survey?.sizing
            ? sizingFields.map((k) => data.survey!.sizing[record.id]?.[k] ?? '')
            : []),
          ...(!table && data?.survey?.baseline
            ? [
                data.survey.baseline[record.id]?.worstC ?? '',
                data.survey.baseline[record.id]?.exceed ?? '',
                ...(
                  ['state', 'kg', 'series', 'parallel', 'worstC', 'targetC', 'evaluations'] as const
                ).map((k) => data.survey!.margin?.[record.id]?.[k] ?? ''),
              ]
            : []),
        ]),
      ],
      table ? 'box-600-3d-filtered' : 'aircraft-3d-filtered',
    )
  }
  const loading = !data || (!atlas.ready && !table)
  const columns: [number, string][] = [
    [1, t('格子ID', 'Grid ID')],
    [5, t('要素数', 'Cells')],
    [6, 'CL'],
    [7, 'CD'],
    [8, 'mm'],
    [9, 'MPa'],
    [10, 'mm'],
    [11, 'MPa'],
  ]
  if (elastic) columns.push([-1, 'Hz'])
  function modalLink(item: Item) {
    return (
      href({ ...fresh(item.record), name: item.title, d: item.d }, lang) +
      '&show=engineering&module=structure&vibration=1'
    )
  }
  return (
    <dialog
      className="vb-dialog"
      data-volume-batch
      aria-labelledby="vb-title"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="vb-shell">
        <header className="vb-title">
          <div>
            <small>
              {app} · {t('全機3D解析', '3D lab')}
            </small>
            <h2 id="vb-title">{t('一括計算の結果', 'Airframe results')}</h2>
          </div>
          {!!data?.all_5L.length && (
            <a
              className="vb-download"
              href={
                'https://github.com/muratataturo/' +
                app +
                '/releases/download/v1.4.0/aircraft-3d-1.4.0.zip'
              }
            >
              <Download />
              {t('一括', 'Full')} ZIP
            </a>
          )}
          <IconButton title={t('閉じる', 'Close')} onClick={close}>
            <X />
          </IconButton>
        </header>
        <div className="vb-scroll">
          <div className="vb-tools">
            <div role="group" aria-label={t('計算対象', 'Collection')}>
              <button
                data-batch-source="all"
                aria-pressed={!table}
                onClick={() => {
                  choose(false)
                  group(undefined)
                  reset()
                }}
              >
                {t('機体カタログ', 'Catalog')}
              </button>
              <button
                data-batch-source="table6"
                aria-pressed={table}
                onClick={() => {
                  choose(true)
                  group(undefined)
                  reset()
                }}
              >
                {t('箱翼600案', '600 box wings')}
              </button>
            </div>
            {!table && (
              <>
                <label>
                  <Search />
                  <input
                    data-batch-search
                    type="search"
                    aria-label={t('機体を検索', 'Find aircraft')}
                    placeholder={t('機体を検索', 'Find aircraft')}
                    value={q}
                    onChange={(e) => {
                      find(e.target.value)
                      reset()
                    }}
                  />
                </label>
                <select
                  aria-label={t('データ出典', 'Data source')}
                  value={origin}
                  onChange={(e) => {
                    filter(e.target.value)
                    reset()
                  }}
                >
                  <option value="">{t('すべての出典', 'All sources')}</option>
                  {['studies', 'new', 'openap', 'world', 'haw', 'fast', 'faa'].map((s) => (
                    <option value={s} key={s}>
                      {s === 'studies'
                        ? t('研究例', 'Studies')
                        : s === 'new'
                          ? t('基本形状', 'Templates')
                          : originLabel(s)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {!table && data?.survey && (
              <select
                data-batch-audit
                aria-label={t('格子と電池条件', 'Grid and battery filter')}
                value={audit}
                onChange={(e) => {
                  screen(e.target.value)
                  reset()
                }}
              >
                {['', ...screenings].map((k) => (
                  <option key={k} value={k}>
                    {surveyName(k, t)}
                    {k === 'ready'
                      ? ' · ' + number(data.survey!.states.prism.ready)
                      : k === 'thermal'
                        ? ' · ' + number(data.survey!.states.transient.solved)
                        : ''}
                  </option>
                ))}
              </select>
            )}
            <select
              data-batch-time
              aria-label={t('計算時間', 'Flow duration')}
              value={long ? '5' : '2.5'}
              onChange={(e) => {
                extend(e.target.value === '5')
                go(0)
                select(undefined)
              }}
            >
              <option value="2.5">2.5 L / U</option>
              {hasLong && <option value="5">5 L / U</option>}
            </select>
            <select
              data-batch-status
              aria-label={t('計算状態', 'Solver state')}
              value={flow}
              onChange={(e) => {
                restrict(e.target.value)
                reset()
              }}
            >
              <option value="">{t('全状態', 'All states')}</option>
              <option value="1">{t('流れの変化小', 'Small flow change')}</option>
              <option value="0">{t('流れが変化中', 'Still changing')}</option>
              <option value="review">{t('形状を要確認', 'Review geometry')}</option>
              <option value="screened">{t('変化小・注意表示なし', 'Settled, no flags')}</option>
              <option value="flagged">
                {t('閉塞・密度・Maに注意', 'Check blockage / Mach / density')}
              </option>
              <option value="stop">{t('計算停止あり', 'Solver stopped')}</option>
            </select>
            <button disabled={!total || loading} data-batch-export onClick={download}>
              <Download />
              CSV
            </button>
          </div>
          {!table && data?.survey?.jobs && (
            <details className="vb-fleet" data-fleet>
              <summary>
                {t('粘性流れの一括解析をPCで準備', 'Prepare a local RANS batch')} ·{' '}
                {ready.length.toLocaleString('en-US')} / {total.toLocaleString('en-US')}
              </summary>
              <div>
                <p>
                  {t(
                    '全ページの絞り込み結果から、設計巡航で格子検査を通った機体を表示順で保存します。下のコマンドは先頭1機の入力を生成します。流れの計算には別途SU2が必要です。',
                    'Export the ordered, filtered list across pages, including only designs that pass the cruise mesh check. The command prepares the first case. Flow solves require a separate SU2 installation.',
                  )}
                </p>
                <div className="vb-rerun">
                  <button
                    type="button"
                    data-save-fleet
                    disabled={!ready.length}
                    onClick={() =>
                      saveFile(
                        new Blob(
                          [JSON.stringify({ schema: 'aero-fleet/1', airframes: ready }) + '\n'],
                          { type: 'application/json' },
                        ),
                        'fleet.json',
                      )
                    }
                  >
                    <Download /> {t('解析リスト', 'Analysis plan')} ·{' '}
                    {ready.length.toLocaleString('en-US')}
                  </button>
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={
                      'https://github.com/muratataturo/' +
                      app +
                      '/tree/master/examples/volume/prisms#fleet'
                    }
                  >
                    {t('複数機の計算と再開', 'Batch runs and resume')} <ArrowUpRight />
                  </a>
                </div>
                {ready.length > 0 && (
                  <code data-fleet-command>
                    python -m {app.toLowerCase()}.creative.volume.hybrid.fleet fleet.json work
                    --count 1
                  </code>
                )}
              </div>
            </details>
          )}
          <p className="vb-caption">
            {t(
              '最長辺Lを24分割、流速U、迎角5°、Re 100の模型流れです。平均圧力を500 Paの動圧で換算した場合と、上向き2 g相当の分布荷重を別々に解析しました。時間変化が小さくても、薄い翼を十分に表せない格子では実機の性能を判断できません。',
              '24 cells along the longest dimension, α 5°, Re 100. Mean pressure scaled by 500 Pa and a distributed 2 g load are separate cases. Slow changes in time do not establish mesh accuracy. Thin wings can be severely under-resolved.',
            )}
          </p>
          {(bad || atlas.failed.length > 0) && (
            <p role="alert">
              {t('一部のデータを取得できません。', 'Some data unavailable.')}{' '}
              <button
                onClick={() => {
                  if (bad) retry((n) => n + 1)
                  atlas.retry()
                }}
              >
                {t('再試行', 'Retry')}
              </button>
            </p>
          )}
          <div className="vb-count" role="status">
            {loading && !bad ? (
              t('計算結果を読込中…', 'Loading results…')
            ) : (
              <b data-batch-count={total}>
                {number(total)} {t('件', 'records')} · {number(distinct)}{' '}
                {t('格子形状', distinct === 1 ? 'grid shape' : 'grid shapes')}
              </b>
            )}
            {match != null && (
              <button
                data-clear-shape
                onClick={() => {
                  group(undefined)
                  reset()
                }}
              >
                G{match} <X />
              </button>
            )}
            <span>
              <i />
              {t('変化小', 'Small change')} {number(settled)}
            </span>
            <span>
              <i />
              {t('変化あり・停止', 'Changing / stopped')} {number(total - settled)}
            </span>
          </div>
          {selected ? (
            <div className="vb-summary">
              <section className="vb-chart">
                <div className="vb-axes">
                  {[
                    'CFD',
                    'CFD → FEM',
                    '2 g',
                    ...(elastic
                      ? [t('翼幅と振動', 'Span × Hz'), t('質量と振動', 'Mass × Hz')]
                      : []),
                  ].map((k, i) => (
                    <button
                      key={k}
                      data-batch-axis={i}
                      aria-pressed={i === mode}
                      onClick={() => axis(i)}
                    >
                      {k}
                    </button>
                  ))}
                  <button data-log-scale aria-pressed={log} onClick={() => setLog(!log)}>
                    {t('対数軸', 'Log axes')}
                  </button>
                  <small>{t('点または行を選択', 'Choose a point or row')}</small>
                </div>
                <Plot
                  log={log}
                  items={filtered}
                  chosen={selected}
                  mode={mode}
                  t={t}
                  onPick={(r) => {
                    go(Math.floor(filtered.indexOf(r) / perPage))
                    select(r.index)
                    gridRef.current?.scrollTo(0, 0)
                  }}
                />
              </section>
              <section className="vb-detail" data-batch-selected={selected.record.id}>
                <div className="vb-preview">
                  <Mini d={selected.d} paint="teal" />
                  <div>
                    <small>
                      {source(selected.record, t)}
                      {!['new', 'studies'].includes(selected.record.origin) &&
                        ' · ' + gradeName(selected.record.grade, t)}{' '}
                      · {selected.record.id}
                    </small>
                    <h3>{selected.title}</h3>
                  </div>
                </div>
                <p>
                  {t('翼幅', 'Span')} {number(selected.d.span)} m · {number(selected.d.area)} m² ·{' '}
                  {number(selected.d.mass)} kg {table && '· λ ' + selected.d.taper}
                </p>
                {review(selected.record.id) && (
                  <p data-model-review={review(selected.record.id)}>
                    {caution(selected.record.id, t)}{' '}
                    {selected.record.snapshot && (
                      <a
                        data-updated-rotor
                        href={
                          './examples/?study=rotor&design=' + selected.record.id + '&lang=' + lang
                        }
                      >
                        {t('更新した設計を比較', 'Compare the revised model')} ↗{' '}
                      </a>
                    )}
                    <a href={selected.record.link} target="_blank" rel="noreferrer">
                      {t('出典', 'Source')} ↗
                    </a>
                  </p>
                )}
                <p>
                  {status(selected.row, t)} · RMS {format(selected.row[12])} · Ma{' '}
                  {format(selected.row[14])} · {t('閉塞率', 'Blockage')}{' '}
                  {selected.row[13] == null ? '—' : number(100 * selected.row[13]) + '%'}
                </p>
                <p>
                  {flagged(selected.row) && t('条件に注意 · ', 'Check conditions · ')}CL{' '}
                  {format(selected.row[6])} · CD {format(selected.row[7])}
                </p>
                {initial && extended && (
                  <p data-time-check>
                    CD · 2.5 → 5 L / U　{format(initial[7])} → {format(extended[7])}
                  </p>
                )}
                {mode > 0 && mode < 3 && (
                  <p>
                    {format(selected.row[mode === 1 ? 8 : 10])} mm ·{' '}
                    {format(selected.row[mode === 1 ? 9 : 11])} MPa
                  </p>
                )}
                {selected.hz && (
                  <p data-batch-hz>
                    <strong>{t('自由振動 1〜4次', 'Free modes 1–4')}</strong>{' '}
                    {selected.hz.map((f) => f.toFixed(3)).join(' / ')} Hz
                    <br />
                    {t(
                      'N 24 · 均等密度の中実体、E 70 GPa。格子に依存する試算です。',
                      'N 24 · Uniform filled solid, E 70 GPa. Frequencies are grid-sensitive.',
                    )}
                  </p>
                )}
                <div className="vb-rerun">
                  {selected.hz && (
                    <a
                      data-replay="modes"
                      href={modalLink(selected)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t('振動を再生', 'Mode shapes')} <ArrowUpRight />
                    </a>
                  )}
                  <a
                    data-replay="coupled"
                    target="_blank"
                    rel="noreferrer"
                    href={open(selected, false)}
                  >
                    CFD → FEM <ArrowUpRight />
                  </a>
                  <a
                    data-replay="solid"
                    target="_blank"
                    rel="noreferrer"
                    href={open(selected, true)}
                  >
                    2 g <ArrowUpRight />
                  </a>
                  <button
                    data-same-shape
                    onClick={() => {
                      group(selected.row[1])
                      reset()
                    }}
                  >
                    {t('同じ格子', 'Same grid')} · G{selected.row[1]}
                  </button>
                </div>
                {!table && data?.survey && (
                  <GridSurvey
                    sample={data.survey.rows[selected.index]}
                    selection={data.survey.sizing?.[selected.record.id]}
                    gridHash={data.survey.jobs?.[selected.record.id]?.[0]}
                    initial={data.survey.baseline?.[selected.record.id]}
                    margin={data.survey.margin?.[selected.record.id]}
                    id={selected.record.id}
                    lang={lang}
                    t={t}
                  />
                )}
              </section>
            </div>
          ) : (
            !loading && (
              <p className="vb-empty">{t('該当する機体がありません。', 'No matching designs.')}</p>
            )
          )}
          {total > 0 && (
            <>
              <div
                className="vb-table"
                ref={gridRef}
                tabIndex={0}
                role="region"
                aria-label={t('機体ごとのモデル計算値', 'Per-aircraft model values')}
              >
                <table>
                  <thead>
                    <tr>
                      <th rowSpan={2} scope="col">
                        {t('機体を選択', 'Choose a design')}
                      </th>
                      <th colSpan={2} scope="colgroup">
                        {t('格子', 'Mesh')}
                      </th>
                      <th rowSpan={2} scope="col">
                        {t('流れ', 'Flow')}
                      </th>
                      <th colSpan={2} scope="colgroup">
                        CFD
                      </th>
                      <th colSpan={2} scope="colgroup">
                        CFD → FEM
                      </th>
                      <th colSpan={2} scope="colgroup">
                        2 g
                      </th>
                      {elastic && <th scope="col">{t('振動 1次', 'Mode 1')}</th>}
                    </tr>
                    <tr>
                      {columns.map(([k, title]) => (
                        <th
                          key={k}
                          scope="col"
                          aria-sort={sort !== k ? 'none' : reverse ? 'descending' : 'ascending'}
                        >
                          <button
                            data-batch-order={k}
                            onClick={() => {
                              flip(sort !== k || !reverse)
                              order(k)
                              reset()
                            }}
                          >
                            {title}
                            {sort === k && (reverse ? <ChevronDown /> : <ChevronUp />)}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map(({ record, row, index, title, hz }) => (
                      <tr key={index} data-picked={selected.index === index}>
                        <th scope="row">
                          <button
                            data-record={record.id}
                            aria-pressed={selected.index === index}
                            onClick={() => select(index)}
                          >
                            {title}
                          </button>
                        </th>
                        <td>G{row[1]}</td>
                        <td>{number(row[5])}</td>
                        <td data-flow={row[2]}>
                          {status(row, t)}
                          {flagged(row) && ' !'}
                          {review(record.id) && ' †'}
                        </td>
                        {row.slice(6, 12).map((x, i) => (
                          <td key={i}>{format(x as number | null)}</td>
                        ))}
                        {elastic && <td data-hz={hz?.[0]}>{hz ? hz[0].toFixed(3) : '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="vb-foot">
                <p>
                  {t(
                    '格子IDは大きさと部材名を除いた占有形状です。重複や補完値を含みます。† は形状を要確認。! は閉塞率8%、Ma 0.3、密度変化5%のいずれかを超えた結果です。',
                    'Grid IDs ignore scale and part tags. Includes duplicates and assumptions. † Review geometry. ! Blockage >8%, Mach >0.3 or density change >5%.',
                  )}
                </p>
                <nav aria-label={t('結果のページ', 'Result pages')}>
                  <IconButton
                    title={t('前へ', 'Previous')}
                    disabled={!display}
                    onClick={() => {
                      go(display - 1)
                      select(undefined)
                      gridRef.current?.scrollTo(0, 0)
                    }}
                  >
                    <ArrowLeft />
                  </IconButton>
                  <span>
                    {display + 1} / {number(pages)}
                  </span>
                  <IconButton
                    title={t('次へ', 'Next')}
                    disabled={display + 1 === pages}
                    onClick={() => {
                      go(display + 1)
                      select(undefined)
                      gridRef.current?.scrollTo(0, 0)
                    }}
                  >
                    <ArrowRight />
                  </IconButton>
                </nav>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
