import voxel from '../../generated/volume.wasm?url'
import binary from '../../generated/paired.wasm?url'
import meta from '../../generated/volume.json'
import { digest } from './euler'
import { facets } from './facets'
import type { MeshRequest, MeshResponse, MeshReport } from './paired'

const referenceResolution = 192
type Kernel = WebAssembly.Exports & { memory: WebAssembly.Memory } & Record<
    string,
    (...args: number[]) => number
  >
const worker = self as unknown as {
  onmessage: (e: MessageEvent<MeshRequest>) => void
  postMessage: (data: MeshResponse, transfers?: Transferable[]) => void
}
async function load(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw 5
  return WebAssembly.compile(await response.arrayBuffer())
}

async function sample(code: WebAssembly.Module, triangles: Float64Array, n: number) {
  const api = (await WebAssembly.instantiate(code, {})).exports as Kernel
  const head = api.reset(160)
  const addr = api.reserve(triangles.byteLength)
  if (!addr) throw 2
  new Float64Array(api.memory.buffer, addr, triangles.length).set(triangles)
  const error = api.mesh(addr, triangles.length / 10, n, 0)
  if (error < 0) throw error === -2 ? 2 : 14
  const raw = new Float64Array(api.memory.buffer, head, meta.values.length)
  const data = Object.fromEntries(meta.values.map((k, i) => [k, raw[i]]))
  if (data.components !== 1) throw 15
  const mask = new Uint8Array(api.memory.buffer, data.ptrMask, data.gridCells).slice()
  return { data, mask }
}

const encoder = new TextEncoder()
function header(length: number, magic: string) {
  const bytes = new ArrayBuffer(length)
  new Uint8Array(bytes).set(encoder.encode(magic))
  return bytes
}
// A single wall ordering is used for pressure, displacement and the two volume grids.
// Compute normals from the unrounded vertices, then round all 12 entries to binary32.
function wallSTL(
  air: ArrayBuffer,
  structure: ArrayBuffer,
  n: number,
  t: number,
  b: number,
  q: number,
  c: number,
) {
  const xyz = new Float64Array(air, 96, 3 * n)
  const faces = new Uint32Array(air, 96 + 24 * n + 16 * t, 3 * b)
  const pos = new Float64Array(structure, 56, 3 * q)
  const matched = new Uint32Array(structure, 56 + 24 * q + 16 * c, 3 * b)
  const stl = header(84 + 50 * b, 'Creative Mode - SU2 pressure interface / m'.padEnd(80, ' '))
  const wall = new DataView(stl)
  wall.setUint32(80, b, true)
  for (let i = 0; i < b; i++) {
    const off = 84 + 50 * i
    for (let j = 0; j < 3; j++) {
      const k = 3 * i + j
      for (let dim = 0; dim < 3; dim++) {
        const x = xyz[3 * faces[k] + dim]
        if (x !== pos[3 * matched[k] + dim]) throw 9
        wall.setFloat32(off + 12 + 12 * j + 4 * dim, x, true)
      }
    }
    const a = 3 * faces[3 * i],
      h = 3 * faces[3 * i + 1],
      l = 3 * faces[3 * i + 2]
    const x = xyz[h] - xyz[a],
      y = xyz[h + 1] - xyz[a + 1],
      z = xyz[h + 2] - xyz[a + 2]
    const u = xyz[l] - xyz[a],
      v = xyz[l + 1] - xyz[a + 1],
      w = xyz[l + 2] - xyz[a + 2]
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u
    const size = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (!(size > 0)) throw 14
    wall.setFloat32(off, nx / size, true)
    wall.setFloat32(off + 4, ny / size, true)
    wall.setFloat32(off + 8, nz / size, true)
  }
  return stl
}
worker.onmessage = async ({ data: request }) => {
  try {
    const { resolution, scale } = request
    const area = 'd' in request ? request.d.area : request.area
    if (!(area > 0 && area <= 1e7)) throw 16
    const tri = 'd' in request ? facets(request.d, 'omit') : request.triangles
    const [raster, mesh] = await Promise.all([load(voxel), load(binary)])
    const { data: a, mask } = await sample(raster, tri, resolution)
    const { data: fine, mask: reference } = await sample(raster, tri, referenceResolution)
    const api = (await WebAssembly.instantiate(mesh, {})).exports as Kernel
    const heap = new Uint8Array(api.memory.buffer)
    heap.set(mask, api.input())
    heap.set(reference, api.samples())
    if (api.source(fine.nx, fine.ny, fine.nz, referenceResolution / resolution)) throw 14
    const error = api.generate(a.nx, a.ny, a.nz, a.h, a.x0, a.y0, a.z0, scale)
    if (error) throw error === 2 ? 17 : 14
    const m = new Float64Array(heap.buffer, api.metrics(), 26)
    const [n, t, b, f, q, c] = m
    const center = [a.refX, a.refY, a.refZ]
    const air = header(96 + 24 * n + 16 * t + 12 * b + 4 * f, 'AEROEUL1')
    new Uint32Array(air, 8, 4).set([n, t, b, f])
    new Float64Array(air, 24, 5).set([area, a.extent, ...center])
    const solid = header(56 + 24 * q + 16 * c + 12 * b, 'AEROTET1')
    new Uint32Array(solid, 40, 4).set([q, c, b, 1])
    const copy = (dest: ArrayBuffer, off: number, i: number, lengths: number[]) => {
      const target = new Uint8Array(dest)
      for (const len of lengths) {
        const p = m[i++]
        target.set(heap.subarray(p, p + len), off)
        off += len
      }
    }
    copy(air, 96, 6, [24 * n, 16 * t, 12 * b, 4 * f])
    copy(solid, 56, 10, [24 * q, 16 * c, 12 * b])
    const wall = wallSTL(air, solid, n, t, b, q, c)
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', wall))
    new Uint8Array(air, 64, 32).set(sha)
    new Uint8Array(solid, 8, 32).set(sha)
    const [gridSHA256, stlSHA256, tetraSHA256, maskSHA256, referenceSHA256] = await Promise.all(
      [air, wall, solid, mask.buffer, reference.buffer].map(digest),
    )
    const report: MeshReport = {
      schema: 'aero-grid-pair/1',
      resolution,
      referenceResolution,
      pitchM: a.h,
      areaM2: area,
      lengthM: a.extent,
      momentCenterM: center,
      domainScale: scale,
      halfWidthM: m[22] * a.h,
      fluidNodes: n,
      fluidCells: t,
      skinFaces: b,
      farNodes: f,
      solidNodes: q,
      solidCells: c,
      fluidVolumeM3: m[13],
      solidVolumeM3: m[14],
      boxVolumeM3: m[15],
      volumeError: m[16],
      fluidQualityMin: m[17],
      solidQualityMin: m[18],
      fluidQualityMean: m[19],
      solidQualityMean: m[20],
      leaves: m[21],
      coarseVoxels: m[23],
      smoothingSteps: m[24],
      initialVolumeM3: m[25],
      referenceVolumeM3: fine.meshVolume,
      volumeDifferencePct: 100 * (m[14] / fine.meshVolume - 1),
      gridSHA256,
      stlSHA256,
      tetraSHA256,
      maskSHA256,
      referenceSHA256,
    }
    worker.postMessage({ report, air, solid, wall }, [air, solid, wall])
  } catch (error) {
    worker.postMessage({ error: typeof error === 'number' ? error : 5 })
  }
}
