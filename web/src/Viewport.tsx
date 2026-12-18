import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
  type KeyboardEvent,
} from 'react'
import {
  Axis3D,
  Box,
  BoxSelect,
  CircleDot,
  Dot,
  Grid3x3,
  Maximize2,
  Minimize2,
  Minus,
  Move3d,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  Scan,
} from 'lucide-react'
import { clamp, IconButton, type Translator } from './common'
import { camera, cameraPresets, captions, type Camera, type Display, type Settings } from './model'
import { background, makeShadow, markings, projection } from './project'
import { Renderer } from './render'

type Props = {
  t: Translator
  s: Settings
  parts: Display[]
  update: (changes: Partial<Settings>) => void
  fullscreen: boolean
  expand: () => void
  compact?: boolean
  failed: boolean
  retry: () => void
}

type Point = { x: number; y: number }
function distance([a, b]: Point[]) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
const labels = {
  iso: ['立体', '3D'],
  top: ['上面', 'Top'],
  side: ['側面', 'Side'],
  front: ['正面', 'Front'],
} as const

export function Viewport({
  t,
  s,
  parts,
  update,
  fullscreen,
  expand,
  failed,
  retry,
  compact,
}: Props) {
  const holder = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLCanvasElement>(null)
  const back = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<Renderer | null>(null)
  const pointers = useRef(new Map<number, Point>())
  const [size, setSize] = useState([0, 0])
  const [auto, setAuto] = useState(false)
  const [moving, setMoving] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [w, h] = size
  const { cam } = s
  const active = useMemo(() => parts.filter((p) => !s.hidden.includes(p.group)), [parts, s.hidden])
  const projectionInfo = useMemo(
    () => (active.length && w && h ? projection(active, cam, w, h) : null),
    [active, cam, w, h],
  )
  const shadow = useMemo(
    () =>
      active.length && s.mode === 'solid' && !s.explode
        ? makeShadow(active, s.values.length)
        : null,
    [active, s.mode, s.explode, s.values.length],
  )
  const camRef = useRef(cam)
  camRef.current = cam
  function move(next: Partial<Camera>) {
    const c = { ...camRef.current, ...next }
    c.yaw = c.yaw % 360
    c.pitch = clamp(c.pitch, -90, 90)
    c.zoom = clamp(c.zoom, 0.4, 6)
    c.panX = clamp(c.panX, -1, 1)
    c.panY = clamp(c.panY, -1, 1)
    camRef.current = c
    update({ cam: c })
  }
  function orient(key = 'iso') {
    setAuto(false)
    move(camera(key))
  }
  useEffect(() => {
    const elem = holder.current!
    const obs = new ResizeObserver(() => setSize([elem.clientWidth, elem.clientHeight]))
    obs.observe(elem)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      move({ zoom: camRef.current.zoom * Math.exp(-clamp(e.deltaY, -120, 120) * 0.0018) })
    }
    elem.addEventListener('wheel', wheel, { passive: false })
    return () => {
      obs.disconnect()
      elem.removeEventListener('wheel', wheel)
    }
  }, [update])
  useLayoutEffect(() => {
    const canvas = main.current!
    const restore = () => setEpoch((e) => e + 1)
    const lost = (e: Event) => e.preventDefault()
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restore)
    renderer.current = new Renderer(canvas)
    return () => {
      canvas.removeEventListener('webglcontextrestored', restore)
      canvas.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
    }
  }, [epoch])
  useLayoutEffect(() => {
    if (!projectionInfo || !renderer.current) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    background(back.current!, projectionInfo, s.values.length, s.dark, s.grid, shadow, dpr)
    renderer.current.render(parts, s, projectionInfo, dpr)
    markings(
      overlay.current!,
      projectionInfo,
      s.values.length,
      active,
      s.dims && !s.explode,
      s.dark,
      dpr,
    )
  }, [projectionInfo, parts, shadow, s, epoch])
  useEffect(() => {
    if (!auto) return
    let frame: number,
      prev = performance.now()
    function turn(now: number) {
      move({ yaw: camRef.current.yaw + Math.min(now - prev, 80) * 0.014 })
      prev = now
      frame = requestAnimationFrame(turn)
    }
    frame = requestAnimationFrame(turn)
    return () => cancelAnimationFrame(frame)
  }, [auto, update])

  function down(e: RPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button,a')) return
    setAuto(false)
    setMoving(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  function drag(e: RPointerEvent<HTMLDivElement>) {
    const map = pointers.current,
      last = map.get(e.pointerId)
    if (!last) return
    const before = Array.from(map.values())
    map.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const dx = e.clientX - last.x,
      dy = e.clientY - last.y,
      c = camRef.current
    if (map.size === 2) {
      const ratio = distance(Array.from(map.values())) / Math.max(1, distance(before))
      move({ zoom: c.zoom * ratio, panX: c.panX + (dx / w) * 0.5, panY: c.panY + (dy / h) * 0.5 })
    } else if (e.shiftKey || e.buttons > 1) {
      move({ panX: c.panX + dx / w, panY: c.panY + dy / h })
    } else {
      move({ yaw: c.yaw - dx * 0.34, pitch: c.pitch + dy * 0.34 })
    }
  }
  function up(e: RPointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId)
    if (!pointers.current.size) setMoving(false)
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    switch (e.key) {
      case 'ArrowLeft':
        move({ yaw: cam.yaw - 5 })
        break
      case 'ArrowRight':
        move({ yaw: cam.yaw + 5 })
        break
      case 'ArrowUp':
        move({ pitch: cam.pitch + 5 })
        break
      case 'ArrowDown':
        move({ pitch: cam.pitch - 5 })
        break
      case '+':
      case '=':
        move({ zoom: cam.zoom * 1.2 })
        break
      case '-':
        move({ zoom: cam.zoom / 1.2 })
        break
      case 'Home':
        orient()
        break
      default:
        return
    }
    setAuto(false)
    e.preventDefault()
  }
  const drone = s.preset === 'drone'
  const ready = !!active.length
  return (
    <section className="viewport" aria-label={t('3Dビューア', '3D viewer')}>
      <div
        className={'scene' + (moving ? ' moving' : '')}
        ref={holder}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => orient()}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onLostPointerCapture={up}
        onPointerCancel={up}
        tabIndex={0}
        role="region"
        onKeyDown={keyboard}
        aria-label={t(
          '矢印キーで回転、＋と−で拡大縮小、Homeで初期位置',
          'Arrow keys to rotate, plus and minus to zoom, Home to reset',
        )}
        data-ready={ready}
      >
        <canvas ref={back} aria-hidden="true" />
        <canvas ref={main} aria-hidden="true" />
        <canvas ref={overlay} aria-hidden="true" />
      </div>
      {!ready && (
        <div role="status" className="loading">
          {failed ? (
            <>
              <p>{t('機体を読み込めませんでした。', 'Could not load this model.')}</p>
              <button className="primary" onClick={retry}>
                {t('再試行', 'Retry')}
              </button>
            </>
          ) : (
            t('モデルを読み込み中…', 'Loading model…')
          )}
        </div>
      )}
      {!compact && (
        <header className="model-name">
          <div className="eyebrow">
            <b />
            {t(captions[s.preset][2], captions[s.preset][3])}
          </div>
          <h1>
            {drone ? 'Hexa' : s.preset === 'a320' ? 'A320' : 'A320 DF'}{' '}
            <span>{drone ? '06' : 'Concept'}</span>
          </h1>
        </header>
      )}
      <div className="mode-bar floating">
        {(
          [
            ['solid', Box, t('ソリッド', 'Solid')],
            ['wire', BoxSelect, t('ワイヤー', 'Wireframe')],
            ['points', CircleDot, t('点群', 'Points')],
          ] as const
        ).map(([mode, Icon, label]) => (
          <button
            key={mode}
            title={label}
            aria-label={label}
            aria-pressed={s.mode === mode}
            onClick={() => update({ mode })}
          >
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="view-actions floating">
        <IconButton
          title={
            fullscreen ? t('元の画面に戻す', 'Exit focus mode') : t('表示を広げる', 'Focus mode')
          }
          onClick={expand}
        >
          {fullscreen ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        <IconButton
          title={t('グリッド', 'Grid')}
          aria-pressed={s.grid}
          onClick={() => update({ grid: !s.grid })}
        >
          <Grid3x3 />
        </IconButton>
        <IconButton
          title={t('寸法を表示', 'Dimensions')}
          aria-pressed={s.dims}
          onClick={() => update({ dims: !s.dims, explode: false })}
        >
          <Ruler />
        </IconButton>
        <IconButton
          title={t('分解表示', 'Exploded view')}
          aria-pressed={s.explode}
          onClick={() => update({ explode: !s.explode, dims: false })}
        >
          <Move3d />
        </IconButton>
      </div>
      <div className="zoom-controls floating">
        <IconButton title={t('拡大', 'Zoom in')} onClick={() => move({ zoom: cam.zoom * 1.2 })}>
          <Plus />
        </IconButton>
        <IconButton
          title={t('画面に合わせる', 'Fit view')}
          onClick={() => move({ zoom: 1, panX: 0, panY: 0 })}
        >
          <Scan />
        </IconButton>
        <IconButton title={t('縮小', 'Zoom out')} onClick={() => move({ zoom: cam.zoom / 1.2 })}>
          <Minus />
        </IconButton>
      </div>
      <div className="cam floating">
        <IconButton
          title={auto ? t('回転を止める', 'Pause rotation') : t('自動回転', 'Auto rotate')}
          aria-pressed={auto}
          onClick={() => setAuto(!auto)}
        >
          {auto ? <Pause /> : <Play />}
        </IconButton>
        <i />
        {Object.entries(cameraPresets).map(([key, [yaw, pitch]]) => (
          <button
            key={key}
            aria-pressed={
              Math.abs((cam.yaw - yaw) % 360) < 0.01 && Math.abs(pitch - cam.pitch) < 0.01
            }
            onClick={() => orient(key)}
          >
            {key === 'iso' && <Axis3D />}
            {t(labels[key as keyof typeof labels][0], labels[key as keyof typeof labels][1])}
          </button>
        ))}
        <i />
        <IconButton title={t('視点を戻す', 'Reset camera')} onClick={() => orient()}>
          <RotateCcw />
        </IconButton>
      </div>
      {projectionInfo && (
        <svg className="gizmo" viewBox="0 0 98 98" aria-hidden="true">
          {['X', 'Y', 'Z'].map((axis, i) => {
            const x = projectionInfo.right[i],
              y = -projectionInfo.up[i]
            return (
              <g key={axis} color={['#d04f57', '#159674', '#3273da'][i]}>
                <line
                  x1="49"
                  y1="49"
                  x2={49 + x * 26}
                  y2={49 + y * 26}
                  stroke="currentColor"
                  strokeWidth={2}
                />
                <circle cx={49 + x * 26} cy={49 + y * 26} r="3" fill="currentColor" />
                <text x={49 + x * 39} y={53 + y * 39} fill="currentColor" textAnchor="middle">
                  {axis}
                </text>
              </g>
            )
          })}
          <circle cx="49" cy="49" r="4" fill="var(--ink)" />
        </svg>
      )}
      <footer className="scene-status">
        <span>
          <Dot /> {ready ? active.reduce((n, p) => n + p.vertices, 0).toLocaleString('en-US') : '—'}{' '}
          {t('頂点', 'vertices')} <i />{' '}
          {ready ? active.reduce((n, p) => n + p.triangles, 0).toLocaleString('en-US') : '—'}{' '}
          {t('面', 'faces')}
        </span>
        <span>
          <Orbit />
          {t('ドラッグで回転', 'Drag to orbit')} <i />{' '}
          {t('Shift＋ドラッグで移動', 'Shift + drag to pan')} <i />{' '}
          {t('スクロールで拡大縮小', 'Scroll to zoom')}
        </span>
      </footer>
    </section>
  )
}
