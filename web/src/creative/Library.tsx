import { useMemo, useState } from 'react'
import config from '../generated/creative.json'
import {
  ArrowUpRight,
  BookOpenText,
  BookMarked,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  FileUp,
  FlaskConical,
  FolderOpen,
  LibraryBig,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { csv, Dialog, IconButton } from '../common'
import { evaluate } from '../generated/kernel'
import { Mini } from './Drawing'
import {
  encode,
  examples,
  fresh,
  matches,
  queryTerms,
  sources,
  studies,
  templates,
  total,
  type Atlas,
} from './catalog'
import {
  facts,
  number,
  originName,
  profiles,
  safeCell,
  shapeName,
  type Draft,
  type Entry,
  type Grade,
  type T,
} from './types'

export function gradeName(k: Grade, t: T) {
  return {
    cruise: t('翼・質量・巡航', 'Wing, mass & cruise'),
    loaded: t('翼/ローター＋質量', 'Wing/rotor & mass'),
    geometry: t('寸法あり', 'Dimensions'),
    partial: t('一部のみ', 'Partial'),
    new: t('自由設計', 'New design'),
    studies: t('研究例', 'Study'),
  }[k]
}
export const originLabel = (k: string) =>
  (
    ({
      openap: 'OpenAP',
      world: 'Wikipedia',
      haw: 'HAW Hamburg',
      fast: 'FAST AEROBASE',
      faa: 'FAA',
    }) as Record<string, string>
  )[k] || k
export function label(r: Entry, t: T) {
  return r.origin === 'new' ? shapeName(r.layout, t) : r.name
}
export function subtitle(r: Entry, t: T) {
  if (r.origin === 'studies') return t(r.ja!, r.name)
  if (r.origin === 'new') return r.name
  return [
    originName(r),
    r.code && r.code !== r.name ? r.code : r.year || r.cert || r.variant || shapeName(r.layout, t),
  ]
    .filter(Boolean)
    .join('  ·  ')
}
export type Section = 'library' | 'research' | 'saved' | 'templates'
type Props = {
  t: T
  atlas: Atlas
  active: Draft
  pick: (draft: Draft, pair?: boolean) => void
  open: () => void
  papers: () => void
  section: Section
  select: (x: Section) => void
  stored: Draft[]
  remove: (draft: Draft) => void
  upload: () => void
}
const featured = [
  'oa-a320',
  'oa-b789',
  'w307133',
  'oa-a388',
  'oa-b738',
  'oa-glf6',
  'w173462',
  'fast-a380-841',
  'w19623',
  'w1491866',
  'w1045608',
  'w7045',
  'w3133513',
  'w38005',
  'faa-a20n',
  'w1006446',
  'faa-an24',
  'w89260',
]
function titleFor(s: Section, t: T) {
  return {
    library: t('機体', 'Aircraft'),
    research: t('研究', 'Studies'),
    templates: t('新規', 'New'),
    saved: t('保存', 'Saved'),
  }[s]
}
export function Catalog({
  t,
  atlas,
  active,
  pick,
  open,
  papers,
  section,
  select,
  stored,
  remove,
  upload,
}: Props) {
  const [q, find] = useState(''),
    [limit, show] = useState(20)
  const { rows, entries } = atlas
  const results = useMemo(() => {
    const words = queryTerms(q)
    if (section === 'saved')
      return stored
        .map((d) => ({ draft: d, r: entries.get(d.id) || entries.get('new-' + d.d.layout)! }))
        .filter(({ draft }) => draft.name.toLowerCase().includes(q.toLowerCase()))
    let types = section === 'research' ? studies : section === 'templates' ? templates : rows
    if (words.length) types = section === 'library' ? [...rows, ...examples] : types
    const filtered = words.length ? types.filter((r) => matches(r, words)) : types
    const list =
      section === 'library' && !words.length
        ? [
            ...featured.map((i) => entries.get(i)).filter((r): r is Entry => !!r),
            ...filtered.filter((r) => !featured.includes(r.id)),
          ]
        : filtered
    return list.map((r) => ({ draft: null, r }))
  }, [q, section, rows, entries, stored])
  function choose(s: Section) {
    find('')
    show(20)
    select(s)
  }
  return (
    <>
      <div className="cr-catalog-head">
        <div className="cr-cat-nav">
          {(
            [
              ['library', LibraryBig],
              ['research', FlaskConical],
              ['templates', Plus],
              ['saved', FolderOpen],
            ] as const
          ).map(([k, I]) => (
            <button key={k} data-section={k} aria-pressed={section === k} onClick={() => choose(k)}>
              <I />
              {titleFor(k, t)}
            </button>
          ))}
        </div>
        <label className="cr-search">
          <Search />
          <input
            type="search"
            value={q}
            aria-label={t('設計を検索', 'Find design')}
            placeholder={
              section === 'library'
                ? t('機種名・型式を検索', 'Aircraft name or code')
                : section === 'research'
                  ? t('研究名・著者を検索', 'Study or author')
                  : t('設計を検索', 'Find design')
            }
            onChange={(e) => {
              find(e.target.value)
              show(20)
            }}
          />
        </label>
        <button className="cr-browse" onClick={open}>
          <ClipboardList />
          {t('機体データ一覧', 'All specifications')}
          <b>{number(total, 0)}</b>
          <ArrowUpRight />
        </button>
        <button className="cr-browse cr-papers-link" onClick={papers}>
          <BookOpenText />
          {t('文献を探す', 'Research index')}
          <b>{number(config.papers.count, 0)}</b>
          <ArrowUpRight />
        </button>
      </div>
      <div className="cr-card-list" key={section + q}>
        <div className="cr-list-title">
          {section === 'research'
            ? t('論文・構想から試す', 'Published concepts')
            : section === 'library' && !q
              ? t('おすすめと全資料', 'Featured & all records')
              : section === 'library'
                ? t('検索結果', 'Search results')
                : section === 'saved'
                  ? t('このブラウザの設計', 'On this device')
                  : t('基本形状から作る', 'Start with a layout')}{' '}
          <span>{number(results.length, 0)}</span>
        </div>
        {section === 'library' && !atlas.ready && (
          <progress
            className="cr-progress"
            max={total}
            value={rows.length}
            aria-label={t('機体一覧を読み込み中', 'Loading aircraft')}
          />
        )}
        {results.slice(0, limit).map(({ r, draft }, i) => {
          const x = draft || fresh(r)
          const pending = !!draft && !entries.has(x.id) && !atlas.ready
          const main = section === 'saved' ? x.name : label(r, t)
          return (
            <div className="cr-choice" key={r.id + '-' + i}>
              <button
                aria-pressed={draft ? encode(draft) === encode(active) : r.id === active.id}
                data-design={x.id}
                disabled={pending}
                title={main + (r.variant ? ' · ' + r.variant : '')}
                onClick={() => pick(x, !draft && r.origin === 'studies')}
              >
                <Mini d={draft?.d || r.base} paint={x.paint} />
                <span>
                  <strong>{main}</strong>
                  <small>
                    {pending
                      ? t('出典を読み込み中…', 'Loading source…')
                      : draft
                        ? shapeName(draft.d.layout, t)
                        : subtitle(r, t)}
                  </small>
                  {r.origin === 'studies' && !draft && (
                    <em>
                      {r.year || 'NASA'} · {r.ref?.split(' · ')[0]}
                    </em>
                  )}
                </span>
              </button>
              {draft && (
                <IconButton
                  title={t('保存を削除', 'Remove saved copy')}
                  onClick={() => remove(draft)}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
          )
        })}
        {!results.length && (
          <p className="cr-empty">
            {section === 'library' && !atlas.ready
              ? t('資料を検索中…', 'Searching records…')
              : q
                ? t('該当する機体がありません。', 'No matches.')
                : section === 'saved'
                  ? t('保存した設計はこのブラウザで開けます。', 'Saved designs will appear here.')
                  : t('読み込み中…', 'Loading…')}
          </p>
        )}
        {results.length > limit && (
          <button className="cr-subtle" onClick={() => show(limit + 24)}>
            {t('続きを表示', 'Show more')}
            <ChevronRight />
          </button>
        )}
      </div>
      <div className="cr-file">
        <button onClick={upload}>
          <FileUp />
          {t('設計JSONを開く', 'Open design JSON')}
        </button>
      </div>
    </>
  )
}
const columns = ['name', 'span', 'length', 'area', 'mtow', 'speed', 'mach', 'ld'] as const
type Column = (typeof columns)[number]
const groupText = (t: T) => ({
  transport: t('輸送・旅客', 'Transport'),
  general: t('一般・小型', 'General'),
  rotor: t('回転翼', 'Rotorcraft'),
  buoyant: t('飛行船', 'Airships'),
  research: t('新形態', 'Advanced'),
})
function cell(r: Entry, k: Column) {
  if (k === 'name') return r.name
  if (k === 'ld') return evaluate(r.base).ld
  if (k === 'speed') return r.speed != null ? r.speed * 3.6 : undefined
  return r[k]
}
export function Browser({
  atlas,
  t,
  pick,
  close,
  report,
  initial = '',
}: {
  atlas: Atlas
  t: T
  pick: (d: Draft) => void
  close: () => void
  report: (s: string) => void
  initial?: string
}) {
  const [q, find] = useState(initial),
    [group, filter] = useState(''),
    [source, limit] = useState(''),
    [grade, restrict] = useState('')
  const [page, go] = useState(0),
    [sort, setSort] = useState<Column>('name'),
    [reverse, flip] = useState(false)
  const filtered = useMemo(() => {
    const keys = queryTerms(q)
    const candidates = atlas.rows.filter(
      (r) =>
        matches(r, keys) &&
        (!group || group === profiles[r.layout].group) &&
        (!source || r.origin === source) &&
        (!grade || grade === r.grade),
    )
    return candidates
      .map((r) => ({ r, v: cell(r, sort) }))
      .sort((a, b) => {
        if (a.v == null || b.v == null) return +(a.v == null) - +(b.v == null)
        return (
          (reverse ? -1 : 1) *
          (typeof a.v === 'number'
            ? a.v - (b.v as number)
            : a.v.localeCompare(String(b.v), 'en', { numeric: true }))
        )
      })
      .map((x) => x.r)
  }, [q, group, source, grade, atlas.rows, sort, reverse])
  const perPage = 35
  const pages = Math.max(1, Math.ceil(filtered.length / perPage))
  const display = Math.min(pages - 1, page)
  const rows = filtered.slice(display * perPage, (display + 1) * perPage)
  function download() {
    const source = [
      'span',
      'length',
      'area',
      'gross',
      'mtow',
      'speed',
      'mach',
      'range',
      'diameter',
      'rotors',
      'cd0',
      'k',
      'alt',
      'width',
      'sweep',
      'engines',
      'empty',
      'maximum',
      'ceiling',
      'volume',
      'ar',
      'seats',
      'cert',
      'height',
      'ratedKn',
      'ratedKw',
    ] as const
    const scenario = [
      'mass',
      'area',
      'speed',
      'alt',
      'cd0',
      'e',
      'span',
      'diameter',
      'rotors',
      'km',
      'minutes',
      'eta',
      'energy',
      'pack',
      'solver',
    ] as const
    const estimated = [
      'ar',
      'ld',
      'drag',
      'usefulKw',
      'shaftKw',
      'diskLoad',
      'buoyantKg',
      'inputKwh',
      'storeKg',
      'wingKg',
      'cl',
      'cd',
      'mach',
      'fly',
      'hover',
      'glideKm',
      'sink',
    ] as const
    const headers = [
      'id',
      'origin',
      'name',
      'variant',
      'coverage',
      'omitted',
      'url',
      'layout',
      ...source.map((k) => 'source_' + k),
      ...scenario.map((k) => 'scenario_' + k),
      ...estimated.map((k) => 'estimate_' + k),
    ]
    const table = filtered.map((r) => {
      const d = r.base,
        o = evaluate(d),
        f = facts(r)
      return [
        r.id,
        r.origin,
        r.name,
        r.variant,
        r.grade,
        r.omitted,
        r.link,
        r.layout,
        ...source.map((k) => f[k]),
        ...scenario.map((k) => d[k]),
        ...estimated.map((k) => o[k]),
      ].map(safeCell)
    })
    csv([headers, ...table], 'aircraft-atlas-' + table.length)
    report(t('選択範囲のCSVを保存しました。', 'Filtered CSV exported.'))
  }
  const names = {
    name: t('機体・資料', 'Aircraft / Source'),
    span: t('翼幅 m', 'Span m'),
    length: t('全長 m', 'Length m'),
    area: t('面積 m²', 'Area m²'),
    mtow: 'MTOM kg',
    speed: t('巡航 km/h', 'Cruise km/h'),
    mach: 'Mach',
    ld: t('試算 L/D', 'Est. L/D'),
  }
  return (
    <Dialog title={t('機体データ一覧', 'Aircraft data')} t={t} close={close}>
      <div className="cr-browser">
        <div className="cr-filters">
          <label className="cr-search">
            <Search />
            <input
              type="search"
              value={q}
              aria-label={t('全機体の検索', 'Search all records')}
              placeholder="A320, B748, セスナ…"
              onChange={(e) => {
                find(e.target.value)
                go(0)
              }}
            />
          </label>
          <select
            value={source}
            aria-label={t('出典で絞り込み', 'Source')}
            onChange={(e) => {
              limit(e.target.value)
              go(0)
            }}
          >
            <option value="">{t('全出典', 'All sources')}</option>
            {sources.map((k) => (
              <option key={k} value={k}>
                {originLabel(k)}
              </option>
            ))}
          </select>
          <select
            value={group}
            aria-label={t('分類', 'Family')}
            onChange={(e) => {
              filter(e.target.value)
              go(0)
            }}
          >
            <option value="">{t('全分類', 'All families')}</option>
            {Object.entries(groupText(t)).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={grade}
            aria-label={t('資料の収録範囲', 'Coverage')}
            onChange={(e) => {
              restrict(e.target.value)
              go(0)
            }}
          >
            <option value="">{t('全収録範囲', 'Any coverage')}</option>
            {(['cruise', 'loaded', 'geometry', 'partial'] as const).map((k) => (
              <option value={k} key={k}>
                {gradeName(k, t)}
              </option>
            ))}
          </select>
        </div>
        <div className="cr-table-sub">
          <span>
            <Boxes />
            {number(filtered.length, 0)} / {number(total, 0)} {t('件', 'records')}
          </span>
          <button
            onClick={download}
            disabled={!filtered.length || !atlas.ready || !!atlas.failed.length}
          >
            <Download />
            {t('検索結果をCSVに', 'Filtered CSV')}
          </button>
        </div>
        {!atlas.ready && (
          <progress
            className="cr-progress"
            max={total}
            value={atlas.rows.length}
            aria-label={t('機体一覧を読み込み中', 'Loading aircraft')}
          />
        )}
        <div className="cr-table-scroll" key={display + q + sort + reverse}>
          <table>
            <thead>
              <tr>
                {columns.map((k) => (
                  <th
                    key={k}
                    aria-sort={sort === k ? (reverse ? 'descending' : 'ascending') : 'none'}
                  >
                    <button
                      onClick={() => {
                        setSort(k)
                        flip(sort === k ? !reverse : k !== 'name')
                        go(0)
                      }}
                    >
                      {names[k]}
                      {sort === k ? (reverse ? ' ↓' : ' ↑') : ''}
                    </button>
                  </th>
                ))}
                <th>{t('出典', 'Source')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button
                      onClick={() => {
                        pick(fresh(r))
                        close()
                      }}
                    >
                      <strong>{r.name}</strong>
                      <small>
                        {originName(r)} · {r.variant || r.code || r.year || r.id}
                        {r.omitted && t(' · 項目除外', ' · filtered')}
                      </small>
                    </button>
                  </td>
                  {columns.slice(1).map((k) => (
                    <td key={k}>
                      {number(
                        cell(r, k) as number | undefined,
                        k === 'mtow' || k === 'speed' ? 0 : k === 'mach' ? 3 : 2,
                      )}
                    </td>
                  ))}
                  <td>
                    <a
                      href={r.link}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={t('出典', 'Source') + ' ' + r.name}
                    >
                      <ExternalLink />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p className="cr-empty">
              {atlas.ready
                ? t(
                    '該当なし。条件を変更してください。',
                    'No matching records. Try different filters.',
                  )
                : t('資料を検索中…', 'Searching records…')}
            </p>
          )}
        </div>
        <div className="cr-pagination">
          <IconButton
            title={t('前のページ', 'Previous page')}
            disabled={!display}
            onClick={() => go(display - 1)}
          >
            <ChevronLeft />
          </IconButton>
          {display + 1} / {pages}
          <IconButton
            title={t('次のページ', 'Next page')}
            disabled={display + 1 >= pages}
            onClick={() => go(display + 1)}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <p>
          <BookMarked />
          {t(
            '複数資料・派生型・計画機を含む資料単位の件数です。— は欠測または対象外です。巡航は資料の速度値に限ります。L/Dは仮定を含む個別条件での試算で、順位は実機の優劣を示しません。',
            'Counts include variants, concepts and multiple sources. Dashes mean missing or inapplicable. Cruise shows listed speeds only. Estimated L/D uses different assumed conditions and cannot rank aircraft.',
          )}
        </p>
      </div>
    </Dialog>
  )
}
