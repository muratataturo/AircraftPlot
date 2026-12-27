import { fmt } from './engineering/format'
import { reference, type Aircraft, type Pack } from './rotor'
import type { T } from './types'

export function DurationChart({
  id,
  loaded,
  choose,
  t,
}: {
  id: string
  loaded?: (typeof reference.loaded)[number]
  choose: (id: string) => void
  t: T
}) {
  const limit =
    Math.ceil(
      Math.max(...reference.cases.flatMap((c) => [c.estimateMin, c.publishedMin ?? 0])) / 10,
    ) * 10
  const pos = (minutes: number) => (100 * minutes) / limit + '%'
  return (
    <>
      <div className="ro-key">
        <span>{t('公表時間', 'Published')}</span>
        <span>{t('質量モデル', 'Mass model')}</span>
        <b>min</b>
      </div>
      <div className="ro-bars">
        <div className="ro-scale">
          <span />
          <span>
            <i>0</i>
            <i>{limit / 2}</i>
            <i>{limit}</i>
          </span>
          <span>Δ min</span>
        </div>
        {reference.cases.map((base, i) => {
          const a = reference.references[i]
          const c = loaded && a.id === loaded.id ? loaded : base
          const start = Math.min(c.publishedMin ?? c.estimateMin, c.estimateMin)
          const diff = c.publishedMin == null ? null : c.estimateMin - c.publishedMin
          return (
            <button
              key={c.id}
              aria-pressed={id === c.id}
              onClick={() => choose(c.id)}
              data-rotor-row={c.id}
              title={a.name}
              aria-description={
                a.name +
                ' · ' +
                t('公表', 'Published') +
                ' ' +
                fmt(c.publishedMin, 1) +
                ' min · ' +
                t('推定', 'Model') +
                ' ' +
                fmt(c.estimateMin, 1) +
                ' min'
              }
            >
              <span>
                {a.name.slice(4)}
                {c !== base ? ' · ' + c.massKg + ' kg' : ''}
              </span>
              <span className="ro-track">
                {diff != null && (
                  <span
                    className="ro-interval"
                    style={{ left: pos(start), width: pos(Math.abs(diff)) }}
                  />
                )}
                {c.publishedMin != null && <i style={{ left: pos(c.publishedMin) }} />}
                <b style={{ left: pos(c.estimateMin) }} />
              </span>
              <strong>{diff == null ? '—' : (diff > 0 ? '+' : '') + diff.toFixed(1)}</strong>
            </button>
          )
        })}
      </div>
    </>
  )
}

export function Plan({ a, t }: { a: Aircraft; t: T }) {
  const g = a.geometry,
    scale = 292 / g.span,
    step = (scale * g.hubDiagonalM) / Math.sqrt(8),
    radius = (scale * g.diameter) / 2
  // Top view of the symmetric design, separate from the as-published dimensions.
  return (
    <svg
      className="ro-plan"
      viewBox="0 0 360 370"
      role="img"
      aria-label={t('上から見た4軸の概略配置', 'Four projected disks in the schematic plan view')}
    >
      <g transform="translate(180 172)">
        {[-1, 1].flatMap((x) =>
          [-1, 1].map((y) => {
            const dx = x * step,
              dy = y * step
            return (
              <g key={x + ',' + y}>
                <line x2={dx} y2={dy} stroke="#456276" strokeWidth={8} strokeLinecap="round" />
                <g transform={'translate(' + dx + ' ' + dy + ')'}>
                  <circle r={radius} fill="#214952" stroke="#71ead4" strokeWidth={1.2} />
                  <circle r={radius * 0.86} fill="none" stroke="#41707b" strokeDasharray="3 5" />
                  {[0, ...(a.coaxial ? [90] : [])].map((k) => (
                    <g key={k} transform={'rotate(' + (x * y * 29 + k) + ')'}>
                      <path
                        d={
                          'M ' +
                          -radius * 0.94 +
                          ' 0 Q ' +
                          -radius * 0.74 +
                          ' -10 0 -2 L ' +
                          radius * 0.94 +
                          ' 0 Q ' +
                          radius * 0.74 +
                          ' 10 0 2 Z'
                        }
                        fill={k ? '#ffbf74' : '#78ead5'}
                      />
                    </g>
                  ))}
                  <circle r={6} fill="#102837" stroke="#d7e3ec" strokeWidth={1.4} />
                </g>
              </g>
            )
          }),
        )}
        <rect
          x={(-g.width * scale) / 2}
          y={(-g.length * scale) / 2}
          width={scale * g.width}
          height={scale * g.length}
          rx={Math.min(18, g.width * scale * 0.38)}
          fill="#527583"
          stroke="#93b1bf"
        />
        <path d="M-9 -18 0 -31 9 -18 Z" fill="#eafaff" />
        <line
          x1={-step}
          x2={step}
          y1={-step}
          y2={step}
          stroke="#ffd394"
          strokeDasharray="4 3"
          strokeWidth={1.5}
        />
        <g transform="rotate(45)">
          <rect x="-56" y="-11" width="112" height="22" fill="#102534" rx="6" />
          <text textAnchor="middle" fill="#ffce85" fontSize={13} y={5}>
            {fmt(g.hubDiagonalM * 1000, 1)} mm
          </text>
        </g>
      </g>
      <path d="M34 326v12m0 -6h292m0 -6v12" stroke="#a6bfd1" strokeWidth={1.3} fill="none" />
      <text x="180" y="354" fill="#d7ecf8" fontSize="13" textAnchor="middle">
        {t('推定幅', 'Model width')} {fmt(g.span * 1000, 1)} mm
      </text>
    </svg>
  )
}

export function HeatPlot({
  pack,
  step,
  choose,
  t,
}: {
  pack: Pack
  step: number
  choose: (i: number) => void
  t: T
}) {
  const data = pack.trace!
  const point = data[step],
    left = 39,
    w = 298
  const top = Math.ceil(Math.max(50, ...data.flatMap((a) => a.slice(1))) / 5) * 5 + 2
  const base = Math.floor(Math.min(...data.flatMap((a) => a.slice(1))) / 5) * 5 - 2
  const y = (v: number) => 213 - (185 * (v - base)) / (top - base),
    x = (s: number) => left + (s * w) / 900
  const inks = ['', '#7ceed5', '#97b6e9', '#ffbd75']
  return (
    <>
      <div className="ro-thermal-key">
        <span style={{ color: inks[1] }}>{t('セル', 'Cell')}</span>
        <span style={{ color: inks[3] }}>{t('構造・最高', 'Solid max')}</span>
        <span style={{ color: inks[2] }}>{t('構造・最低', 'Solid min')}</span>
      </div>
      <svg
        className="ro-thermal"
        viewBox="0 0 355 244"
        role="img"
        aria-label={t(
          '5分間の静止飛行と10分間の冷却',
          'Five minutes in hover and ten minutes of cooling',
        )}
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          choose(
            Math.min(
              180,
              Math.max(1, Math.round(((((e.clientX - b.left) / b.width) * 355 - left) * 180) / w)),
            ),
          )
        }}
      >
        <rect x={left} y={28} width={w / 3} height={185} fill="#203c50" />
        <text x={left + 4} y={17}>
          {t('ホバリング', 'Hover')}
        </text>
        <text x={x(300) + 4} y={17}>
          {t('冷却', 'Cooldown')}
        </text>
        {[20, 30, 40, 50].map((v) => (
          <g key={v}>
            <line
              x1={left}
              x2={left + w}
              y1={y(v)}
              y2={y(v)}
              stroke={v === 50 ? '#ed8867' : '#425569'}
              strokeDasharray={v === 50 ? '4 4' : ''}
            />
            <text y={y(v) + 4} x={left - 8} textAnchor="end">
              {v}°
            </text>
          </g>
        ))}
        {[0, 300, 600, 900].map((v) => (
          <text key={v} x={x(v)} y={234} textAnchor="middle">
            {v / 60}′
          </text>
        ))}
        {[2, 3, 1].map((k) => (
          <polyline
            key={k}
            fill="none"
            stroke={inks[k]}
            strokeWidth={k === 1 ? 2.6 : 1.5}
            points={data.map((p) => x(p[0]) + ',' + y(p[k])).join(' ')}
          />
        ))}
        <path d={'M' + x(point[0]) + ' 28v185'} stroke="#f4fafc" strokeDasharray="3 4" />
        <circle
          cx={x(point[0])}
          cy={y(point[1])}
          r={4.5}
          fill={inks[1]}
          stroke="#132437"
          strokeWidth={1.5}
        />
      </svg>
      <label className="ro-seek">
        <b>{point[0]} s</b>
        <input
          data-rotor-time
          aria-label={t('熱履歴の時刻', 'Thermal history instant')}
          type="range"
          min="1"
          max="180"
          step="1"
          value={step}
          onChange={(e) => choose(Number(e.target.value))}
        />
        <b>{fmt(point[1])} °C</b>
      </label>
      <div className="ro-frames">
        {[30, 60, 180].map((i) => (
          <button key={i} aria-pressed={step === i} onClick={() => choose(i)}>
            {5 * i} s
          </button>
        ))}
      </div>
    </>
  )
}
