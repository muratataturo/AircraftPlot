import study from '../../../generated/flutter.json'
import { type Surface, type Point } from '../surface'
import { N } from './matrix'

type Asset = keyof typeof study.files
export const folder = './volume/flutter/'
export const ref = study.analysis.neutral[0]
export const direct = study.resolution[1]
export const psi = (pa: number) => pa / study.model.psiPa
export type Pole = {
  index: number
  step: number
  hz: number
  growth: number
  pressure: number
  decay: number
  mac: number
}

async function checked(key: Asset, signal: AbortSignal) {
  const reply = await fetch(folder + key, { signal })
  if (!reply.ok) throw Error('Missing flutter data')
  const bytes = await reply.arrayBuffer()
  const expected = study.files[key]
  if (bytes.byteLength !== expected.length) throw Error('Field size mismatch')
  const raw = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(raw, (x) => x.toString(16).padStart(2, '0')).join('') !== expected.sha256)
    throw Error('Wing data mismatch')
  return bytes
}

export async function load(signal: AbortSignal) {
  const [table, geometry, design] = await Promise.all([
    checked('tracks.csv', signal),
    checked('fields.bin', signal),
    checked('design.bin', signal),
  ])
  const entries = new TextDecoder().decode(table).trim().split('\n').slice(1)
  const paths: Pole[][] = study.analysis.lengths.map(() => [])
  entries.forEach((line, index) => {
    const [branch, step, pressure, hz, growth, decay, mac] = line.split(',').map(Number)
    if (
      paths[branch - 1]?.length !== step ||
      pressure !== study.model.pressurePa[step] ||
      hz <= 0 ||
      !Number.isFinite(growth)
    )
      throw Error('Invalid flutter history')
    paths[branch - 1].push({ step, index, pressure, hz, growth, decay, mac })
  })
  if (!paths.every((p, i) => p.length === study.analysis.lengths[i])) throw Error('Missing branch')
  const nodes = study.structure.nodes,
    [quad, tri] = study.model.elements
  let offset = 0
  const read = (n: number) => {
    const a = new Float32Array(geometry, offset, n)
    offset += 4 * n
    return a
  }
  const xyz = read(3 * nodes)
  const faces = new Uint32Array(geometry, offset, 3 * (2 * quad + tri))
  offset += faces.byteLength
  const basis = read(3 * nodes * N),
    coefficients = read(2 * N * entries.length)
  const movement = read(6 * nodes),
    corners = read(12 * direct.panels),
    pressure = read(2 * direct.panels)
  if (offset !== geometry.byteLength) throw Error('Unexpected grid size')
  return {
    paths,
    xyz,
    faces,
    basis,
    coefficients,
    movement,
    corners,
    pressure,
    design: new Float64Array(design),
  }
}

export type Results = Awaited<ReturnType<typeof load>>
export type Coordinates = Float32Array | Float64Array

function mesh(x: Float32Array, faces: number[], triangular: boolean): Surface {
  const vertices = Array.from({ length: x.length / 3 }, (_, j) => ({
    p: [x[j * 3], x[j * 3 + 1], x[j * 3 + 2]] as Point,
    u: [0, 0, 0] as Point,
    v: 0,
    clamp: false,
  }))
  return { vertices, faces, triangular, cut: false }
}

/** Sum real mode shapes with complex coefficients. Use the largest principal
 * radius of the nodal ellipses for a consistent 1 mm peak on each view. */
export function displacement(results: Results, u: Coordinates) {
  const { basis, xyz } = results
  const wave = new Float64Array(2 * xyz.length)
  for (let j = 0; j < N; j++) {
    const re = u[j * 2],
      im = u[j * 2 + 1],
      start = j * xyz.length
    for (let i = 0; i < xyz.length; i++) {
      wave[2 * i] += basis[start + i] * re
      wave[2 * i + 1] += basis[start + i] * im
    }
  }
  let radius = 0
  for (let p = 0; p < wave.length; p += 6) {
    let x = 0,
      y = 0,
      z = 0
    for (let i = p; i < p + 6; i += 2) {
      x += wave[i] ** 2
      y += wave[i + 1] ** 2
      z += wave[i] * wave[i + 1]
    }
    radius = Math.max(radius, 0.5 * (x + y + Math.hypot(x - y, 2 * z)))
  }
  const scale = 0.001 / Math.sqrt(radius)
  if (!Number.isFinite(scale)) throw Error('No structural excursion')
  for (let i = 0; i < wave.length; i++) wave[i] *= scale
  return wave
}

export function scene(results: Results, coordinates: Coordinates | undefined, air: boolean) {
  if (air) {
    const faces: number[] = []
    for (let i = 0; i < direct.panels; i++) {
      const n = i * 4
      faces.push(n, n + 1, n + 2, n, n + 2, n + 3)
    }
    const surface = mesh(results.corners, faces, false)
    const peak = direct.maxAbsDeltaCpPerMm * direct.pressurePa
    return {
      surface,
      peak,
      frame: (c: number, s: number) => {
        for (let i = 0; i < direct.panels; i++) {
          const force =
            direct.pressurePa * (results.pressure[i * 2] * c - results.pressure[i * 2 + 1] * s)
          for (let k = i * 4; k < i * 4 + 4; k++) surface.vertices[k].v = force
        }
      },
    }
  }
  const w = coordinates ? displacement(results, coordinates) : results.movement
  const surface = mesh(results.xyz, Array.from(results.faces), true)
  return {
    surface,
    peak: 1,
    frame: (c: number, s: number) => {
      let p = 0
      for (const v of surface.vertices) {
        for (let i = 0; i < 3; i++, p += 2) v.u[i] = 1e3 * (w[p] * c - w[p + 1] * s)
        v.v = v.u[2]
      }
    },
  }
}
