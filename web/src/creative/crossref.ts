import themes from '../generated/themes.json'
import type { Layout } from './types'

export type Paper = [
  doi: string,
  title: string,
  year: number,
  layout: Layout,
  author: string,
  venue: string,
]
const byTitle = themes.rules.map(
  ([layout, source]) => [layout as Layout, new RegExp(source, 'i')] as const,
)
const skip = new RegExp(themes.exclude, 'i')
const pattern = /^10\.\d{4,9}\/[-._;()/:a-z0-9]{1,160}$/i
const root = 'https://api.crossref.org/works'
type RecordData = {
  DOI?: unknown
  title?: unknown[]
  author?: { family?: unknown; name?: unknown }[]
  'container-title'?: unknown[]
  published?: { 'date-parts'?: number[][] }
}
function clean(s: unknown) {
  return typeof s === 'string'
    ? s
        .slice(0, 600)
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/gi, '&')
        .replace(/\s+/g, ' ')
        .trim()
    : ''
}
// An explicit action sends the user's terms only. Do not send the design URL,
// contact data or credentials. Keep any returned metadata in this dialog.
export async function searchCrossref(text: string, signal: AbortSignal): Promise<Paper[]> {
  const q = text.trim()
  if (q.length < 2 || q.length > 180) throw Error('query')
  const id = q.toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, '')
  const direct = pattern.test(id)
  const today = new Date().toISOString().slice(0, 10)
  const params = new URLSearchParams({
    'query.title': q,
    filter:
      'from-pub-date:2024-01-01,until-pub-date:' +
      today +
      ',type:journal-article,type:proceedings-article',
    rows: '40',
    select: 'DOI,title,container-title,author,published',
  })
  const url = direct ? root + '/' + encodeURIComponent(id) : root + '?' + params
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  if (!response.ok) throw Error(String(response.status))
  const data = await response.json()
  const items: RecordData[] = direct ? [data?.message] : data?.message?.items
  if (!Array.isArray(items)) throw Error('metadata')
  const seen = new Set<string>(),
    results: Paper[] = []
  for (const row of items.slice(0, 40)) {
    const title = clean(row?.title?.[0]).slice(0, 320),
      doi = clean(row?.DOI).toLowerCase()
    if (!title || !pattern.test(doi) || seen.has(doi) || (direct && doi !== id) || skip.test(title))
      continue
    const layout = byTitle.find(([, rule]) => rule.test(title))?.[0]
    if (!layout && !direct) continue
    seen.add(doi)
    const author = row.author?.[0]
    const year = row.published?.['date-parts']?.[0]?.[0]
    results.push([
      doi,
      title,
      year && Number.isInteger(year) && year > 0 && year < 3000 ? year : 0,
      layout ?? 'jet',
      clean(author?.family || author?.name).slice(0, 65),
      clean(row['container-title']?.[0]).slice(0, 140),
    ])
  }
  return results
}
