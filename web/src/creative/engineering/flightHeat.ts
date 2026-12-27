import { cycleInput } from './cycleInput'
import { pairedGrid } from '../volume/paired'
import { meshCounts } from '../volume/stl'
import type { Design } from '../types'
import type { Leg, Config, Pack } from './types'

import { columns } from './flightFields'
export type Point = Record<(typeof columns)[number], number> & {
  leg: number
  ambientC: number
  minute: number
}
export type Options = {
  dt: number
  startup: number
  resolution: number
  contactW: number
  film: number
  conductivity: number
  pair: boolean
  x: number
  y: number
  z: number
  radius: number
}
export type Request = {
  mesh: ArrayBuffer
  parameters: number[]
  dt: number
  startup: number
  plan: number[][]
  keepStep?: number
}
export type Analysis = {
  trace: Point[]
  frames: { index: number; field: Float64Array }[]
  contact: Float64Array
}
export type Output = Analysis & {
  request: Request
  hash: string
  grid: string
  stl: File
  area: number
}
export type Message = { progress: number } | { issue: number } | { result: Analysis }
export type Source = { d: Design; pack: Pack; s: Config; legs: Leg[] }
export function defaults({ s, pack }: Source): Options {
  return {
    dt: 5,
    startup: 1,
    resolution: 24,
    contactW: s.cellUA * pack.cells,
    film: 25,
    conductivity: 150,
    pair: false,
    x: 42,
    y: 0,
    z: 50,
    radius: 12,
  }
}

export async function heatGrid(d: Design, resolution: number, signal: AbortSignal) {
  const { grid, report } = await pairedGrid({ d, resolution, scale: 8 }, signal)
  signal.throwIfAborted()
  if (!grid.stl || !grid.tet) throw -1
  const mesh = await grid.tet.arrayBuffer()
  return {
    d,
    resolution,
    mesh,
    stl: grid.stl,
    area: grid.area,
    hash: report.tetraSHA256,
    grid: grid.hash,
  }
}
export type HeatGrid = Awaited<ReturnType<typeof heatGrid>>

export async function run(
  source: Source,
  bc: Options,
  signal: AbortSignal,
  progress: (value: number) => void,
  keepStep?: number,
  prepared?: HeatGrid,
): Promise<Output> {
  const spec = cycleInput(source, bc)
  const { d } = source
  const paired = prepared ?? (await heatGrid(d, bc.resolution, signal))
  if (paired.d !== d || paired.resolution !== bc.resolution) throw Error('geometry')
  const { mesh, stl, hash, grid, area } = paired
  const request = { mesh, ...spec, keepStep }
  return new Promise<Output>((resolve, reject) => {
    signal.throwIfAborted()
    const w = new Worker(new URL('./flightHeat.worker.ts', import.meta.url), { type: 'module' })
    const close = () => {
      signal.removeEventListener('abort', cancel)
      w.terminate()
    }
    const cancel = () => {
      close()
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    w.onerror = () => {
      close()
      reject(-1)
    }
    w.onmessage = ({ data }: MessageEvent<Message>) => {
      if ('progress' in data) return progress(data.progress)
      close()
      if ('issue' in data) reject(data.issue)
      else
        resolve({
          ...data.result,
          hash,
          grid,
          stl,
          area,
          request,
        })
    }
    w.postMessage(request)
  })
}

export function vtk(out: Output, index: number) {
  const { text, doubles, finish, n } = tetFile(
    out.request.mesh,
    'TET4 solid temperature and contact distribution',
  )
  text('POINT_DATA ' + n + '\nSCALARS temperature_C double 1\nLOOKUP_TABLE default')
  doubles(out.frames[index].field)
  text('SCALARS contact_share double 1\nLOOKUP_TABLE default')
  doubles(out.contact)
  return finish()
}
export function tetFile(mesh: ArrayBuffer, description: string) {
  const { n, e } = meshCounts(mesh)
  const data = new DataView(mesh)
  const chunks: BlobPart[] = []
  const text = (s: string) => chunks.push(s + '\n')
  const doubles = (values: Float64Array) => {
    const buffer = new ArrayBuffer(values.length * 8)
    const dst = new DataView(buffer)
    values.forEach((v, i) => dst.setFloat64(i * 8, v))
    chunks.push(buffer, '\n')
  }
  text('# vtk DataFile Version 3.0\n' + description + '\nBINARY\nDATASET UNSTRUCTURED_GRID')
  text('POINTS ' + n + ' double')
  doubles(new Float64Array(mesh, 56, 3 * n))
  text('CELLS ' + e + ' ' + 5 * e)
  const cells = new DataView(new ArrayBuffer(20 * e))
  const types = new DataView(new ArrayBuffer(4 * e))
  for (let i = 0; i < e; i++) {
    types.setInt32(i * 4, 10)
    cells.setInt32(i * 20, 4)
    for (let j = 0; j < 4; j++)
      cells.setInt32(i * 20 + 4 + j * 4, data.getUint32(56 + 24 * n + 16 * i + 4 * j, true))
  }
  chunks.push(cells.buffer, '\n')
  text('CELL_TYPES ' + e)
  chunks.push(types.buffer, '\n')
  return { n, text, doubles, finish: () => new Blob(chunks, { type: 'application/octet-stream' }) }
}
