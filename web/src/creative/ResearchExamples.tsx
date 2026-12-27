import { useState, type CSSProperties } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { Tunnel } from './Tunnel'
import { ReliefExample } from './ReliefExample'
import { EquilibriumExample } from './EquilibriumExample'
import { CycleExample } from './CycleExample'
import { VibrationTest } from './VibrationTest'
import { RotorExample } from './RotorExample'
import { WakeExample } from './wake/WakeExample'
import { BatteryPlacement } from './placement/BatteryPlacement'
import { WeightExample } from './WeightExample'
import { S10 } from './s10/S10'
import { FlutterExample } from './FlutterExample'
import { PulseExample } from './PulseExample'
import { PlacementExample } from './PlacementExample'
import { CruiseExample } from './CruiseExample'
import { AirframeStudy } from './airframes/AirframeStudy'
import { QuadraticStudy } from './quadratic/QuadraticStudy'
import { PressureStudy } from './pressure/PressureStudy'
import { MatchedLiftExample } from './MatchedLiftExample'
import { LevelExamples } from './LevelExamples'
import { PrismExamples } from './PrismExamples'
import { SizingExample } from './SizingExample'
import { ExpansionExample } from './ExpansionExample'
import { X57Example } from './X57Example'
import { FlightHeatExample } from './FlightHeatExample'
import { WallHeatExamples } from './WallHeatExamples'
import { PairedExamples } from './PairedExamples'
import { EulerExamples } from './EulerExamples'
import { MaterialCycles } from './MaterialCycles'
import { Wingbox } from './Wingbox'
import refs from '../generated/volume-comparisons.json'
import type { Locale, Translator } from '../common'
import { transportCase } from './volume/stl'

const signed = (n: number) => (n > 0 ? '+' : '') + n + '°'
type Metric = 'CFy' | 'CMz' | 'maxDispMm'
type Props = { t: Translator; lang: Locale; app: string }
const link = (key: string, plot: string, lang: Locale) =>
  '../?creative=bwb&show=volume&case=' + key + '&plot=' + plot + '&lang=' + lang

function Sideslip({ t, lang, app }: Props) {
  const [beta, choose] = useState(3)
  const [metric, select] = useState<Metric>('CFy')
  const fields: [Metric, string][] = [
    ['CFy', t('横力係数', 'Side force') + ' CFy'],
    ['CMz', t('ヨー', 'Yaw') + ' CMz'],
    ['maxDispMm', t('最大変位', 'Displacement') + ' mm'],
  ]
  const values = refs.vertical.filter((r) => r.mach === 0.85)
  const groups = [
    {
      name: t('垂直尾翼あり', 'With fin'),
      shape: 'WBNPTV',
      color: '#6ee5d5',
      folder: 'vertical',
    },
    {
      name: t('垂直尾翼なし', 'Without fin'),
      shape: 'WBNPT',
      color: '#ffbc74',
      folder: 'crm',
    },
  ].map((g) => ({
    ...g,
    series: values
      .filter((r) => r.configuration === g.shape)
      .sort((a, b) => a.sideslip - b.sideslip),
  }))
  const x = (v: number) => 206 + v * 46
  const limit = Math.max(...values.map((r) => Math.abs(r[metric])))
  const displacement = metric === 'maxDispMm'
  const y = (v: number) => (displacement ? 205 - (v / limit) * 170 : 119 - (v / limit) * 83)
  const format = (n: number) => n.toFixed(displacement ? 1 : 5)
  const plot = displacement ? 'movement' : 'pressure'
  return (
    <section className="ex-crm" data-research="vertical" aria-labelledby="ex-fin-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            value={metric}
            onChange={(e) => select(e.target.value as Metric)}
            aria-label={t('比較する量', 'Comparison quantity')}
          >
            {fields.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <b>M 0.85 · α 2.5°</b>
        </div>
        <svg viewBox="0 0 412 239" width="100%" aria-hidden="true">
          {[-3, 0, 3].map((v) => (
            <g key={v}>
              <path
                d={'M' + x(v) + ' 16V210'}
                stroke={v === beta ? '#ecf9fd' : '#405664'}
                strokeDasharray={v === beta ? '4 4' : 'none'}
              />
              <text x={x(v)} y="229" fill="#cae5ef" textAnchor="middle" fontSize="13">
                β {signed(v)}
              </text>
            </g>
          ))}
          {(displacement
            ? [0, 200, 400]
            : metric === 'CFy'
              ? [-0.05, 0, 0.05]
              : [-0.005, 0, 0.005]
          ).map((v) => (
            <g key={v}>
              <path
                d={'M49 ' + y(v) + 'H383'}
                stroke={v === 0 ? '#89a6bc' : '#415769'}
                strokeWidth=".9"
              />
              <text x="43" y={y(v) + 4} textAnchor="end" fill="#cae5ef" fontSize="12">
                {v}
              </text>
            </g>
          ))}
          {groups.map((g, i) => (
            <g key={g.shape}>
              <polyline
                fill="none"
                stroke={g.color}
                strokeWidth="2.7"
                strokeDasharray={i ? '7 4' : 'none'}
                points={g.series.map((v) => x(v.sideslip) + ',' + y(v[metric])).join(' ')}
              />
              {g.series.map((v) => (
                <circle
                  key={v.case}
                  cx={x(v.sideslip)}
                  cy={y(v[metric])}
                  r={v.sideslip === beta ? 6.5 : 4}
                  fill={i ? '#162a3e' : g.color}
                  stroke={g.color}
                  strokeWidth="2"
                />
              ))}
            </g>
          ))}
        </svg>
        <div className="ex-chart-values" aria-live="polite">
          {groups.map((g) => (
            <div key={g.shape} style={{ color: g.color }}>
              {g.name} · β {signed(beta)}
              <b>
                {format(g.series.find((v) => v.sideslip === beta)![metric])}
                {displacement ? ' mm' : ''}
              </b>
            </div>
          ))}
        </div>
      </figure>
      <div>
        <small>NASA CRM + ONERA VTP · SU2 EULER</small>
        <h2 id="ex-fin-title">
          {t('横滑り時に垂直尾翼はどう働く？', 'What changes when you add a vertical tail?')}
        </h2>
        <p>
          {t(
            '横滑り角を選び、同じ速度・迎角で垂直尾翼の有無を比べます。横力、ヨーモーメント、機体の変位を切り替えてみてください。',
            'Choose a sideslip angle and compare the two airframes at the same Mach and incidence. Switch between side force, yaw and peak displacement.',
          )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('横滑り角', 'Sideslip')}>
          {[-3, 0, 3].map((v) => (
            <button
              key={v}
              type="button"
              data-example-beta={v}
              aria-pressed={v === beta}
              onClick={() => choose(v)}
            >
              β {signed(v)}
            </button>
          ))}
        </div>
        <div className="ex-crm-links">
          {groups.map((g) => (
            <a
              key={g.shape}
              data-example-fin={g.folder}
              href={link(transportCase(g.folder, 0.85, beta), plot, lang)}
            >
              {g.name}
              <ArrowRight />
            </a>
          ))}
          <a href={link('fin35', 'mach', lang)} data-example-fin="mach">
            {t('M 0.35 断面', 'M 0.35 slice')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '主翼・胴体・ナセル・パイロン・水平尾翼を共通にした独自比較。機体軸の係数で、格子も構成ごとに異なります。',
            'Both models include wing, body, nacelles, pylons and horizontal tail. Body-axis coefficients on separate grids.',
          )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/vertical'
            }
          >
            {t('前提と格子品質', 'Assumptions and grid quality')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/vertical-airframe.zip" download>
            <Download /> {t('尾翼あり', 'With fin')} ZIP
          </a>
          <a href="./volume/lateral-airframe.zip" download>
            <Download /> {t('尾翼なし ±3°', 'Without fin ±3°')} ZIP
          </a>
          <a href="./volume/vertical/sideslip.csv" download>
            <Download /> CSV
          </a>
        </div>
      </div>
    </section>
  )
}

function Viscous({ t, lang, app }: Props) {
  const a = refs.wall
  const limit = Math.max(...refs.viscous.map((r) => r.CD))
  const cd = a.half.CD
  return (
    <section className="ex-crm" data-research="rans" aria-labelledby="ex-rans-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <span>{t('抗力係数', 'Drag coefficient')} CD</span>
          <b>M 0.85 · α 2.791°</b>
        </div>
        <div className="ex-drag">
          {refs.viscous.map((r) => (
            <div key={r.method}>
              <div>
                <span>{r.method}</span>
                <b>{r.CD.toFixed(5)}</b>
              </div>
              <div className="ex-drag-track">
                {r.method === 'RANS · SA' ? (
                  <>
                    <i
                      style={{
                        width: (a.pressureHalf.CD / limit) * 100 + '%',
                        background: '#6ee5d5',
                      }}
                    />
                    <i
                      style={{
                        width: (a.viscousHalf.CD / limit) * 100 + '%',
                        background: '#ffbc74',
                      }}
                    />
                  </>
                ) : (
                  <i style={{ width: (r.CD / limit) * 100 + '%' }} />
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="ex-chart-values">
          <div style={{ color: '#6ee5d5' }}>
            RANS · {t('圧力', 'Pressure')}
            <b>{a.pressureHalf.CD.toFixed(5)}</b>
          </div>
          <div style={{ color: '#ffbc74' }}>
            RANS · {t('粘性', 'Viscous')}
            <b>{a.viscousHalf.CD.toFixed(5)}</b>
          </div>
        </div>
      </figure>
      <div>
        <small>DPW5 {refs.wall.configuration.level} · SU2 RANS · Re 5,000,000</small>
        <h2 id="ex-rans-title">
          {t('抗力のうち、粘性が占める割合は？', 'How much drag comes from viscosity?')}
        </h2>
        <p>
          {t('この主翼・胴体の試算で粘性項は総抗力の', 'Viscous drag accounts for ')}
          <strong>{((100 * a.viscousHalf.CD) / cd).toFixed(1)}%</strong>
          {t(
            'です。機体表面で壁面摩擦とy⁺を調べ、圧力のみで変形を再計算してみてください。',
            ' of drag for this wing–body calculation. Inspect skin friction and y⁺, then recompute displacement under pressure alone.',
          )}
        </p>
        <div className="ex-crm-links">
          {[
            ['friction', t('壁面摩擦', 'Skin friction')],
            ['yplus', 'y⁺'],
            ['mach', t('マッハ数断面', 'Mach slice')],
            ['movement', t('変位', 'Displacement')],
          ].map(([plot, title]) => (
            <a key={plot} href={link('rans', plot, lang)} data-example-rans={plot}>
              {title}
              <ArrowRight />
            </a>
          ))}
        </div>
        <p className="ex-crm-note">
          {t(
            '風洞値はDPW4のCL=0.5補間点。CFDはその迎角での別計算です。RANSは対称半機の粗い格子で、尾翼・ナセルは含みません。',
            'The DPW4 tunnel point is interpolated to CL=0.5. CFD uses its incidence. RANS uses a coarse symmetry half grid without tails or nacelles.',
          )}{' '}
          <a href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/rans'}>
            {t('条件と収束履歴', 'Setup and convergence')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/rans-airframe.zip" download>
            <Download /> RANS + FEM ZIP
          </a>
          <a href="./volume/rans/comparison.csv" download>
            <Download /> CSV
          </a>
        </div>
      </div>
    </section>
  )
}

function Skin({ t, lang, app }: Props) {
  const cases = refs.skin
  const [index, choose] = useState(cases.findIndex((x) => x.skinThicknessMm === 2))
  const r = cases[index],
    base = cases[0]
  const x = (n: number) => 45 + (323 * n) / cases[cases.length - 1].skinMassKg
  const y = (n: number) => 202 - (170 * (n - 150)) / 260
  const open = (a: typeof r, plot: string) =>
    link('fin85p', plot, lang) +
    '&fem=' +
    encodeURIComponent(
      JSON.stringify({
        pressurePa: a.pressurePa,
        youngGpa: a.youngGpa,
        skinThicknessMm: a.skinThicknessMm,
        skinYoungGpa: a.skinYoungGpa,
        skinDensity: a.skinDensity,
      }),
    )
  return (
    <section className="ex-crm" data-research="skin" aria-labelledby="ex-skin-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <span>{t('最大変位', 'Peak displacement')} · mm</span>
          <b>q = {r.pressurePa} Pa</b>
        </div>
        <svg viewBox="0 0 412 250" width="100%" aria-hidden="true">
          {[150, 200, 250, 300, 350, 400].map((n) => (
            <g key={n}>
              <path d={'M45 ' + y(n) + 'H375'} stroke="#415769" />
              <text x="35" y={y(n) + 4} textAnchor="end" fontSize="12" fill="#cae5ef">
                {n}
              </text>
            </g>
          ))}
          {[0, 5, 10, 15, 20, 25].map((n) => (
            <text key={n} x={x(1000 * n)} y="222" textAnchor="middle" fontSize="12" fill="#cae5ef">
              {n}
            </text>
          ))}
          <text x="206" y="245" textAnchor="middle" fontSize="13" fill="#cae5ef">
            {t('外板の質量', 'Skin mass')} · t
          </text>
          <path
            d={'M' + x(r.skinMassKg) + ' 202V' + y(r.maxDispMm) + 'H45'}
            stroke="#ffbc74"
            strokeDasharray="4 4"
            fill="none"
          />
          <polyline
            fill="none"
            stroke="#6ee5d5"
            strokeWidth={2.8}
            points={cases.map((v) => x(v.skinMassKg) + ',' + y(v.maxDispMm)).join(' ')}
          />
          {cases.map((v, i) => (
            <circle
              key={v.skinThicknessMm}
              cx={x(v.skinMassKg)}
              cy={y(v.maxDispMm)}
              r={i === index ? 7 : 4}
              fill={i === index ? '#ffbc74' : '#6ee5d5'}
              stroke="#152838"
              strokeWidth="1.5"
            />
          ))}
        </svg>
        <div className="ex-chart-values" aria-live="polite">
          <div style={{ color: '#6ee5d5' }}>
            {t('最大変位', 'Displacement')}
            <b>{r.maxDispMm.toFixed(1)} mm</b>
          </div>
          <div style={{ color: '#ffbc74' }}>
            {t('外板のみ', 'Skin only')}
            <b>{(r.skinMassKg / 1000).toFixed(2)} t</b>
          </div>
        </div>
      </figure>
      <div>
        <small>WBNPTV · TET4 + TRI3</small>
        <h2 id="ex-skin-title">
          {t(
            '外板を厚くすると、どれだけたわみが減る？',
            'How does skin thickness affect deflection?',
          )}
        </h2>
        <p>
          {t(
            '横滑り+3°の圧力分布を使い、動圧を500 Paにそろえた7つの条件です。外板と内部の応力を別々に調べられます。',
            'Seven studies share the +3° pressure distribution scaled to 500 Pa. Open a case to inspect core and skin stresses separately.',
          )}
        </p>
        <label className="ex-skin-input">
          {t('外板厚さ', 'Skin thickness')} · {r.skinThicknessMm} mm
          <input
            type="range"
            data-skin-thickness
            style={
              {
                '--pct': (index / (cases.length - 1)) * 100 + '%',
              } as CSSProperties
            }
            min={0}
            max={cases.length - 1}
            step={1}
            value={index}
            aria-valuetext={r.skinThicknessMm + ' mm'}
            onChange={(e) => choose(Number(e.target.value))}
          />
        </label>
        <div className="ex-crm-links">
          <a data-example-skin="stress" href={open(r, index ? 'membrane' : 'stress')}>
            {index ? t('外板応力', 'Skin stress') : t('内部応力', 'Core stress')}
            <ArrowRight />
          </a>
          <a data-example-skin="movement" href={open(r, 'movement')}>
            {t('変形', 'Displacement')}
            <ArrowRight />
          </a>
          <a data-example-skin="bare" href={open(base, 'movement')}>
            {t('外板なし', 'Bare core')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '内部は0.7 GPaの中実体、外板は70 GPaの等方性膜です。外板質量は全面積×厚さ×2,700 kg/m³の概算です。',
            'The model uses a 0.7 GPa solid core and a 70 GPa isotropic membrane. Skin mass uses the entire surface area, thickness and 2,700 kg/m³.',
          )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' +
              app +
              '/tree/master/examples/volume/vertical#skin'
            }
          >
            {t('計算法と限界', 'Method and limits')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/skin-airframe.zip" download>
            <Download /> {t('0・2 mmの比較', '0 and 2 mm')} ZIP
          </a>
          <a href="./volume/vertical/skin.csv" download>
            <Download /> CSV
          </a>
        </div>
      </div>
    </section>
  )
}

export function ResearchExamples(props: Props) {
  return (
    <>
      <EulerExamples {...props} />
      <PrismExamples {...props} />
      <LevelExamples {...props} />
      <MatchedLiftExample {...props} />
      <PressureStudy {...props} />
      <QuadraticStudy {...props} />
      <AirframeStudy {...props} />
      <CruiseExample {...props} />
      <RotorExample {...props} />
      <WakeExample {...props} />
      <PlacementExample {...props} />
      <PulseExample {...props} />
      <S10 {...props} />
      <FlutterExample {...props} />
      <VibrationTest {...props} />
      <WallHeatExamples {...props} />
      <BatteryPlacement {...props} />
      <FlightHeatExample {...props} />
      <SizingExample {...props} />
      <ExpansionExample {...props} />
      <X57Example {...props} />
      <PairedExamples {...props} />
      <WeightExample {...props} />
      <EquilibriumExample {...props} />
      <Elastic {...props} />
      <Wingbox {...props} />
      <MaterialCycles {...props} />
      <Tunnel {...props} />
      <Sideslip {...props} />
      <Skin {...props} />
      <Viscous {...props} />
      <CycleExample {...props} />
      <ReliefExample {...props} />
    </>
  )
}

function Elastic({ t, lang, app }: Props) {
  const cases = refs.elastic
  const [i, set] = useState(cases.length - 1)
  type Field = 'maxDispMm' | 'CL' | 'CD' | 'CMy' | 'interfaceMm'
  const [field, select] = useState<Field>('maxDispMm')
  const base = cases[0],
    current = cases[i],
    last = cases.at(-1)!
  const error = field === 'interfaceMm'
  const digits = field === 'maxDispMm' ? 2 : 6
  const unit = field === 'maxDispMm' || error ? ' mm' : ''
  const fields: [Field, string][] = [
    ['maxDispMm', t('最大変位', 'Peak displacement')],
    ['CL', t('揚力 CL', 'Lift CL')],
    ['CD', t('抗力 CD', 'Drag CD')],
    ['CMy', t('ピッチモーメント CMy', 'Pitch moment CMy')],
    ['interfaceMm', t('壁面の最大差', 'Wall mismatch')],
  ]
  const xs = (k: number) => 73 + (305 * k) / (cases.length - 1)
  const transform = (v: number) => (error ? Math.log10(Math.max(v, 1e-10)) : v)
  const values = cases.map((r) => transform(r[field]))
  const lo = Math.min(...values),
    hi = Math.max(...values)
  const ys = (v: number) => 36 + (138 * (hi - v)) / (hi - lo || 1)
  const fmt = (v: number) => v.toFixed(digits) + unit
  const title = t('翼がたわむと揚力はどう変わる？', 'How does flexing change lift?')
  const section = field === 'maxDispMm' ? 'movement' : field === 'CD' ? 'mach' : 'pressure'
  return (
    <section className="ex-crm" data-research="elastic" aria-labelledby="ex-elastic-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            value={field}
            aria-label={t('連成履歴の表示量', 'Coupling metric')}
            onChange={(e) => select(e.target.value as Field)}
          >
            {fields.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
                {unit}
              </option>
            ))}
          </select>
          <b>{error ? 'log₁₀ · ' : ''}M 0.85 · α 2.5°</b>
        </div>
        <svg
          viewBox="0 0 410 214"
          role="img"
          aria-label={
            fields.find((r) => r[0] === field)![1] +
            ' ' +
            fmt(base[field]) +
            ' → ' +
            fmt(last[field])
          }
        >
          {[hi, (hi + lo) / 2, lo].map((v, k) => (
            <g key={k}>
              <path d={'M73 ' + ys(v) + 'H387'} stroke="#537088" strokeDasharray="4 4" />
              <text x="65" y={ys(v) + 4} fill="#c3d8e6" fontSize="12" textAnchor="end">
                {error ? (10 ** v).toPrecision(2) : v.toFixed(digits === 2 ? 1 : 5)}
              </text>
            </g>
          ))}
          {error && lo < transform(0.05) && (
            <g>
              <path
                d={'M73 ' + ys(transform(0.05)) + 'H387'}
                stroke="#ffbc74"
                strokeDasharray="4 5"
              />
              <text x="79" y={ys(transform(0.05)) - 5} fill="#ffbc74" fontSize="12">
                0.05 mm
              </text>
            </g>
          )}
          <polyline
            fill="none"
            stroke="#6ee5d5"
            strokeWidth="2.6"
            points={values.map((v, j) => xs(j) + ',' + ys(v)).join(' ')}
          />
          <path
            d={'M' + xs(i) + ' ' + ys(values[i]) + 'V182'}
            stroke="#ffbc74"
            strokeDasharray="4 4"
          />
          {values.map((v, j) => (
            <g key={j}>
              <circle
                cx={xs(j)}
                cy={ys(v)}
                r={i === j ? 7 : 4}
                fill={i === j ? '#ffbc74' : '#6ee5d5'}
                stroke="#152838"
                strokeWidth="1.5"
              />
              <text
                x={xs(j)}
                y="201"
                textAnchor="middle"
                fontSize="13"
                fill={i === j ? '#ffbc74' : '#c3d8e6'}
              >
                {j}
              </text>
            </g>
          ))}
        </svg>
        <div className="ex-chart-values" aria-live="polite">
          <div style={{ color: '#6ee5d5' }}>
            {t('初期の流れで計算', 'Original flow')}
            <b>{fmt(base[field])}</b>
          </div>
          <div style={{ color: '#ffbc74' }}>
            {t('連成反復', 'Coupling step')} {i}
            <b>{fmt(current[field])}</b>
          </div>
        </div>
      </figure>
      <div>
        <small>WBNPTV · SU2 EULER + TET4</small>
        <h2 id="ex-elastic-title">{title}</h2>
        <p>
          {t(
            '翼がたわむと機体まわりの流れも変わります。変形した全機で空気力を解き直し、圧力を構造に戻しました。最終的な揚力係数の変化は ',
            'Bending changes the flow. After updating the mesh and recomputing pressure on the deformed airframe, the final lift coefficient changed by ',
          )}
          {((last.CL / base.CL - 1) * 100).toFixed(2)}%{t('です。', '.')}
          {error &&
            t(
              ' 壁面のずれ0.05 mmに加え、変位の相対差と3つの空力係数で収束を判定します。',
              ' We require a wall gap of at most 0.05 mm, a small relative displacement error and stable lift, drag and pitch moment coefficients.',
            )}
        </p>
        <div className="ex-beta" role="group" aria-label={t('連成回', 'Coupling step')}>
          {cases.map((_, j) => (
            <button
              key={j}
              type="button"
              aria-pressed={i === j}
              data-example-iteration={j}
              onClick={() => set(j)}
            >
              {j === 0 ? t('初期', 'Start') : j === cases.length - 1 ? t('収束', 'Settled') : j}
            </button>
          ))}
        </div>
        <div className="ex-crm-links">
          <a href={link('fin85', section, lang)} data-example-elastic="start">
            {t('変形前の流れ', 'Original flow')}
            <ArrowRight />
          </a>
          <a href={link('flex85', section, lang)} data-example-elastic="end">
            {t('連成後の全機', 'Coupled result')}
            <ArrowRight />
          </a>
          <a href={link('flex85', 'mach', lang)} data-example-elastic="mach">
            {t('変形後の断面', 'Deformed slice')}
            <ArrowRight />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '定常・推力なしの数値実験です。ブラウザは選んだ流れ場の圧力を固定し、構造を計算します。',
            'Steady, unpowered experiment. The browser holds the chosen flow field fixed and solves the structure.',
          )}{' '}
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/elastic'}
          >
            {t('反復と収束判定', 'Iteration and convergence')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href="./volume/elastic-airframe.zip" download>
            <Download />
            FSI + FEM ZIP
          </a>
          <a data-example-bwb href={link('bwb35', 'movement', lang)}>
            {t('自作機の例 · BWBの変形', 'Custom study · BWB deformation')} ↗
          </a>
          <a href="./volume/custom/design.json" download>
            <Download />
            BWB · {t('入力設計', 'Design')} JSON
          </a>
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/custom'}
          >
            {t('自分の設計で実行', 'Run your own design')} ↗
          </a>
          <a href="./volume/elastic/coupling.csv" download>
            <Download />
            {t('連成履歴', 'Coupling')} CSV
          </a>
        </div>
      </div>
    </section>
  )
}
