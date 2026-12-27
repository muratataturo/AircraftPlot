import { isViscous, viscousCases } from './viscous'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Minus, Plus, RotateCcw, ScanLine, Camera as CameraIcon } from 'lucide-react'
import type { Design, T } from '../types'
import { download } from '../../common'
import { buildSurface, clip, colors, range, type Plot, type Scene } from './surface'
import {
  paintSurface,
  paintSlice,
  sectionIndex,
  type Camera,
  type Picker,
  type Probe,
} from './paint'
import type { Inputs } from './inputs'
import { streamlines } from './streams'
import { flowReference, paintTetSlice, fetchFlow, tetPlane, tetRange, type Flow } from './tetSlice'
import { crmCases, isCRM, type Demo } from './stl'

export const fmt = (n: number, digits = 3) => {
  if (!Number.isFinite(n)) return '—'
  if (n === 0) return '0'
  const v = Math.abs(n)
  if (v >= 1e7 || v < 0.001) return n.toExponential(2)
  return n.toLocaleString('en-US', {
    maximumFractionDigits: v < 0.1 ? Math.max(5, digits) : digits,
  })
}
const initial: Camera = { yaw: -56, pitch: 27, zoom: 1, x: 0, y: 0 }
const units = {
  mesh: '',
  temperature: '°C',
  plastic: '%',
  stress: 'MPa',
  membrane: 'MPa',
  movement: 'mm',
  pressure: 'Cp',
  friction: '|Cf|',
  yplus: 'y⁺',
  section: 'Cp',
  speed: '|u| / U',
}
const label: Record<Plot, [string, string]> = {
  temperature: ['定常温度', 'Temperature'],
  plastic: ['相当塑性ひずみ', 'Plastic strain'],
  mesh: ['全機格子', 'Airframe grid'],
  stress: ['相当応力', 'von Mises'],
  membrane: ['外板応力', 'Skin stress'],
  movement: ['変位', 'Displacement'],
  pressure: ['表面圧力', 'Surface pressure'],
  friction: ['壁面摩擦', 'Skin friction'],
  yplus: ['壁面距離 y⁺', 'Wall y⁺'],
  speed: ['流速断面', 'Speed slice'],
  section: ['圧力断面', 'Pressure slice'],
}
export function Figure({
  scene,
  d,
  settings,
  t,
  id,
  triangles,
  demo,
  localFlow,
  onPlot,
  maxMovement,
  startPlot,
}: {
  startPlot?: Plot
  maxMovement?: number
  onPlot?: (plot: Plot) => void
  demo?: Demo
  localFlow?: import('./fieldImport').LocalField
  triangles?: Float64Array
  scene: Scene
  d: Design
  settings: Inputs
  t: T
  id: string
}) {
  const { stats, fields } = scene
  const external = fields.SurfaceCp ? (localFlow?.spec ?? flowReference(demo)) : undefined
  const [volume, setVolume] = useState<Flow>()
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  const tab = (k: Plot) =>
    k === 'temperature' && fields.NodeTemp && !fields.HeatSource
      ? t('時刻の温度', 'Temperature at snapshot')
      : k === 'stress' && fields.SkinMises
        ? t('内部応力', 'Core stress')
        : k === 'speed' && external
          ? t('マッハ数断面', 'Mach slice')
          : t(...label[k])
  const available: Plot[] = []
  if (fields.Temperature) available.push('temperature')
  if (fields.Plastic) available.push('plastic')
  if (fields.SkinMises) available.push('membrane')
  if (fields.Disp) available.push('stress', 'movement')
  if (fields.SurfaceCp) available.push('pressure')
  if (fields.Tractions) available.push('friction', 'yplus')
  if (fields.Flow) available.push('pressure')
  if (fields.Flow || external) available.push('speed', 'section')
  if (!available.length) available.push('mesh')
  const [focus, select] = useState<Plot>(() => {
    const query = startPlot ?? new URLSearchParams(window.location.search).get('plot')
    const requested = query === 'mach' && external ? 'speed' : (query as Plot)
    if (fields.SurfaceCp && !fields.Disp && !available.includes(requested)) {
      // The incoming FEM fields are selectable after the pressure preview.
      return requested === 'movement' ||
        requested === 'plastic' ||
        requested === 'membrane' ||
        requested === 'temperature'
        ? requested
        : 'stress'
    }
    return available.includes(requested)
      ? requested
      : fields.Temperature
        ? 'temperature'
        : fields.Plastic
          ? 'plastic'
          : fields.Disp
            ? 'stress'
            : fields.Flow
              ? 'speed'
              : 'mesh'
  })
  const plot = available.includes(focus) ? focus : available[0]
  useEffect(() => {
    onPlot?.(plot)
  }, [onPlot, plot])
  const solid =
    plot === 'membrane' || plot === 'plastic' || plot === 'stress' || plot === 'movement'
  const section = plot === 'speed' || plot === 'section'
  const wall = !!fields.SurfaceCp && ['friction', 'yplus', 'pressure'].includes(plot)
  const source = section ? external : undefined
  const flow = source && localFlow ? localFlow : volume?.spec === source ? volume : undefined
  useEffect(() => {
    if (!source || flow) return
    const controller = new AbortController()
    const { signal } = controller
    setError(false)
    void fetchFlow(source, signal)
      .then((next) => {
        if (!signal.aborted) setVolume(next)
      })
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [source, flow, attempt])
  const [camera, move] = useState(initial)
  const [grid, showGrid] = useState(false)
  const [sliceGrid, showSliceGrid] = useState(false)
  const [left, half] = useState(false)
  const [hold, showHold] = useState(false)
  const [streams, trace] = useState(true)
  const lines = useMemo(
    () => (fields.Flow && streams && plot === 'pressure' ? streamlines(scene) : []),
    [scene, streams, plot],
  )
  const [exaggerated, magnify] = useState(true)
  const transport = isCRM(demo) || isViscous(demo)
  const [contrast, setContrast] = useState(false)
  const [percentile, setPercentile] = useState(false)
  const [frictionScale, setFrictionScale] = useState(true)
  const cf99 = useMemo(() => {
    const a = fields.Tractions
    if (!a || !a.length) return 0
    const vals = Float64Array.from({ length: a.length / 9 }, (_, i) => a[i * 9 + 7]).sort()
    return vals[Math.ceil(vals.length * 0.99) - 1]
  }, [fields.Tractions])
  const p99Limit =
    plot === 'friction'
      ? cf99
      : plot === 'membrane'
        ? stats.skinP99MPa
        : plot === 'stress'
          ? stats.misesP99MPa
          : 0
  const p99 = p99Limit > 0 && (plot === 'friction' ? frictionScale : percentile)
  const [sonic, setSonic] = useState(true)
  const [plane, orient] = useState(0),
    [percent, position] = useState(transport && external ? 67 : 50),
    [arrows, showArrows] = useState(true)
  const [probe, point] = useState<Probe>()
  const [size, resize] = useState<[number, number, number]>([640, 360, 1])
  const gridOnly = !fields.Tets && !wall && (triangles?.length ?? 0) > 300000
  const mesh = grid || gridOnly || plot === 'mesh'
  const ref = useRef<HTMLCanvasElement>(null)
  const pick = useRef<Picker>(() => undefined)
  const drag = useRef<{
    px: number
    py: number
    pan: boolean
    camera: Camera
  } | null>(null)
  const surf = useMemo(
    () =>
      section
        ? null
        : buildSurface(scene, d, plot, mesh, left, settings.blades === 'fixed', triangles),
    [scene, d, plot, mesh, left, section, settings.blades, triangles],
  )
  const [lo, hi] = useMemo(
    () =>
      source
        ? tetRange(source, plot === 'speed', contrast)
        : p99
          ? [0, p99Limit]
          : range(scene, plot),
    [scene, plot, source, contrast, p99, p99Limit],
  )
  const slice = source ? tetPlane(source, plane, percent) : sectionIndex(scene, plane, percent)
  const unit = external && plot === 'speed' ? 'Mach' : units[plot]
  const factor =
    solid && exaggerated
      ? clip(
          Math.round(
            (0.06 * stats.extent * 1000) / Math.max(maxMovement ?? stats.maxDispMm, 1e-12),
          ),
          1,
          1000000,
        )
      : 1
  const zoom = (r: number) => move((v) => ({ ...v, zoom: clip(v.zoom * r, 0.38, 6) }))
  const reset = () => {
    move(initial)
    point(undefined)
  }
  useEffect(() => {
    const canvas = ref.current!
    const listener = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect
      if (width > 1 && height > 1)
        resize([width, height, Math.min(2, Math.max(1.6, window.devicePixelRatio || 1))])
    })
    listener.observe(canvas)
    return () => listener.disconnect()
  }, [])
  useEffect(() => {
    const c = ref.current!,
      ctx = c.getContext('2d')
    if (!ctx) return
    delete c.dataset.drawn
    if (source && !flow) {
      pick.current = () => undefined
      ctx.clearRect(0, 0, c.width, c.height)
      return
    }
    let active = true
    const h = requestAnimationFrame(() => {
      if (!active) return
      const [w, h, r] = size
      c.width = Math.max(1, Math.round(w * r))
      c.height = Math.max(1, Math.round(h * r))
      pick.current = surf
        ? paintSurface(ctx, scene, surf, plot, camera, factor, mesh, hold && solid, r, lines, [
            lo,
            hi,
          ])
        : flow
          ? paintTetSlice(
              ctx,
              flow,
              plot === 'speed',
              plane,
              percent,
              camera,
              arrows,
              r,
              sliceGrid,
              contrast,
              sonic,
            )
          : paintSlice(ctx, scene, plot, plane, percent, camera, arrows, r)
      c.dataset.drawn = plot
    })
    return () => {
      active = false
      cancelAnimationFrame(h)
    }
  }, [
    scene,
    plot,
    camera,
    plane,
    percent,
    arrows,
    size,
    factor,
    surf,
    mesh,
    hold,
    solid,
    lines,
    source,
    flow,
    sliceGrid,
    contrast,
    sonic,
    lo,
    hi,
  ])
  const describe = (x: number, y: number) => {
    const rect = ref.current!.getBoundingClientRect()
    point(pick.current(x - rect.x, y - rect.y))
  }
  const minLabel = (source && contrast ? '≤ ' : '') + fmt(lo)
  const maxLabel = ((source && contrast) || p99 ? '≥ ' : '') + fmt(hi)
  const png = () => {
    const c = ref.current!,
      out = document.createElement('canvas')
    out.width = c.width
    out.height = c.height + 130
    const ctx = out.getContext('2d')!
    ctx.fillStyle = '#102135'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(c, 0, 54)
    ctx.fillStyle = '#edf6fe'
    ctx.font = 'bold 18px system-ui'
    ctx.fillText(
      id +
        '  /  ' +
        (source && plot === 'speed' ? 'Mach slice' : label[plot][1]) +
        (external
          ? '   ·   M ' +
            external.mach +
            (external.cellType === 'HEX8' || external.cellType === 'TET4+PRISM6'
              ? ' RANS · SA' + (external.halfDomain ? '' : ' · β ' + settings.sideslip + '°')
              : demo === 'bwb35' || (isCRM(demo) && crmCases[demo].muscl)
                ? ' MUSCL'
                : ' Roe 1')
          : '') +
        (source && plot === 'speed' && source.maxMach > 1 && sonic ? '   ·   M = 1 contour' : '') +
        (source
          ? '   ·   ' + slice.axis + '=' + fmt(slice.metres) + ' m'
          : fields.Tets
            ? '   ·   TET4' +
              (fields.SkinMises ? ' + ' + settings.skinThicknessMm + ' mm TRI3' : '') +
              '   ·   ' +
              fmt(settings.pressurePa * (solid ? stats.loadFactor : 1), 2) +
              ' Pa'
            : '   ·   N=' + settings.resolution) +
        (solid
          ? '  ·  step ' +
            stats.step +
            ' · ' +
            fmt(100 * stats.loadFactor, 2) +
            '% · displacement ×' +
            factor
          : ''),
      20,
      32,
      c.width - 40,
    )
    const grad = ctx.createLinearGradient(20, 0, c.width - 20, 0)
    colors[plot].forEach((color, i) => grad.addColorStop(i / (colors[plot].length - 1), color))
    ctx.fillStyle = grad
    ctx.fillRect(20, c.height + 60, c.width - 40, 10)
    ctx.fillStyle = '#edf6fe'
    ctx.font = '15px system-ui'
    ctx.fillText(minLabel + ' ' + unit, 20, c.height + 96)
    ctx.textAlign = 'right'
    ctx.fillText(maxLabel + ' ' + unit, c.width - 20, c.height + 96)
    out.toBlob((blob) => {
      if (blob) download(blob, id + '-' + plot + '.png')
    })
  }
  return (
    <div className="vl-figure" data-plot={plot}>
      <div className="vl-fig-head">
        <div className="vl-plot-tabs" role="group" aria-label={t('表示量', 'Field')}>
          {available.map((k) => (
            <button
              key={k}
              type="button"
              data-plot-tab={k}
              aria-pressed={plot === k}
              onClick={() => {
                select(k)
                reset()
              }}
            >
              {tab(k)}
            </button>
          ))}
        </div>
        <div className="vl-fig-tools">
          <button
            title={t('縮小', 'Zoom out')}
            aria-label={t('縮小', 'Zoom out')}
            onClick={() => zoom(0.8)}
          >
            <Minus />
          </button>
          <button
            title={t('拡大', 'Zoom in')}
            aria-label={t('拡大', 'Zoom in')}
            onClick={() => zoom(1.25)}
          >
            <Plus />
          </button>
          <button
            title={t('視点を戻す', 'Reset view')}
            aria-label={t('視点を戻す', 'Reset view')}
            onClick={reset}
          >
            <RotateCcw />
          </button>
          {plot !== 'mesh' && (
            <button
              title={t('画像で保存', 'Export PNG')}
              aria-label={t('画像で保存', 'Export PNG')}
              disabled={!!source && !flow}
              onClick={png}
            >
              <CameraIcon />
            </button>
          )}
        </div>
      </div>
      <div
        className="vl-view"
        data-cfd-slice={source ? (flow ? 'ready' : error ? 'error' : 'loading') : undefined}
      >
        <canvas
          ref={ref}
          role="img"
          tabIndex={0}
          aria-label={
            tab(plot) +
            ' · ' +
            (section
              ? t('矢印キーで断面を移動', 'Change slice with arrow keys')
              : t('矢印キーで回転', 'Rotate with arrow keys'))
          }
          onKeyDown={(e) => {
            const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
              dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
            if (dx || dy) {
              e.preventDefault()
              if (section) {
                point(undefined)
                position((n) => clip(n + dx + dy, 0, 100))
              } else
                move((v) => ({
                  ...v,
                  yaw: v.yaw + dx * 10,
                  pitch: clip(v.pitch + dy * 10, -90, 90),
                }))
            }
            if (e.key === 'Home') reset()
            if (e.key === '+' || e.key === '=') zoom(1.25)
            if (e.key === '-') zoom(0.8)
          }}
          onPointerDown={(e) => {
            drag.current = {
              px: e.clientX,
              py: e.clientY,
              camera,
              pan: section || e.shiftKey,
            }
            e.currentTarget.setPointerCapture(e.pointerId)
            describe(e.clientX, e.clientY)
          }}
          onPointerMove={(e) => {
            const init = drag.current
            if (!init) {
              describe(e.clientX, e.clientY)
              return
            }
            const dx = e.clientX - init.px,
              dy = e.clientY - init.py,
              m = init.camera
            if (Math.hypot(dx, dy) > 3) point(undefined)
            move(
              init.pan
                ? {
                    ...m,
                    x: clip(m.x + dx / size[0], -0.75, 0.75),
                    y: clip(m.y + dy / size[1], -0.75, 0.75),
                  }
                : {
                    ...m,
                    yaw: m.yaw + dx * 0.55,
                    pitch: clip(m.pitch + dy * 0.55, -90, 90),
                  },
            )
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerLeave={() => {
            if (!drag.current) point(undefined)
          }}
        />
        {source && !flow && (
          <div className="vl-flow-status" role="status">
            {error ? (
              <button onClick={() => retry((n) => n + 1)}>
                {t('流れ場を取得できませんでした。再試行', 'Could not load the flow field. Retry')}
              </button>
            ) : (
              t('SU2 の流れ場を読み込み中…', 'Loading SU2 flow field…')
            )}
          </div>
        )}
        {probe && plot !== 'mesh' && (
          <div className="vl-probe">
            <b>{probe.solid ? t('固体', 'Solid') : fmt(probe.value, 5) + ' ' + unit}</b> ·{' '}
            {probe.position.map((x) => fmt(x, 2)).join(', ')} m
          </div>
        )}
        <span className="vl-mark">
          {section
            ? (source ? 'SU2 · M ' + source.mach + ' · ' : '') +
              slice.axis +
              ' = ' +
              fmt(slice.metres) +
              ' m'
            : plot === 'membrane'
              ? (mesh ? 'TRI3' : t('外板 · 面積平均', 'Skin · area average')) +
                ' · ' +
                settings.skinThicknessMm +
                ' mm'
              : wall
                ? fields.Tractions
                  ? t('RANS · 構造面への補間値', 'RANS · projected to skin')
                  : stats.solverLocal
                    ? t('Euler 3Dの圧力', 'Euler 3D pressure')
                    : t('SU2の圧力', 'SU2 pressure')
                : mesh
                  ? t('計算格子', 'Solution grid')
                  : fields.Tets
                    ? t('四面体の表面', 'TET4 surface')
                    : t('外形に補間', 'Interpolated skin')}
          {solid &&
            fields.SurfaceCp &&
            ' · q × λ = ' + fmt(settings.pressurePa * stats.loadFactor, 1) + ' Pa'}
          {solid &&
            stats.step > 0 &&
            (settings.steps > 1 || settings.cycle === 'unload') &&
            ' · ' + t('段階 ', 'Step ') + stats.step}
          {fields.Flow &&
            plot === 'pressure' &&
            streams &&
            ' · ' + lines.length + ' ' + t('流線', 'lines')}
        </span>
      </div>
      {plot !== 'mesh' && (
        <div className="vl-bar">
          <b>{minLabel}</b>
          <span
            style={{
              background: 'linear-gradient(90deg,' + colors[plot].join(',') + ')',
            }}
          />
          <b>
            {maxLabel} {unit}
          </b>
        </div>
      )}
      {section ? (
        <div className="vl-draw-tools">
          <select
            aria-label={t('断面の向き', 'Plane')}
            value={plane}
            onChange={(e) => {
              orient(+e.target.value)
              if (source) position(+e.target.value === 0 && transport ? 67 : 50)
              reset()
            }}
          >
            <option value={0}>XZ · {t('側面', 'Side')}</option>
            <option value={1}>XY · {t('上面', 'Plan')}</option>
            <option value={2}>YZ · {t('正面', 'Front')}</option>
          </select>
          <input
            type="range"
            aria-label={t('断面の位置', 'Slice position')}
            min={0}
            max={100}
            style={{ '--pct': percent + '%' } as CSSProperties}
            value={percent}
            onChange={(e) => {
              position(+e.target.value)
              point(undefined)
            }}
          />
          {source && transport && plane === 0 && (
            <select
              data-cfd-station
              aria-label={t('切断位置の例', 'Section presets')}
              value={[20, 33, 50, 67, 80].includes(percent) ? percent : -1}
              onChange={(e) => {
                position(+e.target.value)
                reset()
              }}
            >
              <option value={-1} disabled>
                {t('任意位置', 'Custom')}
              </option>
              <option value={20}>{t('左外翼', 'Left outer wing')}</option>
              <option value={33}>
                {source.cellType === 'HEX8' ||
                (isViscous(demo) && viscousCases[demo].geometry !== 'vertical')
                  ? t('左内翼', 'Left inner wing')
                  : t('左ナセル', 'Left nacelle')}
              </option>
              <option value={50}>{t('胴体中心', 'Centerline')}</option>
              <option value={67}>
                {source.cellType === 'HEX8' ||
                (isViscous(demo) && viscousCases[demo].geometry !== 'vertical')
                  ? t('右内翼', 'Right inner wing')
                  : t('右ナセル', 'Right nacelle')}
              </option>
              <option value={80}>{t('右外翼', 'Right outer wing')}</option>
            </select>
          )}
          {source && plot === 'speed' && source.maxMach > 1 && (
            <button
              data-sonic-line
              title={t('等マッハ線 M = 1', 'Sonic contour at Mach 1')}
              aria-pressed={sonic}
              onClick={() => setSonic(!sonic)}
            >
              M = 1
            </button>
          )}
          {source && (
            <button
              aria-pressed={contrast}
              data-slice-contrast
              onClick={() => setContrast(!contrast)}
            >
              {t('主流付近を強調', 'Near freestream')}
            </button>
          )}
          {source && (
            <button
              aria-pressed={sliceGrid}
              data-slice-grid
              onClick={() => showSliceGrid(!sliceGrid)}
            >
              <ScanLine />
              {t('要素', 'Elements')}
            </button>
          )}
          <button aria-pressed={arrows} onClick={() => showArrows(!arrows)}>
            {t('速度ベクトル', 'Vectors')}
          </button>
          {source?.meshUrl || source?.compressed ? (
            <button
              data-external-flow
              disabled={!flow?.vtk}
              onClick={() =>
                flow?.vtk &&
                download(
                  new Blob([flow.vtk], { type: 'application/octet-stream' }),
                  (demo ?? 'local') + '-flow.vtk',
                )
              }
            >
              CFD · VTK
            </button>
          ) : (
            source && (
              <a data-external-flow href={source.url} download={demo + '-flow.vtk'}>
                CFD · VTK
              </a>
            )
          )}
        </div>
      ) : (
        <div className="vl-draw-tools">
          <button
            aria-pressed={mesh}
            data-display-grid
            disabled={gridOnly || plot === 'mesh'}
            onClick={() => {
              showGrid(!grid)
              point(undefined)
            }}
          >
            <ScanLine />
            {t('要素', 'Elements')}
          </button>
          {fields.Flow && plot === 'pressure' && (
            <button data-streams aria-pressed={streams} onClick={() => trace(!streams)}>
              {t('3D流線', 'Streamlines')}
            </button>
          )}
          {mesh && !wall && (
            <button aria-pressed={left} onClick={() => half(!left)}>
              {t('半断面', 'Half cut')}
            </button>
          )}
          {p99Limit > 0 && (
            <button
              data-stress-scale={plot === 'friction' ? undefined : ''}
              data-friction-scale={plot === 'friction' ? '' : undefined}
              aria-pressed={p99}
              onClick={() => (plot === 'friction' ? setFrictionScale(!p99) : setPercentile(!p99))}
            >
              {t('色上限をP99に', 'P99 color limit')}
            </button>
          )}
          {solid && (
            <>
              {settings.support === 'clamp' && (
                <button aria-pressed={hold} onClick={() => showHold(!hold)}>
                  {t('支持部', 'Supports')}
                </button>
              )}
              <button aria-pressed={exaggerated} onClick={() => magnify(!exaggerated)}>
                {t('変位', 'Deform')} ×{fmt(factor)}
              </button>
            </>
          )}
          <button className="vl-cam" onClick={() => move({ ...initial, yaw: 0, pitch: 90 })}>
            {t('上', 'Top')}
          </button>
          <button onClick={() => move({ ...initial, yaw: 0, pitch: 0 })}>{t('横', 'Side')}</button>
          <button onClick={() => move({ ...initial, yaw: -90, pitch: 0 })}>
            {t('前', 'Front')}
          </button>
        </div>
      )}
    </div>
  )
}
