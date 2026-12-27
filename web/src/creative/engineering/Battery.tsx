import { useState } from 'react'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { Chart } from './Chart'
import { FlightHeat } from './FlightHeatPanel'
import { fmt, units, reason, legLabel } from './format'
import { Stats, Panel, Notice, Reference, Missing, Pick, Table } from './Pieces'
import type { ViewProps, Resize, Search, Data } from './types'
import type { T } from '../types'
import { evaluate } from '../../generated/kernel'

const rejectionLabels: Record<string, [string, string]> = {
  power: ['供給動力', 'Power'],
  current: ['セル電流', 'Cell current'],
  voltage: ['電圧', 'Voltage'],
  temperature: ['セル温度', 'Temperature'],
  reserve: ['残量', 'Reserve'],
  mass: ['質量', 'Mass'],
  volume: ['体積', 'Volume'],
}
function SearchInfo({ t, search: r }: { t: T; search: Search }) {
  const skipped = Object.entries(r.rejected).filter(([, n]) => n > 0)
  return (
    <Panel title={t('直列・並列数の整数探索', 'Integer pack search')}>
      <div className="en-search-summary">
        <span>
          {t('探索範囲', 'Search space')} <b>{fmt(r.space, 0)}</b>
        </span>
        <span>
          {t('条件を満たす組合せ', 'Feasible pairs')} <b>{fmt(r.feasible, 0)}</b>
        </span>
        <span>
          {t('試算回数', 'Evaluations')} <b>{fmt(r.checks, 0)}</b>
        </span>
      </div>
      <p className="en-caption">
        {t(
          '直列数ごとに並列数を二分探索し、最小・最大の範囲を求めます。表は各直列数の代表候補を目的順に表示します。',
          'For each series count, a binary search finds the feasible parallel range. One representative per series count is ranked by the objective.',
        )}
      </p>
      {r.candidates.length > 0 && (
        <Table
          headers={[
            t('構成', 'Pack'),
            t('並列範囲', 'P range'),
            'kg',
            'L',
            t('損失', 'Loss') + ' (kWh)',
            'SOC (%)',
            '°C',
          ]}
          rows={r.candidates
            .slice(0, 7)
            .map((row) => [
              row.series + 'S ' + row.parallel + 'P',
              row.minParallel + '–' + row.maxParallel,
              fmt(row.kg, 3),
              fmt(row.liters, 2),
              fmt(row.lossKwh, 4),
              fmt(row.endSoc, 2),
              fmt(row.peakC, 2),
            ])}
        />
      )}
      {skipped.length > 0 && (
        <div className="en-exclusions">
          <p>
            {t(
              '候補がない直列数と最初に該当した除外理由',
              'Series counts excluded by their first limiting condition',
            )}
          </p>
          {skipped.map(([id, n]) => (
            <span key={id}>
              {t(...rejectionLabels[id])} <b>{n}</b>
            </span>
          ))}
        </div>
      )}
      {r.state === 'infeasible' && r.minimum && (
        <Notice warning>
          {t('搭載上限を無視した最小案', 'Smallest before packaging budgets')} ·{' '}
          {units(r.minimum.kg, 'kg')} · {units(r.minimum.liters, 'L')}{' '}
          {t('（現在の上限外）', '(outside current limits)')}
        </Notice>
      )}
    </Panel>
  )
}
function Convergence({ p, r }: { p: ViewProps; r?: Resize }) {
  const { t, update, settings, draft } = p
  const applicable =
    settings.profile !== 'manual' &&
    settings.profile !== 'drag' &&
    settings.objective === 'mass' &&
    (draft.d.energy === 'battery' || settings.profile === 'electric')
  if (!applicable && !r) return null
  return (
    <Panel
      title={t('電池を含む総質量の反復', 'Iterate gross mass with the pack')}
      tools={
        <button
          type="button"
          className="en-link"
          onClick={() => update({ coupling: r ? 'off' : 'on' })}
        >
          <RefreshCw />
          {r ? t('反復を閉じる', 'Close iteration') : t('反復計算する', 'Run iteration')}
        </button>
      }
    >
      <p className="en-caption">
        {t('乗員・搭載物込みの電池除く質量', 'Non-pack mass including payload')}{' '}
        {units(settings.fixedKg, 'kg')}
        {t(
          ' に選定した電池を一度だけ加え、動力とセル数が釣り合うまで更新します。',
          ' plus one pack. Power and cell count are recomputed to a fixed point.',
        )}
      </p>
      {r &&
        (r.state === 'ok' ? (
          <>
            <Stats
              items={[
                [t('収束した総質量', 'Revised gross'), r.grossKg, 'kg', r.deltaKg > 0, 3],
                [t('更新後の電池', 'Revised pack'), r.packKg, 'kg', false, 3],
                [t('更新後の消費量', 'Revised demand'), r.energyKwh, 'kWh'],
              ]}
            />
            <p className="en-caption">
              {r.series}S {r.parallel}P · {t('元の質量との差', 'Gross change')}{' '}
              {r.deltaKg > 0 ? '+' : ''}
              {units(r.deltaKg, 'kg')} · {t('最高セル温度', 'Peak cell')} {units(r.peakCellC, '°C')}{' '}
              · {t('最高部品温度', 'Peak core')} {units(r.peakCoreC, '°C')}
              {r.peakMpa != null && (
                <>
                  {' '}
                  · {t('弾性応力', 'Elastic stress')} {units(r.peakMpa, 'MPa')} ·{' '}
                  {t('たわみ', 'Tip')} {units(r.tipMm, 'mm')}
                </>
              )}
            </p>
            <div className="en-options">
              <button type="button" data-adopt-study onClick={p.adopt}>
                {settings.profile === 'electric'
                  ? t('電動化と総質量を設計に反映', 'Adopt conversion and revised mass')
                  : t('この総質量で機体を再解析', 'Apply mass and recalculate')}{' '}
                <ArrowRight />
              </button>
            </div>
            <p className="en-caption">
              {t(
                '現在の桁板厚・熱条件・電池の上限を保って設計を更新します。比較枠に空きがあれば元の案を残します。',
                'Keeps wall thickness, thermal inputs and pack limits fixed. The original is pinned if space is available.',
              )}
            </p>
            {r.deltaKg > 0 && (
              <Notice warning>
                {t(
                  '収束した総質量は元の機体より大きくなります。許容質量や構造強度は保証されません。',
                  'The revised gross mass exceeds the original design. No mass allowance or structural capacity is certified.',
                )}
              </Notice>
            )}
          </>
        ) : (
          <Notice warning>
            {t('反復未成立。', 'No fixed point. ')}
            {reason(r.state, t)}
          </Notice>
        ))}
      {r && r.trace.length > 0 && (
        <Table
          headers={[
            '#',
            t('総質量', 'Gross') + ' (kg)',
            'kWh',
            t('セル数', 'Cells'),
            t('電池', 'Pack') + ' (kg)',
            t('次の質量', 'Next') + ' (kg)',
          ]}
          rows={r.trace.map((row) => [
            row.step,
            fmt(row.grossKg, 3),
            fmt(row.energyKwh, 3),
            fmt(row.cells),
            fmt(row.packKg, 3),
            fmt(row.nextKg, 3),
          ])}
        />
      )}
      {r && (
        <p className="en-caption">
          {t(
            '反復結果は別の試算です。元の機体質量と上の固定質量での結果は維持されます。',
            'This is a separate study. It preserves the original gross mass and fixed-mass results above.',
          )}
        </p>
      )}
    </Panel>
  )
}
export function BatteryPanel(p: ViewProps) {
  const { t, result, draft, settings: s, go } = p
  const r = result.battery,
    m = result.mission
  const [metric, set] = useState<'cellC' | 'socPct' | 'cellA' | 'busV' | 'lossKw'>('socPct')
  const options = {
    cellC: [t('セル温度', 'Cell temp.'), '°C', s.maxCellC],
    socPct: [t('残量', 'SOC'), '%', s.reservePct],
    cellA: [t('セル電流', 'Cell current'), 'A', s.cellAmps],
    busV: [t('電圧', 'Bus'), 'V', s.lowBusV],
    lossKw: [t('損失', 'Loss'), 'kW', undefined],
  } as const
  const [name, unit, limit] = options[metric]
  const lower = metric === 'busV' || metric === 'socPct'
  const base = evaluate(draft.d)
  const showEstimate =
    draft.d.energy === 'battery' && s.profile === 'aircraft' && base.storeKg != null
  if ((r.state !== 'ok' && r.state !== 'infeasible') || m.state !== 'ok')
    return (
      <>
        <Missing p={p} state={r.state} />
        {s.profile === 'manual' && (
          <button className="en-link" onClick={() => go('mission')}>
            {t('区間の設定へ', 'Edit duty cycle')} <ArrowRight />
          </button>
        )}
        <Convergence p={p} r={result.resize} />
      </>
    )
  const best = r.state === 'ok' ? r.best : undefined
  const ends: Data[] = best ? best.trace.filter((_, i) => i % 13 === 12) : []
  return (
    <>
      {s.profile === 'drag' && (
        <Notice>
          {t('巡航の全抗力係数を指定した電動機です。', 'Electric drive at specified total drag. ')}
          CD {s.cruiseCd.toPrecision(7)} · η {s.electricEta}%
        </Notice>
      )}
      {s.profile === 'electric' && (
        <Notice>
          {t(
            '電動化を仮定した設計比較です。元の燃料系の性能とは異なります。',
            'Hypothetical electric conversion. The original fuel system is not modeled in this scenario.',
          )}
        </Notice>
      )}
      {!best ? (
        <Notice warning>{reason(r.state, t)}</Notice>
      ) : (
        <>
          <Stats
            items={[
              [t('直列 × 並列', 'Series × parallel'), best.series + 'S ' + best.parallel + 'P'],
              [
                s.objective === 'mass'
                  ? t('最小搭載質量', 'Minimum mass')
                  : t('選定質量', 'Selected mass'),
                best.kg,
                'kg',
                false,
                3,
              ],
              [t('終了時の残量', 'Final SOC'), best.endSoc, '%'],
            ]}
          />
          <div className="en-search-summary en-battery-meta">
            <span>
              {t('セル数', 'Cells')} <b>{fmt(best.cells, 0)}</b>
            </span>
            <span>
              {t('公称容量', 'Nominal')} <b>{units(best.nominalKwh, 'kWh')}</b>
            </span>
            <span>
              {t('搭載容積', 'Volume')} <b>{units(best.liters, 'L')}</b>
            </span>
            <span>
              {t('損失', 'Loss')} <b>{units(best.lossKwh, 'kWh', 4)}</b>
            </span>
          </div>
          {showEstimate && (
            <Notice>
              {t('性能タブの比エネルギーだけの試算', 'Energy-only estimate in Performance')}{' '}
              {units(base.storeKg, 'kg')}
              {t(
                '。この解析は電流、電圧降下、発熱、予備残量と外装も含みます。',
                '. Sizing adds current, voltage sag, heating, reserve and packaging.',
              )}
              {draft.d.layout === 'solar' &&
                t(
                  ' 機器負荷を加え、発電分は差し引きません。',
                  ' Onboard loads are included without solar charging credit.',
                )}
            </Notice>
          )}
          <Panel
            title={t('選定電池の時間履歴', 'Selected pack history')}
            tools={
              <Pick
                value={metric}
                set={set}
                items={(Object.keys(options) as (keyof typeof options)[]).map((k) => [
                  k,
                  options[k][0],
                ])}
              />
            }
          >
            <Chart
              t={t}
              rows={best.trace}
              x="minute"
              key={metric}
              xTitle={t('経過時間', 'Time') + ' (min)'}
              yTitle={name + ' (' + unit + ')'}
              lines={[[metric, name]]}
              limit={limit}
              initial={best.trace.findIndex(
                (x) =>
                  x[metric] ===
                  (lower
                    ? Math.min(...best.trace.map((a) => a[metric]))
                    : Math.max(...best.trace.map((a) => a[metric]))),
              )}
              limitLabel={lower ? t('下限', 'Minimum') : t('上限', 'Maximum')}
            />
            <Table
              headers={[
                t('各区間の終了時', 'End of stage'),
                'SOC (%)',
                '°C',
                t('セル', 'Cell') + ' (A)',
                t('バス', 'Bus') + ' (V)',
                t('損失', 'Loss') + ' (kW)',
              ]}
              rows={ends.map((row, i) => [
                legLabel(m.legs[i].kind, t, i),
                fmt(row.socPct),
                fmt(row.cellC),
                fmt(row.cellA, 3),
                fmt(row.busV),
                fmt(row.lossKw, 4),
              ])}
            />
          </Panel>
          <FlightHeat d={draft.d} pack={best} t={t} legs={m.legs} s={s} candidates={r.candidates} />
          <Panel title={t('制約と余裕', 'Constraint margins')}>
            <Table
              headers={[
                t('指標', 'Constraint'),
                t('計算値', 'Value'),
                t('設定値', 'Target'),
                t('余裕', 'Margin'),
              ]}
              rows={[
                [
                  t('最大電流', 'Peak current'),
                  units(best.peakA, 'A', 4),
                  units(s.cellAmps, 'A'),
                  units(s.cellAmps - best.peakA, 'A', 4),
                ],
                [
                  t('最低電圧', 'Minimum voltage'),
                  units(best.minBusV, 'V'),
                  units(s.lowBusV, 'V'),
                  units(best.minBusV - s.lowBusV, 'V'),
                ],
                [
                  t('満充電時', 'At full charge'),
                  units(best.fullBusV, 'V'),
                  units(s.highBusV, 'V'),
                  units(s.highBusV - best.fullBusV, 'V'),
                ],
                [
                  t('最高セル温度', 'Peak cell temperature'),
                  units(best.peakC, '°C'),
                  units(s.maxCellC, '°C'),
                  units(s.maxCellC - best.peakC, 'K'),
                ],
                [
                  t('残量', 'Reserve'),
                  units(best.endSoc, '%'),
                  units(s.reservePct, '%'),
                  units(best.endSoc - s.reservePct, 'pt'),
                ],
                [
                  t('搭載質量', 'Mass'),
                  units(best.kg, 'kg'),
                  units(Math.min(s.budgetKg, draft.d.mass), 'kg'),
                  units(Math.min(s.budgetKg, draft.d.mass) - best.kg, 'kg'),
                ],
                [
                  t('搭載容積', 'Volume'),
                  units(best.liters, 'L'),
                  units(s.budgetL, 'L'),
                  units(s.budgetL - best.liters, 'L'),
                ],
              ]}
            />
          </Panel>
        </>
      )}
      <Convergence p={p} r={result.resize} />
      <SearchInfo t={t} search={r} />
      <Reference
        t={t}
        href="https://docs.pybamm.org/en/v23.5_a/source/examples/notebooks/models/thermal-models.html"
        name="PyBaMM · Lumped thermal model"
      >
        {t(
          '同一セル、一定の開回路電圧と内部抵抗、セルごとの一定の放熱係数を仮定。セルの発熱は I²R のみで、経年劣化、セル間ばらつき、充電、熱暴走、保護回路を扱いません。',
          'Identical cells at constant open-circuit voltage, resistance and per-cell UA. Only ohmic heating. No aging, imbalance, charging, runaway or protection-circuit model.',
        )}
      </Reference>
    </>
  )
}
