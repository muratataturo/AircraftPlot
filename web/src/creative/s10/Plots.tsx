import {
  show,
  signed,
  pct,
  growth,
  nominal,
  type Panel,
  type Recorded,
  type Wind,
  type Study,
} from './data'
import type { T } from '../types'

const amber = '#a7510c',
  ocean = '#006d79',
  slate = '#587082'
const left = 49,
  right = 465,
  top = 18,
  bottom = 198
type Dot = { x: number; y: number | null; id?: string }
type Axis = { lo: number; hi: number; ticks: number[] }
export const evenly = (lo: number, hi: number, n: number): Axis => ({
  lo,
  hi,
  ticks: Array.from({ length: n + 1 }, (_, i) => lo + (i * (hi - lo)) / n),
})
export function bounds(v: number[]): Axis {
  const low = Math.min(...v),
    high = Math.max(...v)
  const span = Math.max(1e-3, high - low)
  const guess = span / 4
  const scale = 10 ** Math.floor(Math.log10(guess))
  const step = scale * ([1, 2, 2.5, 5, 10].find((m) => m * scale >= guess) ?? 10)
  const a = Math.floor((low - 0.05 * span) / step),
    b = Math.ceil((high + 0.05 * span) / step)
  return evenly(a * step, b * step, b - a)
}
const format = (v: number) => Number(v.toPrecision(4))
type Series = {
  values: Dot[]
  label: string
  color: string
  dots?: boolean
  dash?: boolean
  only?: boolean
}
type PlotProps = {
  x: Axis
  y: Axis
  rows: Series[]
  label: string
  desc: string
  id?: string
  choose?: (key: string) => void
  region?: Dot[]
  guides?: { value: number; color: string; dashed?: boolean }[]
  scatter?: boolean
  bars?: boolean
}

export function Plot({
  x,
  y,
  rows,
  label,
  desc,
  id,
  choose,
  region,
  guides,
  scatter,
  bars,
}: PlotProps) {
  const X = (v: number) => left + ((right - left) * (v - x.lo)) / (x.hi - x.lo)
  const Y = (v: number) => bottom - ((bottom - top) * (v - y.lo)) / (y.hi - y.lo)
  function line(q: Dot[]) {
    let leading = true
    return q
      .map((a) => {
        if (a.y === null) {
          leading = true
          return ''
        }
        const s = (leading ? 'M' : 'L') + X(a.x).toFixed(2) + ',' + Y(a.y).toFixed(2)
        leading = false
        return s
      })
      .join('')
  }
  const selected = rows.flatMap((a) => a.values).find((p) => id !== undefined && p.id === id)
  return (
    <div className="s10-plot">
      <div className="s10-keys">
        {rows.map((r) => (
          <span key={r.label}>
            <i
              style={{ background: r.color }}
              data-dot={r.dots || undefined}
              data-dash={r.dash || undefined}
            />
            {r.label}
          </span>
        ))}
      </div>
      <svg viewBox="0 0 486 248" role="img" aria-label={label + ' · ' + desc}>
        <rect x={left} y={top} width={right - left} height={bottom - top} fill="#f4f8fa" rx={3} />
        {x.ticks.map((a, i) => (
          <g key={i}>
            <line x1={X(a)} x2={X(a)} y1={top} y2={bottom} stroke="#dce6eb" strokeDasharray="3 5" />
            <text x={X(a)} y={bottom + 19} textAnchor="middle">
              {format(a)}
            </text>
          </g>
        ))}
        {y.ticks.map((a, i) => (
          <g key={i}>
            <line
              x1={left}
              x2={right}
              y1={Y(a)}
              y2={Y(a)}
              stroke={Math.abs(a) < 1e-8 ? '#b2c5cf' : '#dce6eb'}
            />
            <text x={left - 7} y={Y(a) + 4} textAnchor="end">
              {format(a)}
            </text>
          </g>
        ))}
        {region && <path d={line(region) + 'Z'} fill={ocean} opacity=".14" />}
        {scatter && (
          <path
            d={line([
              { x: -1, y: -1 },
              { x: 1, y: 1 },
            ])}
            stroke={ocean}
            strokeDasharray="5 5"
            strokeWidth={1.8}
          />
        )}
        {!scatter && selected && (
          <line
            x1={X(selected.x)}
            x2={X(selected.x)}
            y1={top}
            y2={bottom}
            stroke="#334e66"
            strokeWidth={1.35}
            strokeDasharray="2.5 3"
          />
        )}
        {rows.map((r, i) => (
          <g key={i}>
            {!r.only && (
              <path
                d={line(r.values)}
                stroke={r.color}
                strokeWidth={r.dash ? 1.7 : bars ? 1.6 : 2.5}
                fill="none"
                strokeDasharray={r.dash ? '5 4' : undefined}
                strokeLinejoin="round"
              />
            )}
            {!bars &&
              r.values.map((v, k) => {
                if (v.y === null) return null
                const active = v.id != null && v.id === id,
                  a = X(v.x),
                  b = Y(v.y)
                return (
                  <g key={k}>
                    {active && <circle cx={a} cy={b} r={9} opacity=".17" fill={r.color} />}
                    {r.dots ? (
                      <circle
                        cx={a}
                        cy={b}
                        r={active ? 5.5 : 3.8}
                        fill={active ? r.color : 'white'}
                        stroke={r.color}
                        strokeWidth={2.1}
                      />
                    ) : (
                      <rect
                        x={a - (active ? 4 : 2.6)}
                        y={b - (active ? 4 : 2.6)}
                        width={active ? 8 : 5.2}
                        height={active ? 8 : 5.2}
                        fill={r.color}
                      />
                    )}
                  </g>
                )
              })}
          </g>
        ))}
        {guides
          ?.filter((g) => g.value >= x.lo && g.value <= x.hi)
          .map((g, i) => (
            <line
              key={i}
              x1={X(g.value)}
              x2={X(g.value)}
              y1={top}
              y2={bottom}
              strokeWidth={2}
              stroke={g.color}
              strokeDasharray={g.dashed ? '4 3' : undefined}
            />
          ))}
        {choose && (
          <rect
            x={left - 12}
            y={top - 12}
            width={right - left + 24}
            height={bottom - top + 24}
            fill="transparent"
            style={{ cursor: 'crosshair' }}
            onClick={(event) => {
              const matrix = event.currentTarget.getScreenCTM()
              if (!matrix) return
              const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(
                matrix.inverse(),
              )
              let best = Infinity,
                key
              for (const row of rows) {
                for (const p of row.values) {
                  if (p.id == null || p.y == null) continue
                  const dx = X(p.x) - x,
                    dy = Y(p.y) - y
                  const d = bars ? Math.abs(dx) : Math.hypot(dx, dy)
                  if (d < best) {
                    best = d
                    key = p.id
                  }
                }
              }
              if (key != null) choose(key)
            }}
          />
        )}
        <text x={(left + right) / 2} y={240} textAnchor="middle">
          {label}
        </text>
      </svg>
    </div>
  )
}

const panelRows = (data: Study, wind: Wind[], r: Recorded) =>
  data.observations.cases.flatMap((x, i) =>
    x.nominalDeg === r.nominalDeg ? [{ r: x, w: wind[i] }] : [],
  )
export function WindChartTabs({ p }: { p: Panel }) {
  const { c, t, set } = p
  const angle = c.chart === 'angle'
  const markers = c.chart === 'markers'
  return (
    <div className="s10-headline">
      <h3>
        {markers
          ? t('翼全体の変形', 'Full-field changes')
          : angle
            ? t('翼端迎角', 'Tip incidence') + ' (°)'
            : t('翼端たわみ / 半翼幅', 'Tip motion / semi-span') + ' (%)'}
      </h3>
      <div className="s10-choice">
        <button aria-pressed={c.chart === 'bend'} onClick={() => set({ chart: 'bend' })}>
          {t('たわみ', 'Bend')}
        </button>
        <button aria-pressed={angle} onClick={() => set({ chart: 'angle' })} data-s10-tip-angle>
          {t('迎角', 'Angle')}
        </button>
        <button
          aria-pressed={markers}
          onClick={() => set({ chart: 'markers', field: 'shape' })}
          data-s10-full-field
        >
          {t('3D計測', '3D markers')}
        </button>
      </div>
    </div>
  )
}
export function Comparison(p: Panel) {
  const { c, t, data, row, run, design, set } = p
  const showLinear = c.linear,
    angle = c.chart === 'angle'
  const list = panelRows(data, design.wind, row)
  const measured = t('風洞', 'Wind tunnel')
  const full = t('連成解析', 'Coupled')
  const ref = t('初期荷重・線形', 'One-way linear')
  const datum = (r: Recorded, y: number) => ({ x: r.qPa, y, id: r.id })
  const lines: Series[] = [
    {
      values: list.map(({ r, w }) => datum(r, angle ? w.tipDeg : 100 * w.tipRatio)),
      label: full,
      color: ocean,
    },
    {
      values: list.map(({ r }) => datum(r, angle ? r.tipDeg : 100 * r.tipRatio)),
      label: measured,
      dots: true,
      color: amber,
      only: true,
    },
  ]
  if (!angle && showLinear)
    lines.push({
      values: list.map(({ r, w }) => datum(r, 100 * w.linear)),
      label: ref,
      color: slate,
      dash: true,
    })
  const stats = angle ? data.errors.angle : data.errors.tip
  return (
    <>
      <Plot
        x={evenly(0, 3200, 4)}
        y={bounds([...lines.flatMap((l) => l.values.map((p) => p.y!)), ...(angle ? [] : [0])])}
        rows={lines}
        label={t('動圧', 'Dynamic pressure') + ' (Pa)'}
        desc={t('実測と計算の比較', 'Measured and predicted values')}
        id={c.id}
        choose={(id) => set({ id })}
      />
      <div className="s10-reading">
        <span>
          {measured} <b>{angle ? show(row.tipDeg) + '°' : pct(row.tipRatio)}</b>
        </span>
        <span>
          {full} <b>{angle ? show(run.tipDeg) + '°' : pct(run.tipRatio)}</b>
        </span>
        <span>
          {t('差', 'Error')}{' '}
          <b>
            {angle
              ? signed(run.tipDeg - row.tipDeg) + '°'
              : signed((run.tipRatio - row.tipRatio) * 100) + ' pt'}
          </b>
        </span>
      </div>
      {!angle && (
        <label className="s10-check">
          <input
            type="checkbox"
            data-s10-linear
            checked={showLinear}
            onChange={(e) => set({ linear: e.target.checked })}
          />
          {t(
            '未変形時の荷重を使った線形解を重ねる',
            'Compare a linear solve with rigid-wing loads',
          )}
        </label>
      )}
      <p className="s10-note">
        {t('全35条件の平均絶対誤差', 'Mean absolute error over 35 cases')}{' '}
        {angle ? show(stats.mae, 3) + '°' : show(100 * stats.mae) + ' pt'} · {t('最大', 'Max')}{' '}
        {angle ? show(stats.max, 3) + '°' : show(100 * stats.max) + ' pt'}
        {t('。', '. ')}
        {angle
          ? t(
              '迎角は翼端の局所断面に投影した風向から計算します。',
              'Incidence uses the wind projected into the tip section.',
            )
          : showLinear
            ? t(' 線形解のたわみは', ' Linear deflection is ') +
              pct(run.linear) +
              t(
                'です。空気力の更新と大回転の効果が両方含まれた差です。',
                '. The difference includes load feedback and finite rotations.',
              )
            : t(
                'たわみ比は翼端の11点で平均した上下変位を基準半翼幅547.111 mmで割った値です。',
                'Tip motion is averaged over 11 chordwise points and divided by the 547.111 mm semi-span.',
              )}
      </p>
    </>
  )
}

export function Tracks(p: Panel) {
  const { t, data, c, row, run, set, design } = p
  const mode = c.mode
  const list = panelRows(data, design.wind, row)
  const hz = t('風洞と解析の振動数', 'In-flow frequencies')
  const test = design.sparMm === nominal
  const lines: Series[] = [
    {
      values: list.map(({ r, w }) => ({
        x: r.qPa,
        y: w.branches.roots[mode]?.[0] ?? null,
        id: r.id,
      })),
      color: ocean,
      label: t('空力連成', 'Aeroelastic'),
    },
    {
      values: list.map(({ r }) => ({ x: r.qPa, y: r.frequenciesHz[mode], id: r.id })),
      color: amber,
      label: t('基準翼の測定値', 'Reference wing test'),
      dots: true,
      only: true,
    },
    {
      values: list.map(({ r, w }) => ({ x: r.qPa, y: w.structuralHz[mode], id: r.id })),
      color: slate,
      label: t('変形後の構造', 'Preloaded structure'),
      dash: true,
    },
  ]
  const values = lines.flatMap((l) => l.values.flatMap((x) => (x.y == null ? [] : [x.y])))
  const v = run.branches.roots[mode]?.[0]
  const a = row.frequenciesHz[mode]
  const item = data.errors.wind[mode]
  return (
    <>
      <h3>{hz} (Hz)</h3>
      <Plot
        x={evenly(0, 3200, 4)}
        y={bounds(values)}
        rows={lines}
        label={t('動圧', 'Dynamic pressure') + ' (Pa)'}
        desc={hz}
        id={c.id}
        choose={(id) => set({ id })}
      />
      <div className="s10-reading">
        <span>
          {t('公表値', 'Published')} <b>{show(a)}</b>
        </span>
        <span>
          {t('連成解析', 'Coupled')} <b>{show(v)}</b>
        </span>
        <span>
          {t('差', 'Error')} <b>{test && a != null && v != null ? signed(v - a) + ' Hz' : '—'}</b>
        </span>
      </div>
      <p className="s10-note">
        {test ? (
          <>
            {t('同じ条件で比較できる', 'Matched pairs')} {item.n} / 35 ·{' '}
            {t('平均絶対誤差', 'Mean absolute error')} {show(item.mae, 3)} Hz.{' '}
          </>
        ) : (
          <button data-s10-base onClick={() => set({ thickness: nominal })}>
            {t('2.25 mmの基準翼と比較する', 'Return to 2.25 mm for measured errors')}
          </button>
        )}
        {a == null ? t('この条件の公表値は欠測です。', 'No measured value for this case.') : null}
        {v == null
          ? t('この条件では分枝を追跡できませんでした。', 'This branch could not be tracked.')
          : null}
      </p>
    </>
  )
}

export function Spectrum({ data, row, run, c, t }: Panel) {
  const spec = data.observations.spectrum,
    y = spec.relativeDB[row.id]
  const peak = spec.firstHz + y.indexOf(0) * spec.stepHz
  const obs = row.frequenciesHz[c.mode],
    model = run.branches.roots[c.mode]?.[0]
  return (
    <div className="s10-spectrum" data-s10-spectrum>
      <h3>{t('基準翼のひずみスペクトル', 'Reference strain spectrum')} (dB)</h3>
      <Plot
        bars
        x={{ lo: 2, hi: 45, ticks: [2, 10, 20, 30, 40, 45] }}
        y={bounds(y)}
        rows={[
          {
            label: t('相対パワー密度', 'Relative PSD'),
            color: slate,
            values: y.map((v, i) => ({ x: spec.firstHz + i * spec.stepHz, y: v })),
          },
          ...(obs == null
            ? []
            : [{ label: t('公表値', 'Published'), color: amber, values: [], dash: true }]),
          ...(model == null ? [] : [{ label: t('解析', 'Model'), color: ocean, values: [] }]),
        ]}
        guides={[
          ...(obs == null ? [] : [{ value: obs, color: amber, dashed: true }]),
          ...(model == null ? [] : [{ value: model, color: ocean }]),
        ]}
        label={t('周波数', 'Frequency') + ' (Hz)'}
        desc={t('後縁側センサーのひずみ', 'Trailing-side strain')}
      />
      <p className="s10-note">
        <b>
          {t('最大ピーク', 'Strongest peak')} {show(peak, 3)} Hz.{' '}
        </b>
        {t(
          '後縁側3〜8番の平均信号を8秒ずつ50%重ねて解析しました。ピークが公表された固有振動数と一致するとは限りません。',
          'Welch spectrum of the mean of TE channels 3–8, using 8 s windows with 50% overlap. A peak alone cannot identify a mode.',
        )}
      </p>
    </div>
  )
}

export function Gauges({ t, data, row, run, c, set }: Panel) {
  const band = run.strip!
  const loc = data.observations.sensorYM.map((a) => a * 1000)
  const i = c.sensor
  const start = i < 15 ? 0 : 15
  const ids = Array.from({ length: 15 }, (_, j) => j + start)
  const series = (j: number) => ids.map((k) => ({ x: loc[k], y: band[k][j], id: String(k) }))
  const region = [...series(0), ...series(2).reverse()]
  const obs = ids.map((k) => ({ x: loc[k], y: row.strainMean[k], id: String(k) }))
  const measured = row.strainMean[i],
    n = row.strainSamples[i]
  return (
    <>
      <div className="s10-headline">
        <h3>{t('桁下面のひずみ', 'Lower-face strain')} (µε)</h3>
        <div className="s10-choice">
          {[0, 15].map((s, j) => (
            <button
              key={s}
              aria-pressed={start === s}
              onClick={() => set({ sensor: (i % 15) + s })}
              data-s10-sensor-side={j}
            >
              {j === 0 ? t('前縁側', 'LE') : t('後縁側', 'TE')}
            </button>
          ))}
        </div>
      </div>
      <Plot
        x={evenly(0, 550, 5)}
        y={bounds([...region, ...obs].flatMap((v) => (v.y == null ? [] : [v.y])))}
        id={String(i)}
        choose={(id) => set({ sensor: Number(id) })}
        region={region}
        label={t('翼幅方向の位置', 'Span station') + ' (mm)'}
        desc={t('幅を持った解析値と実測ひずみ', 'Chordwise strain band and gauges')}
        rows={[
          { values: series(1), label: t('解析の中央値と範囲', 'Median and range'), color: ocean },
          {
            values: obs,
            label: t('記録の平均', 'Recorded mean'),
            dots: true,
            only: true,
            color: amber,
          },
        ]}
      />
      <label className="s10-slider">
        <span>
          {t('センサー', 'Sensor')} {start === 0 ? 'LE' : 'TE'} {(i % 15) + 1}
        </span>
        <input
          type="range"
          min="1"
          max="15"
          step="1"
          value={(i % 15) + 1}
          data-s10-sensor
          onChange={(e) => set({ sensor: start + Number(e.target.value) - 1 })}
        />
        <b>{show(loc[i], 1)} mm</b>
      </label>
      <div className="s10-reading">
        <span>
          {t('計測平均', 'Recorded mean')}{' '}
          <b>{measured === null ? t('欠測', 'Absent') : show(measured, 1)}</b>
        </span>
        <span>
          {t('解析範囲', 'Model range')}{' '}
          <b>
            {show(band[i][0], 0)} … {show(band[i][2], 0)}
          </b>
        </span>
        <span>
          {t('有効数', 'Samples')}{' '}
          <b data-s10-samples>
            {n}/{row.samples}
          </b>
        </span>
      </div>
      <p className="s10-note">
        {t(
          '実測の単位をµεと仮定。前後方向の取付位置が公表ファイルにないため、計測位置から翼幅方向に±3.5 mm以内にある要素を翼弦全体で集計しました。図は下面の比較です。',
          'Recorded units are assumed to be µε. Chordwise gauge coordinates are absent. The band includes all lower-face elements within ±3.5 mm of the span station.',
        )}
      </p>
    </>
  )
}

export function Markers({
  p,
  marker,
  pick,
}: {
  p: Panel
  marker: number
  pick: (i: number) => void
}) {
  const { gauge: g, t, c } = p
  const z = g.measuredZ[c.mode],
    p0 = g.predictedZ[c.mode]
  const distant = (i: number) => g.distanceM[i] > 0.015
  const values = (far: boolean) =>
    z.flatMap((x, i) => (distant(i) === far ? [{ x, y: p0[i], id: String(i) }] : []))
  const limits: Axis = { lo: -1.1, hi: 1.1, ticks: [-1, -0.5, 0, 0.5, 1] }
  return (
    <>
      <h3>{t('計測点の振幅を比較', 'Marker amplitudes')}</h3>
      <Plot
        x={limits}
        y={limits}
        scatter
        id={String(marker)}
        rows={[
          {
            values: values(false),
            label: t('節点から15 mm以内', 'Within 15 mm'),
            color: ocean,
            only: true,
            dots: true,
          },
          {
            values: values(true),
            label: t('15 mm超', 'Beyond 15 mm'),
            color: amber,
            only: true,
            dots: true,
          },
        ]}
        choose={(s) => pick(Number(s))}
        label={t('横が計測、縦が解析', 'Measured x, predicted y')}
        desc="Normalized z"
      />
      <label className="s10-slider">
        <span>{t('計測点', 'Marker')}</span>
        <input
          type="range"
          min="1"
          max="32"
          step="1"
          value={marker + 1}
          data-s10-marker
          onChange={(e) => pick(Number(e.target.value) - 1)}
        />
        <b>{marker + 1} / 32</b>
      </label>
      <div className="s10-reading">
        <span>
          {t('実測', 'Measured')} <b>{show(z[marker], 3)}</b>
        </span>
        <span>
          {t('解析', 'Predicted')} <b>{show(p0[marker], 3)}</b>
        </span>
        <span>
          {t('節点まで', 'Nearest grid')} <b>{show(g.distanceM[marker] * 1000, 2)} mm</b>
        </span>
      </div>
      <p className="s10-note">
        {t(
          '振幅の符号と大きさをそろえ、最寄りの節点の並進と回転から各点の変位を求めました。斜線に近いほど一致します。',
          'Rigid extension from the nearest grid includes translation and rotation. After matching sign and scale, agreement lies along the diagonal.',
        )}
      </p>
    </>
  )
}

export function Note({ t }: { t: T }) {
  return (
    <p className="s10-note">
      {t(
        '空気力は非圧縮の渦格子法で計算しています。粘性・失速・自重・被膜の初期張力は含めていません。',
        'Incompressible vortex lattice. Viscosity, stall, gravity and film pretension are omitted.',
      )}
    </p>
  )
}

export function Growth({ t, data, design, run, c, set, row }: Panel) {
  const list = panelRows(data, design.wind, row)
  const records = list.map(({ r, w }) => ({
    x: r.qPa,
    y: w.branches.roots[c.mode]?.[1] ?? null,
    id: r.id,
  }))
  const peak = growth(design)
  const point = run.branches.roots[c.mode]
  const sigma = point?.[1]
  const x = evenly(0, 3200, 4)
  const y = bounds([0, ...records.flatMap((v) => (v.y == null ? [] : [v.y]))])
  return (
    <div className="s10-growth">
      <h3>{t('振動の成長率', 'Modal growth rate')} σ (1/s)</h3>
      <Plot
        x={x}
        y={y}
        rows={[
          { values: records, color: ocean, label: t('連成解析', 'Coupled') },
          {
            values: [
              { x: 0, y: 0 },
              { x: 3200, y: 0 },
            ],
            color: amber,
            dash: true,
            label: t('増幅と減衰の境目', 'Zero growth'),
          },
        ]}
        id={run.id}
        choose={(id) => set({ id })}
        label={t('動圧', 'Dynamic pressure') + ' (Pa)'}
        desc={t('振動の成長率', 'Modal growth rate')}
      />
      <div className="s10-reading">
        <span>
          σ (1/s)<b data-s10-sigma>{sigma != null ? signed(sigma, 3) : '—'}</b>
        </span>
        <span>
          {t('1周期後の振幅比', 'After one cycle')}
          <b>{point ? show(Math.exp(point[1] / point[0]), 3) + ' ×' : '—'}</b>
        </span>
        <span>
          {t('増幅 / 未追跡', 'Growing / missing')}
          <b>
            {peak.increasing} / {peak.missing}
          </b>
        </span>
      </div>
      <p className="s10-note">
        {t(
          '成長率が正なら微小振動が増幅し、負なら減衰します。1周期後の倍率は exp(σ / f) です。増幅・未追跡はこの桁厚で計算した35条件 × 3モードの件数です。',
          'A positive rate amplifies a small vibration. Negative values indicate decay. The ratio after one cycle is exp(σ / f). Counts cover 35 conditions and three modes at this gauge.',
        )}
      </p>
      <div className="s10-view-actions">
        {peak.highest && (
          <button
            data-s10-growing
            onClick={() => {
              const a = peak.highest!
              set({ mode: a.mode, id: a.row.id })
            }}
          >
            {t('35条件で最大の成長率', 'Largest growth rate in 35 cases')}
          </button>
        )}
        <button onClick={() => set({ view: 'design' })}>{t('桁厚を比較', 'Compare gauges')}</button>
      </div>
    </div>
  )
}
