import meta from '../../generated/study.json'
import type { Config, Field, Choice, Study, Segment, Module } from './types'

export const fields = meta.fields as unknown as Record<
  Field,
  [Module, string, string, string, number, number, number, number]
>
export const choices = meta.choices as unknown as Record<
  Choice,
  [Module, string, string, Record<string, [string, string]>]
>
export const modules = meta.modules as Module[]
export const exercises = meta.exercises as Record<
  string,
  { module: Module; settings: Partial<Config> }
>
export function missionPreset(name: string | null): Study | undefined {
  if (name && Object.hasOwn(meta.x57, name))
    return checkedStudy(meta.x57[name as keyof typeof meta.x57])
}
export const emptyStudy = (): Study => ({ schema: 'aero-study/1', settings: {}, segments: [] })
export const preset = (id: string): Study | undefined =>
  Object.hasOwn(exercises, id)
    ? { ...emptyStudy(), settings: { ...exercises[id].settings } }
    : undefined
const isObject = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x)
const inRange = (x: unknown, min: number, max: number) =>
  typeof x === 'number' && x >= min && x <= max && Number.isFinite(x)

export function validSetting(key: string, x: unknown) {
  if (Object.hasOwn(fields, key)) {
    const f = fields[key as Field]
    return inRange(x, f[4], f[5]) && (!meta.integers.includes(key) || Number.isInteger(x))
  }
  return (
    Object.hasOwn(choices, key) &&
    typeof x === 'string' &&
    Object.hasOwn(choices[key as Choice][3], x)
  )
}
export function validSegment(x: unknown): x is Segment {
  return (
    isObject(x) &&
    Object.keys(x).length === 3 &&
    Object.entries(meta.limits).every(([key, [min, max]]) => inRange(x[key], min, max))
  )
}
export function checkedStudy(data: unknown): Study {
  if (
    !isObject(data) ||
    data.schema !== meta.schema ||
    Object.keys(data).length !== 3 ||
    !isObject(data.settings) ||
    !Array.isArray(data.segments) ||
    data.segments.length > 32 ||
    !data.segments.every(validSegment) ||
    !Object.entries(data.settings).every(([k, x]) => validSetting(k, x))
  )
    throw Error('Invalid engineering inputs')
  return { schema: 'aero-study/1', settings: data.settings, segments: data.segments }
}
