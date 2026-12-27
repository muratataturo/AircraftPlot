import { splits, totalSteps } from './cycleInput'
import { openKernel } from './cycleKernel'
import { meshCounts } from '../volume/stl'
import type { Request, Message, Analysis, Point } from './flightHeat'
import { columns } from './flightFields'
const worker = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void
  postMessage: (m: Message, transfer?: Transferable[]) => void
}
worker.onmessage = async ({ data }) => {
  try {
    const { mesh, parameters, plan, startup } = data
    const { n } = meshCounts(mesh)
    const initialize = await openKernel(mesh)
    const { call, field, state } = initialize(parameters)
    const contact = field('ptrHeatSource').slice()
    const temperatures = field('ptrNodeTemp')
    const result: Analysis = { trace: [], frames: [], contact }
    const total = totalSteps(plan, startup)
    // Keep every leg boundary. Limit optional intermediate snapshots to 32 MiB.
    const skip = Math.max(1, Math.ceil((total * n * 8) / (32 * 1024 * 1024)))
    const record = (leg: number, ambientC: number, last: boolean) => {
      const row = { leg, ambientC, minute: state[0] / 60 } as Point
      columns.forEach((k, i) => {
        row[k] = state[i]
      })
      const index = result.trace.length
      result.trace.push(row)
      if (last || index % skip === 0 || index === data.keepStep)
        result.frames.push({ index, field: temperatures.slice() })
    }
    record(-1, parameters[8], true)
    const inc = Math.ceil(total / 120)
    let count = 0
    for (let i = 0; i < plan.length; i++) {
      const [nsteps, dt, watts, ambient] = plan[i]
      const early = splits(nsteps, startup)
      for (let j = 0; j < nsteps; j++) {
        const parts = early[j] ?? 1
        for (let sub = 0; sub < parts; sub++) {
          call('cycle_step', dt / parts, watts, ambient)
          record(i, ambient, j === nsteps - 1 && sub === parts - 1)
          if (++count % inc === 0) worker.postMessage({ progress: count / total })
        }
      }
    }
    worker.postMessage({ result }, [
      contact.buffer,
      ...result.frames.map((a) => a.field.buffer as ArrayBuffer),
    ])
  } catch (e) {
    worker.postMessage({ issue: typeof e === 'number' ? e : -1 })
  }
}
