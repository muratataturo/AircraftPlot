import { download } from '../../common'
import { parseJSON } from '../catalog'
import { reference } from '../rotor'
import type { Draft } from '../types'
import type { Selection } from './data'
import { compatible } from './model'

// Store the editable controls separately from any computed quantity. Neither host
// accepts saved power, temperature, elasticity or force results as solver inputs.
export function serialize(draft: Draft, c: Selection) {
  return {
    schema: 'aero-design/1',
    id: draft.id,
    name: draft.name,
    paint: draft.paint,
    design: draft.d,
    wake: {
      schema: 'aero-live-wake/1',
      settings: { resolution: c.resolution, viscosity: c.viscosity, penalty: c.penalty },
      cell: c.cell,
      solid: {
        law: c.plastic ? 'finiteJ2' : 'neo',
        load: c.load,
        youngGpa: c.young,
        alphaMicro: c.alpha,
        yieldMpa: c.yieldMpa,
      },
    },
  }
}

export function saveInputs(draft: Draft, c: Selection) {
  const text = JSON.stringify(serialize(draft, c), null, 2) + '\n'
  download(new Blob([text], { type: 'application/json' }), draft.id + '-inputs.json')
}

export async function restore(file: File): Promise<Partial<Selection>> {
  if (file.size > 4 * 1024 * 1024) throw Error('size')
  const text = (await file.text()).replace(/^\uFEFF/, '')
  const draft = parseJSON(text)
  if (draft.snapshot || !compatible(draft.d)) throw Error('layout')
  const change: Partial<Selection> = {
    input: { id: draft.id, name: draft.name, d: draft.d, paint: draft.paint },
    cell: draft.engineering?.settings.cellGrams === 10 ? 'compact' : 'standard',
  }
  if (reference.references.some((r) => r.id === draft.id)) change.design = draft.id
  const { wake } = JSON.parse(text)
  if (wake !== undefined) {
    if (wake?.schema !== 'aero-live-wake/1' || !['compact', 'standard'].includes(wake.cell))
      throw Error('wake')
    const { resolution, viscosity, penalty } = wake.settings
    if (
      ![4, 6, 8, 12].includes(resolution) ||
      ![0.0075, 0.015, 0.03].includes(viscosity) ||
      ![30, 60, 120].includes(penalty)
    )
      throw Error('grid')
    Object.assign(change, { resolution, viscosity, penalty, cell: wake.cell })
    if (wake.solid !== undefined) {
      const { law, load, youngGpa: young, alphaMicro: alpha, yieldMpa } = wake.solid
      const valid = (v: number, lower: number, upper: number) =>
        Number.isFinite(v) && v >= lower && v <= upper
      if (
        !['neo', 'finiteJ2'].includes(law) ||
        !['combined', 'thermal', 'mechanical'].includes(load) ||
        !valid(young, 1, 220) ||
        !valid(alpha, 1, 60) ||
        !valid(yieldMpa, 0.1, 500)
      )
        throw Error('material')
      Object.assign(change, { load, young, alpha, plastic: law === 'finiteJ2', yieldMpa })
    }
  }
  return change
}
