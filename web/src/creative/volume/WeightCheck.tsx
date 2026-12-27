import type { T } from '../types'
import type { ViscousStudy } from './viscous'

const num = (x: number) => Number(x.toPrecision(4)).toString()

export function WeightCheck({ study: s, t }: { study: ViscousStudy; t: T }) {
  if (!s.mass) return null
  const force = s.area * s.q
  const weight = s.mass * 9.80665
  const cl = weight / force
  const lift = force * s.ca.CL
  return (
    <p data-weight-check={s.id}>
      <b>
        {t('揚力 / 重量', 'Lift / weight')} {num((100 * lift) / weight)}%
      </b>
      {' · '}
      {num(lift / 1000)} / {num(weight / 1000)} kN ·{' '}
      {t('釣り合いに必要な CL', 'CL for weight balance')} {num(cl)}.{' '}
      {t(
        'この動圧・迎角で、推力と吹き下ろしを除いた試算です。水平飛行の釣り合いは解いていません。',
        'At this dynamic pressure and angle of attack, without thrust or propeller wash. The calculation does not trim the aircraft.',
      )}
    </p>
  )
}
