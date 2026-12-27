import { useState } from 'react'
import { Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import gvt from '../generated/gvt.json'
import './vibration-test.css'

const tabs = ['pairs', 'supports', 'damping'] as const
type Tab = (typeof tabs)[number]
const q = new URLSearchParams(location.search)
const initial = tabs.find((v) => q.get('gvt') === v && q.get('study') === 'gvt') ?? 'pairs'
const numbers = { pairs: 10, supports: 17, damping: 0 }
const trial = q.get('study') === 'gvt' ? Number(q.get('test')) - 1 : -1
const count = gvt.pairs.filter((r) => r.shape !== r.nearest).length
const fixed = (v: number) => v.toFixed(2)
const signed = (v: number) => (v > 0 ? '+' : '') + fixed(v) + '%'
const teal = '#70edd1'
const gold = '#ffc47f'
const white = '#dbeaf6'
const xs = '#9db6cb'
const source = './volume/prisms/gvt/'

type Graph = { t: Translator; row: number; pick: (i: number) => void }

function Matrix({ t, row, pick }: Graph) {
  const r = gvt.pairs[row]
  const x = (j: number) => 65 + j * 19
  const y = (i: number) => 34 + i * 16
  return (
    <>
      <div className="ex-chart-head">
        {t('形状の対応度', 'Cross-orthogonality')} <b>NASA · Fig. 4</b>
      </div>
      <svg viewBox="0 0 416 383" width="100%" aria-hidden="true">
        <text x="4" y="22" fill={xs} fontSize="12">
          GVT Hz
        </text>
        {gvt.fem.map((_, j) => (
          <text
            key={j}
            x={x(j) + 8}
            y="21"
            textAnchor="middle"
            fill={j + 7 === r.shape ? teal : j + 7 === r.nearest ? gold : xs}
            fontSize="12"
          >
            {j + 7}
          </text>
        ))}
        {gvt.scores.map((s, i) => (
          <g key={i} onClick={() => pick(i)} style={{ cursor: 'pointer' }}>
            <rect
              x="1"
              y={y(i) - 1}
              width="411"
              height="16"
              fill={i === row ? '#2a4d65' : 'transparent'}
            />
            <text
              x="56"
              y={y(i) + 11}
              textAnchor="end"
              fontSize="12"
              fill={i === row ? '#fff' : xs}
            >
              {fixed(gvt.pairs[i].gvtHz)}
            </text>
            {s.map((v, j) => (
              <rect
                x={x(j)}
                y={y(i)}
                width="16"
                height="13"
                rx="2"
                key={j}
                fill={v === null ? '#1d3449' : teal}
                fillOpacity={v === null ? 1 : 0.13 + v * 0.0087}
                stroke={
                  i === row && j + 7 === r.nearest
                    ? gold
                    : i === row && j + 7 === r.shape
                      ? '#fff'
                      : 'transparent'
                }
                strokeWidth="2.2"
              />
            ))}
            {i === row && <path d={'M5 ' + (y(i) + 2) + 'l7 5-7 5z'} fill={teal} />}
          </g>
        ))}
        <text x="65" y="381" fontSize="12" fill={white}>
          {t('列はFEMのモード番号', 'Columns show FEM mode numbers')}
        </text>
      </svg>
      <div className="gvt-key">
        <span>{t('未記載', 'Blank')}</span>
        <i /> <span>15</span>
        <i className="scale" />
        <span>100</span>
        <span className="nearest">{t('周波数が最も近い列', 'Nearest frequency')}</span>
      </div>
    </>
  )
}

function SupportGraph({ t, row, pick }: Graph) {
  const x = (v: number) => 38 + v * 9.15
  const y = (i: number) => 38 + i * 14
  return (
    <>
      <div className="ex-chart-head">
        {t('支持方法別の周波数', 'Frequency by support')}
        <b>NASA · Table 3</b>
      </div>
      <svg viewBox="0 0 416 406" width="100%" aria-hidden="true">
        {[5, 10, 15, 20, 25, 30, 35, 40].map((v) => (
          <g key={v}>
            <path d={'M' + x(v) + ' 28 V400'} stroke="#344e64" />
            <text x={x(v)} y="20" fill={xs} textAnchor="middle" fontSize="13">
              {v}
            </text>
          </g>
        ))}
        <text x="6" y="20" fill={xs} fontSize="12">
          Hz
        </text>
        {gvt.supports.map((r, i) => (
          <g key={i} onClick={() => pick(i)} style={{ cursor: 'pointer' }}>
            <rect
              x="0"
              y={y(i) - 7}
              width="416"
              height="14"
              fill={i === row ? '#315066' : 'transparent'}
            />
            <text x="29" y={y(i) + 4} textAnchor="end" fill={i === row ? '#fff' : xs} fontSize="11">
              {r.test}
            </text>
            {r.tiresHz !== null && (
              <>
                <path
                  d={'M' + x(r.softHz) + ' ' + y(i) + ' H' + x(r.tiresHz)}
                  stroke={white}
                  strokeWidth="1.5"
                />
                <rect
                  x={x(r.tiresHz) - 4.5}
                  y={y(i) - 4.5}
                  width="9"
                  height="9"
                  stroke={gold}
                  fill="none"
                  strokeWidth="1.8"
                />
              </>
            )}
            <circle cx={x(r.softHz)} cy={y(i)} r="3.3" fill={teal} />
          </g>
        ))}
      </svg>
      <div className="gvt-key">
        <span style={{ color: teal }}>● {t('軟支持', 'Soft supports')}</span>
        <span style={{ color: gold }}>□ {t('タイヤ接地', 'On tires')}</span>
      </div>
    </>
  )
}

// Dimensionless displacement from rest with initial displacement 1.
// Table 1 supplies the FEM frequency and the measured damping ratio separately.
export function ring(row: number, s: number) {
  const { femHz, zetaPct } = gvt.damping[row]
  const z = zetaPct / 100
  const w = 2 * Math.PI * femHz
  const wd = w * Math.sqrt(1 - z * z)
  const gain = Math.exp(-z * w * s)
  return {
    q: gain * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s)),
    envelope: (gain * w) / wd,
    half: Math.log(2) / (z * w),
  }
}

function RingGraph({ t, row }: Graph) {
  const half = ring(row, 0).half
  const limit = 3 * half
  const path = (f: (r: ReturnType<typeof ring>) => number) =>
    Array.from({ length: 1601 }, (_, i) => {
      const r = ring(row, (i / 1600) * limit)
      return (
        (i ? 'L' : 'M') + (44 + (354 * i) / 1600).toFixed(2) + ' ' + (171 - 123 * f(r)).toFixed(2)
      )
    }).join('')
  return (
    <>
      <div className="ex-chart-head">
        {t('自由振動の減衰', 'Free decay')}
        <b>NASA · Table 1 + SDOF</b>
      </div>
      <svg viewBox="0 0 416 353" width="100%" aria-hidden="true">
        {[-1, -0.5, 0, 0.5, 1].map((a) => (
          <g key={a}>
            <path d={'M44 ' + (171 - 123 * a) + 'H400'} stroke="#354d63" />
            <text x="37" y={175 - 123 * a} textAnchor="end" fill={white} fontSize="12">
              {a}
            </text>
          </g>
        ))}
        {[0, 1, 2, 3].map((n) => (
          <g key={n}>
            <path d={'M' + (44 + 118 * n) + ' 43 V300'} stroke="#456076" strokeDasharray="3 5" />
            <text x={44 + 118 * n} y="322" textAnchor="middle" fill={white} fontSize="12">
              {fixed(n * half)}
            </text>
          </g>
        ))}
        <text x="44" y="28" fontSize="12" fill={xs}>
          q(t) / q(0)
        </text>
        <text x="224" y="348" fontSize="12" textAnchor="middle" fill={xs}>
          {t('時間', 'Time')} (s)
        </text>
        <path d={path((r) => r.q)} stroke={teal} strokeWidth="1.2" fill="none" />
        {[1, -1].map((sign) => (
          <path
            key={sign}
            d={path((r) => sign * r.envelope)}
            stroke={gold}
            strokeWidth="1.5"
            fill="none"
          />
        ))}
      </svg>
      <div className="gvt-key">
        <span style={{ color: teal }}>{t('計算した変位比', 'Simulated displacement ratio')}</span>
        <span style={{ color: gold }}>{t('振幅の包絡線', 'Amplitude envelope')}</span>
      </div>
    </>
  )
}

function movements(t: Translator) {
  return [
    t('主翼の対称1次曲げ', 'Wing, symmetric bending 1'),
    t('尾部ロール・主翼の逆対称1次曲げ', 'Tail roll and asymmetric wing flexure'),
    t('全遊動尾翼のロールとヨー・胴体の横曲げ', 'Stabilator roll/yaw and lateral body flexure'),
    t('全遊動尾翼のロールとヨー', 'Stabilator roll and yaw'),
    t('方向舵の回転', 'Rudder motion'),
    t('全遊動尾翼の回転', 'Stabilator pivot'),
    t('主翼の逆対称ねじり', 'Wing, antisymmetric twist'),
    t('垂直尾翼曲げ・全遊動尾翼ロール', 'Fin flexure and stabilator roll'),
    t('主翼の対称ねじり', 'Wing, symmetric twist'),
    t('補助翼の対称運動・方向舵', 'Ailerons moving together with rudder'),
    t('主翼の対称前後運動', 'Wing fore-aft, symmetric'),
    t('胴体の上下曲げ', 'Fuselage, vertical flexure'),
    t('補助翼の対称運動・全遊動尾翼曲げ', 'Ailerons together with stabilator flexure'),
    t('主翼の逆対称2次曲げ', 'Wing, antisymmetric bending 2'),
    t('機首ブームの横振れ', 'Nose probe, lateral'),
    t('主翼の対称2次曲げ', 'Wing, symmetric bending 2'),
    t('機首ブームの縦振れ', 'Nose probe, vertical'),
    t('補助翼の逆対称運動', 'Ailerons moving in opposition'),
    t('補助翼とフラップの逆位相運動', 'Ailerons opposed to flap and wing motion'),
    t('全遊動尾翼曲げ・回転と翼端の運動', 'Stabilator flexure and pivot with winglets'),
    t('方向舵の回転・ねじり', 'Rudder pivot and twist'),
    t('翼端の逆対称曲げ', 'Winglets, antisymmetric flexure'),
    t('翼端の対称曲げ', 'Winglets, symmetric flexure'),
    t('全遊動尾翼の回転と対称曲げ', 'Stabilator pivot with symmetric flexure'),
    t('フラップの対称運動', 'Flaps moving together'),
    t('フラップの逆対称運動', 'Flaps moving in opposition'),
  ]
}

type Props = { t: Translator; lang: Locale; app: string }
export function VibrationTest({ t, lang, app }: Props) {
  const [tab, setTab] = useState<Tab>(initial)
  const [rows, setRows] = useState({
    ...numbers,
    [initial]:
      Number.isInteger(trial) && trial >= 0 && trial < gvt[initial].length
        ? trial
        : numbers[initial],
  })
  const row = rows[tab]
  const update = (next: Tab, i: number) => {
    setTab(next)
    setRows({ ...rows, [next]: i })
    const params = new URLSearchParams({ lang, study: 'gvt', gvt: next, test: String(i + 1) })
    history.replaceState(null, '', '?' + params + location.hash)
  }
  const pick = (i: number) => update(tab, i)
  const graph = { t, row, pick }
  const titles = {
    pairs: t('振動形状と周波数', 'Shape and frequency'),
    supports: t('支持方法', 'Supports'),
    damping: t('減衰', 'Damping'),
  }
  const p = gvt.pairs[rows.pairs],
    s = gvt.supports[rows.supports],
    d = gvt.damping[rows.damping]
  const soft = movements(t)
  const labels =
    tab === 'pairs'
      ? gvt.pairs.map((r) => 'GVT ' + r.test + ' · ' + fixed(r.gvtHz) + ' Hz')
      : tab === 'supports'
        ? gvt.supports.map((r) => 'GVT ' + r.test + ' · ' + fixed(r.softHz) + ' Hz')
        : gvt.damping.map((r) => 'FEM ' + r.mode + ' · ' + fixed(r.femHz) + ' Hz')
  const file = (key: string) => (
    <a download data-vibration-file={key} href={source + key + '.csv'}>
      <Download /> {key}.csv
    </a>
  )
  const method =
    'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms#gvt'
  return (
    <section className="ex-crm ex-gvt" data-research="gvt" aria-labelledby="gvt-title">
      <div>
        <small>NASA · X-57 Mod II · GVT</small>
        <h2 id="gvt-title">
          {t('周波数が近ければ、同じ振動？', 'Does a nearby frequency mean the same mode?')}
        </h2>
        <div className="gvt-tabs">
          {tabs.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={tab === k}
              data-gvt-tab={k}
              onClick={() => update(k, rows[k])}
            >
              {titles[k]}
            </button>
          ))}
        </div>
        <label className="gvt-select">
          {tab === 'damping' ? t('解析モード', 'FEM mode') : t('試験モード', 'Test mode')}
          <select data-gvt-row value={row + 1} onChange={(e) => pick(Number(e.target.value) - 1)}>
            {labels.map((v, i) => (
              <option value={i + 1} key={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div data-gvt-details aria-live="polite">
          {tab === 'pairs' ? (
            <>
              <table className="ex-placement-table">
                <thead>
                  <tr>
                    <th>{t('選び方', 'Pick by')}</th>
                    <th>FEM</th>
                    <th>Hz</th>
                    <th>Δ</th>
                    <th>{t('対応度', 'Score')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr data-current="true">
                    <th scope="row">{t('形状', 'Shape')}</th>
                    <td>{p.shape}</td>
                    <td>{fixed(p.shapeHz)}</td>
                    <td>{signed(p.shapePct)}</td>
                    <td>{p.score}</td>
                  </tr>
                  <tr>
                    <th scope="row">{t('周波数', 'Hz')}</th>
                    <td>{p.nearest}</td>
                    <td>{fixed(p.nearestHz)}</td>
                    <td>{signed(p.nearestPct)}</td>
                    <td>{p.nearestScore ?? '—'}</td>
                  </tr>
                </tbody>
              </table>
              <p>
                {t(
                  '全21行のうち' +
                    count +
                    '行で、周波数が最も近い解析モードと、振動形状の対応度が最も高いモードが異なります。',
                  'In ' +
                    count +
                    ' of 21 tests, the nearest frequency and the highest displayed shape score point to different modes.',
                )}
              </p>
              <p className="ex-crm-note">
                {t(
                  '図4の交差直交性の表示値を各行で比較しています。同じ列を複数行で選ぶ場合があります。空欄は未記載です。差は図中の周波数から再計算しています。',
                  'Each row uses the largest cross-orthogonality entry shown in Fig. 4. Several rows can select one column. Blanks are unreported. Differences use the rounded frequencies in the figure.',
                )}
              </p>
            </>
          ) : tab === 'supports' ? (
            <>
              <p>
                <b>{soft[row]}</b>
              </p>
              <div className="gvt-readout">
                <div>
                  {t('軟支持', 'Soft supports')}
                  <b>{fixed(s.softHz)} Hz</b>
                </div>
                <div>
                  {t('タイヤ接地', 'On tires')}
                  <b>{s.tiresHz === null ? '—' : fixed(s.tiresHz) + ' Hz'}</b>
                </div>
                <div>
                  Δ<b>{s.shiftPct === null ? '—' : signed(s.shiftPct)}</b>
                </div>
              </div>
              <p>
                {s.coupledWith !== null
                  ? t(
                      'タイヤ接地時には試験番号' +
                        s.coupledWith +
                        'の運動と連成し、同じ周波数で観測されました。',
                      'On tires this mode coupled to test ' +
                        s.coupledWith +
                        '. The report gives both the same frequency.',
                    )
                  : s.tiresHz === null
                    ? t(
                        'タイヤ接地時の対応する振動は報告されていません。',
                        'No corresponding mode was reported on tires.',
                      )
                    : t(
                        '左は機体を柔らかく吊った状態、中央はタイヤで支えた状態の実測値です。',
                        'Both are measured. The change is relative to suspension on soft supports.',
                      )}
              </p>
              <p className="ex-crm-note">
                {t(
                  '地上振動試験の表3から全26件を収録。全遊動尾翼のカウンターウェイト用ブロックは外した状態です。図4と試験番号は共通ではありません。',
                  'Table 3 covers 26 test modes with the stabilator counterweight block removed. These row numbers apply only to the support study.',
                )}
              </p>
            </>
          ) : (
            <>
              <div className="gvt-readout">
                <div>
                  {t('解析値', 'FEM')}
                  <b>{fixed(d.femHz)} Hz</b>
                </div>
                <div>
                  {t('実測', 'Measured')} ζ<b>{fixed(d.zetaPct)}%</b>
                </div>
                <div>
                  {t('半減時間', 'Half-life')}
                  <b>{ring(row, 0).half.toFixed(3)} s</b>
                </div>
              </div>
              <p>
                {t(
                  '変位1、速度0から放すと、振幅の包絡線が半分になるまで何秒かかるかを計算します。',
                  'Release at unit displacement with zero velocity. The half-life is the time for the amplitude envelope to halve.',
                )}
              </p>
              <p className="ex-crm-note">
                {t(
                  '表1の解析周波数と実測減衰比を使った1自由度の計算例です。試験波形ではありません。表1と図4では周波数に差があり、別々に表示しています。',
                  'A one-degree-of-freedom simulation uses the FEM frequency and measured damping ratio from Table 1. The curve is synthetic. Frequencies in Table 1 and Fig. 4 differ and are kept separate.',
                )}
              </p>
            </>
          )}
        </div>
        <p className="ex-crm-note">
          {t(
            'NASAの実機試験と解析に基づきます。上の電動機の中実モデルは別機体です。',
            'This NASA study concerns a different aircraft from the solid blended-wing example.',
          )}{' '}
          <a href={tab === 'supports' ? gvt.experiment : gvt.model}>NASA NTRS ↗</a> ·{' '}
          <a href={method}>{t('読み方', 'Method')} ↗</a>
        </p>
        <div className="ex-research-files">
          {file(tab)}
          {tab === 'pairs' && file('scores')}
        </div>
      </div>
      <figure className="ex-study-chart" aria-label={titles[tab]}>
        {tab === 'pairs' ? (
          <Matrix {...graph} />
        ) : tab === 'supports' ? (
          <SupportGraph {...graph} />
        ) : (
          <RingGraph {...graph} />
        )}
      </figure>
    </section>
  )
}
