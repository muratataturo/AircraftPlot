import { useState, type CSSProperties } from 'react'
import { Download, RotateCcw } from 'lucide-react'
import type { Translator } from '../common'
import refs from '../generated/volume-comparisons.json'

const choices = refs.twist.filter((r) => r.eta === 0)
const fixed = (x: number) => x.toFixed(3) + '°'
const cool = '#76e3d3',
  warm = '#ffc277'

export function Tunnel({ t, app }: { t: Translator; app: string }) {
  const [study, select] = useState(choices[0].case)
  const [index, choose] = useState(5)
  const [ei, bend] = useState(100)
  const [gj, twist] = useState(100)
  const rows = refs.twist
    .filter((r) => r.case === study)
    .map((r) => ({
      ...r,
      prediction: r.calculatedDeg + r.bendingDeg * (100 / ei - 1) + r.torsionDeg * (100 / gj - 1),
    }))
  const selected = rows[index]
  const rmse = Math.sqrt(
    rows.slice(1).reduce((a, r) => a + (r.prediction - r.measuredDeg) ** 2, 0) / (rows.length - 1),
  )
  const changed = ei !== 100 || gj !== 100
  const limit = Math.max(
    1,
    Math.ceil(Math.max(...rows.map((r) => -Math.min(r.prediction, r.minimumDeg))) * 2) / 2,
  )
  const X = (eta: number) => 45 + 345 * eta
  const Y = (n: number) => 23 - (148 * n) / limit
  const path = (field: 'measuredDeg' | 'prediction') =>
    rows.map((r) => [X(r.eta), Y(r[field])].join(',')).join(' ')
  return (
    <section className="ex-crm" aria-labelledby="ex-twist-title" data-research="tunnel">
      <figure className="ex-study-chart ntf-graph">
        <div className="ex-chart-head">
          <b>{t('ねじれ角', 'Twist')} · °</b>
          <select
            data-twist-case
            value={study}
            onChange={(e) => select(e.target.value)}
            aria-label={t('風洞の条件', 'Tunnel condition')}
          >
            {choices.map((r) => (
              <option value={r.case} key={r.case}>
                M {r.mach.toFixed(2)} · α {r.alpha.toFixed(1)}°
              </option>
            ))}
          </select>
        </div>
        <svg
          viewBox="0 0 414 210"
          role="img"
          aria-label={t(
            '半翼幅に沿ったねじれ角。風洞の範囲と、圧力から計算したねじれ角を比較。',
            'Twist against span fraction. Compare tunnel readings with the structural response to CFD pressures.',
          )}
        >
          <g fill="#c2d6e5" fontSize={12}>
            {[0, 1, 2, 3, 4].map((i) => {
              const v = (-limit * i) / 4
              return (
                <g key={i}>
                  <line x1={45} x2={390} y1={Y(v)} y2={Y(v)} stroke="#344b63" />
                  <text x={38} textAnchor="end" y={Y(v) + 4}>
                    {Number(v.toFixed(2))}
                  </text>
                  <text x={X(i / 4)} textAnchor="middle" y={194}>
                    {i * 25}%
                  </text>
                </g>
              )
            })}
          </g>
          <line
            stroke="#8faabb"
            strokeDasharray="4 4"
            x1={X(selected.eta)}
            x2={X(selected.eta)}
            y1={15}
            y2={179}
          />
          <polyline points={path('measuredDeg')} stroke={cool} fill="none" strokeWidth={2.1} />
          <polyline
            points={path('prediction')}
            stroke={warm}
            fill="none"
            strokeDasharray="6 4"
            strokeWidth={2.3}
          />
          {rows.map((r, i) => {
            const x = X(r.eta),
              y = Y(r.prediction),
              lo = Y(r.minimumDeg),
              hi = Y(r.maximumDeg)
            return (
              <g key={i} onClick={() => choose(i)} style={{ cursor: 'pointer' }}>
                {r.repeats > 1 && (
                  <path
                    stroke={cool}
                    strokeWidth={1.6}
                    d={'M' + x + ' ' + lo + 'V' + hi + 'm-4 0h8M' + (x - 4) + ' ' + lo + 'h8'}
                  />
                )}
                <rect x={x - 3.3} width={6.6} height={6.6} y={y - 3.3} fill={warm} />
                <circle cx={x} cy={Y(r.measuredDeg)} r={3.6} fill={cool} />
                {i === index && <circle cx={x} cy={y} r={8} fill="none" stroke={warm} />}
                <rect x={x - 16} width={32} height={170} y={9} fill="transparent" />
              </g>
            )
          })}
        </svg>
        <div className="ex-chart-values" aria-live="polite">
          <div style={{ color: cool }}>
            {t('風洞', 'NTF')} · n={selected.repeats}
            <b data-twist-measured>{fixed(selected.measuredDeg)}</b>
          </div>
          <div style={{ color: warm }}>
            {changed ? t('変更後', 'Adjusted') : t('計算', 'CFD → FEM')}
            <b data-twist-prediction>{fixed(selected.prediction)}</b>
          </div>
        </div>
        <div className="ntf-span">
          <span>
            {(100 * selected.eta).toFixed(2)}% · {t('半翼幅', 'semi-span')}
          </span>
          <span>
            {t('実測範囲', 'Range')}{' '}
            {selected.repeats === 1
              ? t('1回のみ', 'single run')
              : fixed(selected.minimumDeg) + ' … ' + fixed(selected.maximumDeg)}
          </span>
        </div>
      </figure>
      <div>
        <small>WBT · NASA NTF 197 / DPW8</small>
        <h2 id="ex-twist-title">
          {t('翼のねじれは風洞で測った値と合うか', 'How does twist compare with tunnel data?')}
        </h2>
        <p>
          {t(
            '迎角とマッハ数を合わせた5条件です。右主翼の圧力を風洞模型の大きさに換算し、等価はりのねじれを求めました。',
            'Five cases match the nominal Mach number and incidence. Right-wing pressures are rescaled to tunnel size and applied to an equivalent beam.',
          )}
        </p>
        <div className="ntf-select">
          <label>
            {t('測定位置', 'Station')}
            <select value={index} data-twist-station onChange={(e) => choose(+e.target.value)}>
              {rows.map((r, i) => (
                <option key={i} value={i}>
                  {(100 * r.eta).toFixed(2)}%
                </option>
              ))}
            </select>
          </label>
          <span>
            {t('翼根を除く誤差', 'Outboard error')} · RMSE <b data-twist-rmse>{fixed(rmse)}</b>
          </span>
        </div>
        <label className="ex-skin-input ntf-adjust">
          {t('曲げ剛性', 'Bending EI')} · {ei}%
          <input
            type="range"
            min={75}
            max={125}
            step={1}
            data-twist-ei
            style={{ '--pct': (ei - 75) * 2 + '%' } as CSSProperties}
            aria-valuetext={ei + '%'}
            value={ei}
            onChange={(e) => bend(+e.target.value)}
          />
        </label>
        <label className="ex-skin-input ntf-adjust">
          {t('ねじり剛性', 'Torsion GJ')} · {gj}%
          <input
            type="range"
            min={75}
            max={125}
            step={1}
            data-twist-gj
            style={{ '--pct': (gj - 75) * 2 + '%' } as CSSProperties}
            aria-valuetext={gj + '%'}
            value={gj}
            onChange={(e) => twist(+e.target.value)}
          />
        </label>
        <div className="ntf-reset">
          <span>
            {t('動圧', 'Dynamic pressure')} {selected.qPsf.toFixed(1)} psf
          </span>
          <button
            type="button"
            disabled={!changed}
            onClick={() => {
              bend(100)
              twist(100)
            }}
          >
            <RotateCcw />
            {t('基準剛性に戻す', 'Reset stiffness')}
          </button>
        </div>
        <p className="ex-crm-note">
          {t(
            '水平尾翼付きの別計算です。荷重は固定し、線形はりの剛性だけを変えます。実測に合わせた調整はしていません。CSVは基準剛性の値です。',
            'Separate wing–body–tail case. The sliders change linear stiffness at fixed load. CSV files use the original stiffness without fitting to test data.',
          )}{' '}
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/tunnel'}
          >
            {t('風洞と解析の条件', 'Study method')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/tunnel/twist.csv" download>
            <Download />
            {t('全測定位置', 'All stations')} CSV
          </a>
          <a href="./volume/tunnel-airframe.zip" download>
            <Download />
            {t('荷重と検算', 'Loads and checks')} ZIP
          </a>
        </div>
      </div>
    </section>
  )
}
