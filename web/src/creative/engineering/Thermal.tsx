import { useState } from 'react'
import {
  ArrowRight,
  Activity,
  MoveHorizontal,
  Thermometer,
  Ruler,
  BatteryCharging,
} from 'lucide-react'
import { Chart } from './Chart'
import { fmt, legLabel, units, reason } from './format'
import { Stats, Table, Panel, Notice, Reference, Missing, Pick } from './Pieces'
import type { ViewProps, Module } from './types'

export function MissionPanel(p: ViewProps) {
  const { draft, settings: s, t, result: r, go } = p
  const m = r.mission
  const matches = m.state === 'ok'
  const titles: [Module, typeof Activity, string, string][] = [
    [
      'thermal',
      Thermometer,
      t('発熱部の最高温度', 'Peak core temperature'),
      r.thermal.state === 'ok' ? units(r.thermal.peakC, '°C') : t('動力を確認', 'Review demand'),
    ],
    [
      'restraint',
      MoveHorizontal,
      t('最大熱応力', 'Peak thermal stress'),
      r.restraint.state === 'ok'
        ? units(r.restraint.peakMpa, 'MPa')
        : t('温度を確認', 'Check temperature'),
    ],
    [
      'structure',
      Ruler,
      t('最大曲げ応力', 'Peak bending stress'),
      r.structure.state === 'ok'
        ? units(r.structure.peakMpa, 'MPa')
        : t('断面を確認', 'Review geometry'),
    ],
    [
      'plasticity',
      Activity,
      t('除荷後の曲率', 'Residual curvature'),
      r.plasticity.section.state === 'ok'
        ? units(r.plasticity.section.residualCurvature, '1/m', 5)
        : t('断面を確認', 'Check section'),
    ],
    [
      'battery',
      BatteryCharging,
      t('選定した電池', 'Selected pack'),
      r.battery.state === 'ok'
        ? units(r.battery.best.kg, 'kg')
        : r.battery.state === 'fuel'
          ? t('電動化を試す', 'Try conversion')
          : t('条件を確認', 'Check limits'),
    ],
  ]
  return (
    <>
      {matches ? (
        <>
          <Stats
            items={[
              [t('入力エネルギー', 'Energy input'), m.energyKwh, 'kWh'],
              [t('最大入力動力', 'Peak input'), m.peakKw, 'kW'],
              [t('放冷を含む時間', 'Time incl. cooldown'), m.minutes, 'min'],
            ]}
          />
          <Panel title={t('区間ごとの負荷', 'Duty cycle')}>
            <div className="en-duty">
              {m.legs.map((leg, i) => (
                <div key={i}>
                  <span>{legLabel(leg.kind, t, i)}</span>
                  <div>
                    <i style={{ width: (100 * leg.powerKw) / Math.max(1e-12, m.peakKw) + '%' }} />
                  </div>
                  <b>{units(leg.powerKw, 'kW')}</b>
                </div>
              ))}
            </div>
            <Table
              headers={[
                t('区間', 'Stage'),
                t('時間', 'Time') + ' (min)',
                t('周囲', 'Ambient') + ' (°C)',
                t('消費', 'Demand') + ' (kWh)',
              ]}
              rows={m.legs.map((v, i) => [
                legLabel(v.kind, t, i),
                fmt(v.minutes),
                fmt(v.ambientC),
                fmt((v.minutes * v.powerKw) / 60, 3),
              ])}
            />
          </Panel>
        </>
      ) : (
        <Notice warning>{reason(m.state, t)}</Notice>
      )}
      <Panel title={t('この条件での計算結果', 'Results for this scenario')}>
        <div className="en-tiles">
          {titles.map(([module, Icon, label, value]) => (
            <button key={module} type="button" onClick={() => go(module)}>
              <Icon />
              <span>
                {label}
                <strong>{value}</strong>
              </span>
              <ArrowRight />
            </button>
          ))}
        </div>
      </Panel>
      <Notice>
        {s.profile === 'manual'
          ? t(
              '指定した電力を端子での放電需要として扱います。負荷は区間内で一定です。',
              'Each custom load is constant electrical demand at the bus.',
            )
          : s.profile === 'drag'
            ? t(
                '巡航の電力は動圧 × 翼面積 × 指定した全CD × 速度 ÷ 駆動効率です。機器負荷は別に加算します。',
                'Cruise demand is dynamic pressure × wing area × total CD × airspeed ÷ drive efficiency, plus auxiliary loads.',
              )
            : s.profile === 'electric'
              ? t(
                  '仮想の電動化です。巡航の推進仕事率とホバーの軸動力を指定効率で入力電力へ換算します。',
                  'Hypothetical conversion. Cruise propulsive power and hover shaft power are divided by the chosen electric efficiency.',
                )
              : t(
                  '設計の巡航・ホバー動力を使用します。燃料・水素機は燃料のエネルギー投入率、電池機は電気入力です。',
                  'The power model provides fuel energy input for combustion and hydrogen designs, and electrical input for battery designs.',
                )}
        {draft.d.layout === 'solar' &&
          s.profile !== 'manual' &&
          t(
            ' 太陽電池機は機器負荷を含み、飛行中の充電は差し引きません。',
            ' Solar aircraft include onboard loads with no in-flight charging credit.',
          )}
      </Notice>
      <Reference t={t} href="https://ntrs.nasa.gov/citations/20205004497" name="NASA · X-57">
        {t(
          '自動設定では巡航距離と真対気速度から時間を求め、ホバー時間を離着陸で等分します。飛行高度は共通です。上昇、遷移、降下は個別に指定してください。',
          'Automatic profiles derive duration from distance and airspeed, splitting hover evenly at a shared altitude. Use custom phases for climb, transition and descent.',
        )}
      </Reference>
    </>
  )
}

export function ThermalPanel(p: ViewProps) {
  const { t, result, settings: s, update } = p
  const [view, set] = useState<'temperature' | 'heat'>('temperature')
  const q = result.thermal,
    m = result.mission
  if (q.state !== 'ok' || m.state !== 'ok') return <Missing p={p} state={q.state} />
  const limit = s.limitC
  const peak = q.trace.findIndex((x) => x.coreC === q.peakC)
  return (
    <>
      <Stats
        items={[
          [t('発熱部の最高温度', 'Peak core'), q.peakC, '°C', q.marginC < 0],
          [t('外装の最高温度', 'Peak case'), q.peakCaseC, '°C'],
          [t('上限までの余裕', 'Target margin'), q.marginC, 'K', q.marginC < 0],
        ]}
      />
      {q.marginC < 0 && (
        <Notice warning>
          {t('発熱部が指定上限を', 'The core exceeds the target by ')} {units(-q.marginC, 'K')}{' '}
          {t(
            '超えます。外装の放熱や発熱割合を変更して比較できます。',
            'Try changing UA or the fraction of input power dissipated here.',
          )}
        </Notice>
      )}
      <Panel
        title={t('過渡熱応答', 'Transient response')}
        tools={
          <Pick
            value={view}
            set={set}
            items={[
              ['temperature', t('温度', 'Temperature')],
              ['heat', t('発熱', 'Heat input')],
            ]}
          />
        }
      >
        <Chart
          t={t}
          key={view}
          rows={q.trace}
          x="minute"
          xTitle={t('経過時間', 'Time') + ' (min)'}
          yTitle={
            view === 'temperature' ? t('温度', 'Temperature') + ' (°C)' : t('発熱', 'Heat') + ' (W)'
          }
          lines={
            view === 'temperature'
              ? [
                  ['coreC', t('発熱部', 'Core')],
                  ['caseC', t('外装', 'Case')],
                  ['ambientC', t('周囲', 'Ambient')],
                ]
              : [['heatW', t('発熱', 'Heat')]]
          }
          limit={view === 'temperature' ? limit : undefined}
          initial={peak}
          fromZero={view === 'heat'}
        />
      </Panel>
      <Panel title={t('冷却条件を変えて比較', 'Compare cooling settings')}>
        <p className="en-caption">
          {t(
            '同じ負荷での放熱 UA と発熱部の最高温度。値を選ぶと再計算します。',
            'Peak core temperature at each UA under the same load. Select one to recalculate.',
          )}
        </p>
        <div className="en-sweep">
          {(s.coolingW === 0 ? [q.cooling[0]] : q.cooling).map(({ ua, peakC }) => (
            <button
              key={ua}
              aria-pressed={ua === s.coolingW}
              disabled={ua > 1e8}
              onClick={() => update({ coolingW: ua })}
            >
              <span>{units(ua, 'W/K', 4)}</span>
              <b className={peakC > limit ? 'is-warning' : ''}>{units(peakC, '°C', 1)}</b>
            </button>
          ))}
        </div>
        {s.coolingW === 0 && (
          <p className="en-caption">
            {t(
              '断熱状態です。UAに正の値を設定すると比較を再開できます。',
              'Insulated case. Enter a positive UA to compare other cooling rates.',
            )}
          </p>
        )}
      </Panel>
      <Panel title={t('区間終了時と熱収支', 'End states and heat balance')}>
        <Table
          headers={[
            t('区間', 'Stage'),
            t('経過', 'Elapsed') + ' (min)',
            t('発熱', 'Heat') + ' (W)',
            t('発熱部', 'Core') + ' (°C)',
            t('外装', 'Case') + ' (°C)',
          ]}
          rows={q.stages.map((r, i) => [
            legLabel(m.legs[i].kind, t, i),
            fmt(r.minute),
            fmt(r.heatW),
            fmt(r.coreC),
            fmt(r.caseC),
          ])}
        />
        <p className="en-caption">
          {t('累計発熱', 'Generated')} {units(q.generatedKwh, 'kWh', 4)} ·{' '}
          {t('蓄熱の変化', 'Stored change')} {units(q.storedKwh, 'kWh', 4)} ·{' '}
          {t('正味放熱', 'Net rejected')} {units(q.rejectedKwh, 'kWh', 4)}
        </p>
      </Panel>
      <Reference
        t={t}
        href="https://ocw.mit.edu/courses/6-622-power-electronics-spring-2023/mit6_622_s23_lec16_hand.pdf"
        name="MIT · Thermal modeling"
      >
        {t(
          '部品を発熱部と外装の2つに分け、熱容量と熱伝導から時間変化を計算します。入力動力のうち発熱する割合は仮定です。電池の内部抵抗による発熱は電池タブで別計算します。',
          'Two uniform temperatures model the core and case. The assigned loss fraction is hypothetical. Battery sizing calculates cell heating separately from electrical resistance.',
        )}
      </Reference>
    </>
  )
}
