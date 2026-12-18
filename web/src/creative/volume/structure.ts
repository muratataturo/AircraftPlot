import meta from '../../generated/volume.json'
import { checkedVolume, volume, type Inputs } from './inputs'

// Prescribed by the coupling algorithm: outer loop and material are static,
// all loads use the current Euler wall and the original structural mesh.
export const options = [
  'support',
  'mountPct',
  'clampPct',
  'poisson',
  'steps',
  'tolerance',
  'skinThicknessMm',
  'skinYoungGpa',
  'skinPoisson',
  'skinDensity',
  'inertiaKg',
  'solidDensity',
  'payloadKg',
  'payloadLayout',
  'payloadXPct',
  'payloadYPct',
  'payloadZPct',
  'payloadRadiusPct',
] as const
export type Mechanics = Pick<Inputs, (typeof options)[number]>
export type Setup = { young: number; relaxation: number; structure: Mechanics }

export function mechanics(source: Partial<Inputs> = {}, mass = 0): Mechanics {
  const s = { ...meta.defaults, steps: 1, ...source } as Inputs
  if (!s.inertiaKg && mass > 0 && mass <= meta.fields.inertiaKg[3]) s.inertiaKg = mass
  return Object.fromEntries(options.map((k) => [k, s[k]])) as Mechanics
}
export function validMechanics(s: Mechanics) {
  try {
    if (
      !s ||
      typeof s !== 'object' ||
      Object.keys(s).length !== options.length ||
      options.some((k) => !Object.hasOwn(s, k))
    )
      return false
    checkedVolume(volume(s))
    return (
      s.steps <= meta.fields.steps[3] &&
      (s.support !== 'inertia' || !s.inertiaKg || s.payloadKg < s.inertiaKg)
    )
  } catch {
    return false
  }
}
export function setupFromLink(s: Setup, query: URLSearchParams): Setup {
  const raw = query.get('couple')
  if (!raw || raw.length > 1100 || query.getAll('couple').length !== 1) return s
  try {
    const change = JSON.parse(raw)
    if (
      !change ||
      typeof change !== 'object' ||
      Array.isArray(change) ||
      Object.keys(change).some((k) => !['youngGpa', 'relaxation', ...options].includes(k))
    )
      return s
    const { youngGpa = s.young, relaxation = s.relaxation, ...rest } = change
    if (
      typeof youngGpa !== 'number' ||
      !(youngGpa >= 0.001 && youngGpa <= 1000) ||
      ![1, 0.75, 0.5].includes(relaxation)
    )
      return s
    const next = { ...s.structure, ...rest }
    return validMechanics(next) ? { young: youngGpa, relaxation, structure: next } : s
  } catch {
    return s
  }
}
export function shareSetup(s: Setup) {
  if (
    !validMechanics(s.structure) ||
    !(s.young >= 0.001 && s.young <= 1000) ||
    ![1, 0.75, 0.5].includes(s.relaxation)
  )
    return
  const defaults = mechanics()
  const delta = Object.fromEntries(
    options.filter((k) => s.structure[k] !== defaults[k]).map((k) => [k, s.structure[k]]),
  )
  return JSON.stringify({
    youngGpa: s.young,
    relaxation: s.relaxation,
    inertiaKg: s.structure.inertiaKg,
    ...delta,
  })
}
