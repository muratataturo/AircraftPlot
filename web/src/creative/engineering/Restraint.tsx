import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Chart } from './Chart'
import { units, fmt } from './format'
import { Stats, Table, Panel, Notice, Reference, Missing, Pick } from './Pieces'
import type { ViewProps } from './types'

export function RestraintPanel(p: ViewProps) {
  const { t, result, settings: s, update, go } = p
  const r = result.restraint
  const [metric, set] = useState<'stress' | 'strain' | 'temperature'>('stress')
  if (r.state !== 'ok')
    return (
      <>
        <Missing state={r.state} p={p} />
        <button className="en-link" onClick={() => go('thermal')}>
          {t('温度を確認', 'Review temperatures')} <ArrowRight />
        </button>
      </>
    )
  const peak = r.trace[r.peakIndex],
    yielded = r.accumulatedPct > 1e-10
  const node = s.thermalNode === 'core' ? t('発熱部', 'Core') : t('外装', 'Case')
  const temperature = metric === 'temperature'
  const stress = metric === 'stress'
  const ends = r.trace.filter(
    (row, i) => i === r.trace.length - 1 || row.leg !== r.trace[i + 1].leg,
  )
  return (
    <>
      <Stats
        items={[
          [t('熱応力の最大絶対値', 'Peak |stress|'), r.peakMpa, 'MPa', yielded],
          [t('終了時の応力', 'Final stress'), r.endMpa, 'MPa'],
          [t('累積塑性ひずみ', 'Accumulated plastic strain'), r.accumulatedPct, '%', yielded, 5],
        ]}
      />
      <Notice warning={yielded}>
        {s.restraintPct === 0
          ? t(
              '自由膨張のため、温度が変わっても軸応力は発生しません。',
              'With free expansion the member sees no axial stress as temperature changes.',
            )
          : yielded
            ? t(
                '熱膨張の拘束により降伏が生じました。冷却過程の応力と塑性ひずみを確認できます。',
                'Restrained thermal expansion caused yielding. Inspect stress and plastic strain through cooldown.',
              )
            : t(
                '部材の応答は弾性範囲です。温度上昇時に膨張を拘束すると圧縮応力が生じます。',
                'Response stays elastic. Restricting expansion produces compressive stress.',
              )}
      </Notice>
      <Panel
        title={t('温度と拘束の影響', 'Temperature and restraint')}
        tools={
          <Pick
            value={metric}
            set={set}
            items={[
              ['stress', t('応力', 'Stress')],
              ['strain', t('ひずみ', 'Strain')],
              ['temperature', t('温度', 'Temperature')],
            ]}
          />
        }
      >
        <Chart
          key={metric}
          t={t}
          rows={r.trace}
          x="minute"
          xTitle={t('経過時間', 'Time') + ' (min)'}
          yTitle={
            temperature
              ? node + ' (°C)'
              : stress
                ? t('熱応力 (MPa)', 'Thermal stress (MPa)')
                : t('ひずみ (µε)', 'Strain (µε)')
          }
          lines={
            temperature
              ? [['tempC', node]]
              : stress
                ? [['stressMpa', t('応力', 'Stress')]]
                : [
                    ['freeMicro', t('自由熱ひずみ', 'Free thermal')],
                    ['totalMicro', t('全ひずみ', 'Total')],
                    ['plasticMicro', t('塑性ひずみ', 'Plastic')],
                  ]
          }
          initial={r.peakIndex}
          fromZero={!temperature}
        />
        <p className="en-caption">
          {t('最大応力時', 'At peak stress')} · {units(peak.minute, 'min')} · {node}{' '}
          {units(peak.tempC, '°C')} · {units(peak.stressMpa, 'MPa')} ·{' '}
          {t('引張が正、圧縮が負', 'Tension positive, compression negative')}
        </p>
        <div className="en-options">
          {([0, 50, 100] as const).map((n) => (
            <button
              type="button"
              key={n}
              data-restraint={n}
              aria-pressed={s.restraintPct === n}
              onClick={() => update({ restraintPct: n })}
            >
              {n === 0
                ? t('自由膨張', 'Free')
                : n === 50
                  ? t('50%拘束', '50% restrained')
                  : t('完全拘束', 'Fixed ends')}
            </button>
          ))}
          <button onClick={() => go('thermal')}>
            {t('熱解析へ', 'Thermal')} <ArrowRight />
          </button>
        </div>
      </Panel>
      <Panel title={t('区間終了時の状態', 'State at the end of each stage')}>
        <Table
          headers={[
            t('経過時間', 'Time') + ' (min)',
            node + ' (°C)',
            t('応力', 'Stress') + ' (MPa)',
            t('塑性ひずみ', 'Plastic strain') + ' (µε)',
          ]}
          rows={ends.map((a) => [
            fmt(a.minute),
            fmt(a.tempC),
            fmt(a.stressMpa, 4),
            fmt(a.plasticMicro, 3),
          ])}
        />
        <p className="en-caption">
          {t('終了時の塑性ひずみ', 'Final plastic strain')} {units(r.plasticPct, '%', 5)} ·{' '}
          {t('無応力の初期温度', 'Stress-free reference')} {units(s.initialC, '°C')}
        </p>
      </Panel>
      <Reference
        t={t}
        href="https://mooseframework.inl.gov/source/materials/ComputeThermalExpansionEigenstrain.html"
        name="INL · MOOSE"
      >
        {t(
          '選択した温度が一様な仮想の棒に、自由膨張の一部を妨げる変位を与えます。材料定数は温度によらず、軸方向の弾塑性だけを計算します。翼の曲げとは別の試験で、温度分布や熱変形による荷重の再配分は扱いません。',
          'A separate uniform bar follows the selected temperature. Prescribed end motion prevents a fraction of its free expansion. The axial material law is temperature-independent. Wing bending, gradients and load redistribution are outside this test.',
        )}
      </Reference>
    </>
  )
}
