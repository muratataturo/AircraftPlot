import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Box,
  Boxes,
  ChartSpline,
  ChevronRight,
  CircleHelp,
  Columns3,
  FileJson,
  FileSpreadsheet,
  LibraryBig,
  Pencil,
  Redo2,
  RefreshCw,
  Save,
  Sparkles,
  Undo2,
  WandSparkles,
  X,
} from 'lucide-react'
import { Dialog, IconButton, Tools, query, useLanguage } from '../common'
import { preset as engineeringPreset, missionPreset } from './engineering/study'
import { fromLink } from './volume/inputs'
import { ExampleLink } from './ExampleLink'
import { app, destination, meshActions, Stage, start } from '../creativeHost'
import {
  decode,
  encode,
  fresh,
  archived,
  href,
  parseJSON,
  readView,
  useAtlas,
  valid,
  type Atlas,
} from './catalog'
import {
  type Draft,
  type View,
  type Design,
  type Entry,
  originName,
  shapeName,
  defaultView,
  paints,
  limits,
} from './types'
import { Catalog, Browser, gradeName, type Section } from './Library'
import { Inspector, Assumptions, type Panel } from './Inspector'
import { Performance, Summary, Compare } from './Performance'
import { saveCases, saveJSON, selected, metricTitle, formatted } from './metrics'
import { Mini } from './Drawing'
import { evaluate, variations } from '../generated/kernel'
import './creative.css'

const Layouts = lazy(() => import('./Layouts'))
const Papers = lazy(() => import('./Papers'))
const Explorer = lazy(() => import('./Explorer'))
const VolumeBatch = lazy(() => import('./volume/Batch'))
const VolumeLab = lazy(() => import('./volume/VolumeLab'))
const Engineering = lazy(() => import('./engineering/Engineering'))
const storage = 'muratataturo.aero.1'
type Modal =
  | 'volume'
  | 'volume-data'
  | 'engineering'
  | 'layouts'
  | 'papers'
  | 'explore'
  | 'data'
  | 'library'
  | 'guide'
  | 'name'
  | 'remove'
  | null
type Tab = 'design' | 'performance' | 'compare'
type Project = { draft: Draft; pins: Draft[] }
type History = { past: Project[]; now: Project; next: Project[] }
function refFor(d: Draft, map: Map<string, Entry>) {
  const r = (d.snapshot && archived(d.id)) || map.get(d.id)
  return r?.layout === d.d.layout ? r : map.get('new-' + d.d.layout)!
}
function asKnown(a: Draft, atlas: Atlas) {
  return { ...a, id: refFor(a, atlas.entries).id }
}
function readStored() {
  try {
    const list = JSON.parse(localStorage.getItem(storage) || '[]')
    if (Array.isArray(list))
      return list
        .filter((a): a is string => typeof a === 'string')
        .flatMap((a) => {
          try {
            return [decode(a)]
          } catch {
            return []
          }
        })
  } catch {
    /* storage may be disabled */
  }
  return []
}
function initial(atlas: Atlas, id: string) {
  const old = query.get('snapshot') === 'v1.8' ? archived(id) : undefined
  const fallback = fresh(old ?? atlas.entries.get(id) ?? atlas.entries.get(start)!)
  try {
    if (query.has('inputs') && !query.has('draft') && ['new-jet', 'new-multi'].includes(id)) {
      const imported = (key: string) => {
        const inputs = JSON.parse(query.get(key)!)
        if (
          !inputs ||
          Array.isArray(inputs) ||
          typeof inputs !== 'object' ||
          !Object.keys(inputs).every((k) => Object.hasOwn(limits, k))
        )
          throw Error('input')
        const d = { ...fallback.d, ...inputs },
          paint = query.get('paint') || 'blue'
        if (!valid(d)) throw Error('range')
        return {
          ...fallback,
          d,
          name: app + (key === 'baseline' ? ' · B' : ' · A'),
          paint: Object.hasOwn(paints, paint) ? paint : 'blue',
        }
      }
      return {
        draft: imported('inputs'),
        pins: query.has('baseline') ? [imported('baseline')] : [],
        invalid: false,
      }
    }
    if (
      id === 'box' &&
      query.get('compare') === 'table6' &&
      !query.has('draft') &&
      !query.has('pin')
    ) {
      const candidates = variations(fallback.d, 'table6', 1)
        .map((delta) => ({ ...fallback.d, ...delta }))
        .filter((d) => d.span <= 24.05 && (evaluate(d).ld ?? 0) >= 15)
      if (candidates.length !== 4) throw Error('Table 6 grid')
      const [draft, ...pins] = candidates.map((d) => ({
        ...fallback,
        d,
        name: 'DOXWING · λ ' + d.taper.toFixed(2),
      }))
      return { draft, pins, invalid: false }
    }
    const draft = query.has('draft') ? asKnown(decode(query.get('draft')!), atlas) : fallback
    if (query.get('show') === 'volume' && !draft.volume) draft.volume = fromLink(draft.id, query)
    if (draft.id === 'x57' && !draft.engineering && query.get('profile') === 'x57')
      draft.engineering = missionPreset(query.get('run') ?? 'soc20')
    if (query.get('preset') === draft.id && !draft.engineering)
      draft.engineering = engineeringPreset(draft.id)
    const pins = query
      .getAll('pin')
      .slice(0, 3)
      .map((s) => asKnown(decode(s), atlas))
    return { draft, pins, invalid: !atlas.entries.has(id) || draft.id !== id }
  } catch {
    return { draft: fallback, pins: [], invalid: true }
  }
}
function same(a: Draft, b: Draft) {
  return encode(a) === encode(b)
}
function subject(a: Draft, b: Draft) {
  return encode({ ...a, name: '' }) === encode({ ...b, name: '' })
}
function sectionOf(r: Entry): Section {
  return r.origin === 'studies' ? 'research' : r.origin === 'new' ? 'templates' : 'library'
}

export default function Workbench() {
  const language = useLanguage()
  const { t } = language
  const id = query.get('creative') || start
  const [references] = useState(() => {
    const keys = [id]
    try {
      for (const value of query.getAll('pin').slice(0, 3)) keys.push(decode(value).id)
      if (query.has('draft')) keys.push(decode(query.get('draft')!).id)
    } catch {
      /* initial() will report a malformed share link. */
    }
    return keys
  })
  const atlas = useAtlas(references)
  const needsData = references.some((key) => !atlas.entries.has(key))
  useEffect(() => {
    document.title = 'Creative Mode · ' + app
  }, [])
  if (needsData && !atlas.ready && !atlas.missing)
    return (
      <div className="cr-loading" role="status">
        {t('指定された機体を読み込み中…', 'Loading requested aircraft…')}
      </div>
    )
  if (needsData && atlas.missing)
    return (
      <div className="cr-loading">
        <p>{t('機体データが読み込めませんでした。', 'Some sources did not load.')}</p>
        <button onClick={atlas.retry}>
          <RefreshCw />
          {t('再試行', 'Retry')}
        </button>
        <a href={'./?creative=' + start}>{t('研究例で始める', 'Open a study')}</a>
      </div>
    )
  return <Bench atlas={atlas} id={id} language={language} />
}

function Bench({
  atlas,
  id,
  language,
}: {
  atlas: Atlas
  id: string
  language: ReturnType<typeof useLanguage>
}) {
  const { t, lang, toggle } = language
  const [first] = useState(() => initial(atlas, id))
  const [history, setHistory] = useState<History>(() => ({
    past: [],
    now: { draft: first.draft, pins: first.pins },
    next: [],
  }))
  const { past, now, next } = history
  const { draft, pins } = now
  const record = refFor(draft, atlas.entries)
  const [section, select] = useState<Section>(() => sectionOf(record))
  const [view, set] = useState<View>(() => readView(query))
  const [full, expand] = useState(false)
  const [panel, inspect] = useState<Panel>('shape')
  const [modal, show] = useState<Modal>(() => {
    const value = query.get('show')
    return value === 'papers' ||
      value === 'data' ||
      value === 'layouts' ||
      value === 'guide' ||
      value === 'volume-data' ||
      value === 'volume' ||
      value === 'engineering' ||
      value === 'explore'
      ? value
      : null
  })
  const [mode, setMode] = useState<Tab>(
    query.get('show') === 'performance' ? 'performance' : 'design',
  )
  const [stored, store] = useState<Draft[]>(readStored)
  const [discard, ask] = useState<Draft | null>(null)
  const [notice, report] = useState('')
  const [warning, warn] = useState(first.invalid)
  const [name, title] = useState('')
  const file = useRef<HTMLInputElement>(null),
    scroll = useRef<HTMLDivElement>(null)
  const last = useRef({ key: '', time: 0 })
  const editingSlot = useRef<HTMLDivElement>(null)
  const equivalent = pins.some((p) => subject(p, draft))
  const free = pins.length < 3
  const setView = (v: Partial<View>) => set((old) => ({ ...old, ...v }))
  function commit(item: Project, group = '') {
    const time = performance.now(),
      prev = last.current
    const merge = !!group && group === prev.key && time - prev.time < 700
    last.current = { key: group, time }
    setHistory((h) => ({
      past: merge ? h.past : [...h.past.slice(-59), h.now],
      now: item,
      next: [],
    }))
  }
  function navigate(forward: boolean) {
    last.current.key = ''
    setHistory((h) =>
      forward
        ? h.next.length
          ? { past: h.past.concat(h.now), now: h.next[0], next: h.next.slice(1) }
          : h
        : h.past.length
          ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, next: [h.now, ...h.next] }
          : h,
    )
  }
  function change(d: Draft, group = '') {
    if (!same(d, draft) && valid(d.d)) commit({ ...now, draft: d }, group)
  }
  function patch(data: Partial<Design>) {
    change({ ...draft, d: { ...draft.d, ...data } }, Object.keys(data).sort().join('/'))
  }
  function close() {
    show(null)
  }
  function pick(d: Draft) {
    change(asKnown(d, atlas))
    if (d.id !== draft.id) setView({ hidden: [], cam: defaultView.cam, explode: false })
    close()
    warn(false)
    if (mode !== 'compare') setMode('design')
    scroll.current?.scrollTo(0, 0)
  }
  function makePin(p: Draft) {
    if (!free || pins.some((x) => subject(x, p))) return
    commit({ ...now, pins: [...pins, p] })
    report(t('比較基準に追加しました。', 'Design pinned.'))
  }
  function preset() {
    if (!record.pair) return
    const other = {
      ...fresh(record),
      name: record.name + ' · B',
      d: { ...record.base, ...record.pair },
    }
    if (!pins.some((p) => subject(p, other))) {
      if (!free) {
        report(t('比較画面で基準を1つ外してください。', 'Unpin a design in Compare first.'))
        setMode('compare')
        return
      }
      commit({ ...now, pins: [other, ...pins] })
    }
    setMode('compare')
  }
  function apply(p: Draft) {
    const base = pins.find((b) => subject(b, draft))
    const baseline = base
      ? [base, ...pins.filter((x) => x !== base)]
      : free
        ? [draft, ...pins]
        : pins
    commit({ draft: p, pins: baseline })
    close()
    setMode('design')
    inspect('shape')
    scroll.current?.scrollTo(0, 0)
  }
  function persist(rows: Draft[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(rows.map(encode)))
      store(rows)
      return true
    } catch {
      report(
        t(
          '保存できません。JSONを書き出してください。',
          'Storage unavailable. Export JSON to keep your design.',
        ),
      )
      return false
    }
  }
  function save() {
    const rows = readStored()
    if (persist([draft, ...rows.filter((p) => !same(p, draft))]))
      report(t('このブラウザに設計を保存しました。', 'Design saved on this device.'))
  }
  async function openFile(f: File) {
    try {
      if (f.size > 4 * 1024 * 1024) throw Error('size')
      const p = parseJSON(await f.text())
      if (!atlas.entries.has(p.id) && !atlas.ready) {
        report(
          t('機体一覧の読込後にもう一度開いてください。', 'Wait for the catalog, then try again.'),
        )
        return
      }
      pick(p)
      if (p.volume) show('volume')
      else if (p.engineering) show('engineering')
      report(
        p.id !== refFor(p, atlas.entries).id
          ? t(
              '出典IDを確認できないため自由設計として開きました。',
              'Unknown reference. Opened as a free design.',
            )
          : t('設計を開き、性能を再計算しました。', 'Loaded design. Estimates recalculated.'),
      )
    } catch {
      report(
        t(
          '設計を開けません。aero-design/1形式のJSONと数値範囲をご確認ください。',
          'Could not read the design. Check aero-design/1 JSON and input bounds.',
        ),
      )
    }
  }
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => report(''), 3900)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    const reload = (e: StorageEvent) => {
      if (e.key === storage) store(readStored())
    }
    window.addEventListener('storage', reload)
    return () => window.removeEventListener('storage', reload)
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      // A lazy panel may still be loading. Cancel the pending request so
      // its dialog cannot appear after the user has returned to editing.
      if (e.key === 'Escape' && modal) {
        close()
        return
      }
      if (e.key === 'Escape' && full) {
        expand(false)
        return
      }
      if (!(e.metaKey || e.ctrlKey) || e.target instanceof HTMLInputElement) return
      if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        save()
      }
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault()
        navigate(e.shiftKey)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [mode])
  function choose() {
    show('layouts')
  }
  const catalog = (
    <Catalog
      t={t}
      atlas={atlas}
      active={draft}
      pick={pick}
      open={() => show('data')}
      papers={() => show('papers')}
      section={section}
      select={select}
      stored={stored}
      remove={(p) => {
        ask(p)
        show('remove')
      }}
      upload={() => file.current?.click()}
    />
  )
  const controls = { t, draft, patch, record }
  const cross = href(draft, lang, pins, destination, view)
  const study = record.origin === 'studies'
  const idea = record.try && t(record.try[0], record.try[1])
  const heading =
    record.origin === 'new' && draft.name === record.name ? shapeName(record.layout, t) : draft.name
  const pinsFull = free || equivalent
  const output = evaluate(draft.d)
  return (
    <div
      className={'cr-root' + (full ? ' cr-full' : '')}
      data-id={draft.id}
      data-app={app}
      data-count={atlas.rows.length}
      data-loaded={atlas.ready}
    >
      <input
        type="file"
        accept=".json,application/json"
        hidden
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void openFile(f)
        }}
      />
      <header className="cr-top" inert={full}>
        <a
          className="brand"
          href={'./?lang=' + lang}
          aria-label={app + ' · ' + t('通常モードに戻る', 'Back to standard mode')}
          title={t('通常モードに戻る', 'Back to standard mode')}
        >
          <ArrowLeft />
          <img src="./icon.svg" alt="" />
          <span>{app}</span>
        </a>
        <div className="cr-brand">
          <Sparkles />
          <b>
            Creative <span>Mode</span>
          </b>
        </div>
        <div className="cr-actions">
          <ExampleLink lang={lang} current={draft.id} />
          <IconButton
            title={t('元に戻す', 'Undo')}
            disabled={!past.length}
            onClick={() => navigate(false)}
          >
            <Undo2 />
          </IconButton>
          <IconButton
            title={t('やり直す', 'Redo')}
            disabled={!next.length}
            onClick={() => navigate(true)}
          >
            <Redo2 />
          </IconButton>
          <button
            className="cr-save"
            aria-label={t('設計を保存', 'Save design')}
            title={t('このブラウザに保存', 'Save on this device')}
            onClick={save}
          >
            <Save />
            <span>{t('保存', 'Save')}</span>
          </button>
          <button className="cr-generate" onClick={() => show('explore')}>
            <WandSparkles />
            {t('案を生成', 'Generate')}
          </button>
        </div>
        <Tools
          t={t}
          toggle={toggle}
          repo={app}
          href={() => href(draft, lang, pins, undefined, view)}
          actions={[
            {
              label: t('設計データ (.json)', 'Design (.json)'),
              icon: <FileJson />,
              run: () => saveJSON(draft, record),
            },
            {
              label: t('設計と比較結果 (.csv)', 'Design & comparisons (.csv)'),
              icon: <FileSpreadsheet />,
              run: () => saveCases([draft, ...pins], atlas.entries),
            },
            ...meshActions(draft, view, t, () =>
              report(t('書き出せませんでした。', 'Export failed.')),
            ),
          ]}
        >
          <IconButton
            className="cr-about"
            title={t('計算の前提', 'Model notes')}
            onClick={() => show('guide')}
          >
            <CircleHelp />
          </IconButton>
        </Tools>
      </header>
      {(warning || atlas.failed.length > 0) && (
        <div className="cr-alert" role="alert">
          {atlas.failed.length > 0 ? (
            <>
              {t('一部の資料を取得できません。', 'Some sources failed to load.')}{' '}
              {atlas.failed.join(', ')}{' '}
              <button onClick={atlas.retry}>
                <RefreshCw />
                {t('再試行', 'Retry')}
              </button>
            </>
          ) : (
            <>
              {t(
                'リンクの条件を読み込めないため、初期案を表示しています。',
                'This link could not be restored. Showing a starting design.',
              )}
              <IconButton title={t('通知を閉じる', 'Dismiss')} onClick={() => warn(false)}>
                <X />
              </IconButton>
            </>
          )}
        </div>
      )}
      <div className="cr-work">
        <aside className="cr-library" inert={full} aria-label={t('機体ライブラリ', 'Library')}>
          {catalog}
        </aside>
        <div className="cr-main" role="main">
          <div className="cr-ident" inert={full}>
            <button
              className="cr-open"
              onClick={() => show('library')}
              aria-label={t('機体・研究ライブラリを開く', 'Open library')}
            >
              <LibraryBig />
              <span>{t('機体・研究', 'Library')}</span>
            </button>
            <div className="cr-subject">
              <div>
                <span>{study ? t('研究例', 'Study') : gradeName(record.grade, t)}</span>
                <small>
                  {[
                    originName(record),
                    record.year || record.code || record.variant,
                    record.omitted ? t('項目除外あり', 'Filtered fields') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <h1 title={heading}>{heading}</h1>
            </div>
            <IconButton
              title={t('名前を変更', 'Rename')}
              onClick={() => {
                title(draft.name)
                show('name')
              }}
            >
              <Pencil />
            </IconButton>
            <a
              className="cr-cross"
              aria-label={
                String(destination) === 'IAEA'
                  ? t('IAEAで解析', 'Analyze in IAEA')
                  : t('3Dで編集', 'Edit in 3D')
              }
              data-app-link={destination}
              href={cross}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                {String(destination) === 'IAEA'
                  ? t('IAEAで解析', 'Analyze in IAEA')
                  : t('3Dで編集', 'Edit in 3D')}
              </span>
              <ArrowUpRight />
            </a>
          </div>
          <div className="cr-tool-row" inert={full}>
            <div className="cr-segments">
              {(
                [
                  ['design', Box, t('形状', 'Shape')],
                  ['performance', ChartSpline, t('性能', 'Performance')],
                  ['compare', Columns3, t('比較', 'Compare')],
                ] as const
              ).map(([k, I, name]) => (
                <button key={k} aria-pressed={mode === k} data-tab={k} onClick={() => setMode(k)}>
                  <I />
                  {name}
                  {k === 'compare' && pins.length > 0 && <b>{pins.length}</b>}
                </button>
              ))}
              <button
                type="button"
                className="cr-engineering"
                data-engineering
                aria-haspopup="dialog"
                onClick={() => show('engineering')}
                title={t(
                  '熱・構造・弾塑性・電池の解析',
                  'Thermal, structures, plasticity & battery sizing',
                )}
              >
                <Activity />
                {t('解析', 'Analysis')}
              </button>
              <button
                type="button"
                className="cr-volume"
                data-volume
                aria-haspopup="dialog"
                onClick={() => show('volume')}
                title={t('全機の3D非線形FEMとCFD', 'Full-airframe nonlinear FEM and CFD')}
              >
                <Boxes />
                <span>{t('全機3D', '3D lab')}</span>
              </button>
            </div>
            <button
              className="cr-edit-phone"
              onClick={() => editingSlot.current?.scrollIntoView({ block: 'start' })}
            >
              {t('編集', 'Edit')}
              <Pencil />
            </button>
            <button
              className="cr-bookmark"
              data-pin
              aria-label={equivalent ? t('追加済み', 'Pinned') : t('基準に追加', 'Pin design')}
              disabled={!free || equivalent}
              onClick={() => makePin(draft)}
              title={
                equivalent
                  ? t('追加済み', 'Already pinned')
                  : free
                    ? t('基準に追加', 'Pin current')
                    : t('基準は3件までです', 'Up to three pins')
              }
            >
              {equivalent ? <BookmarkCheck /> : <BookmarkPlus />}
              <span>{equivalent ? t('追加済み', 'Pinned') : t('基準に追加', 'Pin design')}</span>
            </button>
          </div>
          <div className="cr-sheet" ref={scroll} data-active={mode}>
            <div className="cr-stage" aria-hidden={mode !== 'design'} inert={mode !== 'design'}>
              <Stage
                draft={draft}
                t={t}
                view={view}
                setView={setView}
                full={full}
                expand={() => expand(!full)}
              />
            </div>
            {mode === 'performance' && <Performance {...controls} pin={pins[0]} />}
            {mode === 'compare' && (
              <Compare
                t={t}
                draft={draft}
                pins={pins}
                lookup={atlas.entries}
                remove={(i) => commit({ ...now, pins: pins.filter((_, j) => i !== j) })}
                exchange={(i) =>
                  commit({ draft: pins[i], pins: pins.map((a, j) => (j === i ? draft : a)) })
                }
              />
            )}
            {mode !== 'compare' && (
              <div inert={full} className="cr-lower">
                <Summary draft={draft} t={t} pin={pins[0]} compare={() => setMode('compare')} />
                <div className="cr-note">
                  <div className="cr-note-head">
                    <button
                      className="cr-to-source"
                      onClick={() => {
                        inspect('source')
                        if (window.innerWidth < 800)
                          editingSlot.current?.scrollIntoView({ block: 'start' })
                      }}
                    >
                      <BookOpen />
                      <span>
                        {study
                          ? t(record.ja!, record.name)
                          : record.origin === 'new'
                            ? t('自由設計の初期値', 'Starting assumptions')
                            : t('元の諸元を見る', 'View source specifications')}
                      </span>
                      <ChevronRight />
                    </button>
                    {record.pair && (
                      <button className="cr-study-pair" onClick={preset}>
                        <Columns3 />
                        {t('対照案と比較', 'Compare example')}
                      </button>
                    )}
                  </div>
                  {draft.inspiration && (
                    <a
                      className="cr-ref"
                      target="_blank"
                      rel="noreferrer"
                      href={'https://doi.org/' + draft.inspiration}
                    >
                      DOI · {draft.inspiration}
                      <ArrowUpRight />
                    </a>
                  )}
                  <p>
                    {(draft.inspiration
                      ? t(
                          '題名をヒントにした基本形状です。全ての数値は仮定です。原著の値は「資料」から確認してください。',
                          'Inspired by the title. All inputs are assumptions. Open Source to check the original study.',
                        )
                      : idea) ||
                      (record.origin === 'new'
                        ? t(
                            '自由に形状と飛行条件を設定できます。生成した案も再編集できます。',
                            'Set geometry and flight conditions, then generate variants to edit.',
                          )
                        : t(
                            '公開諸元をもとにした概念形状です。資料にない寸法や飛行条件には仮定を使います。',
                            'Schematic based on public specifications. Missing dimensions and operating conditions are assumed.',
                          ))}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
        <aside
          className="cr-inspector"
          ref={editingSlot}
          inert={full}
          aria-label={t('設計エディター', 'Editor')}
        >
          <button
            className="cr-return"
            onClick={() => window.scrollTo(0, 0)}
            title={t('機体ビューに戻る', 'Back to model')}
          >
            <Mini d={draft.d} paint={draft.paint} />
            {selected(draft.d, output)
              .slice(0, 2)
              .map((k) => {
                const x = formatted(k, output[k])
                return (
                  <span key={k}>
                    <small>{metricTitle(k, t, draft.d)}</small>
                    <b>
                      {x.value} {x.unit}
                    </b>
                  </span>
                )
              })}
            <ArrowLeft />
          </button>
          <Inspector
            {...controls}
            view={view}
            setView={setView}
            setPaint={(p) => change({ ...draft, paint: p })}
            tab={panel}
            select={inspect}
            reset={() => {
              pick(fresh(record))
              set(defaultView)
            }}
            choose={choose}
            guide={() => show('guide')}
          />
        </aside>
      </div>
      {modal === 'library' && (
        <Dialog t={t} close={close} title={t('機体ライブラリ', 'Library')}>
          <div className="cr-palette">{catalog}</div>
        </Dialog>
      )}
      {modal === 'layouts' && (
        <Suspense
          fallback={
            <div className="cr-toast" role="status">
              {t('形状を読み込み中…', 'Loading shapes…')}
            </div>
          }
        >
          <Layouts
            t={t}
            draft={draft}
            close={close}
            canPin={pinsFull}
            open={(p) => {
              apply(p)
              select('templates')
              setView({ hidden: [], cam: defaultView.cam, explode: false })
            }}
          />
        </Suspense>
      )}
      {modal === 'papers' && (
        <Suspense
          fallback={
            <div className="cr-toast" role="status">
              {t('文献を読み込み中…', 'Loading research…')}
            </div>
          }
        >
          <Papers
            t={t}
            pick={(p) => {
              pick(p)
              select(p.inspiration ? 'templates' : 'research')
              inspect('source')
              setMode('design')
            }}
            close={close}
          />
        </Suspense>
      )}
      {modal === 'data' && (
        <Browser atlas={atlas} t={t} pick={pick} close={close} report={report} />
      )}
      {modal === 'volume-data' && (
        <Suspense
          fallback={
            <div className="cr-toast" role="status">
              {t('一括計算の結果を読込中…', 'Loading 3D results…')}
            </div>
          }
        >
          <VolumeBatch atlas={atlas} t={t} lang={lang} close={close} />
        </Suspense>
      )}
      {modal === 'volume' && (
        <Suspense
          fallback={
            <div role="status" className="cr-toast">
              {t('全機解析を準備中…', 'Preparing 3D lab…')}
            </div>
          }
        >
          <VolumeLab
            draft={draft}
            record={record}
            lang={lang}
            pins={pins}
            view={view}
            t={t}
            close={close}
            engineering={() => show('engineering')}
            change={(next, group) => change(next, group)}
          />
        </Suspense>
      )}
      {modal === 'engineering' && (
        <Suspense
          fallback={
            <div role="status" className="cr-toast">
              {t('解析を読み込み中…', 'Loading engineering modules…')}
            </div>
          }
        >
          <Engineering
            openVolume={() => show('volume')}
            draft={draft}
            record={record}
            pins={pins}
            view={view}
            lang={lang}
            t={t}
            close={close}
            lookup={atlas.entries}
            revise={(next) =>
              commit({ draft: next, pins: free && !equivalent ? [...pins, draft] : pins })
            }
            pin={() => makePin(draft)}
            unpin={(i) => commit({ ...now, pins: pins.filter((_, j) => i !== j) })}
            pinned={equivalent}
            change={(next, group) => change(next, group)}
          />
        </Suspense>
      )}
      {modal === 'explore' && (
        <Suspense
          fallback={
            <div className="cr-toast" role="status">
              {t('生成中…', 'Generating…')}
            </div>
          }
        >
          <Explorer
            t={t}
            close={close}
            apply={apply}
            draft={draft}
            record={record}
            canPin={pinsFull}
          />
        </Suspense>
      )}
      {modal === 'guide' && (
        <Dialog
          t={t}
          close={close}
          title={t('計算の仮定と適用範囲', 'Model scope and assumptions')}
        >
          <Assumptions t={t} />
        </Dialog>
      )}
      {modal === 'name' && (
        <Dialog t={t} close={close} title={t('名前を変更', 'Rename')}>
          <form
            className="cr-name"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) {
                change({ ...draft, name: name.trim() })
                close()
              }
            }}
          >
            <input
              autoFocus
              aria-label={t('設計名', 'Design name')}
              value={name}
              onChange={(e) => title(e.target.value)}
              maxLength={90}
              required
            />
            <button className="primary" disabled={!name.trim()}>
              {t('変更', 'Apply')}
            </button>
          </form>
        </Dialog>
      )}
      {modal === 'remove' && discard && (
        <Dialog t={t} close={close} title={t('保存した設計を削除', 'Remove saved design')}>
          <p>{discard.name}</p>
          <div className="cr-confirm">
            <button onClick={close}>{t('キャンセル', 'Cancel')}</button>
            <button
              className="primary"
              onClick={() => {
                persist(readStored().filter((p) => !same(p, discard)))
                close()
              }}
            >
              {t('削除する', 'Remove')}
            </button>
          </div>
        </Dialog>
      )}
      {notice && (
        <div className="cr-toast" role="status" key={notice}>
          {notice}
        </div>
      )}
    </div>
  )
}
