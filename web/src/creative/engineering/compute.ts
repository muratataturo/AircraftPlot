import { evaluate } from '../../generated/kernel'
import meta from '../../generated/study.json'
import { engineering_defaults, engineering_analysis } from '../../generated/engineering'
import { modules } from './study'
import type { Config, Study } from './types'
import type { Design } from '../types'

export function compute(d: Design, input: Study) {
  const o = evaluate(d)
  const defaults = engineering_defaults(d, o, meta.base as Config)
  const settings = { ...defaults, ...input.settings }
  const result = engineering_analysis(d, o, settings, input.segments, modules)
  return { defaults, settings, result }
}

/** Use the same flattened result names as Python's batch export. */
export function summary(
  d: Design,
  input: Study = { schema: 'aero-study/1', settings: {}, segments: [] },
) {
  const { settings, result } = compute(d, input)
  const row: Record<string, unknown> = {}
  for (const [path, keys] of Object.entries(meta.columns)) {
    let value: unknown = result
    for (const k of path.split('.')) value = (value as Record<string, unknown> | undefined)?.[k]
    for (const key of keys)
      row[path.replaceAll('.', '_') + '_' + key] =
        (value as Record<string, unknown> | undefined)?.[key] ?? ''
  }
  for (const [k, v] of Object.entries(settings)) row['assumed_' + k] = v
  row.segments = JSON.stringify(input.segments)
  return row
}
