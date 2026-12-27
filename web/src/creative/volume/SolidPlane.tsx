import { useEffect, useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { csv, download } from '../../common'
import type { T } from '../types'
import type { Result } from './inputs'
import { palette, colors } from './surface'
import { components, dimensions, intersect, planeTable, planeVtk, type Polygon } from './plane'
import { ElementHistory } from './ElementHistory'
import './solidPlane.css'

type Props = {
  id: string
  scene: Result
  result: Result
  initialFraction?: number
  choose?: (index: number) => void
  t: T
}
const axis = 'xyz'
const fmt = (n: number) => Number(n.toPrecision(6)).toString()
const width = 1360,
  height = 568
const coord = [
  [1, 2],
  [0, 2],
  [0, 1],
]

function View({ id, scene, result, choose, t, initialFraction = 0.75 }: Props) {
  const { fields: f, stats: a } = scene
  const [k, axisAt] = useState(1)
  const [fraction, place] = useState(initialFraction)
  const [entry, enter] = useState<string>()
  const [exact, prescribe] = useState<number>()
  const [metric, measure] = useState('mises_MPa')
  const [wire, grid] = useState(true)
  const [focus, select] = useState<number>()
  const [stretch, expand] = useState(1)
  const [zoom, magnify] = useState(1)
  const [absolute, setAbsolute] = useState(false)
  const { lo, hi } = useMemo(() => dimensions(f.Points!), [f.Points])
  const position = exact ?? lo[k] + fraction * (hi[k] - lo[k])
  const rows = useMemo(() => intersect(f, a, k, position), [f, a, k, position])
  const names: [string, string][] = [
    ['mises_MPa', t('ミーゼス応力', 'von Mises')],
    ...(f.Plastic
      ? [['plastic_pct', t('相当塑性ひずみ', 'Plastic strain')] as [string, string]]
      : []),
    ...(f.NodeTemp
      ? ([
          f.HeatSource
            ? ['steady_temperature_C', t('定常温度', 'Steady temperature')]
            : ['temperature_C', t('時刻の温度', 'Temperature at snapshot')],
          ...['x', 'y', 'z'].map((k) => ['q' + k + '_W_m2', t('熱流束 ', 'Heat flux ') + k]),
        ] as [string, string][])
      : []),
    ['uz_mm', t('上向き変位', 'Vertical motion')],
    ['ux_mm', t('前後変位', 'Axial motion')],
    ['uy_mm', t('左右変位', 'Lateral motion')],
    ...(f.Stress ? components.map((c) => ['s' + c + '_MPa', 'σ' + c] as [string, string]) : []),
  ]
  const key = names.some(([s]) => s === metric) ? metric : 'mises_MPa'
  const kind =
    key === 'steady_temperature_C' || key === 'temperature_C'
      ? 'temperature'
      : key === 'mises_MPa'
        ? 'stress'
        : key === 'plastic_pct'
          ? 'plastic'
          : 'section'
  const unit =
    kind === 'temperature'
      ? '°C'
      : key.endsWith('_W_m2')
        ? 'W/m²'
        : key.endsWith('_mm')
          ? 'mm'
          : key.endsWith('_pct')
            ? '%'
            : 'MPa'
  const current = useMemo(() => {
    const value = (r: Polygon) => (kind === 'temperature' ? r.values[key] : Math.abs(r.values[key]))
    let peak = 0,
      area = 0,
      average = 0
    for (let i = 0; i < rows.length; i++) {
      if (value(rows[i]) > value(rows[peak])) peak = i
      area += rows[i].values.area_m2
      average += rows[i].values.area_m2 * rows[i].values[key]
    }
    const top = rows.length ? value(rows[peak]) : 0
    const max =
      absolute && kind === 'temperature'
        ? a.maxC
        : absolute && kind !== 'section'
          ? kind === 'stress'
            ? a.maxMisesMPa
            : a.maxPlasticPct
          : top
    return {
      peak,
      area,
      average: area ? average / area : 0,
      min:
        kind === 'temperature'
          ? absolute
            ? a.minC
            : rows.reduce((v, row) => Math.min(v, value(row)), top)
          : kind === 'section'
            ? -max
            : 0,
      max,
      top,
    }
  }, [rows, a, key, kind, absolute])
  const index = focus != null && focus < rows.length ? focus : current.peak
  const selected = rows[index]
  const [i, j] = coord[k]
  const canvas = useRef<HTMLCanvasElement>(null)
  const { paths, bar, metres } = useMemo(() => {
    if (!rows.length) return { paths: [], bar: 0, metres: 0 }
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity
    for (const row of rows)
      for (const v of row.corners) {
        x0 = Math.min(x0, v[i])
        x1 = Math.max(x1, v[i])
        y0 = Math.min(y0, v[j])
        y1 = Math.max(y1, v[j])
      }
    const scale = zoom * Math.min((width - 120) / (x1 - x0), (height - 90) / ((y1 - y0) * stretch))
    const cx = zoom === 1 ? (x1 + x0) / 2 : selected.values[axis[i] + '_m']
    const cy = zoom === 1 ? (y1 + y0) / 2 : selected.values[axis[j] + '_m']
    const nominal = (0.2 * width) / scale
    const power = 10 ** Math.floor(Math.log10(nominal))
    const metres = power * (nominal >= 5 * power ? 5 : nominal >= 2 * power ? 2 : 1)
    const paths = rows.map((r) => {
      const p = new Path2D()
      r.corners.forEach((v, n) => {
        const x = width / 2 + scale * (v[i] - cx)
        const y = height / 2 - stretch * scale * (v[j] - cy)
        if (n) p.lineTo(x, y)
        else p.moveTo(x, y)
      })
      p.closePath()
      return p
    })
    return { paths, bar: (100 * metres * scale) / width, metres }
  }, [rows, i, j, stretch, zoom, selected])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !paths.length) return
    const lut = palette(kind)
    ctx.fillStyle = '#102336'
    ctx.fillRect(0, 0, width, height)
    paths.forEach((p, n) => {
      const ratio = (rows[n].values[key] - current.min) / (current.max - current.min || 1)
      const offset = Math.max(0, Math.min(255, Math.round(255 * ratio))) * 3
      ctx.fillStyle = 'rgb(' + lut[offset] + ',' + lut[offset + 1] + ',' + lut[offset + 2] + ')'
      ctx.fill(p)
      ctx.lineWidth = wire ? 1 : 0.7
      ctx.strokeStyle = wire ? '#0c1f3e95' : ctx.fillStyle
      ctx.stroke(p)
    })
    ctx.strokeStyle = '#071624'
    ctx.lineWidth = 7
    ctx.stroke(paths[index])
    ctx.lineWidth = 3.5
    ctx.strokeStyle = 'white'
    ctx.stroke(paths[index])
  }, [rows, paths, wire, index, current, key, kind])
  function move(value: number) {
    place(value)
    prescribe(undefined)
    select(undefined)
    enter(undefined)
  }
  function coordinate(v: string) {
    enter(v)
    const n = Number(v)
    if (v.trim() && Number.isFinite(n) && n >= lo[k] && n < hi[k]) {
      place((n - lo[k]) / (hi[k] - lo[k]))
      prescribe(n)
      select(undefined)
    }
  }
  function maximum() {
    const data =
      kind === 'temperature' ? f.Temperature! : kind === 'plastic' ? f.Plastic! : f.Mises!
    let peak = 0
    for (let i = 1; i < data.length; i++) if (data[i] > data[peak]) peak = i
    const ids = (f.Tets || f.Hex)!,
      size = f.Tets ? 4 : 8
    let c = 0
    for (let i = 0; i < size; i++) c += f.Points![3 * ids[size * peak + i] + k] / size
    move((c - lo[k]) / (hi[k] - lo[k]))
  }
  const file = id + '-cut-' + axis[k] + '-' + fmt(position)
  return (
    <div className="vl-interior" data-interior>
      <div className="vl-interior-tools">
        <label>
          {t('切断面', 'Slice')}
          <select
            value={k}
            data-cut-axis
            onChange={(e) => {
              const n = +e.target.value
              axisAt(n)
              move(n === 1 ? 0.75 : 0.5)
              expand(1)
              magnify(1)
            }}
          >
            {coord.map(([a, b], n) => (
              <option key={n} value={n}>
                {axis[a]}–{axis[b]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('表示量', 'Field')}
          <select
            value={key}
            data-cut-field
            onChange={(e) => {
              measure(e.target.value)
              select(undefined)
            }}
          >
            {names.map(([s, label]) => (
              <option value={s} key={s}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('縦倍率', 'Vertical scale')}
          <select value={stretch} data-cut-scale onChange={(e) => expand(+e.target.value)}>
            {[1, 2, 5, 10].map((n) => (
              <option key={n} value={n}>
                ×{n}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('選択部を拡大', 'Zoom to cell')}
          <select data-cut-zoom value={zoom} onChange={(e) => magnify(+e.target.value)}>
            <option value={1}>{t('全体', 'Fit')}</option>
            {[2, 4, 8, 16, 32, 64].map((n) => (
              <option value={n} key={n}>
                ×{n}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={wire} onChange={(e) => grid(e.target.checked)} />
          {t('要素線', 'Edges')}
        </label>
        {kind !== 'section' && (
          <label>
            <input
              type="checkbox"
              checked={absolute}
              onChange={(e) => setAbsolute(e.target.checked)}
            />
            {t('全機の色範囲', 'Global scale')}
          </label>
        )}
      </div>
      <div className="vl-cut-slider">
        <label>
          {axis[k]} (m)
          <input
            type="number"
            data-cut-metres
            value={entry ?? exact ?? fmt(position)}
            step="any"
            min={lo[k]}
            max={hi[k]}
            onChange={(e) => coordinate(e.target.value)}
            onBlur={() => enter(undefined)}
          />
        </label>
        <input
          type="range"
          data-cut-plane
          aria-label={t('切断位置', 'Plane position')}
          value={Math.round(1000 * fraction)}
          aria-valuetext={axis[k] + ' = ' + fmt(position) + ' m'}
          min="0"
          max="999"
          step="1"
          onChange={(e) => move(e.target.valueAsNumber / 1000)}
        />
        {kind !== 'section' && (
          <button data-cut-hot onClick={maximum}>
            {kind === 'temperature'
              ? t('最高温度の要素中心へ', 'Hottest cell center')
              : t('全機の最大値を通す', 'Through global peak')}
          </button>
        )}
      </div>
      {selected ? (
        <>
          <div className="vl-cut-view">
            <canvas
              ref={canvas}
              width={width}
              height={height}
              role="img"
              aria-label={
                axis[i] +
                '–' +
                axis[j] +
                ' · ' +
                names.find(([s]) => s === key)?.[1] +
                ' · ' +
                axis[k] +
                ' = ' +
                fmt(position) +
                ' m'
              }
              onClick={(e) => {
                const c = e.currentTarget,
                  b = c.getBoundingClientRect(),
                  ctx = c.getContext('2d')!
                const x = ((e.clientX - b.left) * width) / b.width,
                  y = ((e.clientY - b.top) * height) / b.height
                const index = paths.findIndex((p) => ctx.isPointInPath(p, x, y))
                if (index !== -1) select(index)
              }}
            />
            <span className="vl-cut-dimension">
              <span>
                ↑ {axis[j]} ×{stretch}　→ {axis[i]}
              </span>
              <span style={{ width: bar + '%' }} aria-hidden="true" />
              <span data-cut-size>{fmt(metres)} m</span>
            </span>
            <div>
              <span>{fmt(current.min)}</span>
              <i style={{ background: 'linear-gradient(90deg,' + colors[kind].join(',') + ')' }} />
              <span>
                {fmt(current.max)} {unit}
              </span>
            </div>
          </div>
          <div className="vl-cut-stats" data-cut-stats aria-live="polite">
            <span>
              {t('交差要素', 'Elements')} <b>{rows.length}</b>
            </span>
            <span>
              {t('断面積', 'Area')} <b>{fmt(current.area)} m²</b>
            </span>
            <span>
              {t('面積平均', 'Area mean')}{' '}
              <b>
                {fmt(current.average)} {unit}
              </b>
            </span>
            <span>
              {kind === 'temperature' ? t('最高温度', 'Maximum') : t('最大絶対値', 'Max absolute')}{' '}
              <b>
                {fmt(current.top)} {unit}
              </b>
            </span>
          </div>
          <div className="vl-cut-slider">
            <strong data-cut-readout>
              #{selected.cell} · {fmt(selected.values[key])} {unit}
            </strong>
            <input
              type="range"
              data-cut-index
              min="0"
              max={rows.length - 1}
              value={index}
              step="1"
              aria-label={t('要素を選択', 'Inspect element')}
              aria-valuetext={'#' + selected.cell + ' · ' + fmt(selected.values[key]) + ' ' + unit}
              onChange={(e) => select(e.target.valueAsNumber)}
            />
            <button onClick={() => select(undefined)}>{t('断面の最大値', 'Section peak')}</button>
          </div>
          <div className="vl-cut-xyz" data-cut-centroid>
            {t('選択領域の図心', 'Selected area centroid')}
            {['x', 'y', 'z'].map((n) => (
              <span key={n}>
                {n} = {fmt(selected.values[n + '_m'])} m
              </span>
            ))}
            <span>{fmt(selected.values.area_m2)} m²</span>
          </div>
          {choose && (
            <ElementHistory
              id={id}
              result={result}
              cell={selected.cell}
              step={a.step}
              choose={(n) => {
                select(index)
                choose(n)
              }}
              t={t}
            />
          )}
          <p>
            {t(
              '断面をクリックするかスライダーで白枠の要素を選びます。初期形状上の断面です。変位は交差領域の平均で、外板は含みません。',
              'Click the slice or move the slider to select a cell. Each displacement is averaged over its intersection in the reference shape. The membrane is excluded.',
            )}{' '}
            {f.Tets
              ? t('四面体内の応力は一定です。', 'Stress is constant in each tetrahedron.')
              : t(
                  '六面体内の8積分点でミーゼス応力・塑性ひずみは最大値、応力成分は平均値です。',
                  'Each hex reports peak von Mises stress and plastic strain and mean stress components over eight integration points.',
                )}{' '}
            {f.NodeTemp &&
              (f.HeatSource
                ? t(
                    '温度は交差領域の面積平均です。定常温度と熱流束は最大熱負荷時の値です。',
                    'Cut temperatures are area means. Temperature and heat flux show the steady field at full power.',
                  )
                : t(
                    '温度は交差領域の面積平均です。温度と熱流束は指定時刻の値です。',
                    'Temperatures are area means over the cut. Temperature and heat flux represent the selected time.',
                  ))}
            {!f.Stress &&
              t(
                '全応力成分は最終段階で表示できます。',
                'Tensor components are available at the final step.',
              )}
          </p>
          <div className="vl-downloads">
            <button data-cut-csv onClick={() => csv(planeTable(rows), file)}>
              <Download />
              {t('要素別', 'Elements')} CSV
            </button>
            <button data-cut-vtk onClick={() => download(planeVtk(rows), file + '.vtk')}>
              <Download />
              {t('断面', 'Slice')} VTK
            </button>
          </div>
        </>
      ) : (
        <p role="status">
          {t(
            'この位置に断面積がありません。切断位置を移動してください。',
            'No area at this station. Move the plane into the solid.',
          )}
        </p>
      )}
    </div>
  )
}

export function SolidPlane(props: Props) {
  const [open, show] = useState(false)
  const { scene, t } = props
  return (
    <details
      className="vl-panel vl-evidence"
      data-solid-plane
      onToggle={(e) => show(e.currentTarget.open)}
    >
      <summary>
        {t('内部断面の応力と変位', 'Internal stress and displacement')} ·{' '}
        {scene.fields.Tets ? 'TET4' : 'HEX8'} · {t('段階 ', 'Step ')}
        {scene.stats.step}
      </summary>
      {open && <View {...props} />}
    </details>
  )
}
