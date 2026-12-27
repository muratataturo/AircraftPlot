import { useState, useMemo, useEffect, useRef, type CSSProperties } from 'react'
import { RotateCcw, Play, Pause } from 'lucide-react'
import { type Translator } from '../../../common'
import { colors } from '../surface'
import { paintSurface, type Picker } from '../paint'
import { scene, type Results, type Coordinates } from './data'

type Props = { t: Translator; data: Results; air: boolean; u?: Coordinates; frequency: number }
const view = { yaw: 39, pitch: 42, x: 0, y: 0, zoom: 1.09 }
const constrain = (a: number) => Math.min(89, Math.max(-89, a))

export function Wing({ t, data, air, u, frequency }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    pick = useRef<Picker>(() => undefined)
  const drag = useRef<number[]>([])
  const [cam, turn] = useState(view)
  const [visible, watch] = useState(false)
  const [angle, setAngle] = useState(0)
  const start = useRef(0)
  const [wire, draw] = useState(air)
  const [play, run] = useState(false)
  const [value, probe] = useState<number>()
  const [size, resize] = useState(0)
  const { surface, frame, peak } = useMemo(() => scene(data, u, air), [data, u, air])
  const unit = air ? 'Pa' : 'mm'
  const name = air ? t('パネルの圧力差', 'Panel pressure jump') : t('上下変位', 'Vertical motion')
  const scale = air ? 0 : 2.4
  const change = (phase: number) => {
    start.current = phase
    setAngle(phase)
  }
  useEffect(() => {
    const c = canvas.current!
    const ob = new IntersectionObserver(([v]) => watch(v.isIntersecting))
    const re = new ResizeObserver(() => resize(c.clientWidth))
    ob.observe(c)
    re.observe(c)
    return () => {
      ob.disconnect()
      re.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!play || !visible) return
    const phase = start.current,
      t0 = performance.now()
    let req = 0,
      prev = 0
    const update = (now: number) => {
      if (now - prev >= 49) {
        change((phase + 0.09 * (now - t0)) % 360)
        prev = now
      }
      req = requestAnimationFrame(update)
    }
    req = requestAnimationFrame(update)
    return () => cancelAnimationFrame(req)
  }, [play, visible])
  useEffect(() => {
    if (!visible || size < 1) return
    const c = canvas.current!,
      ratio = Math.min(devicePixelRatio, play ? 1.2 : 2)
    const w = Math.round(c.clientWidth * ratio),
      h = Math.round(c.clientHeight * ratio)
    if (w !== c.width) c.width = w
    if (h !== c.height) c.height = h
    const theta = (angle * Math.PI) / 180
    frame(Math.cos(theta), Math.sin(theta))
    pick.current = paintSurface(
      c.getContext('2d')!,
      null,
      surface,
      'section',
      size < 340 ? { ...cam, y: -0.06, zoom: 1.03 } : cam,
      scale,
      wire,
      false,
      ratio,
      [],
      [-peak, peak],
      air ? 0.25 : 1.7,
    )
    probe(undefined)
  }, [cam, frame, surface, angle, size, visible, play, wire, air, peak, scale])
  const help = t('ドラッグか矢印キーで回転', 'Drag or use arrow keys to rotate')
  return (
    <div className="fl-stage" data-wing-field={air ? 'pressure' : 'mode'}>
      <div className="fl-top">
        <span>
          {name} · {unit}
        </span>
        <button type="button" onClick={() => draw(!wire)} aria-pressed={wire}>
          {t('格子', 'Mesh')}
        </button>
        <button
          type="button"
          onClick={() => turn(view)}
          aria-label={t('視点を戻す', 'Reset camera')}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <canvas
        ref={canvas}
        tabIndex={0}
        title={help}
        aria-label={name + ' · ' + help}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          turn({
            ...cam,
            yaw: cam.yaw + (e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0),
            pitch: constrain(
              cam.pitch + (e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0),
            ),
          })
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = [e.clientX, e.clientY, cam.yaw, cam.pitch]
          probe(pick.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
        }}
        onPointerMove={(e) => {
          if (!drag.current.length)
            return probe(pick.current(e.nativeEvent.offsetX, e.nativeEvent.offsetY)?.value)
          const [x, y, a, b] = drag.current
          turn({
            ...cam,
            yaw: a + (e.clientX - x) * 0.5,
            pitch: constrain(b + (e.clientY - y) * 0.5),
          })
        }}
        onPointerLeave={() => probe(undefined)}
        onLostPointerCapture={() => {
          drag.current = []
        }}
      />
      <div className="fl-key">
        <span>−{+peak.toFixed(1)}</span>
        <i style={{ background: 'linear-gradient(to right,' + colors.section.join(',') + ')' }} />
        <span>+{+peak.toFixed(1)}</span>
        <span>
          {value === undefined ? frequency.toFixed(3) + ' Hz' : value.toFixed(3) + ' ' + unit}
        </span>
      </div>
      <div className="fl-phase">
        <button
          type="button"
          data-wing-play
          aria-pressed={play}
          aria-label={play ? t('一時停止', 'Pause') : t('位相を再生', 'Play phase')}
          onClick={() => run(!play)}
        >
          {play ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <input
          type="range"
          style={{ '--pct': (100 * angle) / 360 + '%' } as CSSProperties}
          aria-label={t('振動の位相', 'Oscillation phase')}
          min="0"
          max="360"
          value={Math.round(angle)}
          onChange={(e) => {
            run(false)
            change(+e.target.value)
          }}
        />
        <span>{Math.round(angle)}°</span>
      </div>
      <div className="fl-caption">
        {air
          ? t('変位振幅1 mmでの圧力差', 'Pressure for 1 mm peak motion')
          : t('振幅を1 mmに正規化、変形は2,400倍', '1 mm peak motion · shape enlarged 2,400×')}{' '}
        · {t('1周期を4秒で表示', '4 s per display cycle')}
      </div>
    </div>
  )
}
