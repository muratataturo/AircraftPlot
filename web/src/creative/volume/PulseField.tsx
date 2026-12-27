import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { T } from '../types'
import { download } from '../../common'
import { TimeTrace } from './TimeTrace'
import { paintSurface } from './paint'
import type { Surface } from './surface'
import type { Modes } from './modes'
import { combine, coords, dynamicCsv, dynamicVtk, type Transient } from './pulse'

const initial = { yaw: -56, pitch: 29, zoom: 1, x: 0, y: 0 }
const limit = (v: number) => Math.max(-88, Math.min(88, v))
type Props = { out: Modes; t: T; r: Transient }
const change = (n: number) => Number(n.toPrecision(5)).toString()

function surfaceAt(
  out: Modes,
  frame: number[],
  wall: ReturnType<typeof coords>,
  load: Float64Array,
  applied: boolean,
) {
  const u = combine(out, frame),
    xyz = wall.xyz
  const surface: Surface = {
    vertices: [],
    faces: Array.from(wall.triangles),
    triangular: true,
    cut: false,
  }
  let max = 0,
    loaded = 0
  for (let i = 0; i < xyz.length; i += 3) {
    const d = Math.hypot(u[i], u[i + 1], u[i + 2])
    const f = Math.hypot(load[i], load[i + 1], load[i + 2])
    max = Math.max(d, max)
    loaded = Math.max(f, loaded)
    surface.vertices.push({
      p: [xyz[i], xyz[i + 1], xyz[i + 2]],
      u: [u[i], u[i + 1], u[i + 2]],
      v: applied ? f : d,
      clamp: false,
    })
  }
  return { surface, max, loaded }
}

export function PulseField({ out, t, r }: Props) {
  const [step, seek] = useState(r.peak)
  const [playing, play] = useState(false)
  const [cam, move] = useState(initial)
  const [applied, paint] = useState(false)
  const [wire, lines] = useState(false)
  const [width, measure] = useState(0)
  const [visible, observe] = useState(false)
  const [field, view] = useState<'motion' | 'energy'>('motion')
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<number[] | null>(null)
  const current = useRef(step)
  current.current = step
  const last = r.frames.length - 1
  const now = r.frames[step]
  const wall = useMemo(() => coords(out), [out])
  const scale = useMemo(() => {
    // A fixed upper bound for every time in this trace. The displayed
    // displacement is always the sum of the individual modal vectors.
    const n = 3 * out.summary.nodes
    const maxQ = r.generalizedN.map((_, k) =>
      r.frames.reduce((v, f) => Math.max(v, Math.abs(f.q[k])), 0),
    )
    let envelope = 0
    for (let i = 0; i < n; i += 3) {
      let s = 0
      for (let k = 0; k < maxQ.length; k++) {
        const j = n * k + i
        s += maxQ[k] * Math.hypot(out.vectors[j], out.vectors[j + 1], out.vectors[j + 2])
      }
      envelope = Math.max(envelope, s)
    }
    return { envelope, gain: (0.075 * wall.length) / envelope }
  }, [r, out, wall])
  const { surface, max, loaded } = useMemo(
    () => surfaceAt(out, now.q, wall, r.force.force, applied),
    [out, now, wall, r, applied],
  )
  const traces = useMemo(
    () =>
      field === 'motion'
        ? [
            {
              name: t('質量加重RMS', 'Mass-weighted RMS'),
              values: r.frames.map((i) => 1e6 * i.rmsM),
            },
            { name: t('翼端のZ変位', 'Tip Z'), values: r.frames.map((i) => 1e6 * i.probeZM) },
          ]
        : [
            { name: t('運動エネルギー', 'Kinetic'), values: r.frames.map((i) => i.kineticJ) },
            {
              name: t('ひずみエネルギー', 'Strain energy'),
              values: r.frames.map((i) => i.elasticJ),
            },
          ],
    [field, t, r],
  )
  useEffect(() => {
    const node = canvas.current!
    const resize = new ResizeObserver(() => measure(node.clientWidth))
    const watch = new IntersectionObserver(([entry]) => observe(entry.isIntersecting))
    resize.observe(node)
    watch.observe(node)
    return () => {
      resize.disconnect()
      watch.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!visible || !playing) return
    let frame = 0,
      previous = 0
    const origin = performance.now(),
      start = current.current
    const tick = (time: number) => {
      if (time - previous >= 40) {
        previous = time
        const next = start + Math.floor(((time - origin) * last) / 7000)
        seek(Math.max(0, Math.min(last, next)))
        if (next >= last) {
          play(false)
          return
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, visible, last])
  useEffect(() => {
    if (!visible || width < 1) return
    const c = canvas.current!,
      ratio = Math.min(devicePixelRatio, playing ? 1.1 : 2)
    c.width = Math.round(c.clientWidth * ratio)
    c.height = Math.round(c.clientHeight * ratio)
    paintSurface(
      c.getContext('2d')!,
      null,
      surface,
      'movement',
      cam,
      scale.gain,
      wire,
      false,
      ratio,
      [],
      [0, applied ? loaded : scale.envelope],
      0.08 * wall.length,
    )
  }, [visible, width, playing, surface, cam, scale, wire, applied, loaded, wall])
  const go = (i: number) => {
    play(false)
    seek(i)
  }
  const save = () => {
    const { force, ...input } = r.force
    const report = {
      schema: 'aero-pulse/1',
      input,
      pulse: {
        width_s: r.drive.widthMs / 1000,
        end_s: r.drive.endMs / 1000,
        height: r.drive.height,
        damping: r.drive.damping,
        steps: last,
      },
      retained: r.drive.count,
      probeNode: r.probe,
      modes: out.summary,
      generalizedN: r.generalizedN,
      alphaPerS: 4 * Math.PI * r.drive.damping * out.summary.modes[0].hz,
      selected: { step, ...now, maxM: max },
      maxRms: { step: r.peak, ...r.frames[r.peak] },
      direct: null,
      referenceNodes: force.length / 3,
    }
    download(
      new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }),
      'response.json',
    )
  }
  return (
    <div className="pu-view" data-pulse-ready={step}>
      <div className="mv-stage">
        <div className="mv-hud">
          <span>
            {change(now.timeS * 1000)} ms · {t('外力', 'Load')} {change(now.load * 100)}%
          </span>
          <label>
            <input
              type="checkbox"
              checked={wire}
              onChange={(e) => lines(e.currentTarget.checked)}
            />
            {t('格子', 'Mesh')}
          </label>
          <button
            type="button"
            onClick={() => move(initial)}
            aria-label={t('視点を戻す', 'Reset view')}
          >
            <RotateCcw size={15} />
          </button>
        </div>
        <canvas
          ref={canvas}
          data-pulse-shape
          tabIndex={0}
          role="img"
          aria-label={t(
            '過渡変形。矢印キーで回転',
            'Transient displacement. Use arrow keys to rotate',
          )}
          onKeyDown={(e) => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return
            e.preventDefault()
            move({
              ...cam,
              yaw: cam.yaw + (e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0),
              pitch: limit(
                cam.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
              ),
            })
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = [e.clientX, e.clientY, cam.yaw, cam.pitch]
          }}
          onPointerMove={(e) => {
            if (!drag.current) return
            const [x, y, yaw, pitch] = drag.current
            move({
              ...cam,
              yaw: yaw + (e.clientX - x) * 0.4,
              pitch: limit(pitch + (e.clientY - y) * 0.4),
            })
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
        />
        <div className="pu-hud">
          <strong>
            {t('最大変位', 'Max motion')} {change(max * 1e6)} µm
          </strong>
          <span>
            {t('表示倍率', 'Display')} ×{change(scale.gain)}
          </span>
          <label>
            <input
              type="checkbox"
              checked={applied}
              onChange={(e) => paint(e.currentTarget.checked)}
            />
            {t('基準荷重の分布', 'Reference load map')}
          </label>
        </div>
        <div className="pu-range">
          <span>0</span>
          <i />
          <span>{applied ? change(loaded) + ' N' : change(scale.envelope * 1e6) + ' µm'}</span>
        </div>
      </div>
      <div className="pu-toolbar">
        <button
          type="button"
          data-pulse-play
          onClick={() => {
            if (!playing && step === last) seek(0)
            play(!playing)
          }}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
          {playing ? t('一時停止', 'Pause') : t('スロー再生', 'Slow play')}
        </button>
        <button type="button" onClick={() => go(r.peak)}>
          {t('RMS最大へ', 'Peak RMS')}
        </button>
        <button type="button" onClick={() => view(field === 'motion' ? 'energy' : 'motion')}>
          {field === 'motion'
            ? t('エネルギーを表示', 'Show energy')
            : t('変位を表示', 'Show motion')}
        </button>
      </div>
      <TimeTrace
        t={t}
        series={traces}
        endMs={r.drive.endMs}
        widthMs={r.drive.widthMs}
        cursor={step}
        show={go}
        unit={field === 'motion' ? 'µm' : 'J'}
      />
      <p>
        {t('最大Yの節点', 'Maximum Y node')} {r.probe} · {last} {t('ステップ', 'steps')} · Δt{' '}
        {change((1000 * r.drive.endMs) / last)} µs
      </p>
      <div className="mv-exports">
        <button type="button" data-pulse-file onClick={save}>
          JSON
        </button>
        <button type="button" data-pulse-table onClick={() => download(dynamicCsv(r), 'modal.csv')}>
          CSV
        </button>
        <button
          type="button"
          data-pulse-vtk
          onClick={() => download(dynamicVtk(out, r, step), 'response-' + step + '.vtk')}
        >
          {t('選択時刻', 'Selected frame')} VTK
        </button>
      </div>
    </div>
  )
}
