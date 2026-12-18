import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Chart } from './Chart'
import BeamView from './BeamView'
import { fmt, units, reason } from './format'
import { Stats, Panel, Notice, Reference, Missing, Pick, Table } from './Pieces'
import type { ViewProps, Beam } from './types'
import type { T } from '../types'

function SpanMap({ t, beam: b, taper, fy }: { t: T; beam: Beam; taper: number; fy: number }) {
  const n = b.trace.length - 1
  const depth = (eta: number) => 44 * (1 + (taper - 1) * eta)
  const x = (eta: number) => 16 + 508 * eta
  const point = b.trace[b.critical]
  const y = (eta: number, k = 1) => 60 + k * depth(eta)
  return (
    <div className="en-map">
      <div className="en-row">
        <b>{t('半翼の曲げ応力', 'Semi-wing bending stress')}</b>
        <span>
          {t('最大位置', 'Peak station')} {units(point.xM, 'm')}
        </span>
      </div>
      <svg
        viewBox="0 0 540 119"
        role="img"
        aria-label={t(
          '片翼の応力分布。破線は最大応力位置',
          'Spanwise stress map with a marker at the critical station',
        )}
      >
        {b.trace.slice(0, -1).map((row, i) => {
          const a = i / n,
            e = (i + 1) / n,
            r = (row.stressMpa + b.trace[i + 1].stressMpa) / 2 / fy
          const color = r > 1 ? 'var(--en-alert)' : r > 0.8 ? 'var(--en-orange)' : 'var(--en-line)'
          return (
            <polygon
              key={i}
              points={[
                [x(a), y(a, -1)],
                [x(e), y(e, -1)],
                [x(e), y(e)],
                [x(a), y(a)],
              ]
                .map((p) => p.join(','))
                .join(' ')}
              fill={color}
              fillOpacity={r > 0.8 ? 0.88 : 0.16 + 0.8 * r}
              stroke="var(--paper)"
              strokeWidth=".6"
            />
          )
        })}
        <path
          d={'M16 16L524 ' + y(1, -1) + 'V' + y(1) + 'L16 104Z'}
          stroke="var(--muted)"
          fill="none"
        />
        <line
          x1={x(point.eta)}
          x2={x(point.eta)}
          y1={4}
          y2={115}
          stroke="var(--ink)"
          strokeDasharray="4 3"
          strokeWidth="2"
        />
      </svg>
      <div className="en-row en-map-key">
        <span>{t('翼根', 'Root')}</span>
        <div>
          <i />
          {t('降伏応力の80%未満', '< 80% yield')} <i />
          {t('80〜100%', '80–100%')} <i />
          {t('100%超', '> 100%')}
        </div>
        <span>{t('翼端', 'Tip')}</span>
      </div>
    </div>
  )
}

export function StructurePanel(p: ViewProps) {
  const { draft, t, result, settings: c, go } = p
  const b = result.structure
  const [metric, set] = useState<'deflectionMm' | 'stressMpa' | 'momentKnm' | 'shearKn'>(
    'deflectionMm',
  )
  if (b.state !== 'ok') return <Missing p={p} state={b.state} />
  const names = {
    deflectionMm: t('たわみ', 'Deflection'),
    stressMpa: t('応力', 'Stress'),
    momentKnm: t('曲げ', 'Moment'),
    shearKn: t('せん断力', 'Shear'),
  }
  const unit = { deflectionMm: 'mm', stressMpa: 'MPa', momentKnm: 'kN·m', shearKn: 'kN' }[metric]
  const pairs = b.trace.filter(
    (_, i) =>
      i === 0 ||
      i === b.critical ||
      i === b.trace.length - 1 ||
      i % Math.max(1, Math.floor(c.elements / 5)) === 0,
  )
  return (
    <>
      <Stats
        items={[
          [t('最大曲げ応力', 'Peak elastic stress'), b.peakMpa, 'MPa', b.utilization >= 1],
          [t('翼端たわみ', 'Tip deflection'), b.tipMm, 'mm', b.tipPct > 10],
          [t('応力 / 降伏応力', 'Stress / yield'), 100 * b.utilization, '%', b.utilization >= 1, 1],
        ]}
      />
      {(b.utilization >= 1 || b.tipPct > 10 || b.slenderness < 10 || b.excessMass) && (
        <Notice warning>
          {b.utilization >= 1 &&
            t(
              '弾性計算値が初期降伏応力に達しています。弾塑性タブで断面を確認してください。',
              'The linear stress estimate reaches initial yield. Check the section in Plasticity. ',
            )}
          {b.tipPct > 10 &&
            t(
              ' たわみが半翼長の10%を超え、小変形の仮定に注意が必要です。',
              ' Deflection exceeds 10% of semi-span. Small-deflection results may be unreliable. ',
            )}
          {b.slenderness < 10 &&
            t(
              ' 長さと高さの比が10未満で、せん断変形を無視する近似が粗くなります。',
              ' Span-to-depth ratio is below 10. Shear deformation may matter. ',
            )}
          {b.excessMass &&
            t(' 桁と集中質量の合計が総質量を超えます。', ' Beam and pod mass exceed gross mass.')}
        </Notice>
      )}
      <BeamView p={p} beam={b} />
      <Panel
        title={t('半翼の有限要素解析', 'Half-wing finite elements')}
        tools={
          <Pick
            value={metric}
            set={set}
            items={(Object.keys(names) as (keyof typeof names)[]).map((k) => [k, names[k]])}
          />
        }
      >
        <Chart
          key={metric}
          t={t}
          rows={b.trace}
          x="xM"
          xTitle={t('翼根から', 'From root') + ' (m)'}
          yTitle={names[metric] + ' (' + unit + ')'}
          lines={[[metric, names[metric]]]}
          fromZero
          limit={metric === 'stressMpa' ? c.yieldMpa : undefined}
          limitLabel={t('降伏', 'Yield')}
          initial={
            metric === 'deflectionMm' ? b.trace.length - 1 : metric === 'stressMpa' ? b.critical : 0
          }
        />
        <SpanMap t={t} beam={b} taper={draft.d.taper} fy={c.yieldMpa} />
      </Panel>
      <Panel
        title={t('最も応力の高い断面', 'Critical cross section')}
        tools={
          <button className="en-link" onClick={() => go('plasticity')}>
            {t('弾塑性を解析', 'Analyze plasticity')} <ArrowRight />
          </button>
        }
      >
        <div className="en-section-box">
          <svg
            viewBox="0 0 176 96"
            role="img"
            aria-label={t('桁の中空矩形断面', 'Hollow rectangular beam section')}
          >
            {(() => {
              const scale = Math.min(154 / b.criticalWidthM, 78 / b.criticalHeightM)
              const w = b.criticalWidthM * scale,
                h = b.criticalHeightM * scale,
                r = b.criticalWallM * scale
              return (
                <>
                  <rect x={88 - w / 2} y={48 - h / 2} width={w} height={h} fill="var(--en-line)" />
                  <rect
                    x={88 - w / 2 + r}
                    y={48 - h / 2 + r}
                    width={w - 2 * r}
                    height={h - 2 * r}
                    fill="var(--paper)"
                  />
                  <rect
                    x={88 - w / 2}
                    y={48 - h / 2}
                    width={w}
                    height={h}
                    fill="none"
                    stroke="var(--en-line)"
                    strokeWidth=".8"
                  />
                  <line
                    x1={2}
                    x2={174}
                    y1={48}
                    y2={48}
                    stroke="var(--muted)"
                    strokeDasharray="5 4"
                  />
                </>
              )
            })()}
          </svg>
          <dl>
            <div>
              <dt>{t('幅 × 高さ', 'Width × depth')}</dt>
              <dd>
                {fmt(1000 * b.criticalWidthM)} × {units(1000 * b.criticalHeightM, 'mm')}
              </dd>
            </div>
            <div>
              <dt>{t('板厚', 'Wall')}</dt>
              <dd>{units(1000 * b.criticalWallM, 'mm', 4)}</dd>
            </div>
            <div>
              <dt>{t('曲げモーメント', 'Moment')}</dt>
              <dd>{units(b.trace[b.critical].momentKnm, 'kN·m', 4)}</dd>
            </div>
          </dl>
        </div>
        <Table
          headers={[
            t('位置', 'Station') + ' (m)',
            'V (kN)',
            'M (kN·m)',
            'σ (MPa)',
            t('たわみ', 'Defl.') + ' (mm)',
          ]}
          rows={pairs.map((q) => [
            fmt(q.xM, 3),
            fmt(q.shearKn),
            fmt(q.momentKnm),
            fmt(q.stressMpa),
            fmt(q.deflectionMm),
          ])}
        />
        <p className="en-caption">
          {t('両翼の等価桁質量', 'All equivalent beams')} {units(b.beamKg, 'kg')} ·{' '}
          {t('翼根の断面二次モーメント', 'Root second moment')} {b.rootIM4.toExponential(3)} m⁴ ·{' '}
          {c.elements} {t('要素', 'elements')}
        </p>
      </Panel>
      <Reference
        t={t}
        href="https://www.clear.rice.edu/mech517/Beam/Cubic_beam_matrices_JEA.pdf"
        name="Rice · Cubic beam elements"
      >
        {t(
          '直線の片持ち梁を仮定し、翼弦に比例して桁の各寸法が変化します。力は総質量と荷重倍数から算出。ねじり、座屈、継手、後退角、胴体や支柱の荷重分担は含みません。',
          'Clamped, straight Euler–Bernoulli beam with dimensions scaling with chord. Lift follows gross mass and load factor. No twist, buckling, joints, sweep or load sharing with braces or body.',
        )}
        {b.panelCount === 2 &&
          t(
            ' 上下翼は独立な梁として揚力を等分し、翼端の結合は省略しています。',
            ' Both wings share lift equally as separate beams without tip joints.',
          )}
        {t(
          ' 初期板厚は桁全体に総質量の8%を仮配分した薄肉近似です。',
          ' Initial thickness uses an illustrative 8% mass allowance for the beams.',
        )}
      </Reference>
    </>
  )
}

export function PlasticityPanel(p: ViewProps) {
  const { t, result, settings: s, update } = p
  const section = result.plasticity.section
  const coupon = result.plasticity.coupon
  const [mode, set] = useState<'section' | 'residual' | 'coupon'>(
    section.state === 'ok' || section.state === 'cutoff' ? 'section' : 'coupon',
  )
  const hasSection = section.state === 'ok' || section.state === 'cutoff'
  const tab = mode === 'residual' && section.state !== 'ok' ? 'section' : mode
  return (
    <>
      <div className="en-material-mode">
        <Pick
          value={tab}
          set={set}
          items={
            [
              ['section', t('翼の断面', 'Wing section')],
              ['residual', t('残留応力', 'Residual stress')],
              ['coupon', t('材料試験', 'Material test')],
            ].filter(([id]) => id !== 'residual' || section.state === 'ok') as [
              typeof tab,
              string,
            ][]
          }
        />
      </div>
      {tab === 'coupon' ? (
        <>
          <Stats
            items={[
              [t('降伏ひずみ', 'Yield strain'), coupon.yieldPct, '%', false, 4],
              [t('最大応力の絶対値', 'Peak |stress|'), coupon.peakMpa, 'MPa'],
              [t('除荷後のひずみ', 'Residual strain'), coupon.residualPct, '%', false, 5],
            ]}
          />
          <Panel title={t('単軸の応力・ひずみ履歴', 'Uniaxial stress–strain history')}>
            <Chart
              t={t}
              rows={coupon.trace}
              x="strainPct"
              xTitle={t('全ひずみ', 'Total strain') + ' (%)'}
              yTitle={t('応力', 'Stress') + ' (MPa)'}
              lines={[['stressMpa', t('応力', 'Stress')]]}
              limit={s.yieldMpa}
              limitLabel={t('初期降伏', 'Initial yield')}
            />
            <p className="en-caption">
              {t('累積塑性ひずみ', 'Accumulated plastic strain')} {units(coupon.accumPct, '%', 5)} ·{' '}
              {t('散逸エネルギー密度', 'Dissipated energy density')}{' '}
              {units(coupon.dissipatedKjm3, 'kJ/m³')}
            </p>
          </Panel>
          <Notice>
            {t(
              '試験片に指定ひずみを与え、応力がゼロになるまで除荷します。翼断面とは独立に、同じ材料定数を使います。',
              'Strain-controlled coupon, unloaded to zero stress. It shares material inputs with the wing but runs independently.',
            )}
          </Notice>
        </>
      ) : !hasSection ? (
        <Missing p={p} state={section.state} />
      ) : (
        <>
          {section.state === 'cutoff' ? (
            <Notice warning>
              {reason('cutoff', t)} {t('最後に収束した値', 'Last equilibrium')}{' '}
              {units(section.lastKnm, 'kN·m')} · {t('未収束の目標', 'Failed target')}{' '}
              {units(section.failedKnm, 'kN·m')}
            </Notice>
          ) : (
            <Stats
              items={[
                [t('最大表面ひずみ', 'Peak surface strain'), section.peakPct, '%', false, 4],
                [t('塑性を経験した面積', 'Area ever yielded'), section.yieldedPct, '%'],
                [
                  t('除荷後の曲率', 'Residual curvature'),
                  section.residualCurvature,
                  '1/m',
                  false,
                  6,
                ],
              ]}
            />
          )}
          <Panel
            title={
              tab === 'residual'
                ? t('除荷後の板厚方向の応力', 'Unloaded stress through depth')
                : t('曲げモーメントと曲率', 'Moment and curvature')
            }
          >
            {tab === 'residual' && section.state === 'ok' ? (
              <Chart
                key="residual"
                t={t}
                rows={section.residual}
                x="depthMm"
                xTitle={t('中立軸から', 'From neutral axis') + ' (mm)'}
                yTitle={t('残留応力', 'Residual stress') + ' (MPa)'}
                lines={[['stressMpa', t('応力', 'Stress')]]}
              />
            ) : (
              <Chart
                key="section"
                t={t}
                rows={section.trace}
                x="curvature"
                xTitle={t('曲率', 'Curvature') + ' (1/m)'}
                yTitle={t('曲げ', 'Moment') + ' (kN·m)'}
                lines={[['momentKnm', t('曲げ', 'Moment')]]}
                limit={section.targetKnm < 0 ? -section.yieldKnm : section.yieldKnm}
                limitLabel={t('初期降伏', 'First yield')}
              />
            )}
            <p className="en-caption">
              {t('翼根から', 'Station')} {units(section.stationM, 'm')} · {t('目標曲げ', 'Target')}{' '}
              {units(section.targetKnm, 'kN·m', 3)} · {t('初期降伏', 'First yield')}{' '}
              {units(section.yieldKnm, 'kN·m', 3)}
            </p>
            {result.structure.state === 'ok' &&
              result.structure.utilization > 0 &&
              1.05 / result.structure.utilization <= 15 && (
                <div className="en-options">
                  <button onClick={() => update({ momentScale: 1 })}>
                    {t('元の荷重', 'Original load')}
                  </button>
                  <button
                    onClick={() =>
                      update({
                        momentScale: +(
                          1.05 /
                          (result.structure.state === 'ok' ? result.structure.utilization : 1)
                        ).toFixed(5),
                      })
                    }
                  >
                    {t('降伏モーメントの105%で試す', 'Try 105% of first yield')}
                  </button>
                </div>
              )}
          </Panel>
          {section.state === 'ok' && (
            <Notice>
              {section.yieldedPct > 0
                ? t(
                    '塑性変形が発生しました。荷重を外しても曲率が残ります。残留応力タブで断面内の分布を確認できます。',
                    'Plastic flow occurred. Inspect the residual curvature and the unloaded stress profile.',
                  )
                : t(
                    '指定荷重では弾性域です。降伏モーメント以上の条件や材料試験も比較できます。',
                    'The section stays elastic. Explore a higher moment or the material test.',
                  )}
            </Notice>
          )}
          {result.structure.state === 'ok' &&
            (result.structure.tipPct > 10 || result.structure.slenderness < 10) && (
              <Notice warning>
                {t(
                  '元の梁モデルは大たわみまたは短い梁の影響を受けます。断面単体の試算として扱ってください。',
                  'Large deflection or low slenderness limits the beam model. Interpret only as a local section study.',
                )}
              </Notice>
            )}
        </>
      )}
      <Reference
        t={t}
        href="https://mechanics.ju.se/SolidMechanics/Plasticity.html"
        name="Jönköping University · Plasticity"
      >
        {t(
          '単軸・線形等方硬化のリターンマッピングを使用します。翼は弾性応力が最大の位置の中空断面を繊維に分け、純曲げで釣り合いを解きます。全翼の非線形変形、疲労や破断は計算しません。',
          'Uniaxial return mapping with linear isotropic hardening. Fibers at the critical elastic station are equilibrated in pure bending. No global nonlinear wing response, fatigue or fracture.',
        )}
      </Reference>
    </>
  )
}
