import { largeStrain, hasPlastic } from './inputs'
import binary from '../../generated/volume.wasm?url'
import meta from '../../generated/volume.json'
import { surfaces } from '../../generated/loft'
import { evaluate } from '../../generated/kernel'
import { meshCounts, tractionOwners, wallMotion, type Surface } from './stl'
import type { Design } from '../types'
import {
  hasFlow,
  hasSolid,
  heatKeys,
  flowKeys,
  solidKeys,
  stepsFor,
  checkedVolume,
  volume,
  webLimit,
  type Inputs,
  type Stats,
  type Trace,
  type Mesh,
  type EventData,
} from './inputs'

type Kernel = WebAssembly.Exports & { memory: WebAssembly.Memory } & Record<
    string,
    (...args: number[]) => number
  >
const worker = self as unknown as {
  onmessage: (e: MessageEvent<{ d: Design; s: Inputs; surface?: Surface }>) => void
  postMessage: (m: EventData, t?: Transferable[]) => void
}
function settled(rows: Stats[]) {
  if (rows.length < 4 || rows.at(-1)!.flowTime < 1) return false
  for (let i = rows.length - 3; i < rows.length; i++) {
    const p = rows[i - 1],
      q = rows[i]
    if (
      q.flowResidual > 1e-4 ||
      ['cd', 'cl', 'cy'].some((k) => Math.abs(p[k] - q[k]) > 1e-3 * Math.max(1, Math.abs(q[k])))
    )
      return false
  }
  return true
}

function facets(d: Design, s: Inputs) {
  const out: number[] = []
  for (const [part, , , xyz, ids] of surfaces(d, true, true)) {
    if (s.blades === 'omit' && part === 'propeller') continue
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
const pick = (obj: Stats, keys: string[]) => Object.fromEntries(keys.map((k) => [k, obj[k]]))
const publicInfo = (v: Stats) =>
  Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('ptr')))
worker.onmessage = async ({ data: { d, s, surface } }) => {
  let current: Stats | undefined
  try {
    checkedVolume(volume(s))
    if (webLimit(s)) throw -13
    const resp = await fetch(binary)
    if (!resp.ok) throw Error('wasm')
    const bytes = await resp.arrayBuffer()
    const loaded = await WebAssembly.instantiate(bytes, {})
    const wasm = loaded.instance.exports as Kernel
    const head = wasm.reset(384)
    function info() {
      const raw = new Float64Array(wasm.memory.buffer, head, meta.values.length)
      current = Object.fromEntries(meta.values.map((k, i) => [k, raw[i]]))
      return current
    }
    const call = (k: string, ...args: number[]) => {
      const code = wasm[k](...args)
      if (code < 0) {
        info()
        throw code
      }
      return code
    }
    const tri = surface?.triangles ?? facets(d, s)
    const addr = wasm.reserve(tri.byteLength)
    if (!addr) throw -2
    new Float64Array(wasm.memory.buffer, addr, tri.length).set(tri)
    const external = s.mode === 'coupled' ? surface?.pressure : undefined
    const fitted = external && s.pressureGrid === 'tet4'
    if (s.skinThicknessMm && !fitted) throw -24
    if (s.mode === 'coupled' && s.pressureGrid === 'tet4' && !(fitted && surface?.tetra)) throw -24
    const solid = hasSolid(s),
      fluid = hasFlow(s) && !external,
      heat = s.mode === 'heat'
    call('mesh', addr, tri.length / 10, s.resolution, fluid ? s.margin : 0)
    call('reference', s.mountPct / 100)
    let r = info()
    const mask = () => new Uint8Array(wasm.memory.buffer, r.ptrMask, r.gridCells).slice()
    const ids = () => new Int32Array(wasm.memory.buffer, r.ptrOccupied, r.solidCells).slice()
    const fields: Mesh = { Mask: mask(), Occupied: ids() }
    worker.postMessage({ kind: 'preview', stats: publicInfo(r), fields })
    if (solid && !fitted && r.components !== 1) throw -4
    const history: Trace = { solid: [], flow: [], heat: [] }
    let areaM2 = 0
    if (heat) {
      call(
        'conduction',
        s.heatKw * 1000,
        s.ambientC,
        s.conductivity,
        s.film,
        meta.choices.source.indexOf(s.source),
        s.alphaMicro * 1e-6,
      )
      r = info()
      history.heat.push(pick(r, heatKeys))
      fields.Temperature = new Float64Array(
        wasm.memory.buffer,
        r.ptrTemperature,
        r.solidCells,
      ).slice()
      fields.HeatSource = new Float64Array(
        wasm.memory.buffer,
        r.ptrHeatSource,
        r.solidCells,
      ).slice()
      fields.Cooling = new Float64Array(wasm.memory.buffer, r.ptrCooling, r.solidCells).slice()
      if (solid) worker.postMessage({ kind: 'progress', stage: 'solid', stats: publicInfo(r) })
    }
    if (fluid) {
      const a = (s.angle * Math.PI) / 180,
        b = (s.sideslip * Math.PI) / 180
      const steps = stepsFor(s)
      areaM2 = surface
        ? surface.geometry.areaM2 || r.frontArea
        : evaluate(d).wing
          ? d.area
          : r.frontArea
      call(
        'flow_init',
        Math.cos(a) * Math.cos(b),
        Math.sin(b),
        Math.sin(a) * Math.cos(b),
        meta.speed,
        s.reynolds,
        areaM2,
        steps,
        Math.max(1, Math.round(steps / 8)),
      )
      for (;;) {
        const more = call('flow_next', meta.interval)
        r = info()
        history.flow.push(pick(r, flowKeys))
        worker.postMessage({ kind: 'progress', stage: 'flow', stats: publicInfo(r) })
        if (!more) break
      }
      fields.Flow = new Float32Array(wasm.memory.buffer, r.ptrFlow, 4 * r.gridCells).slice()
      fields.FaceCp = new Float64Array(wasm.memory.buffer, r.ptrFaceCp, 6 * r.solidCells).slice()
      fields.PressureLoad = new Float64Array(
        wasm.memory.buffer,
        r.ptrPressureLoad,
        6 * r.solidCells,
      ).slice()
    }
    if (surface && external) {
      const a = (external.angle * Math.PI) / 180,
        b = (external.sideslip * Math.PI) / 180
      areaM2 = surface.geometry.areaM2
      fields.SurfaceCp = Float64Array.from(external.cp)
      fields.Triangles = tri
      const ptr = wasm.reserve(fields.SurfaceCp.byteLength)
      if (!ptr) throw -2
      new Float64Array(wasm.memory.buffer, ptr, fields.SurfaceCp.length).set(fields.SurfaceCp)
      call(
        'skin_pressure',
        ptr,
        fields.SurfaceCp.length,
        areaM2,
        Math.cos(a) * Math.cos(b),
        Math.sin(b),
        Math.sin(a) * Math.cos(b),
      )
      if (external.motionM) {
        const v = wallMotion(tri, external.motionM)
        const p = wasm.reserve(v.byteLength)
        if (!p) throw -2
        new Float64Array(wasm.memory.buffer, p, v.length).set(v)
        call('skin_motion', p, v.length)
        fields.CFDMotion = v
      }
      if (external.vectors) {
        const v = Float64Array.from(external.vectors)
        const p = wasm.reserve(v.byteLength)
        if (!p) throw -2
        new Float64Array(wasm.memory.buffer, p, v.length).set(v)
        call('skin_traction', p, v.length / 9, Number(s.wallLoad === 'total'))
        fields.Tractions = v
        fields.Owners = tractionOwners(tri, v)
      }
      if (fitted) {
        const mesh = surface.tetra!
        const { n, e, f } = meshCounts(mesh)
        const p = wasm.reserve(mesh.byteLength)
        if (!p) throw -2
        new Uint8Array(wasm.memory.buffer, p, mesh.byteLength).set(new Uint8Array(mesh))
        call('tetra_mesh', p + 56, n, p + 56 + 24 * n, e, p + 56 + 24 * n + 16 * e, f)
      }
      r = info()
      worker.postMessage({ kind: 'progress', stage: 'solid', stats: publicInfo(r) })
    }
    if (solid) {
      const coupled = s.mode === 'coupled'
      call(
        'fem_init',
        s.youngGpa * 1e9,
        s.poisson,
        s.mountPct / 100,
        s.clampPct / 100,
        coupled ? s.pressurePa : 9.80665 * (surface?.geometry.massKg ?? d.mass) * s.gLoad,
        s.biasPct / 100,
        heat ? 4 : external ? 5 : coupled ? 2 : Number(s.load === 'wing'),
        Number(largeStrain(s)),
        s.steps,
        s.tolerance,
      )
      if (s.skinThicknessMm)
        call(
          'membrane_init',
          s.skinThicknessMm * 0.001,
          s.skinYoungGpa * 1e9,
          s.skinPoisson,
          s.skinDensity,
        )
      if (hasPlastic(s))
        call('plastic_init', s.yieldMpa * 1e6, s.hardeningGpa * 1e9, Number(s.cycle === 'unload'))
      for (;;) {
        const more = call('fem_next')
        r = info()
        history.solid.push(pick(r, solidKeys))
        worker.postMessage({ kind: 'progress', stage: 'solid', stats: publicInfo(r) })
        if (!more) break
      }
      const n = r.nodes,
        e = r.solidCells,
        buf = wasm.memory.buffer
      if (fitted) {
        fields.Tets = new Int32Array(buf, r.ptrTetra, e * 4).slice()
        fields.Boundary = new Int32Array(buf, r.ptrBoundary, r.skinFaces * 3).slice()
        if (r.ptrSkinMises) {
          fields.SkinMises = new Float64Array(buf, r.ptrSkinMises, r.skinFaces).slice()
          fields.SkinArea = new Float64Array(buf, r.ptrSkinArea, r.skinFaces).slice()
          fields.SkinStress = new Float64Array(buf, r.ptrSkinStress, r.skinFaces * 6).slice()
          fields.SkinStretch = new Float64Array(buf, r.ptrSkinStretch, r.skinFaces).slice()
        }
        fields.Volumes = new Float64Array(buf, r.ptrVolumes, e).map((v) => v * r.h ** 3)
      } else fields.Hex = new Int32Array(buf, r.ptrHex, e * 8).slice()
      fields.Held = new Uint8Array(buf, r.ptrHeld, n).slice()
      fields.Points = new Float64Array(buf, r.ptrPoints, n * 3).slice()
      fields.Disp = new Float64Array(buf, r.ptrDisp, n * 3).slice()
      fields.Load = new Float64Array(buf, r.ptrLoad, n * 3).slice()
      fields.Reaction = new Float64Array(buf, r.ptrReaction, n * 3).slice()
      fields.Stress = new Float64Array(buf, r.ptrStress, e * 6).slice()
      fields.Mises = new Float64Array(buf, r.ptrMises, e).slice()
      if (r.ptrPlastic) fields.Plastic = new Float64Array(buf, r.ptrPlastic, e).slice()
      fields.J = new Float64Array(buf, r.ptrJ, e).slice()
    }
    const pressure = fluid || !!external
    call('sections', Number(solid), Number(pressure), Number(heat))
    r = info()
    const active = [
      true,
      true,
      pressure,
      pressure,
      pressure,
      pressure,
      pressure,
      pressure,
      solid,
      solid,
      solid && hasPlastic(s),
      heat,
      heat,
      heat,
    ]
    const width = meta.bandColumns.length
    const bands = new Float64Array(wasm.memory.buffer, r.ptrBands, width * r.ny)
    const sections: Stats[] = []
    for (let i = 0; i < bands.length; i += width) {
      if (!bands[i + 1] && !(external && (bands[i + 2] || bands[i + 3] || bands[i + 4]))) continue
      const row: Stats = {}
      meta.bandColumns.forEach((key, j) => {
        if (active[j]) row[key] = bands[i + j]
      })
      sections.push(row)
    }
    if (fields.SkinMises && fields.SkinArea) {
      const { SkinMises, SkinArea } = fields
      let cumulative = 0
      for (const i of Array.from(SkinMises.keys()).sort((i, j) => SkinMises[i] - SkinMises[j])) {
        cumulative += SkinArea[i]
        if (cumulative >= 0.99 * r.skinAreaM2) {
          r.skinP99MPa = SkinMises[i]
          break
        }
      }
    }
    if (fields.Tets && fields.Mises && fields.Volumes && fields.Held) {
      const { Mises, Volumes, Held, Tets } = fields
      const ids = Array.from(Mises.keys()).sort((i, j) => Mises[i] - Mises[j])
      const total = Volumes.reduce((sum, x) => sum + x, 0)
      let running = 0
      for (const e of ids) {
        running += Volumes[e]
        if (running >= 0.99 * total && r.misesP99MPa === undefined) r.misesP99MPa = Mises[e]
        if (running >= 0.999 * total) {
          r.misesP999MPa = Mises[e]
          break
        }
      }
      r.maxFreeMisesMPa = 0
      r.peakAtSupport = 1
      for (let n = ids.length - 1; n >= 0; n--) {
        const e = ids[n]
        if (
          Held[Tets[e * 4]] ||
          Held[Tets[e * 4 + 1]] ||
          Held[Tets[e * 4 + 2]] ||
          Held[Tets[e * 4 + 3]]
        )
          continue
        r.maxFreeMisesMPa = Mises[e]
        r.peakAtSupport = Number(Mises[e] < Mises[ids[ids.length - 1]])
        break
      }
    }
    const chordCells =
      !surface && evaluate(d).wing
        ? d.area / (d.span * r.h * (['box', 'bi'].includes(d.layout) ? 2 : 1))
        : 0
    if (external)
      Object.assign(r, {
        solverMach: external.mach,
        ...(external.solver === 'Euler 3D'
          ? { solverLocal: 1, solverGap: external.pressureGap!, solverRelative: external.relative! }
          : {}),
        solverIterations: external.iterations,
        solverLogRho: external.logRho,
        solverCells: external.cells,
        solverDynamicPa: external.dynamicPa,
        ...(external.vectors ? { solverRe: external.reynolds, solverLogNu: external.logNu } : {}),
      })
    worker.postMessage(
      {
        kind: 'done',
        result: {
          settings: s,
          stats: { ...publicInfo(r), areaM2, chordCells },
          solidState: solid ? 'converged' : 'off',
          heatState: heat ? 'converged' : 'off',
          flowState: external
            ? 'external'
            : fluid
              ? settled(history.flow)
                ? 'settled'
                : 'snapshot'
              : 'off',
          history,
          fields,
          sections,
        },
      },
      Object.values(fields).map((v) => v.buffer),
    )
  } catch (e) {
    worker.postMessage({
      kind: 'error',
      code: typeof e === 'number' ? e : 0,
      message: String(e),
      stats: current ? publicInfo(current) : undefined,
    })
  }
}
