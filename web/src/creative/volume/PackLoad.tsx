import { useMemo, useState } from 'react'
import { BatteryCharging } from 'lucide-react'
import type { Draft, T } from '../types'
import { compute } from '../engineering/compute'
import { candidate } from '../engineering/PackChoice'
import type { Leg } from '../engineering/types'
import type { Inputs } from './inputs'
import './prisms.css'

export type PackSettings = Pick<
  Inputs,
  'support' | 'inertiaKg' | 'payloadKg' | 'thermalLoad' | 'heatKw' | 'ambientC'
> & { steps?: number }
type Arrangement = { series: number; parallel: number }
type Props = {
  specified?: Arrangement
  draft: Draft
  t: T
  apply: (value: PackSettings) => void
  active?: PackSettings
  reset?: () => void
}
export function loads(draft: Draft, specified?: Arrangement) {
  const { result, settings } = compute(
    draft.d,
    draft.engineering ?? { schema: 'aero-study/1', settings: {}, segments: [] },
  )
  if (result.battery.state !== 'ok' || result.mission.state !== 'ok') return
  const best = specified
    ? candidate(
        {
          d: draft.d,
          pack: result.battery.best,
          legs: result.mission.legs,
          candidates: result.battery.candidates,
          s: settings,
        },
        specified.series,
        specified.parallel,
      )
    : result.battery.best
  if (!best) return
  const total = draft.d.mass
  if (!(best.kg > 0 && total > best.kg)) return
  const legs = result.mission.legs
    .map((leg, i) => {
      const loss = best.trace.find((row) => row.leg === i)?.lossKw ?? 0
      const settings: PackSettings = {
        support: 'inertia',
        inertiaKg: total,
        payloadKg: best.kg,
        thermalLoad: 'station',
        heatKw: loss,
        ambientC: leg.ambientC,
        ...(leg.kind === 'hoverOut' || leg.kind === 'hoverIn' ? { steps: 20 } : {}),
      }
      return { settings, i, leg }
    })
    .filter(
      ({ settings: s }) =>
        s.heatKw >= 0.001 && s.heatKw <= 1000 && s.ambientC >= -100 && s.ambientC <= 150,
    )
  return legs.length ? { legs, best, total } : undefined
}

export function PackLoad({ draft, t, apply, active, reset, specified }: Props) {
  const result = useMemo(() => loads(draft, specified), [draft.d, draft.engineering, specified])
  const [index, choose] = useState<number>()
  const kind: Record<Leg['kind'], string> = {
    cruise: t('巡航', 'Cruise'),
    hoverOut: t('離陸ホバー', 'Outbound hover'),
    hoverIn: t('着陸ホバー', 'Inbound hover'),
    manual: t('指定区間', 'Manual segment'),
    cooldown: t('冷却', 'Cooldown'),
  }
  if (!result)
    return (
      <p data-pack-none>
        {t(
          'この設計に使える発熱区間がありません。工学解析で電池の制約と区間を確認してください。',
          'No eligible heat load. Check the mission and pack limits in Engineering.',
        )}
      </p>
    )
  const { legs, best, total } = result
  const selected =
    legs.find((a) => a.i === index) ?? legs.find((a) => a.leg.kind === 'cruise') ?? legs[0]
  const { settings: s, leg } = selected
  return (
    <div className="sa-pack" data-pack-load>
      <strong>
        <BatteryCharging size={17} />
        {t('工学解析の電池を使用', 'Use the Engineering pack')}
      </strong>
      <p>
        {draft.name} · {best.series}S × {best.parallel}P · {best.kg.toFixed(2)} kg / {total} kg
      </p>
      <label>
        {t('発熱を取り出す区間', 'Source segment')}
        <select
          value={selected.i}
          data-pack-leg
          onChange={(e) => {
            const value = Number(e.target.value)
            choose(value)
            if (active) reset?.()
          }}
        >
          {legs.map(({ i, leg, settings }) => (
            <option key={i} value={i}>
              #{i + 1} {kind[leg.kind]} · {settings.heatKw.toFixed(3)} kW
            </option>
          ))}
        </select>
      </label>
      <p>
        {Number(leg.minutes.toFixed(2))} min · {t('外気温', 'Ambient')} {leg.ambientC.toFixed(1)} °C
      </p>
      <button
        className="vl-preset"
        data-use-pack
        type="button"
        onClick={() => (active ? reset?.() : apply(s))}
      >
        {active
          ? t('電池の指定を取り消す', 'Clear pack inputs')
          : t('電池質量と発熱量を反映', 'Apply pack mass and heat')}
      </button>
      <p>
        {t(
          '総質量に電池を含め、慣性リリーフを使用します。選んだ区間の電池損失が続くと仮定した構造の定常温度です。セルの過渡温度は工学解析で確認できます。',
          'Gross mass includes the pack. Inertia relief balances the loads. Heat is held at the chosen loss rate for a steady solid solution. See Engineering for transient cell temperatures.',
        )}
      </p>
    </div>
  )
}
