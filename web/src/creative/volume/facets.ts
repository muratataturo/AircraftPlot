import meta from '../../generated/volume.json'
import { surfaces } from '../../generated/loft'
import type { Design } from '../types'
import type { Inputs } from './inputs'

export function facets(d: Design, blades: Inputs['blades']) {
  const out: number[] = []
  for (const [part, , , xyz, ids] of surfaces(d, true, true)) {
    if (blades === 'omit' && part === 'propeller') continue
    const tag = meta.parts.indexOf(part) + 1
    for (let i = 0; i < ids.length; i += 3) {
      for (let j = i; j < i + 3; j++) {
        const p = 3 * ids[j]
        out.push(xyz[p], xyz[p + 1], xyz[p + 2])
      }
      out.push(tag)
    }
  }
  return Float64Array.from(out)
}
