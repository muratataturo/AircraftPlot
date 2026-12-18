import { memo, useLayoutEffect, useRef, useState } from 'react'
import { surfaces, type Bundle } from '../generated/loft'
import { paints, type Draft, type Design, type StageProps, number } from './types'
import { Maximize2, Minimize2 } from 'lucide-react'

const ink: Record<string, string> = {
  shell: '#f1f6ff',
  wing: '#c7d6e8',
  metal: '#93a8bf',
  glass: '#14253c',
  rim: '#e6eefc',
  dark: '#283a4c',
  stripe: '#62bded',
  signal: '#ffa229',
}
const views = { iso: [-124, 34], top: [-90, 90], side: [-90, 0], front: [-180, 0] }
export type Angle = keyof typeof views
// The library and lab use the same indexed mesh as the orbitable 3D model.
// Orthographic projections in a small software depth buffer keep the library light.
function raster(
  canvas: HTMLCanvasElement,
  parts: Bundle[],
  angle: Angle,
  paint: string,
  margin: number,
) {
  const w = canvas.width,
    h = canvas.height,
    ctx = canvas.getContext('2d')!
  const [az, el] = views[angle].map((x) => (x * Math.PI) / 180)
  const a = Math.cos(az),
    b = Math.sin(az),
    c = Math.cos(el),
    e = Math.sin(el)
  let l = Infinity,
    r = -l,
    u = l,
    v = -l
  const projected = parts.map(([, material, , xyz, indices]) => {
    const p = new Float32Array(xyz.length)
    for (let i = 0; i < xyz.length; i += 3) {
      const x = xyz[i],
        y = xyz[i + 1],
        z = xyz[i + 2]
      const h = -b * x + a * y,
        k = (a * x + b * y) * e - z * c
      p[i] = h
      p[i + 1] = k
      p[i + 2] = (a * x + b * y) * c + z * e
      l = Math.min(l, h)
      r = Math.max(r, h)
      u = Math.min(u, k)
      v = Math.max(v, k)
    }
    const color =
      material === 'accent'
        ? paints[paint as keyof typeof paints] || paints.blue
        : ink[material] || ink.wing
    return { p, indices, rgb: parseInt(color.slice(1), 16) }
  })
  const scale = Math.min(
    (w * (1 - margin)) / Math.max(0.001, r - l),
    (h * (1 - margin)) / Math.max(0.001, v - u),
  )
  const depth = new Float32Array(w * h).fill(-Infinity)
  const data = ctx.createImageData(w, h),
    px = new Uint32Array(data.data.buffer)
  for (const { p, indices, rgb } of projected) {
    for (let i = 0; i < p.length; i += 3) {
      p[i] = w / 2 + (p[i] - (l + r) / 2) * scale
      p[i + 1] = h / 2 + (p[i + 1] - (u + v) / 2) * scale
      p[i + 2] *= scale
    }
    for (let i = 0; i < indices.length; i += 3) {
      const aa = indices[i] * 3,
        bb = indices[i + 1] * 3,
        cc = indices[i + 2] * 3
      const x = p[aa],
        y = p[aa + 1],
        z = p[aa + 2],
        jx = p[bb] - x,
        jy = p[bb + 1] - y,
        jz = p[bb + 2] - z,
        kx = p[cc] - x,
        ky = p[cc + 1] - y,
        kz = p[cc + 2] - z
      const det = jx * ky - kx * jy
      if (Math.abs(det) < 1e-9) continue
      const nx = (jy * kz - ky * jz) / det,
        ny = (jz * kx - kz * jx) / det
      const f = 0.56 + 0.48 * Math.max(0, (0.83 - 0.31 * nx - 0.47 * ny) / Math.hypot(nx, ny, 1))
      const color =
        0xff000000 |
        (Math.min(255, (rgb & 255) * f) << 16) |
        (Math.min(255, ((rgb >> 8) & 255) * f) << 8) |
        Math.min(255, (rgb >> 16) * f)
      const x0 = Math.max(0, Math.floor(Math.min(x, p[bb], p[cc]))),
        x1 = Math.min(w - 1, Math.ceil(Math.max(x, p[bb], p[cc])))
      const y0 = Math.max(0, Math.floor(Math.min(y, p[bb + 1], p[cc + 1]))),
        y1 = Math.min(h - 1, Math.ceil(Math.max(y, p[bb + 1], p[cc + 1])))
      for (let yy = y0; yy <= y1; yy++)
        for (let xx = x0; xx <= x1; xx++) {
          const m = ((xx - x) * ky - (yy - y) * kx) / det,
            n = ((yy - y) * jx - (xx - x) * jy) / det
          if (m < 0 || n < 0 || m + n > 1.00001) continue
          const idx = xx + w * yy,
            d = z + m * jz + n * kz
          if (d > depth[idx]) {
            px[idx] = color
            depth[idx] = d
          }
        }
    }
  }
  ctx.putImageData(data, 0, 0)
}
const previews = new Map<string, HTMLCanvasElement>()
export const Mini = memo(function Mini({
  d,
  paint = 'blue',
  angle = 'iso',
}: {
  d: Design
  paint?: string
  angle?: Angle
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const key = paint + angle + JSON.stringify(d)
    const dest = ref.current!
    let picture = previews.get(key)
    if (!picture) {
      picture = document.createElement('canvas')
      picture.width = 260
      picture.height = 172
      raster(picture, surfaces(d, false), angle, paint, 0.11)
      if (previews.size >= 144) previews.delete(previews.keys().next().value!)
      previews.set(key, picture)
    }
    const ctx = dest.getContext('2d')!
    ctx.clearRect(0, 0, dest.width, dest.height)
    ctx.drawImage(picture, 0, 0)
  }, [d, paint, angle])
  return <canvas ref={ref} width="260" height="172" className="cr-mini" aria-hidden="true" />
})
export function Projection({ draft, angle }: { draft: Draft; angle: Angle }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current!,
      mesh = surfaces(draft.d, true)
    const redraw = () => {
      const box = canvas.getBoundingClientRect()
      if (box.width < 1 || box.height < 1) return
      const density = Math.max(1, Math.min(2, 2200 / box.width))
      canvas.width = Math.floor(box.width * density)
      canvas.height = Math.floor(box.height * density)
      raster(canvas, mesh, angle, draft.paint, 0.07)
    }
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    redraw()
    return () => observer.disconnect()
  }, [draft, angle])
  return <canvas ref={ref} role="img" aria-label={draft.name + ' · ' + angle} />
}
export function Drawing({ draft, t, full, expand }: StageProps) {
  const [angle, change] = useState<Angle>('iso')
  const size =
    draft.d.layout === 'blimp' || ['helo', 'gyro', 'multi', 'tandem'].includes(draft.d.layout)
      ? draft.d.diameter
      : draft.d.span
  return (
    <div className="cr-plan">
      <div className="cr-views">
        {(
          [
            ['iso', t('立体', '3D')],
            ['top', t('上面', 'Top')],
            ['side', t('側面', 'Side')],
            ['front', t('正面', 'Front')],
          ] as const
        ).map(([key, l]) => (
          <button key={key} onClick={() => change(key)} aria-pressed={key === angle}>
            {l}
          </button>
        ))}
      </div>
      <button
        className="cr-expand"
        aria-label={full ? t('戻る', 'Close') : t('拡大', 'Expand')}
        onClick={expand}
      >
        {full ? <Minimize2 /> : <Maximize2 />}
      </button>
      <Projection draft={draft} angle={angle} />
      <div className="cr-plan-label">
        L {number(draft.d.length)} m ·{' '}
        {draft.d.layout === 'blimp' || ['helo', 'gyro', 'multi', 'tandem'].includes(draft.d.layout)
          ? 'Ø'
          : 'b'}{' '}
        {number(size)} m
      </div>
    </div>
  )
}
export function png(draft: Draft) {
  const canvas = document.createElement('canvas')
  canvas.width = 2100
  canvas.height = 1380
  raster(canvas, surfaces(draft.d, true), 'iso', draft.paint, 0.11)
  return canvas
}
