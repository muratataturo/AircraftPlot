import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Minus, Plus, RotateCcw, Play, Pause, Move3d } from 'lucide-react'
import { useArtifact } from '../artifacts'
import { paintSurface, type Picker, type Camera } from '../volume/paint'
import { colors, type Point } from '../volume/surface'
import type { Pair } from './tracks3d'
import { fieldLabel, show, type Field, type Panel } from './data'
import { mesh, move, topology, type Shape } from './mesh'

const home: Camera = { yaw: 62, pitch: 32, x: 0, y: 0, zoom: 1.04 }
const clip = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const wait = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(Math.abs(n) < 1 ? 3 : 1))
type Props = Panel & { opt?: Pair; marker: number; pick: (i: number) => void }

export function Wing(p: Props) {
  const [cam, turn] = useState(home)
  const [lines, wire] = useState(false)
  const [ghost, overlay] = useState(true)
  const [showPoints, points] = useState(true)
  const ground = p.c.view === 'ground'
  const side = ground ? p.c.side : 'TE'
  const m = useArtifact('s10', p.data.ground[side].geometry)
  const b = useArtifact('s10', ground ? p.gauge.field : p.run.field)
  const geometry = useMemo(() => (m.bytes ? topology(m.bytes) : undefined), [m.bytes])
  const { c, row, t } = p
  const kind: Field = ground ? 'shape' : c.field
  const shape = useMemo(
    () =>
      geometry && b.bytes
        ? mesh(geometry, b.bytes, kind, ground ? c.mode : -1, c.upper, row.qPa, side)
        : undefined,
    [geometry, b.bytes, kind, c.mode, c.upper, ground, row.qPa, side],
  )
  return shape ? (
    <Scene
      {...p}
      {...{ cam, turn, lines, wire, ghost, overlay, showPoints, points }}
      shape={shape}
      ground={ground}
      field={kind}
    />
  ) : (
    <div className="s10-loading s10-fieldwait" role="status">
      {m.error || b.error ? (
        <button
          data-s10-retry
          onClick={() => {
            if (m.error) m.retry()
            if (b.error) b.retry()
          }}
        >
          {t('3Dデータを再取得', 'Retry 3D data')}
        </button>
      ) : (
        t('3Dデータを確認中…', 'Checking 3D fields…')
      )}
    </div>
  )
}

function Scene({
  shape,
  cam,
  turn,
  lines,
  wire,
  ghost,
  overlay,
  showPoints,
  points,
  data,
  ground,
  field,
  t,
  c,
  gauge,
  set,
  marker,
  opt,
  pick,
  row,
  run,
}: Props & {
  shape: Shape
  ground: boolean
  field: Field
  cam: Camera
  turn: (v: Camera) => void
  lines: boolean
  wire: (v: boolean) => void
  ghost: boolean
  overlay: (v: boolean) => void
  showPoints: boolean
  points: (v: boolean) => void
}) {
  const station = c.view === 'strain' ? data.observations.sensorYM[c.sensor] : undefined
  const strip = useMemo(
    () =>
      station === undefined ? [] : shape.elements.filter((v) => Math.abs(v.y - station) <= 0.0035),
    [station, shape.elements],
  )
  const peak =
    field === 'stress' ? run.spar.misesMPa : field === 'axial' ? run.spar.axialMicro : null
  const peakAt =
    peak && peak.side > 0 === c.upper && Math.abs(peak.value) > 0.001
      ? shape.elements.find((e) => e.id === peak.element)
      : null
  const [playing, play] = useState(false)
  const [size, resize] = useState('')
  const [visible, watch] = useState(false)
  const [reading, read] = useState('')
  const ref = useRef<HTMLCanvasElement>(null)
  const sampler = useRef<Picker>(() => undefined)
  const drag = useRef<
    { x: number; y: number; a: number; v: number; id: number; diff: number } | undefined
  >(undefined)
  const marks = useRef<Point[]>([])
  const labels = ground ? t('正規化した振動形', 'Normalized mode') : fieldLabel(t, field)
  const legend = colors[shape.plot]
  const [lo, hi] = shape.extent
  useEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => resize(el.clientWidth + 'x' + el.clientHeight))
    const onScreen = new IntersectionObserver(([s]) => watch(s.isIntersecting))
    observer.observe(el)
    onScreen.observe(el)
    return () => {
      observer.disconnect()
      onScreen.disconnect()
    }
  }, [])
  useEffect(() => {
    read('')
  }, [shape, cam])
  useEffect(() => {
    if (!size) return
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const animated = ground && playing && visible
    const dpr = Math.min(window.devicePixelRatio || 1, animated ? 1.15 : 2)
    const w = Math.round(canvas.clientWidth * dpr),
      h = Math.round(canvas.clientHeight * dpr)
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const render = (gain: number) => {
      const decorate = (project: (p: Point) => Point) => {
        ctx.save()
        ctx.lineCap = 'round'
        if (ghost) {
          ctx.beginPath()
          for (const [index, pt] of shape.outline.entries()) {
            const [x, y] = project(pt)
            if (index) ctx.lineTo(x, y)
            else ctx.moveTo(x, y)
          }
          ctx.closePath()
          ctx.lineWidth = 1.1 * dpr
          ctx.setLineDash([4 * dpr, 4 * dpr])
          ctx.strokeStyle = '#ccdfefb8'
          ctx.stroke()
          ctx.setLineDash([])
        }
        if (field === 'shape') {
          ctx.strokeStyle = '#d6e8f7'
          ctx.lineWidth = 1.45 * dpr
          ctx.beginPath()
          for (const [a, b] of shape.rods) {
            const x = project(move(shape.nodes[a], gain))
            const y = project(move(shape.nodes[b], gain))
            ctx.moveTo(x[0], x[1])
            ctx.lineTo(y[0], y[1])
          }
          ctx.stroke()
        }
        for (const e of strip) {
          const [x, y] = project(e.center)
          ctx.beginPath()
          ctx.arc(x, y, 1.9 * dpr, 0, Math.PI * 2)
          ctx.fillStyle = '#fcffff'
          ctx.fill()
          ctx.strokeStyle = '#081f33'
          ctx.lineWidth = dpr
          ctx.stroke()
        }
        if (peakAt) {
          const [x, y] = project(peakAt.center)
          for (const [color, r] of [
            ['#081f33', 3.6],
            ['#fff', 1.7],
          ] as const) {
            ctx.beginPath()
            ctx.arc(x, y, 5.3 * dpr, 0, Math.PI * 2)
            ctx.strokeStyle = color
            ctx.lineWidth = r * dpr
            ctx.stroke()
          }
        }
        if (ground && showPoints) {
          const positions = gauge.xyzM.map(([x, y, z], i) =>
            project([x, y, z + 0.035 * gain * gauge.measuredZ[c.mode][i]]),
          )
          marks.current = positions.map((a) => a.map((v) => v / dpr) as Point)
          for (const [i, pt] of positions.entries()) {
            ctx.beginPath()
            ctx.arc(pt[0], pt[1], dpr * (i === marker ? 5 : 2.9), 0, 2 * Math.PI)
            ctx.fillStyle = i === marker ? '#ff9f52' : '#ffffff'
            ctx.fill()
            ctx.strokeStyle = '#182e47'
            ctx.lineWidth = 1.1 * dpr
            ctx.stroke()
          }
        } else if (opt && showPoints) {
          marks.current = []
          const sorted = opt.kept
            .slice()
            .sort((a, b) => Number(a.i === marker) - Number(b.i === marker))
          for (const pt of sorted) {
            const active = pt.i === marker
            const [x, y, z] = project(pt.position)
            const [fx, fy] = project(pt.prediction)
            marks.current[pt.i] = [x / dpr, y / dpr, z / dpr]
            ctx.beginPath()
            ctx.moveTo(x, y)
            ctx.lineTo(fx, fy)
            ctx.strokeStyle = '#0c2743'
            ctx.lineWidth = (active ? 2.3 : 1.4) * dpr
            ctx.stroke()
            const h = dpr * (active ? 5 : 3)
            ctx.fillStyle = '#54ceff'
            ctx.strokeStyle = '#072343'
            ctx.lineWidth = 1.2 * dpr
            ctx.fillRect(fx - h, fy - h, 2 * h, 2 * h)
            ctx.strokeRect(fx - h, fy - h, 2 * h, 2 * h)
            ctx.beginPath()
            ctx.arc(x, y, dpr * (active ? 5.8 : 3), 0, 2 * Math.PI)
            ctx.fillStyle = pt.guarded ? 'white' : '#ffcf49'
            ctx.fill()
            ctx.stroke()
            if (active) {
              ctx.beginPath()
              ctx.arc(x, y, dpr * 9.5, 0, 2 * Math.PI)
              ctx.strokeStyle = '#0c2743'
              ctx.lineWidth = dpr * 4.2
              ctx.stroke()
              ctx.lineWidth = dpr * 2
              ctx.strokeStyle = '#ffdf73'
              ctx.stroke()
              ctx.save()
              ctx.textAlign = 'center'
              ctx.font = 'bold ' + dpr * 13 + 'px Inter, sans-serif'
              const s = 'G' + String(pt.i + 1).padStart(2, '0')
              ctx.strokeStyle = '#102b40'
              ctx.lineWidth = dpr * 3.8
              ctx.strokeText(s, x, y - 15 * dpr)
              ctx.fillStyle = 'white'
              ctx.fillText(s, x, y - 15 * dpr)
              ctx.restore()
            }
          }
        } else marks.current = []
        if (!ground && ghost && Math.abs(run.tipRatio) > 0.02) {
          const corner = shape.grid[665]
          const a = project(corner.p)
          const b = project(move(corner, 1))
          ctx.strokeStyle = '#71eff3'
          ctx.lineWidth = dpr * 1.3
          ctx.setLineDash([2 * dpr, 3 * dpr])
          ctx.beginPath()
          ctx.moveTo(a[0], a[1])
          ctx.lineTo(b[0], b[1])
          ctx.stroke()
          ctx.setLineDash([])
          for (const pt of [a, b]) {
            ctx.beginPath()
            ctx.arc(pt[0], pt[1], dpr * 3, 0, 2 * Math.PI)
            ctx.fillStyle = '#e2fbff'
            ctx.fill()
            ctx.strokeStyle = '#172a3b'
            ctx.stroke()
          }
        }
        ctx.restore()
      }
      sampler.current = paintSurface(
        ctx,
        null,
        shape.surface,
        shape.plot,
        cam,
        gain,
        lines,
        false,
        dpr,
        [],
        shape.extent,
        ground ? 0.04 : undefined,
        decorate,
      )
    }
    render(1)
    if (!animated) return
    let id = 0,
      last = 0
    const t0 = performance.now()
    const update = (now: number) => {
      if (now - last > 48) {
        render(Math.cos(0.0028 * (now - t0)))
        last = now
      }
      id = requestAnimationFrame(update)
    }
    id = requestAnimationFrame(update)
    return () => cancelAnimationFrame(id)
  }, [
    size,
    strip,
    peakAt,
    visible,
    cam,
    shape,
    playing,
    lines,
    ghost,
    ground,
    marker,
    opt,
    showPoints,
    gauge,
    field,
    run.tipRatio,
    c.mode,
  ])
  function start(e: PointerEvent<HTMLCanvasElement>) {
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      a: cam.yaw,
      v: cam.pitch,
      id: e.pointerId,
      diff: 0,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function sample(e: PointerEvent<HTMLCanvasElement>, choose = false) {
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.x,
      y = e.clientY - box.y
    if (choose && (ground || opt)) {
      let index = -1,
        dist = 15
      marks.current.forEach((pos, i) => {
        const d = Math.hypot(x - pos[0], y - pos[1])
        if (d < dist) {
          dist = d
          index = i
        }
      })
      if (index >= 0) {
        pick(index)
        return
      }
    }
    const point = sampler.current(x, y)
    read(
      point
        ? wait(point.value) + ' ' + shape.unit + ' · Y ' + show(1000 * point.position[1], 0) + ' mm'
        : '',
    )
  }
  function spin(e: PointerEvent<HTMLCanvasElement>) {
    const a = drag.current
    if (!a || a.id !== e.pointerId) {
      if (e.pointerType === 'mouse') sample(e)
      return
    }
    const dx = e.clientX - a.x,
      dy = e.clientY - a.y
    a.diff = Math.max(a.diff, Math.hypot(dx, dy))
    if (a.diff > 3) turn({ ...cam, yaw: a.a + dx * 0.45, pitch: clip(a.v - dy * 0.42, -89, 89) })
  }
  const end = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id === e.pointerId && drag.current.diff <= 3) sample(e, true)
    drag.current = undefined
  }
  const zoom = (s: number) => turn({ ...cam, zoom: clip(cam.zoom * s, 0.65, 3) })
  const caption = ground
    ? gauge.configuration + ' · ' + show(gauge.hz[c.mode]) + ' Hz'
    : row.nominalDeg + '° · ' + show(row.qPa, 0) + ' Pa'
  const a11y =
    labels +
    ' · ' +
    caption +
    ' · ' +
    t('矢印キーで回転、Homeで初期位置', 'Arrow keys to orbit, Home to reset')
  const fields: Field[] =
    c.view === 'strain' ? ['axial', 'stress'] : ['shape', 'pressure', 'axial', 'stress']
  return (
    <div className="s10-field">
      {!ground && (
        <div className="s10-choice s10-maps" role="group" aria-label={t('表示量', 'Field')}>
          {fields.map((f) => (
            <button
              key={f}
              data-s10-field={f}
              aria-pressed={field === f}
              onClick={() => set({ field: f })}
            >
              {fieldLabel(t, f)}
            </button>
          ))}
        </div>
      )}
      <div className="s10-canvas-wrap">
        <div className="s10-canvas-head">
          <span>
            <Move3d size={15} aria-hidden /> {caption}
          </span>
          <span>
            {ground
              ? t('モード', 'Mode') + ' ' + (c.mode + 1)
              : field === 'pressure'
                ? '600 PANELS'
                : peak
                  ? '1,733 ' + t('要素', 'ELEMENTS')
                  : '6,975 NODES'}
          </span>
        </div>
        <canvas
          ref={ref}
          tabIndex={0}
          role="img"
          data-s10-scene={field}
          aria-label={a11y}
          onPointerDown={start}
          onPointerMove={spin}
          onPointerUp={end}
          onPointerLeave={() => read('')}
          onPointerCancel={() => {
            drag.current = undefined
          }}
          onKeyDown={(e) => {
            if (
              !['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', '+', '-'].includes(e.key)
            )
              return
            e.preventDefault()
            if (e.key === 'Home') turn(home)
            else if (e.key === '+' || e.key === '-') zoom(e.key === '+' ? 1.15 : 1 / 1.15)
            else
              turn({
                ...cam,
                yaw: cam.yaw + (e.key === 'ArrowRight' ? 8 : e.key === 'ArrowLeft' ? -8 : 0),
                pitch: clip(
                  cam.pitch + (e.key === 'ArrowUp' ? 8 : e.key === 'ArrowDown' ? -8 : 0),
                  -89,
                  89,
                ),
              })
          }}
        />
        <div className="s10-scene-tools">
          <button onClick={() => zoom(1.16)} aria-label={t('拡大', 'Zoom in')}>
            <Plus size={16} />
          </button>
          <button onClick={() => zoom(1 / 1.16)} aria-label={t('縮小', 'Zoom out')}>
            <Minus size={16} />
          </button>
          <button onClick={() => turn(home)} aria-label={t('視点を戻す', 'Reset view')}>
            <RotateCcw size={15} />
          </button>
        </div>
        <div className="s10-probe" data-s10-reading={reading || undefined}>
          {reading || t('ドラッグで回転 · タップで値を確認', 'Drag to rotate · Tap to probe')}
        </div>
        <div className="s10-scale">
          <span>{wait(lo)}</span>
          <i style={{ background: 'linear-gradient(to right,' + legend.join(',') + ')' }} />
          <span>
            {wait(hi)} {shape.unit}
          </span>
        </div>
      </div>
      <div className="s10-view-actions">
        <button onClick={() => turn({ ...home, yaw: 90, pitch: 10 })} data-s10-elevation>
          {t('横から見る', 'Span view')}
        </button>
        {ground && (
          <button onClick={() => play(!playing)} data-s10-play>
            {playing ? <Pause size={14} /> : <Play size={14} />}{' '}
            {playing ? t('止める', 'Pause') : t('振動を見る', 'Animate')}
          </button>
        )}
        <label>
          <input type="checkbox" checked={lines} onChange={(e) => wire(e.target.checked)} />
          {t('格子', 'Mesh')}
        </label>
        <label>
          <input type="checkbox" checked={ghost} onChange={(e) => overlay(e.target.checked)} />
          {t('変形前', 'Reference')}
        </label>
        {(ground || opt) && (
          <label>
            <input
              type="checkbox"
              checked={showPoints}
              onChange={(e) => points(e.target.checked)}
            />
            {t('計測点', 'Markers')}
          </label>
        )}
        {!ground && (field === 'axial' || field === 'stress') && (
          <label>
            <input
              type="checkbox"
              checked={c.upper}
              onChange={(e) => set({ upper: e.target.checked })}
            />
            {t('上面', 'Upper face')}
          </label>
        )}
      </div>
      {peak && Math.abs(peak.value) > 0.001 && (
        <div className="s10-peak">
          <span data-s10-peak={peak.element}>
            {t('両面の絶対値最大', 'Peak magnitude')} · {t('要素', 'EID')} {peak.element} ·{' '}
            {show(peak.value, field === 'axial' ? 0 : 1)} {shape.unit}
          </span>
          {peakAt ? (
            <b>{t('○ 表示中', '○ Marked')}</b>
          ) : (
            <button data-s10-face onClick={() => set({ upper: peak.side > 0 })}>
              {peak.side > 0 ? t('上面を見る', 'Show top') : t('下面を見る', 'Show bottom')}
            </button>
          )}
        </div>
      )}
      {strip.length > 0 && (
        <p className="s10-note" data-s10-strip={strip.length}>
          {t('白い点はグラフの集計範囲にある', 'White dots mark the ')}
          {strip.length}
          {t(
            '要素です。センサー位置の前後方向は不明です。',
            ' elements in the selected strip. The chordwise sensor position is unknown.',
          )}
        </p>
      )}
      <p className="s10-note">
        {ground
          ? t(
              '計測点での最大振幅を35 mmにそろえ、形を比較します。再生速度は表示用です。',
              'The shapes are normalized to 35 mm at the largest marker. Playback is slowed for viewing.',
            )
          : field === 'pressure'
            ? t(
                '変形後の格子で求めた翼の上下の圧力差。赤い側ほど上向きの圧力差が大きくなります。',
                'Pressure jump across the deflected wing. Warm colors indicate higher values.',
              )
            : field === 'shape'
              ? t(
                  '変形倍率は1倍。破線は無荷重の基準面と翼端中央の移動を示します。',
                  'True-scale deformation. Dashes mark the unloaded reference and mid-chord tip motion.',
                )
              : (c.upper ? t('桁上面', 'Upper face') : t('桁下面', 'Lower face')) +
                ' · ' +
                (field === 'axial'
                  ? t(
                      '後退角に沿った工学ひずみ。正が引張です。',
                      'Engineering strain along the sweep. Positive denotes tension.',
                    )
                  : t(
                      '有限回転後のひずみから平面応力を仮定した推定値です。',
                      'Estimated using a plane-stress model on the rotated faces.',
                    ))}
      </p>
    </div>
  )
}
