import { evaluate } from '../../generated/kernel'
import type { Design } from '../types'
import { digest, surfaceFiles, type Conditions, type Grid } from './euler'

export type Layers = {
  reynolds: number
  temperature: number
  chord: number
  layers: number
  growth: number
  firstM: number
}

export function defaults(grid: Grid): Layers {
  const transport = grid.key === 'fin' || grid.key === 'crm'
  const xyz = new Float64Array(grid.raw, 96, grid.count * 3)
  let left = Infinity,
    right = -Infinity
  for (const i of grid.faces) {
    left = Math.min(left, xyz[i * 3 + 1])
    right = Math.max(right, xyz[i * 3 + 1])
  }
  return {
    chord: transport ? 7.00532 : grid.area / (right - left),
    temperature: transport ? 310.9277778 : 288.15,
    reynolds: 5e6,
    layers: 16,
    growth: 1.48,
    firstM: 0,
  }
}
export function cruise(d: Design) {
  const velocity = d.speed
  const state = evaluate(d)
  const height = (6356766 * d.alt) / (6356766 + d.alt)
  const temperature = 288.15 - 0.0065 * Math.min(11000, height)
  const mach = velocity / Math.sqrt(1.4 * 287.058 * temperature)
  const chord = d.area / d.span
  const mu = (1.716e-5 * (temperature / 273.15) ** 1.5 * (273.15 + 110.4)) / (temperature + 110.4)
  const reynolds = (state.rho * velocity * chord) / mu
  return { mach, temperature, chord, reynolds, wing: state.wing }
}
export function preview(grid: Grid, flow: Conditions, s: Layers) {
  const { mach, angle, sideslip } = flow
  const { temperature: t, reynolds: re, chord: c, layers: n, growth: g } = s
  const velocity = mach * Math.sqrt(1.4 * 287.058 * t)
  const mu = (1.716e-5 * (t / 273.15) ** 1.5 * (273.15 + 110.4)) / (t + 110.4)
  const q = (0.5 * re * mu * velocity) / c
  const firstM = s.firstM === 0 ? (22 * c) / re : s.firstM
  const wall = new Set(grid.faces).size
  const points = grid.count + n * wall
  const prisms = (grid.faces.length / 3) * n
  const cells = prisms + grid.cells.length / 4
  const valid =
    mach >= 0.15 &&
    mach <= 0.9 &&
    angle >= -3 &&
    angle <= 6 &&
    Math.abs(sideslip) <= 10 &&
    t >= 200 &&
    t <= 350 &&
    re >= 1e6 &&
    re <= 3e7 &&
    c >= 1e-5 &&
    c <= 1e6 &&
    Number.isInteger(n) &&
    n >= 2 &&
    n <= 32 &&
    g >= 1 &&
    g <= 1.8 &&
    firstM >= 1e-9 &&
    firstM <= Math.min(c, grid.length) / 50 &&
    q >= 0.01 &&
    q <= 100000 &&
    points <= 1e6 &&
    cells <= 2e6
  return { q, firstM, points, prisms, cells, valid }
}

// Three short ASCII names, stored entries, bounded byte lengths. In particular
// no shell scripts, paths or third-party solver configuration are included.
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let v = i
  for (let j = 0; j < 8; j++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0)
  return v
})
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff
  for (const b of bytes) c = (c >>> 8) ^ table[(c ^ b) & 255]
  return (c ^ 0xffffffff) >>> 0
}
function header(...fields: number[]) {
  // Positive widths for 16-bit values, a leading -1 marks a 32-bit field.
  const raw = new ArrayBuffer(fields.length * 2)
  const view = new DataView(raw)
  for (let i = 0; i < fields.length; i++) {
    if (fields[i] === -1) view.setUint32(2 * i, fields[++i], true)
    else view.setUint16(2 * i, fields[i], true)
  }
  return raw
}
function zip(files: Record<string, ArrayBuffer>) {
  const data: BlobPart[] = [],
    dir: BlobPart[] = []
  let offset = 0,
    size = 0
  for (const [name, bytes] of Object.entries(files)) {
    const hash = crc32(new Uint8Array(bytes))
    const common = [
      20,
      0,
      0,
      0,
      33,
      -1,
      hash,
      -1,
      bytes.byteLength,
      -1,
      bytes.byteLength,
      name.length,
      0,
    ]
    const local = header(-1, 0x04034b50, ...common)
    const entry = header(-1, 0x02014b50, 20, ...common, 0, 0, 0, -1, 0, -1, offset)
    data.push(local, name, bytes)
    dir.push(entry, name)
    size += entry.byteLength + name.length
    offset += local.byteLength + name.length + bytes.byteLength
  }
  const n = Object.keys(files).length
  return new Blob([...data, ...dir, header(-1, 0x06054b50, 0, 0, n, n, -1, size, -1, offset, 0)], {
    type: 'application/zip',
  })
}
export async function jobFile(grid: Grid, flow: Conditions, s: Layers, signal: AbortSignal) {
  const { mach, angle, sideslip } = flow
  const { valid, firstM } = preview(grid, flow, s)
  if (!valid) throw Error('Check the RANS settings')
  const { tet } = await surfaceFiles(grid, signal)
  if (!tet) throw Error('A matching solid is required')
  const bytes = await tet.arrayBuffer()
  const options = {
    schema: 'aero-prism/1',
    conditions: { mach, angle, sideslip, ...s, firstM },
    gridSHA256: grid.hash,
    stlSHA256: grid.surface,
    tetraSHA256: await digest(bytes),
  }
  signal.throwIfAborted()
  return zip({
    'job.json': new TextEncoder().encode(JSON.stringify(options)).buffer,
    'body.eg3': grid.raw,
    'loads.tet': bytes,
  })
}
