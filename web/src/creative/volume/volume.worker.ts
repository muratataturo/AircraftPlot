import { largeStrain, hasPlastic } from './inputs'
import binary from '../../generated/volume.wasm?url'
import imported from '../../generated/nodal.wasm?url'
import meta from '../../generated/volume.json'
import { facets } from './facets'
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
  type SolidStep,
  type Mesh,
  type NodalLoad,
  type TemperatureFrame,
  type EventData,
} from './inputs'

type Kernel = WebAssembly.Exports & { memory: WebAssembly.Memory } & Record<
    string,
    (...args: number[]) => number
  >
const worker = self as unknown as {
  onmessage: (
    e: MessageEvent<{
      d: Design
      s: Inputs
      surface?: Surface
      increment?: number
      frame?: TemperatureFrame
      nodal?: NodalLoad
    }>,
  ) => void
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

const pick = (obj: Stats, keys: string[]) => Object.fromEntries(keys.map((k) => [k, obj[k]]))
const publicInfo = (v: Stats) =>
  Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('ptr')))
worker.onmessage = async ({ data: { d, s, surface, increment, frame, nodal } }) => {
  let current: Stats | undefined
  try {
    checkedVolume(volume(s))
    if (webLimit(s)) throw -13
    const resp = await fetch(nodal ? imported : binary)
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
    const tri = surface?.triangles ?? facets(d, s.blades)
    const addr = wasm.reserve(tri.byteLength)
    if (!addr) throw -2
    new Float64Array(wasm.memory.buffer, addr, tri.length).set(tri)
    const external = s.mode === 'coupled' ? surface?.pressure : undefined
    const free = !!(
      (frame || nodal) &&
      surface?.tetra &&
      !surface.pressure &&
      s.mode === 'solid' &&
      s.gLoad === 0 &&
      !s.skinThicknessMm
    )
    const fitted = (external || free) && s.pressureGrid === 'tet4'
    const heating = s.thermalLoad !== 'off'
    if (
      nodal &&
      (!free ||
        !fitted ||
        heating ||
        !surface?.tetra ||
        !nodal.tetraSHA256 ||
        nodal.tetraSHA256 !== surface.tetraSha256 ||
        !(nodal.field instanceof Float64Array) ||
        nodal.field.length !== 3 * meshCounts(surface.tetra).n ||
        !nodal.field.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e12))
    )
      throw -24
    if (
      frame &&
      (!fitted ||
        heating ||
        !surface?.tetra ||
        !frame.tetraSHA256 ||
        frame.tetraSHA256 !== surface.tetraSha256 ||
        !(frame.field instanceof Float64Array) ||
        frame.field.length !== meshCounts(surface.tetra).n ||
        !Number.isFinite(frame.seconds) ||
        frame.seconds < 0)
    )
      throw -24
    if ((s.skinThicknessMm || heating) && !fitted) throw -24
    if (s.mode === 'coupled' && s.pressureGrid === 'tet4' && !(fitted && surface?.tetra)) throw -24
    const solid = hasSolid(s),
      fluid = hasFlow(s) && !external,
      heat = s.mode === 'heat' || heating
    call('mesh', addr, tri.length / 10, s.resolution, fluid ? s.margin : 0)
    call('reference', s.mountPct / 100)
    let r = info()
    const mask = () => new Uint8Array(wasm.memory.buffer, r.ptrMask, r.gridCells).slice()
    const ids = () => new Int32Array(wasm.memory.buffer, r.ptrOccupied, r.solidCells).slice()
    const fields: Mesh = { Mask: mask(), Occupied: ids() }
    worker.postMessage({ kind: 'preview', stats: publicInfo(r), fields })
    if (solid && !fitted && r.components !== 1) throw -4
    const history: Trace = { solid: [], flow: [], heat: [] }
    const path: SolidStep[] = []
    let areaM2 = 0
    if (s.mode === 'heat') {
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
      if (solid)
        worker.postMessage({
          kind: 'progress',
          stage: 'solid',
          stats: publicInfo(r),
        })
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
        worker.postMessage({
          kind: 'progress',
          stage: 'flow',
          stats: publicInfo(r),
        })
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
        if (!external.vectors) {
          const p = wasm.reserve(v.byteLength)
          if (!p) throw -2
          new Float64Array(wasm.memory.buffer, p, v.length).set(v)
          call('skin_motion', p, v.length)
        }
        fields.CFDMotion = v
      }
      if (external.vectors) {
        const v = Float64Array.from(external.vectors)
        const p = wasm.reserve(v.byteLength)
        if (!p) throw -2
        const applied = new Float64Array(wasm.memory.buffer, p, v.length)
        applied.set(v)
        if (external.normalViscous) {
          fields.NormalViscous = Float64Array.from(external.normalViscous)
          if (s.wallLoad === 'total') {
            for (let i = 0; i < external.normalViscous.length; i++)
              applied[Math.floor(i / 3) * 9 + 4 + (i % 3)] += external.normalViscous[i]
          }
        }
        call('skin_traction', p, v.length / 9, Number(s.wallLoad !== 'pressure'))
        fields.Tractions = v
        fields.Owners = tractionOwners(tri, v)
      }
    }
    if (surface && (external || free)) {
      if (fitted) {
        const mesh = surface.tetra!
        const { n, e, f } = meshCounts(mesh)
        const p = wasm.reserve(mesh.byteLength)
        if (!p) throw -2
        new Uint8Array(wasm.memory.buffer, p, mesh.byteLength).set(new Uint8Array(mesh))
        call('tetra_mesh', p + 56, n, p + 56 + 24 * n, e, p + 56 + 24 * n + 16 * e, f)
      }
      r = info()
      worker.postMessage({
        kind: 'progress',
        stage: 'solid',
        stats: publicInfo(r),
      })
    }
    if (solid) {
      const coupled = s.mode === 'coupled'
      const relief = s.support === 'inertia'
      const gross = (relief ? s.inertiaKg : 0) || (surface?.geometry.massKg ?? d.mass)
      const keys = relief ? [...solidKeys, ...meta.reliefColumns] : solidKeys
      if (relief)
        call(
          'relief_set',
          gross,
          s.solidDensity,
          s.payloadKg,
          s.payloadXPct / 100,
          s.payloadYPct / 100,
          s.payloadZPct / 100,
          s.payloadRadiusPct / 100,
          Number(s.payloadLayout === 'pair'),
        )
      call(
        'fem_init',
        s.youngGpa * 1e9,
        s.poisson,
        s.mountPct / 100,
        s.clampPct / 100,
        coupled ? s.pressurePa : 9.80665 * gross * s.gLoad,
        s.biasPct / 100,
        s.mode === 'heat' ? 4 : free ? 6 : external ? 5 : coupled ? 2 : Number(s.load === 'wing'),
        Number(largeStrain(s)),
        s.steps,
        s.tolerance,
      )
      if (nodal) {
        const ptr = wasm.reserve(nodal.field.byteLength)
        if (!ptr) throw -2
        new Float64Array(wasm.memory.buffer, ptr, nodal.field.length).set(nodal.field)
        call('tet_forces', ptr, nodal.field.length / 3)
      }
      if (heating) {
        call(
          'tet_heat',
          s.heatKw * 1000,
          s.ambientC,
          s.conductivity,
          s.film,
          s.alphaMicro * 1e-6,
          s.thermalLoad === 'uniform' ? 0 : 1 + Number(s.payloadLayout === 'pair'),
          s.payloadXPct / 100,
          s.payloadYPct / 100,
          s.payloadZPct / 100,
          s.payloadRadiusPct / 100,
        )
      }
      if (frame) {
        const ptr = wasm.reserve(frame.field.byteLength)
        if (!ptr) throw -2
        new Float64Array(wasm.memory.buffer, ptr, frame.field.length).set(frame.field)
        call(
          'tet_snapshot',
          ptr,
          frame.field.length,
          frame.referenceC,
          s.alphaMicro * 1e-6,
          s.conductivity,
        )
      }
      if (heating || frame) {
        r = info()
        if (heating) history.heat.push(pick(r, heatKeys))
        fields.HeatFlux = new Float64Array(
          wasm.memory.buffer,
          r.ptrHeatFlux,
          r.solidCells * 3,
        ).slice()
        fields.NodeTemp = new Float64Array(wasm.memory.buffer, r.ptrNodeTemp, r.nodes).slice()
        if (heating)
          fields.FaceHeat = new Float64Array(wasm.memory.buffer, r.ptrFaceHeat, r.skinFaces).slice()
        fields.Temperature = new Float64Array(
          wasm.memory.buffer,
          r.ptrTemperature,
          r.solidCells,
        ).slice()
      }
      if (heating) {
        fields.HeatSource = new Float64Array(
          wasm.memory.buffer,
          r.ptrHeatSource,
          r.solidCells,
        ).slice()
        fields.Cooling = new Float64Array(wasm.memory.buffer, r.ptrCooling, r.solidCells).slice()
      }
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
        history.solid.push(pick(r, keys))
        if (more && r.relative <= s.tolerance) {
          // Retain only accepted equilibria. Share topology and the last frame
          // with the ordinary result. Cap the additional payload at 64 MiB.
          const count = s.steps * (hasPlastic(s) && s.cycle === 'unload' ? 2 : 1)
          const bytes =
            8 *
            (3 * r.nodes +
              r.solidCells * (r.ptrPlastic ? 2 : 1) +
              (r.ptrSkinMises ? r.skinFaces : 0))
          const budget = Math.floor((64 * 1024 ** 2) / bytes)
          const keep = new Set<number>()
          if (increment && Number.isInteger(increment) && increment > 0 && increment < count)
            keep.add(increment)
          if (s.steps < count && keep.size < budget) keep.add(s.steps)
          const slots = budget - keep.size
          const stride = Math.ceil((count - 1) / Math.max(1, slots))
          if (budget > 0 && (keep.has(r.step) || (slots > 0 && r.step % stride === 0))) {
            const take = (ptr: number, n: number) =>
              new Float64Array(wasm.memory.buffer, ptr, n).slice()
            path.push({
              stats: pick(r, keys),
              fields: {
                Disp: take(r.ptrDisp, 3 * r.nodes),
                Mises: take(r.ptrMises, r.solidCells),
                ...(r.ptrPlastic ? { Plastic: take(r.ptrPlastic, r.solidCells) } : {}),
                ...(r.ptrSkinMises ? { SkinMises: take(r.ptrSkinMises, r.skinFaces) } : {}),
              },
            })
          }
        }
        worker.postMessage({
          kind: 'progress',
          stage: 'solid',
          stats: publicInfo(r),
        })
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
      if (r.ptrNodalMass) {
        fields.NodalMass = new Float64Array(buf, r.ptrNodalMass, n).slice()
        fields.Inertia = new Float64Array(buf, r.ptrInertia, n * 3).slice()
        fields.Payload = new Float64Array(buf, r.ptrPayload, n).slice()
      }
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
          ? {
              solverLocal: 1,
              solverGap: external.pressureGap!,
              solverRelative: external.relative!,
            }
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
          stats: {
            ...publicInfo(r),
            areaM2,
            chordCells,
            ...(frame ? { referenceC: frame.referenceC, thermalSeconds: frame.seconds } : {}),
          },
          solidState: solid ? 'converged' : 'off',
          heatState: frame ? 'prescribed' : heat ? 'converged' : 'off',
          flowState: external
            ? 'external'
            : fluid
              ? settled(history.flow)
                ? 'settled'
                : 'snapshot'
              : 'off',
          history,
          fields,
          ...(path.length ? { path } : {}),
          sections,
        },
      },
      [...Object.values(fields), ...path.flatMap((step) => Object.values(step.fields))].map(
        (v) => v.buffer,
      ),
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
