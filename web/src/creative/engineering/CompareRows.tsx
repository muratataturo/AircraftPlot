import type { Draft, T } from '../types'
import type { Module, Study, Config, Choice, Field } from './types'
import { compute } from './compute'
import { emptyStudy, choices, fields } from './study'
import { fmt } from './format'

type Row = {
  key: string
  label: string
  unit?: string
  value?: number | string | null
  digits?: number
}
function values(draft: Draft, t: T, study?: Study) {
  const { settings: s, result: r } = compute(draft.d, study ?? draft.engineering ?? emptyStudy())
  const m = r.mission,
    h = r.thermal,
    a = r.restraint,
    b = r.structure,
    e = r.plasticity.section,
    pack = r.battery,
    z = r.resize
  const rows: Record<Module, Row[]> = {
    mission: [
      {
        key: 'missionEnergy',
        label: t('入力エネルギー', 'Energy input'),
        unit: 'kWh',
        value: m.state === 'ok' ? m.energyKwh : null,
        digits: 3,
      },
      {
        key: 'peakKw',
        label: t('最大入力動力', 'Peak input'),
        unit: 'kW',
        value: m.state === 'ok' ? m.peakKw : null,
      },
    ],
    thermal: [
      {
        key: 'peakC',
        label: t('発熱部の最高温度', 'Peak core'),
        unit: '°C',
        value: h.state === 'ok' ? h.peakC : null,
      },
      {
        key: 'marginC',
        label: t('温度の余裕', 'Temperature margin'),
        unit: 'K',
        value: h.state === 'ok' ? h.marginC : null,
      },
    ],
    restraint: [
      {
        key: 'thermalStress',
        label: t('最大熱応力', 'Peak thermal stress'),
        unit: 'MPa',
        value: a.state === 'ok' ? a.peakMpa : null,
      },
      {
        key: 'thermalPlastic',
        label: t('熱応力による累積塑性ひずみ', 'Accumulated thermal plasticity'),
        unit: '%',
        value: a.state === 'ok' ? a.accumulatedPct : null,
        digits: 5,
      },
    ],
    structure: [
      { key: 'taper', label: t('テーパー比', 'Taper'), value: draft.d.taper },
      {
        key: 'rootWall',
        label: t('翼根の桁板厚', 'Root wall'),
        unit: 'mm',
        value: s.wallMm,
        digits: 3,
      },
      {
        key: 'stress',
        label: t('最大曲げ応力', 'Peak bending stress'),
        unit: 'MPa',
        value: b.state === 'ok' ? b.peakMpa : null,
      },
      {
        key: 'tip',
        label: t('翼端たわみ', 'Tip deflection'),
        unit: 'mm',
        value: b.state === 'ok' ? b.tipMm : null,
      },
      {
        key: 'tipPct',
        label: t('たわみ / 半翼長', 'Tip / half span'),
        unit: '%',
        value: b.state === 'ok' ? b.tipPct : null,
      },
      {
        key: 'mass',
        label: t('桁の合計質量', 'Total beam mass'),
        unit: 'kg',
        value: b.state === 'ok' ? b.beamKg : null,
      },
    ],
    plasticity: [
      {
        key: 'plasticArea',
        label: t('塑性を経験した面積', 'Area ever yielded'),
        unit: '%',
        value:
          e.state === 'ok' ? e.yieldedPct : e.state === 'cutoff' ? t('未収束', 'Cutoff') : null,
      },
      {
        key: 'set',
        label: t('除荷後の曲率', 'Residual curvature'),
        unit: '1/m',
        value: e.state === 'ok' ? e.residualCurvature : null,
        digits: 6,
      },
      {
        key: 'coupon',
        label: t('試験片の残留ひずみ', 'Coupon residual strain'),
        unit: '%',
        value: r.plasticity.coupon.residualPct,
        digits: 5,
      },
    ],
    battery: [
      {
        key: 'cells',
        label: t('電池構成', 'Pack'),
        value:
          pack.state === 'ok'
            ? pack.best.series + 'S ' + pack.best.parallel + 'P'
            : pack.state === 'infeasible'
              ? t('解なし', 'Infeasible')
              : null,
      },
      {
        key: 'packKg',
        label: t('電池の搭載質量', 'Pack mass'),
        unit: 'kg',
        value: pack.state === 'ok' ? pack.best.kg : null,
        digits: 3,
      },
      {
        key: 'loss',
        label: t('電池の損失', 'Pack loss'),
        unit: 'kWh',
        value: pack.state === 'ok' ? pack.best.lossKwh : null,
        digits: 4,
      },
      {
        key: 'cellC',
        label: t('最高セル温度', 'Peak cell'),
        unit: '°C',
        value: pack.state === 'ok' ? pack.best.peakC : null,
      },
      {
        key: 'endSoc',
        label: t('終了時の残量', 'End SOC'),
        unit: '%',
        value: pack.state === 'ok' ? pack.best.endSoc : null,
      },
      {
        key: 'grossKg',
        label: t('反復後の総質量', 'Revised gross'),
        unit: 'kg',
        value: z?.state === 'ok' ? z.grossKg : null,
      },
    ],
  }
  return { rows, settings: s }
}

export default function CompareRows({
  drafts,
  t,
  active,
  common = false,
}: {
  drafts: Draft[]
  t: T
  active?: Module
  common?: boolean
}) {
  const series = drafts.map((d) =>
    values(d, t, common ? (drafts[0].engineering ?? emptyStudy()) : undefined),
  )
  const rows = series.map((s) => (active ? s.rows[active] : Object.values(s.rows).flat()))
  const changed = (Object.keys(series[0].settings) as (keyof Config)[]).filter((k) => {
    if (active && k === 'wallMm' && active === 'structure') return false
    if (
      active &&
      ![
        ...(active === 'plasticity' ? ['structure'] : []),
        ...(active === 'restraint' ? ['structure', 'plasticity', 'thermal'] : []),
        ...(['thermal', 'restraint', 'battery'].includes(active) ? ['mission'] : []),
        active,
      ].includes((Object.hasOwn(fields, k) ? fields[k as Field] : choices[k as Choice])[0])
    )
      return false
    return series.some((s) => s.settings[k] !== series[0].settings[k])
  })
  const divider = (name: string) => (
    <tr>
      <th className="cr-divider" colSpan={drafts.length + 1}>
        {name}
      </th>
    </tr>
  )
  return (
    <>
      {!active && divider(t('工学解析 · 各案の解析条件', 'Engineering · individual inputs'))}
      {rows[0].map(({ key, label, unit, digits }, i) => {
        const values = rows.map((r) => r[i].value)
        if (values.every((v) => v == null)) return null
        return (
          <tr key={key} data-study-compare={key}>
            <th scope="row">
              {label} {unit && <small>{unit}</small>}
            </th>
            {values.map((n, j) => (
              <td
                key={j}
                className={
                  typeof n === 'number' &&
                  ((key === 'tipPct' && n > 10) || (key === 'marginC' && n < 0))
                    ? 'is-warning'
                    : ''
                }
              >
                {typeof n === 'string' ? n : fmt(n, digits)}
              </td>
            ))}
          </tr>
        )
      })}
      {changed.length > 0 && divider(t('異なる解析条件', 'Differences in inputs'))}
      {changed.map((k) => {
        const num = Object.hasOwn(fields, k)
        const data = num ? fields[k as Field] : choices[k as Choice]
        return (
          <tr key={k} data-study-difference={k}>
            <th scope="row">
              {t(data[1], data[2])} {num && <small>{fields[k as Field][3]}</small>}
            </th>
            {series.map(({ settings }, j) => {
              const n = settings[k]
              return (
                <td key={j}>
                  {typeof n === 'number' ? fmt(n, 5) : t(...choices[k as Choice][3][n])}
                </td>
              )
            })}
          </tr>
        )
      })}
    </>
  )
}
