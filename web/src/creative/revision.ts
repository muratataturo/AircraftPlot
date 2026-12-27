import replay from '../generated/survey-replay.json'
import type { Draft, Entry } from './types'

const historical = new Map((replay as unknown as Entry[]).map((row) => [row.id, row]))
export const surveyEntry = (id: string) => historical.get(id)
export const replayParams = (id: string): Record<string, string> =>
  historical.has(id) ? { snapshot: 'v1.8' } : {}

export function revision(draft: Draft, marker: unknown): Draft['snapshot'] {
  const old = historical.get(draft.id)
  if (!old || old.layout !== draft.d.layout) return undefined
  // Older shared links predate the marker. Retain an obsolete layout, and
  // recognize an unchanged multirotor base even when the layout stayed put.
  return marker === 'v1.8' ||
    old.layout !== 'multi' ||
    Object.entries(old.base).every(([k, v]) => draft.d[k as keyof typeof draft.d] === v)
    ? 'v1.8'
    : undefined
}
