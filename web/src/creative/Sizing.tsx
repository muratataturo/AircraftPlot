import { useMemo, useState } from 'react'
import { ChevronDown, Download, Scale } from 'lucide-react'
import { csv, IconButton } from '../common'
import { mass_balance } from '../generated/kernel'
import { type Controls, facts, number, safeCell } from './types'

export function Sizing({ draft, record, t, patch }: Controls) {
  const { d } = draft,
    battery = d.energy === 'battery'
  const [initial] = useState(d.mass)
  const [base, set] = useState(
    String(+Math.max(0.02, initial * (battery ? 0.68 : 0.85)).toFixed(3)),
  )
  const [percent, adjust] = useState(battery ? '80' : '100')
  const fixed = Number(base),
    usable = Number(percent) / 100
  const result = useMemo(() => mass_balance(d, fixed, usable), [d, fixed, usable])
  const max = facts(record).mtow
  const excess = result.state === 'ok' && max != null && result.mass > max
  function exportTrace() {
    csv(
      [
        [
          'id',
          'energy',
          'fixed_kg',
          'usable_fraction',
          'step',
          'previous_mass_kg',
          'required_storage_kg',
          'next_mass_kg',
          'input_kwh',
          'status',
        ],
        ...result.trace.map((row, i) =>
          [draft.id, d.energy, fixed, usable, i + 1, ...row, result.state].map(safeCell),
        ),
      ],
      draft.id + '-mass-balance',
    )
  }
  return (
    <details className="cr-sizing">
      <summary>
        <Scale />
        {t('電池・燃料を含む総質量を求める', 'Solve for total mass with storage')}
        <ChevronDown />
      </summary>
      <p className="cr-hint">
        {t(
          '機体・機器・人・荷物を合計した固定質量を入力します。初期案はこの画面を開いた時点の総質量の',
          'Enter the airframe, equipment and payload without energy storage. The starting assumption is ',
        )}
        {battery ? '68%' : '85%'}
        {t('と仮定。', ' of the mass when you opened this view.')}
      </p>
      <div className="cr-size-controls">
        <label>
          {t('電池・燃料を除く質量', 'Non-energy mass')}
          <span>
            <input
              type="number"
              min=".02"
              max="1600000"
              step="any"
              inputMode="decimal"
              value={base}
              onChange={(e) => set(e.target.value)}
            />{' '}
            kg
          </span>
        </label>
        <label>
          {t('使用可能な割合', 'Usable fraction')}
          <span>
            <input
              type="number"
              min="5"
              max="100"
              step="any"
              value={percent}
              inputMode="decimal"
              onChange={(e) => adjust(e.target.value)}
            />{' '}
            %
          </span>
        </label>
      </div>
      <div className="cr-balance" data-balance={result.state} aria-live="polite">
        {result.state === 'ok' ? (
          <>
            <strong>
              {t('試算総質量', 'Total mass')} · {number(result.mass, 3)} kg
            </strong>
            <span>
              {battery ? t('電池', 'Battery') : t('燃料', 'Fuel')} {number(result.storage, 3)} kg ·{' '}
              {number(result.energy, 3)} kWh · {result.trace.length}
              {t(' 回で収束', ' iterations')}
            </span>
            {excess && (
              <b>
                {t('資料の最大離陸質量を超えます。', 'Above the source maximum takeoff mass.')}{' '}
                {number(max)} kg
              </b>
            )}
          </>
        ) : (
          <b>
            {result.state === 'input'
              ? t(
                  '質量は0.02〜1,600,000 kg、使用可能な割合は5〜100%で指定します。',
                  'Mass must be 0.02–1,600,000 kg and usable fraction 5–100%.',
                )
              : result.state === 'limit'
                ? t(
                    '80回で収束しませんでした。初期条件を変えてください。',
                    'No convergence after 80 iterations. Revisit inputs.',
                  )
                : t(
                    '計算可能な範囲を外れました。飛行条件や容量を見直してください。',
                    'Outside the model or mass limits. Revisit the scenario.',
                  )}
          </b>
        )}
      </div>
      <div className="cr-size-actions">
        <button
          className="cr-subtle"
          disabled={result.state !== 'ok' || +result.mass.toFixed(7) === d.mass}
          onClick={() => {
            if (result.state === 'ok') patch({ mass: +result.mass.toFixed(7) })
          }}
        >
          {t('総質量を反映', 'Apply mass')}
        </button>
        <IconButton
          disabled={!result.trace.length}
          title={t('反復履歴をCSVに', 'Iteration trace CSV')}
          onClick={exportTrace}
        >
          <Download />
        </IconButton>
      </div>
      <p className="cr-hint">
        {t(
          '毎回、固定質量に必要な電池・燃料の質量を加え、次の総質量で動力を再計算します。寸法と効率は固定。燃料消費による飛行中の軽量化、太陽光の充電、強度、予備や出力制約は対象外です。反映されるのは総質量だけです。',
          'Each pass adds the required stored mass to the fixed load and recomputes power. Geometry and efficiency stay fixed. In-flight mass changes, solar charging, structural limits, reserves and power limits are omitted. Only the resulting total mass is applied.',
        )}
      </p>
    </details>
  )
}
