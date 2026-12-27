import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Download, Pause, Play, RotateCcw } from 'lucide-react'
import { download } from '../../common'
import type { T } from '../types'
import { fmt } from '../engineering/format'
import { colors, type Surface, type Point } from './surface'
import { paintSurface, type Picker } from './paint'
import { type Modes, modalVtk } from './modes'

const camera = { yaw: -54, pitch: 27, zoom: 1, x: 0, y: 0 }
type Props = { out: Modes; t: T; first?: number; onSelect: (n: number) => void }
const strongest = (axis: number[]) => axis.indexOf(Math.max(...axis))
const axes = ['X', 'Y', 'Z']

/** One physical mode per view. A display cycle takes 3 s at every frequency.
 * Apply the solved displacement field and keep the reference camera fixed. */
export function ModeShape({ out, t, first = 0, onSelect }: Props) {
  const m = out.summary
  const [index, select] = useState(first >= 0 && first < m.modes.length ? first : 0)
  const [angle, turn] = useState(0)
  const [playing, play] = useState(false)
  const [cam, move] = useState(camera)
  const [width, measure] = useState(0)
  const [wire, lines] = useState(false)
  const [probe, point] = useState<number>()
  const [component, change] = useState(-1)
  const [amplitude, enlarge] = useState(6)
  const [visible, observe] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<number[] | null>(null)
  const picker = useRef<Picker>(() => undefined)
  const step = useRef(angle)
  step.current = angle
  const mode = m.modes[index]
  const components = [mode.x, mode.y, mode.z]
  const axis = component < 0 ? strongest(components) : component
  const magnitude = axis === 3
  const { wall, length } = useMemo(() => {
    const n = m.nodes
    const xyz = new Float64Array(out.mesh, 56, 3 * n)
    const faces = new Uint32Array(out.mesh, 56 + 24 * n + 16 * m.solidCells, 3 * m.faces)
    const u = out.vectors.subarray(3 * n * index, 3 * n * (index + 1))
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity]
    const wall: Surface = { vertices: [], faces: Array.from(faces), triangular: true, cut: false }
    for (let i = 0; i < n; i++) {
      const p: Point = [0, 0, 0],
        v: Point = [0, 0, 0]
      for (let a = 0; a < 3; a++) {
        p[a] = xyz[3 * i + a]
        lo[a] = Math.min(lo[a], p[a])
        hi[a] = Math.max(hi[a], p[a])
        v[a] = u[3 * i + a] / mode.peak
      }
      wall.vertices.push({ p, u: v, v: magnitude ? Math.hypot(...v) : v[axis], clamp: false })
    }
    return { wall, length: Math.max(...hi.map((x, i) => x - lo[i])) }
  }, [out, index, m, mode.peak, axis, magnitude])
  useEffect(() => {
    const c = canvas.current!
    const resize = new ResizeObserver(() => measure(c.clientWidth))
    const observer = new IntersectionObserver(([e]) => observe(e.isIntersecting))
    resize.observe(c)
    observer.observe(c)
    return () => {
      resize.disconnect()
      observer.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!playing || !visible) return
    let request = 0,
      prev = 0
    const start = performance.now()
    const phase = step.current
    function tick(now: number) {
      if (now - prev >= 39) {
        turn((phase + (now - start) * 0.12) % 360)
        prev = now
      }
      request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [playing, visible])
  useEffect(() => {
    if (width < 1 || !visible) return
    const c = canvas.current!
    const ratio = Math.min(devicePixelRatio, playing ? 1.1 : 2)
    const w = Math.round(c.clientWidth * ratio)
    const h = Math.round(c.clientHeight * ratio)
    if (w !== c.width) c.width = w
    if (h !== c.height) c.height = h
    const gain = ((length * amplitude) / 100) * Math.cos((angle * Math.PI) / 180)
    picker.current = paintSurface(
      c.getContext('2d')!,
      null,
      wall,
      magnitude ? 'movement' : 'section',
      cam,
      gain,
      wire,
      false,
      ratio,
      [],
      [magnitude ? 0 : -1, 1],
      0.09 * length,
    )
    point(undefined)
  }, [angle, playing, width, visible, cam, wire, length, wall, magnitude, amplitude])
  const help = t(
    '振動形。ドラッグまたは矢印キーで回転',
    'Mode shape. Drag or use arrow keys to rotate',
  )
  return (
    <div className="mv-result" data-modes-result={index + 1}>
      <div className="mv-options" role="group" aria-label={t('固有振動数', 'Natural frequencies')}>
        {m.modes.map((r, i) => (
          <button
            key={i}
            type="button"
            data-mode-number={i + 1}
            aria-pressed={i === index}
            onClick={() => {
              select(i)
              onSelect(i)
              change(-1)
              play(false)
              turn(0)
            }}
          >
            <span>
              {t(i + 1 + '次', 'Mode ' + (i + 1))} · {axes[strongest([r.x, r.y, r.z])]}
            </span>
            <b>{fmt(r.hz, 3)} Hz</b>
          </button>
        ))}
      </div>
      <div className="mv-stage">
        <div className="mv-hud">
          <span>
            {t('周期', 'Period')} {fmt(1000 / mode.hz, 3)} ms
          </span>
          <label>
            <input type="checkbox" checked={wire} onChange={(e) => lines(e.target.checked)} />
            {t('格子', 'Mesh')}
          </label>
          <button
            type="button"
            aria-label={t('視点を戻す', 'Reset camera')}
            onClick={() => move(camera)}
          >
            <RotateCcw size={14} />
          </button>
        </div>
        <canvas
          tabIndex={0}
          aria-label={help}
          title={help}
          ref={canvas}
          data-mode-canvas
          onKeyDown={(e) => {
            if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            move({
              ...cam,
              yaw: cam.yaw + (e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0),
              pitch: Math.max(
                -88,
                Math.min(
                  88,
                  cam.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
                ),
              ),
            })
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = [e.clientX, e.clientY, cam.yaw, cam.pitch]
            point(picker.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
          }}
          onPointerMove={(e) => {
            if (!drag.current)
              return point(picker.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
            const [x, y, yaw, pitch] = drag.current
            move({
              ...cam,
              yaw: yaw + (e.clientX - x) * 0.5,
              pitch: Math.max(-88, Math.min(88, pitch + (e.clientY - y) * 0.5)),
            })
          }}
          onPointerLeave={() => point(undefined)}
          onLostPointerCapture={() => {
            drag.current = null
          }}
        />
        <div className="mv-legend">
          <span>{magnitude ? '0' : '−1'}</span>
          <i
            style={{
              background:
                'linear-gradient(to right,' +
                colors[magnitude ? 'movement' : 'section'].join(',') +
                ')',
            }}
          />
          <span>+1</span>
          <b>{probe === undefined ? (magnitude ? '|u|' : 'u' + axes[axis]) : fmt(probe, 3)}</b>
        </div>
        <div className="mv-time">
          <button
            type="button"
            data-modes-play
            aria-pressed={playing}
            onClick={() => play(!playing)}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}{' '}
            {playing ? t('停止', 'Pause') : t('再生', 'Play')}
          </button>
          <input
            type="range"
            min={0}
            max={360}
            step={1}
            value={Math.round(angle)}
            data-modes-phase
            aria-label={t('振動の位相', 'Phase angle')}
            style={{ '--pct': angle / 3.6 + '%' } as CSSProperties}
            onChange={(e) => {
              play(false)
              turn(e.target.valueAsNumber)
            }}
          />
          <span>{Math.round(angle)}°</span>
        </div>
      </div>
      <div className="mv-rows">
        <label>
          {t('色で示す成分', 'Shape color')}
          <select value={component} onChange={(e) => change(Number(e.target.value))}>
            <option value={-1}>
              {t('主方向', 'Dominant')} · {axes[strongest(components)]}
            </option>
            {axes.map((a, i) => (
              <option key={a} value={i}>
                {a}
              </option>
            ))}
            <option value={3}>{t('大きさ', 'Magnitude')}</option>
          </select>
        </label>
        <label>
          {t('表示上の変位', 'Display motion')}
          <select value={amplitude} onChange={(e) => enlarge(Number(e.target.value))}>
            {[0, 2, 4, 6, 8, 10].map((v) => (
              <option key={v} value={v}>
                {v}% {t('機体寸法', 'of size')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mv-directions">
        {components.map((v, i) => (
          <span key={i}>
            {axes[i]} <b>{fmt(v * 100, 1)}%</b>
          </span>
        ))}
        <span>
          {t('相対残差', 'Residual')} <b>{mode.relative.toExponential(2)}</b>
        </span>
      </div>
      <p>
        {t(
          '割合は運動エネルギーの方向別の内訳です。色は振動形を最大変位で割った値です。再生は1周期3秒で、振幅は見やすいように拡大しています。',
          'Percentages split kinetic energy by axis. Color shows the mode shape divided by its largest displacement. The animation exaggerates motion and takes three seconds per cycle.',
        )}
      </p>
      <div className="mv-exports">
        <button type="button" data-modes-vtk onClick={() => download(modalVtk(out), 'modes.vtk')}>
          <Download size={14} />
          VTK
        </button>
        <button
          type="button"
          data-modes-json
          onClick={() =>
            download(
              new Blob([JSON.stringify(m, null, 2) + '\n'], { type: 'application/json' }),
              'modes.json',
            )
          }
        >
          <Download size={14} />
          JSON
        </button>
        <button
          type="button"
          data-modes-mesh
          onClick={() => download(new Blob([out.mesh]), 'loads.tet')}
        >
          <Download size={14} />
          TET4
        </button>
      </div>
    </div>
  )
}
