import { useEffect, useMemo, useState, useRef } from 'react'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FlaskConical,
  Plus,
  RefreshCw,
  Search,
  Globe,
} from 'lucide-react'
import config from '../generated/creative.json'
import { Dialog, IconButton, csv } from '../common'
import { fresh, normalize, queryTerms, studies, templates } from './catalog'
import { type Layout, type Draft, type Entry, type T, number, shapeName, safeCell } from './types'
import { Mini } from './Drawing'

import { type Paper, searchCrossref } from './crossref'
type Article = {
  key: string
  doi: string
  name: string
  author: string
  venue: string
  layout: Layout
  year: number
  links: Entry[]
  url: string
  search: string
}
const aliases = [
  [/hydrogen|fuel cell|水素/i, '水素 燃料電池'],
  [/aeroelastic/i, '空力弾性'],
  [/batter/i, '電池'],
  [/hybrid/i, 'ハイブリッド'],
  [/laminar/i, '層流'],
  [/morphing/i, '可変翼'],
  [/drag/i, '抗力'],
  [/composite/i, '複合材'],
  [/optim/i, '最適化'],
  [/folding/i, '折り畳み'],
] as const
function fromPapers(rows: Paper[], addExercises = true) {
  const exercised = new Set<Entry>()
  const index: Article[] = []
  function add(
    name: string,
    author: string,
    year: number,
    venue: string,
    layout: Layout,
    doi: string,
    url: string,
    links: Entry[],
  ) {
    const words = aliases
      .filter(([re]) => re.test(name))
      .map(([, s]) => s)
      .join(' ')
    const key = url || name
    const search = normalize(
      [
        name,
        year,
        author,
        doi,
        url,
        venue,
        words,
        layout,
        config.profiles[layout].en,
        config.profiles[layout].ja,
        ...links.flatMap((r) => [r.id, r.name, r.ja, r.author]),
      ].join(' '),
    )
    index.push({ key, name, author, year, venue, layout, doi, url, search, links })
  }
  for (const [doi, name, year, layout, author, venue] of rows) {
    const url = 'https://doi.org/' + doi
    const links = studies.filter((r) => r.link.toLowerCase() === url)
    links.forEach((r) => exercised.add(r))
    add(name, author, year, venue, layout, doi, url, links)
  }
  if (addExercises)
    for (const r of studies) {
      if (exercised.has(r)) continue
      const links = studies.filter((a) => a.link === r.link)
      links.forEach((x) => exercised.add(x))
      add(
        r.name,
        r.author!,
        r.year || 0,
        r.where || '',
        r.layout,
        r.link.startsWith('https://doi.org/') ? r.link.slice(16) : '',
        r.link,
        links,
      )
    }
  if (!addExercises) return index
  return index.sort(
    (a, b) =>
      Number(!!b.links.length) - Number(!!a.links.length) ||
      b.year - a.year ||
      a.name.localeCompare(b.name, 'en'),
  )
}
let library: Article[] | undefined
function openTheme(p: Article) {
  const base = fresh(templates.find((r) => r.layout === p.layout)!)
  const hydro = /hydrogen|fuel cell|水素/i.test(p.name)
  return {
    ...base,
    inspiration: p.doi,
    name: (base.name + ' · ' + (p.author || p.year)).slice(0, 84),
    d:
      hydro && base.d.energy !== 'glide'
        ? { ...base.d, energy: 'hydrogen' as const, eta: 0.36 }
        : base.d,
  }
}

export default function Papers({
  t,
  pick,
  close,
}: {
  t: T
  pick: (d: Draft) => void
  close: () => void
}) {
  const [local, set] = useState<Article[] | null>(library || null)
  const [online, setOnline] = useState<Article[] | null>(null)
  const [state, update] = useState<'ready' | 'fetching' | 'error'>('ready')
  const task = useRef<AbortController | null>(null)
  const busy = state === 'fetching'
  const articles = online ?? local
  function stop() {
    task.current?.abort()
    task.current = null
    update('ready')
    setOnline(null)
    go(0)
  }
  async function lookup() {
    if (busy) return
    const controller = new AbortController()
    task.current = controller
    const timer = window.setTimeout(() => controller.abort(), 12000)
    update('fetching')
    try {
      const rows = await searchCrossref(text, controller.signal)
      if (controller.signal.aborted) return
      const words = queryTerms(text)
      const score = (article: Article) =>
        words.filter((w) => normalize(article.name).includes(w)).length
      setOnline(fromPapers(rows, false).sort((a, b) => score(b) - score(a)))
      theme('')
      limit('')
      only(false)
      go(0)
      update('ready')
    } catch {
      if (task.current === controller) update('error')
    } finally {
      window.clearTimeout(timer)
    }
  }
  useEffect(
    () => () => {
      task.current?.abort()
      task.current = null
    },
    [],
  )
  const [failure, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [text, find] = useState(''),
    [layout, theme] = useState(''),
    [year, limit] = useState(''),
    [page, go] = useState(0)
  const [hasExample, only] = useState(false)
  useEffect(() => {
    if (library) return
    const controller = new AbortController()
    fail(false)
    fetch('./models/' + config.papers.file, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((rows: Paper[]) => {
        if (controller.signal.aborted) return
        if (!Array.isArray(rows) || rows.length !== config.papers.count) throw Error()
        library = fromPapers(rows)
        set(library)
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [attempt])
  const filtered = useMemo(() => {
    const keys = queryTerms(online ? '' : text)
    return (articles || []).filter(
      (a) =>
        (!layout || a.layout === layout) &&
        (!year || a.year === +year) &&
        (!hasExample || a.links.length) &&
        keys.every((k) => a.search.includes(k)),
    )
  }, [text, online, articles, layout, year, hasExample])
  const choices = Array.from(new Set((articles || []).map((p) => p.layout))).sort()
  const years = Array.from(new Set((articles || []).map((p) => p.year)))
    .filter(Boolean)
    .sort()
    .reverse()
  const pages = Math.max(1, Math.ceil(filtered.length / 12)),
    shown = Math.min(page, pages - 1)
  function download() {
    csv(
      [
        [
          'title_or_exercise',
          'surname_or_team',
          'venue_or_locator',
          'year',
          'url',
          'suggested_layout',
          'exercise_id',
        ],
        ...filtered.map((r) =>
          [
            r.name,
            r.author,
            r.venue,
            r.year || '',
            r.url,
            r.layout,
            r.links.map((x) => x.id).join(' '),
          ].map(safeCell),
        ),
      ],
      'research-' + filtered.length,
    )
  }
  return (
    <Dialog title={t('文献と研究例', 'Research index')} t={t} close={close}>
      <div className="cr-papers">
        <div className="cr-paper-controls">
          <label className="cr-search">
            <Search />
            <input
              type="search"
              maxLength={180}
              placeholder={t('水素・eVTOL・著者・DOI', 'Hydrogen, author or DOI')}
              value={text}
              aria-label={t('文献検索', 'Find publications')}
              onChange={(e) => {
                stop()
                find(e.target.value)
              }}
            />
          </label>
          <select
            value={layout}
            aria-label={t('機体のテーマ', 'Layout theme')}
            onChange={(e) => {
              theme(e.target.value)
              go(0)
            }}
          >
            <option value="">{t('全テーマ', 'All themes')}</option>
            {choices.map((k) => (
              <option key={k} value={k}>
                {shapeName(k, t)}
              </option>
            ))}
          </select>
          <select
            value={year}
            aria-label={t('発表年', 'Publication year')}
            onChange={(e) => {
              limit(e.target.value)
              go(0)
            }}
          >
            <option value="">{t('全期間', 'All years')}</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="cr-online">
          <span role="status">
            {state === 'error'
              ? t(
                  '取得できませんでした。内蔵の索引も利用できます。',
                  'Request failed. The bundled index is still available.',
                )
              : busy
                ? t('Crossrefで検索中…', 'Looking up Crossref…')
                : online
                  ? t(
                      'Crossrefの検索結果です。研究例以外の数値は仮定です。',
                      'Live Crossref results. Template values are assumptions.',
                    )
                  : t(
                      '追加検索を押すと、英語の検索語またはDOIだけをCrossrefに送ります。',
                      'Online search sends only the terms or DOI you enter to Crossref.',
                    )}
          </span>
          {busy || online ? (
            <button onClick={stop}>
              {busy ? t('中止', 'Cancel') : t('内蔵索引に戻る', 'Back to index')}
            </button>
          ) : (
            <button onClick={lookup} disabled={text.trim().length < 2}>
              <Globe />
              {t('追加検索', 'Online search')}
            </button>
          )}
        </div>
        <div className="cr-table-sub">
          <span>
            {number(filtered.length, 0)} {t('件', filtered.length === 1 ? 'record' : 'records')}
          </span>
          <label className="cr-check">
            <input
              type="checkbox"
              checked={hasExample}
              onChange={(e) => {
                only(e.target.checked)
                go(0)
              }}
            />
            {t('研究例あり', 'With exercises')}
          </label>
          <button disabled={!filtered.length} onClick={download}>
            <Download /> CSV
          </button>
        </div>
        <div className="cr-paper-list" key={[text, layout, year, hasExample, shown].join('/')}>
          {failure && !online ? (
            <button onClick={() => retry(attempt + 1)}>
              <RefreshCw />
              {t('再試行', 'Try again')}
            </button>
          ) : !articles ? (
            <div role="status">{t('書誌情報を取得中…', 'Loading index…')}</div>
          ) : !filtered.length ? (
            <p className="cr-empty">
              {online
                ? t(
                    '該当する書誌がありません。航空機の英語名かDOIをお試しください。',
                    'No matching metadata. Try an aircraft topic or Crossref DOI.',
                  )
                : t('該当なし。条件を変更してください。', 'No results. Try other terms.')}
            </p>
          ) : (
            filtered.slice(shown * 12, shown * 12 + 12).map((a) => {
              const example = a.links[0]
              const p = example ? fresh(example) : openTheme(a)
              return (
                <article key={a.key}>
                  <Mini d={p.d} paint={p.paint} />
                  <div>
                    <small>{[a.year || '', a.author, a.venue].filter(Boolean).join(' · ')}</small>
                    <a href={a.url} target="_blank" rel="noreferrer">
                      {a.name}
                      <ArrowUpRight />
                    </a>
                    <span>
                      {shapeName(a.layout, t)} · {a.doi || a.author}
                    </span>
                  </div>
                  <div>
                    {example ? (
                      a.links.map((ex) => (
                        <button key={ex.id} className="cr-go-study" onClick={() => pick(fresh(ex))}>
                          <FlaskConical />
                          {t('研究例', 'Exercise')}
                          {a.links.length > 1 ? ' · ' + ex.id : ''}
                        </button>
                      ))
                    ) : (
                      <button onClick={() => pick(p)} className="cr-go-theme">
                        <Plus />
                        {t('基本形状から', 'Start concept')}
                      </button>
                    )}
                  </div>
                </article>
              )
            })
          )}
        </div>
        <div className="cr-pagination">
          <IconButton
            title={t('前のページ', 'Previous page')}
            disabled={!shown}
            onClick={() => go(shown - 1)}
          >
            <ChevronLeft />
          </IconButton>
          {shown + 1} / {pages}
          <IconButton
            title={t('次のページ', 'Next page')}
            disabled={shown + 1 >= pages}
            onClick={() => go(shown + 1)}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <p className="cr-hint">
          {online
            ? t(
                '題名検索は2024年以降の上位40件から抽出。DOIは年を問わず照会し、形状を推定できない場合は通常機から開始します。',
                'Title search selects from 40 recent results since 2024. DOI lookup can include older work. Unclassified DOI results start with a conventional jet.',
              )
            : t(
                'Crossrefで抽出した2024年以降の書誌と、出典を確認した研究例です。',
                'Selected Crossref records since 2024 and sourced exercises.',
              )}{' '}
          {t(
            '「基本形状から」は仮定値です。原著の数値と照合して編集してください。',
            'Start concept uses assumed dimensions. Check the paper before editing.',
          )}
        </p>
      </div>
    </Dialog>
  )
}
