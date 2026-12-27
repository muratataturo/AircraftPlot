import type { CSSProperties } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import type { Design, T } from '../types'
import { Orbit } from './Orbit'
import { fmt } from '../engineering/format'
import { reference } from '../rotor'
import {
  group,
  papers,
  short,
  useBytes,
  type Data,
  type Quantity,
  type Selection,
  type Update,
} from './data'
import {
  range,
  high,
  point,
  vertical,
  forward,
  palette,
  raster,
  volumes,
  type Sampler,
} from './probe'

type Props = { data: Data; c: Selection; set: Update; t: T }

export function ModelChoice({ data, c, set, t, frame }: { frame: boolean } & Props) {
  return (
    <select
      data-wake-aircraft
      aria-label={
        frame ? t('設計例の機体', 'Design example') : t('測定機体', 'Experimental configuration')
      }
      value={frame ? c.design : c.jet}
      onChange={(e) => set(frame ? { design: e.target.value } : { jet: e.target.value })}
    >
      {frame
        ? reference.references.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))
        : data.reference.cases
            .filter((r) => r.cant === 'flat')
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
    </select>
  )
}

export function NumberBox({
  label,
  value,
  unit = '',
  tag,
}: {
  label: string
  value: string
  unit?: string
  tag?: string
}) {
  return (
    <div className="wk-metric">
      <dt>{label}</dt>
      <dd data-wake-metric={tag}>
        {value}
        <span>{unit}</span>
      </dd>
    </div>
  )
}

export function Planes({ c, t, set }: Pick<Props, 'c' | 't' | 'set'>) {
  return (
    <div className="ro-tabs">
      <button
        data-wake-vertical
        aria-pressed={!c.top && !c.spatial}
        onClick={() => set({ top: false, spatial: false })}
      >
        {t('縦断面', 'Vertical')}
      </button>
      <button
        data-wake-top
        aria-pressed={c.top && !c.spatial}
        onClick={() => set({ top: true, spatial: false })}
      >
        {t('水平断面', 'Horizontal')}
      </button>
      <button
        data-wake-three
        aria-pressed={c.spatial}
        onClick={() => set({ top: false, spatial: true })}
      >
        {t('3D流線', '3D streamlines')}
      </button>
    </div>
  )
}

export function Plot({
  c,
  set,
  t,
  sample,
  diameter,
  length,
  speed,
  density,
  d,
}: {
  d?: Design
  c: Selection
  set: Update
  t: T
  sample: Sampler
  diameter: number
  length: number
  speed: number
  density: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { x, y, top, station: s, quantity } = c
  const pressure = quantity === 'pressure'
  const min = pressure ? -density * speed ** 2 : quantity === 'speed' ? 0 : -0.3 * speed
  const max = pressure ? -min : 2 * speed
  const unit = pressure ? 'Pa' : 'm/s'
  const h = top ? 340 : 464
  const cx = forward(y) * 340
  const cy = (top ? forward(-x) : vertical(s)) * h
  const chord = Math.sqrt(
    Math.max(0, (diameter / length / 2) ** 2 - (Math.abs(x) - Math.SQRT1_2 * 0.5) ** 2),
  )
  useEffect(() => {
    if (!c.spatial && ref.current) raster(ref.current, sample, top, x, s, quantity, min, max)
  }, [sample, quantity, min, max, top, x, s, c.spatial])
  const v = sample(x, y, s)
  return (
    <>
      {c.spatial ? (
        <Orbit
          d={d}
          t={t}
          c={c}
          set={set}
          sample={sample}
          radius={diameter / length / 2}
          scale={speed}
          min={min}
          max={max}
        />
      ) : (
        <div className="wk-map" data-wake-map={quantity}>
          <canvas ref={ref} width="340" height={h} aria-hidden="true" />
          <svg
            viewBox={'0 0 340 ' + h}
            role="img"
            aria-label={t('流れの断面と計測点', 'Flow section and sample location')}
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect()
              const q = point(
                top,
                x,
                s,
                (e.clientX - b.left) / b.width,
                (e.clientY - b.top) / b.height,
              )
              set({ x: short(q[0]), y: short(q[1]), station: short(Math.max(0, q[2])) })
            }}
          >
            {[-1, 0, 1].map((y) => (
              <g key={y}>
                <path
                  d={'M' + forward(y) * 340 + ' 0v' + h}
                  stroke="#defffc"
                  opacity=".27"
                  strokeDasharray="3 6"
                />
                <text x={forward(y) * 340} y="15" textAnchor="middle">
                  {y}
                </text>
              </g>
            ))}
            {(top ? [1, 0, -1] : [0, 1, 2, 3, 4]).map((z) => {
              const cy = h * (top ? forward(-z) : vertical(z))
              return (
                <g key={z}>
                  <path d={'M0 ' + cy + 'h340'} stroke="#fff" opacity=".35" strokeDasharray="3 6" />
                  <text x="7" y={Math.min(h - 5, cy + 4)}>
                    {z}
                  </text>
                </g>
              )
            })}
            <g stroke="#fdf6ce" fill="none" strokeWidth="2">
              {top
                ? [-1, 1].flatMap((a) =>
                    [-1, 1].map((b) => (
                      <circle
                        key={a + ',' + b}
                        cx={forward(a / Math.sqrt(8)) * 340}
                        cy={forward(b / Math.sqrt(8)) * h}
                        r={((diameter / length / 2) * 340) / (range * 2)}
                        strokeDasharray="4 3"
                      />
                    )),
                  )
                : chord > 0 &&
                  [-1, 1].map((j) => (
                    <line
                      key={j}
                      x1={forward(j / Math.sqrt(8) - chord) * 340}
                      x2={forward(j / Math.sqrt(8) + chord) * 340}
                      y1={vertical(0) * h}
                      y2={vertical(0) * h}
                      strokeWidth="4"
                    />
                  ))}
            </g>
            <g transform={'translate(' + cx + ',' + cy + ')'} fill="none" className="wk-probe">
              <circle r="7" stroke="#0e2134" strokeWidth="5" />
              <circle r="7" stroke="#ffffff" strokeWidth="2" />
              <path d="M-13 0H13 M0 -13V13" stroke="#0c1f34" strokeWidth="2" />
              <circle r="2.8" fill="white" />
            </g>
            <text x="334" y="15" textAnchor="end">
              y/l
            </text>
            <text x="7" y="15">
              {top ? 'x/l' : 's/l'}
            </text>
          </svg>
        </div>
      )}
      <div className="wk-legend">
        <span>{fmt(min, 1)}</span>
        <i style={{ background: 'linear-gradient(to right,' + palette.join(',') + ')' }} />
        <span>
          {fmt(max, 1)} {unit}
        </span>
      </div>
      <div className="wk-caption" data-map-value>
        {t('白丸の値', 'At probe')}{' '}
        <b>
          {fmt(v[quantity], 3)} {unit}
        </b>
        <span>{c.spatial || top ? 's/l = ' + s : 'x/l = ' + x}</span>
      </div>
      {!c.spatial && (
        <div className="wk-guidance">
          {top
            ? t(
                '破線の円は真上の円板を投影した位置です。',
                'Dashed circles mark the disk footprints.',
              )
            : t(
                '白線は断面を横切る円板、矢印は断面内の速度方向です。',
                'White bars mark disk intersections. Arrows show in-plane flow direction.',
              )}
        </div>
      )}
    </>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  set,
  length,
  tag,
}: {
  label: string
  value: number
  min: number
  max: number
  set: (v: number) => void
  length: number
  tag: string
}) {
  return (
    <label className="wk-control">
      <span>{label}</span>
      <b>
        {fmt(value, 2)} l · {fmt(value * length, 3)} m
      </b>
      <input
        data-wake-coordinate={tag}
        style={{ '--pct': 100 * ((value - min) / (max - min)) + '%' } as CSSProperties}
        type="range"
        min={min}
        max={max}
        value={value}
        step=".01"
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  )
}

export function Flow(props: Props) {
  const { data, c, set, t } = props
  const selected = data.frames[c.design]
  const lab = papers(data, { ...c, long: false })
  const d = c.body ? selected.display : data.laboratory[group(c.jet)].display
  const length = c.body ? selected.plan.length : lab.s.diagonalM
  const speed = c.body ? selected.balance.speedMS : lab.s.inducedMS
  const density = c.body ? selected.balance.density : lab.model.equivalentDensity
  const diameter = c.body ? selected.plan.diameter : lab.s.diameterM
  const mass = c.body ? selected.plan.mass : lab.s.massKg
  const run = c.body ? selected.flow : lab.details.run
  const { bytes, error, retry } = useBytes(d)
  const probe = useMemo(
    () => (bytes ? volumes(bytes, d, speed, density) : undefined),
    [bytes, d, speed, density],
  )
  const v = probe?.(c.x, c.y, c.station)
  const options: [Quantity, string][] = [
    ['speed', t('風速', 'Speed')],
    ['down', t('下向き', 'Downward')],
    ['pressure', t('圧力差', 'Gauge pressure')],
  ]
  return (
    <div className="wk-split">
      <figure className="wk-figure ex-study-chart">
        <div className="ex-chart-head">
          <ModelChoice {...props} frame={c.body} />
          <select
            data-wake-quantity
            value={c.quantity}
            aria-label={t('断面の物理量', 'Field quantity')}
            onChange={(e) => set({ quantity: e.target.value as Quantity })}
          >
            {options.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Planes c={c} set={set} t={t} />
        {!bytes || !probe ? (
          <div className="wk-placeholder" role="status">
            {error ? (
              <button onClick={retry}>{t('取得に失敗。再試行', 'Retry field download')}</button>
            ) : (
              t('速度と圧力の照合中…', 'Checking the 3D field…')
            )}
          </div>
        ) : (
          <Plot
            c={c}
            set={set}
            t={t}
            sample={probe}
            d={c.body ? selected.design : undefined}
            length={length}
            speed={speed}
            density={density}
            diameter={diameter}
          />
        )}
      </figure>
      <div className="wk-panel">
        <div className="wk-group">
          <button data-wake-lab aria-pressed={!c.body} onClick={() => set({ body: false })}>
            {t('論文の4機', 'Four experiments')}
          </button>
          <button data-wake-frame aria-pressed={c.body} onClick={() => set({ body: true })}>
            {t('機体を含む13案', '13 airframes')}
          </button>
        </div>
        <h3>{t('機体の下を流れる空気', 'Follow the air below the rotors')}</h3>
        <p>
          {c.body
            ? t(
                '4枚の円板と、機体の形に沿って空気を減速させる抵抗を入れた全域計算です。上下の反力が釣り合うように縮尺を合わせました。',
                'The full field includes four disks and distributed resistance inside the schematic airframe. Velocities are scaled for vertical force balance.',
              )
            : t(
                '論文の質量・直径・軸間距離で4枚の円板を計算しました。機体の外形を省き、対称な4分の1領域を反転して全域を表示します。',
                'Four disks use the paper’s operating point. The quarter-domain calculation omits the fuselage and is reflected for display.',
              )}
        </p>
        <p className="ex-crm-note">
          {fmt(mass, 3)} kg · Ø {fmt(1000 * diameter, 1)} mm · {t('対角軸間距離', 'Motor diagonal')}{' '}
          l = {fmt(length, 4)} m
        </p>
        <dl className="wk-values" data-wake-probe>
          <NumberBox
            label={t('風速', 'Speed')}
            value={v ? fmt(v.speed, 3) : '…'}
            unit="m/s"
            tag="speed"
          />
          <NumberBox
            label={t('下向き速度', 'Downward')}
            value={v ? fmt(v.down, 3) : '…'}
            unit="m/s"
            tag="down"
          />
          <NumberBox
            label={t('周囲との圧力差', 'Gauge pressure')}
            value={v ? fmt(v.pressure, 3) : '…'}
            unit="Pa"
            tag="pressure"
          />
        </dl>
        <Slider
          tag="station"
          label={t('円板から下へ s', 'Below disks s')}
          min={0}
          max={high}
          set={(station) => set({ station })}
          value={c.station}
          length={length}
        />
        <Slider
          tag="x"
          label={t('前後位置 x', 'Fore / aft x')}
          min={-range}
          max={range}
          set={(x) => set({ x })}
          value={c.x}
          length={length}
        />
        <Slider
          tag="y"
          label={t('左右位置 y', 'Lateral y')}
          min={-range}
          max={range}
          set={(y) => set({ y })}
          value={c.y}
          length={length}
        />
        <div className="wk-small wk-group">
          <button data-wake-axis onClick={() => set({ x: 0, y: 0, station: 3 })}>
            {t('中心線上の3 l', 'Axis at 3 l')}
          </button>
          <button data-wake-hub onClick={() => set({ x: 0.35, y: 0.35, station: 0.5 })}>
            {t('ローター直下', 'Under a hub')}
          </button>
          <button
            onClick={() =>
              set(
                c.body ? { mode: 'structure' } : { mode: 'profiles', kind: 'profile', long: false },
              )
            }
          >
            {c.body ? t('荷重を確認', 'Review loads') : t('測定値と比較', 'Compare probes')} →
          </button>
        </div>
        <p className="ex-crm-note">
          {t('計算格子', 'Grid')} {run.shape.join(' × ')} · {run.steps.toLocaleString('en-US')}{' '}
          steps · {t('事前計算の時間平均', 'Precomputed time mean')}.{' '}
          {!c.spatial &&
            t('図を押すと白丸が移動します。', 'Select a point to move the white ring.')}
        </p>
      </div>
    </div>
  )
}
