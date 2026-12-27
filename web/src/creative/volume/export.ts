import meta from '../../generated/volume.json'
import { largeStrain } from './inputs'
import { corner, gridPoint, cell, sides } from './surface'
import { csv, download } from '../../common'
import { scenario } from '../metrics'
import type { Draft, Entry } from '../types'
import { surfaceSchema, type LocalStudy } from './stl'
import { flowKeys, heatKeys, solidKeys, volume, type Result, type Summary } from './inputs'

export const state = (r: Summary) => ({
  ...r.stats,
  heatState: r.heatState,
  flowState: r.flowState,
  solidState: r.solidState,
})
export function exportJSON(d: Draft, e: Entry, r?: Result) {
  const file = {
    ...scenario(d, e),
    ...(r
      ? {
          volume: volume(r.settings),
          volumeResult: {
            stats: state(r),
            history: r.history,
            sections: r.sections,
          },
        }
      : {}),
  }
  download(
    new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
    d.id + '-3d.json',
  )
}
export function exportStudy(local: LocalStudy, r?: Result) {
  const file = {
    schema: surfaceSchema,
    geometry: local.geometry,
    volume: volume(local.settings),
    pressure: local.pressure,
    tetraSha256: local.tetraSha256,
    ...(r
      ? {
          volumeResult: {
            stats: state(r),
            history: r.history,
            sections: r.sections,
          },
        }
      : {}),
  }
  download(
    new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
    'stl-' + local.geometry.sha256.slice(0, 12) + '.json',
  )
}
export function traceCSV(name: string, r: Result) {
  const columns = [
    ...flowKeys,
    ...heatKeys,
    ...solidKeys,
    ...(r.fields.Inertia ? meta.reliefColumns : []),
  ]
  const rows = [
    ['solver', ...columns],
    ...(['flow', 'heat', 'solid'] as const).flatMap((k) =>
      r.history[k].map((row) => [k, ...columns.map((c) => row[c] ?? '')]),
    ),
  ]
  csv(rows, name + '-iterations')
}
export function sectionCSV(name: string, r: Result) {
  const keys = Object.keys(r.sections[0])
  csv([keys, ...r.sections.map((row) => keys.map((k) => row[k]))], name + '-span')
}
export function comparisonCSV(name: string, rows: Summary[]) {
  const all = rows.map((r) => ({ ...r.settings, ...state(r) }) as Record<string, number | string>)
  const keys = Object.keys(all[0])
  csv([keys, ...all.map((row) => keys.map((k) => row[k]))], name + '-comparison')
}

// The legacy binary format uses big-endian numbers independent of the host.
export type FieldKind = 'solid' | 'flow' | 'heat' | 'skin' | 'step'
export function vtkWriter() {
  const list: BlobPart[] = []
  const line = (s: string) => list.push(s + '\n')
  function numbers(n: number, type: 'd' | 'i' | 'f' | 'b', get: (i: number) => number) {
    const buf = new ArrayBuffer(n * (type === 'd' ? 8 : type === 'b' ? 1 : 4))
    const dv = new DataView(buf)
    if (type === 'd') for (let i = 0; i < n; i++) dv.setFloat64(8 * i, get(i), false)
    if (type === 'f') for (let i = 0; i < n; i++) dv.setFloat32(4 * i, get(i), false)
    if (type === 'i') for (let i = 0; i < n; i++) dv.setInt32(4 * i, get(i), false)
    if (type === 'b') for (let i = 0; i < n; i++) dv.setUint8(i, get(i))
    list.push(buf, '\n')
  }
  function scalar(
    name: string,
    n: number,
    type: 'b' | 'd' | 'f' | 'i',
    get: (i: number) => number,
  ) {
    line(
      'SCALARS ' +
        name +
        ' ' +
        { b: 'unsigned_char', f: 'float', d: 'double', i: 'int' }[type] +
        ' 1\nLOOKUP_TABLE default',
    )
    numbers(n, type, get)
  }
  return { list, line, numbers, scalar }
}
export function vtkData(r: Result, kind: FieldKind) {
  const { list, line, numbers, scalar } = vtkWriter()
  const a = r.stats,
    f = r.fields
  const thermalName = f.NodeTemp && !f.HeatSource ? 'temperature_C' : 'steady_temperature_C'
  if (kind === 'heat' && f.NodeTemp) kind = 'solid'
  line('# vtk DataFile Version 3.0\nCreative Mode - full airframe - concept only\nBINARY')
  if (kind === 'skin' && f.SurfaceCp) {
    const vals = f.SurfaceCp,
      n = vals.length,
      e = n / 3
    line('DATASET UNSTRUCTURED_GRID\nPOINTS ' + n + ' double')
    numbers(3 * n, 'd', (i) => f.Triangles![i + Math.floor(i / 9)])
    line('CELLS ' + e + ' ' + 4 * e)
    numbers(4 * e, 'i', (i) => (i % 4 ? Math.floor(i / 4) * 3 + (i % 4) - 1 : 3))
    line('CELL_TYPES ' + e)
    numbers(e, 'i', () => 5)
    line('POINT_DATA ' + n)
    scalar(f.Tractions ? 'interpolated_Cp' : 'external_Cp', n, 'd', (i) => vals[i])
    scalar('gauge_pressure_Pa', n, 'd', (i) => r.settings.pressurePa * vals[i])
    if (f.CFDMotion) {
      line('VECTORS CFD_wall_displacement_m double')
      numbers(3 * n, 'd', (i) => f.CFDMotion![i])
    }
    if (f.Tractions && f.Owners) {
      const v = f.Tractions,
        owner = f.Owners
      scalar('interpolated_Cf_magnitude', n, 'd', (i) => v[owner[i] + 7])
      scalar('interpolated_y_plus', n, 'd', (i) => v[owner[i] + 8])
      for (const label of [
        'reference_pressure_N',
        'reference_skin_friction_N',
        ...(f.NormalViscous ? ['reference_normal_viscous_N'] : []),
        'applied_N',
      ]) {
        line('VECTORS ' + label + ' double')
        numbers(3 * n, 'd', (i) => {
          const j = Math.floor(i / 3),
            k = owner[j]
          if (j !== v[k]) return 0
          const p = v[k + 1 + (i % 3)],
            tau = v[k + 4 + (i % 3)],
            normal = f.NormalViscous?.[k / 3 + (i % 3)] ?? 0
          return (
            r.settings.pressurePa *
            (label === 'reference_pressure_N'
              ? p
              : label === 'reference_skin_friction_N'
                ? tau
                : label === 'reference_normal_viscous_N'
                  ? normal
                  : p +
                    (r.settings.wallLoad !== 'pressure' ? tau : 0) +
                    (r.settings.wallLoad === 'total' ? normal : 0))
          )
        })
      }
    }
    if (f.NodeTemp) scalar(thermalName, n, 'd', (i) => f.NodeTemp![f.Boundary![i]])
    if (f.SkinMises) {
      line('VECTORS bonded_displacement_m double')
      numbers(3 * n, 'd', (i) => f.Disp![3 * f.Boundary![Math.floor(i / 3)] + (i % 3)])
    }
    if (f.SkinMises || f.FaceHeat) line('CELL_DATA ' + e)
    if (f.FaceHeat) scalar('rejected_W', e, 'd', (i) => f.FaceHeat![i])
    if (f.SkinMises) {
      scalar('membrane_von_Mises_MPa', e, 'd', (i) => f.SkinMises![i])
      scalar('membrane_area_m2', e, 'd', (i) => f.SkinArea![i])
      scalar('membrane_thickness_stretch', e, 'd', (i) => f.SkinStretch![i])
      line('TENSORS membrane_cauchy_MPa double')
      const order = [0, 3, 5, 3, 1, 4, 5, 4, 2]
      numbers(9 * e, 'd', (i) => f.SkinStress![6 * Math.floor(i / 9) + order[i % 9]])
    }
  } else if (kind === 'skin') {
    const offsets = corner.map((c) => cell(c, a))
    const stride = [-1, 1, -a.nx, a.nx, -a.nx * a.ny, a.nx * a.ny]
    const nodes = new Map<number, number>(),
      points: number[] = [],
      cells: number[] = [],
      ids: number[] = []
    for (const [e, q] of f.Occupied.entries()) {
      for (let side = 0; side < 6; side++) {
        if (f.Mask[q + stride[side]]) continue
        cells.push(4)
        for (const c of sides[side]) {
          const key = q + offsets[c]
          if (!nodes.has(key)) {
            nodes.set(key, nodes.size)
            const [x, y, z] = gridPoint(key, a)
            points.push(a.x0 + x * a.h, a.y0 + y * a.h, a.z0 + z * a.h)
          }
          cells.push(nodes.get(key)!)
        }
        ids.push(e * 6 + side)
      }
    }
    const n = nodes.size,
      e = ids.length
    line('DATASET UNSTRUCTURED_GRID\nPOINTS ' + n + ' double')
    numbers(3 * n, 'd', (i) => points[i])
    line('CELLS ' + e + ' ' + 5 * e)
    numbers(5 * e, 'i', (i) => cells[i])
    line('CELL_TYPES ' + e)
    numbers(e, 'i', () => 9)
    line('CELL_DATA ' + e)
    scalar('mean_Cp', e, 'd', (i) => f.PressureLoad![ids[i]])
    scalar('final_Cp', e, 'd', (i) => f.FaceCp![ids[i]])
    scalar('loft_region', e, 'b', (i) => f.Mask[f.Occupied[Math.floor(ids[i] / 6)]])
    if (r.settings.mode === 'coupled') {
      const scale = r.settings.pressurePa * a.h ** 2
      line('VECTORS reference_pressure_load_N double')
      numbers(3 * e, 'd', (i) => {
        const j = ids[Math.floor(i / 3)]
        return Math.floor((j % 6) / 2) === i % 3 ? (j % 2 ? -1 : 1) * f.PressureLoad![j] * scale : 0
      })
    }
  } else if (kind === 'solid' || kind === 'step') {
    const n = a.nodes,
      e = a.solidCells
    line('DATASET UNSTRUCTURED_GRID\nPOINTS ' + n + ' double')
    numbers(n * 3, 'd', (i) => f.Points![i])
    const width = f.Tets ? 5 : 9,
      nodes = f.Tets ?? f.Hex!
    line('CELLS ' + e + ' ' + width * e)
    numbers(e * width, 'i', (i) =>
      i % width ? nodes[Math.floor(i / width) * (width - 1) + (i % width) - 1] : width - 1,
    )
    line('CELL_TYPES ' + e)
    numbers(e, 'i', () => (f.Tets ? 10 : 12))
    line('POINT_DATA ' + n)
    for (const [name, data] of [
      ['displacement_m', f.Disp],
      ['applied_N', f.Load],
      ['reaction_N', f.Reaction],
    ] as const) {
      if (kind === 'step' && name === 'reaction_N') continue
      line('VECTORS ' + name + ' double')
      if (name === 'applied_N' && a.loadFactor !== 1) {
        numbers(n * 3, 'd', (i) => data![i] * a.loadFactor)
        line('VECTORS reference_load_N double')
      }
      numbers(n * 3, 'd', (i) => data![i])
    }
    if (kind === 'solid' && f.Inertia) {
      line('VECTORS inertial_N double')
      numbers(n * 3, 'd', (i) => f.Inertia![i])
      scalar('nodal_mass_kg', n, 'd', (i) => f.NodalMass![i])
      scalar('payload_mass_kg', n, 'd', (i) => f.Payload![i])
    }
    if (f.NodeTemp) scalar('nodal_temperature_C', n, 'd', (i) => f.NodeTemp![i])
    scalar('clamped', n, 'b', (i) => f.Held![i])
    line('CELL_DATA ' + e)
    scalar('peak_von_Mises_MPa', e, 'd', (i) => f.Mises![i])
    if (kind === 'solid' && largeStrain(r.settings)) scalar('min_det_F', e, 'd', (i) => f.J![i])
    if (f.Plastic) scalar('peak_equivalent_plastic_strain_pct', e, 'd', (i) => f.Plastic![i])
    if (f.Temperature) scalar(thermalName, e, 'd', (i) => f.Temperature![i])
    if (f.NodeTemp) {
      line('VECTORS heat_flux_W_m2 double')
      numbers(3 * e, 'd', (i) => f.HeatFlux![i])
    }
    if (f.HeatSource && f.Cooling) {
      scalar('source_W', e, 'd', (i) => f.HeatSource![i])
      scalar('rejected_W', e, 'd', (i) => f.Cooling![i])
    }
    if (f.Tets) scalar('volume_m3', e, 'd', (i) => f.Volumes![i])
    else scalar('loft_region', e, 'b', (i) => f.Mask[f.Occupied[i]])
    if (kind === 'step') {
      scalar('load_step', e, 'i', () => a.step)
      scalar('load_factor', e, 'd', () => a.loadFactor)
      return new Blob(list, { type: 'application/octet-stream' })
    }
    line('TENSORS cauchy_MPa double')
    const order = [0, 3, 5, 3, 1, 4, 5, 4, 2]
    numbers(e * 9, 'd', (i) => f.Stress![Math.floor(i / 9) * 6 + order[i % 9]])
  } else {
    const n = a.gridCells
    line('DATASET STRUCTURED_POINTS')
    line('DIMENSIONS ' + [a.nx, a.ny, a.nz].join(' '))
    line('ORIGIN ' + [a.x0, a.y0, a.z0].map((x) => x + a.h / 2).join(' '))
    line('SPACING ' + [a.h, a.h, a.h].join(' ') + '\nPOINT_DATA ' + n)
    scalar('solid_mask', n, 'b', (i) => f.Mask[i])
    if (kind === 'heat') {
      const index = new Int32Array(n)
      for (let i = 0; i < f.Occupied.length; i++) index[f.Occupied[i]] = i
      for (const [label, data] of [
        ['temperature_C', f.Temperature],
        ['source_W', f.HeatSource],
        ['rejected_W', f.Cooling],
      ] as const) {
        scalar(label, n, 'd', (i) => (f.Mask[i] ? data![index[i]] : 0))
      }
      return new Blob(list, { type: 'application/octet-stream' })
    }
    scalar('pressure_coefficient', n, 'f', (i) => f.Flow![4 * i + 3])
    line('VECTORS velocity_over_U float')
    numbers(n * 3, 'f', (i) => f.Flow![4 * Math.floor(i / 3) + (i % 3)])
  }
  return new Blob(list, { type: 'application/octet-stream' })
}
export function saveVTK(id: string, r: Result, kind: FieldKind) {
  download(vtkData(r, kind), id + '-' + kind + '.vtk')
}
