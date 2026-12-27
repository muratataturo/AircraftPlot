import { useState } from 'react'
import type { Candidate, Pack } from './types'
import { pack_trial } from '../../generated/engineering'
import type { Source } from './flightHeat'
import type { T } from '../types'
import { fmt } from './format'

type Inputs = Source & { candidates: Candidate[] }

export function candidate(p: Inputs, series: number, parallel: number) {
  const row = p.candidates.find((a) => a.series === series)
  if (
    !row ||
    !Number.isInteger(parallel) ||
    parallel < row.minParallel ||
    parallel > row.maxParallel
  )
    return
  const next = pack_trial(p.legs, p.s, series, parallel, true)
  if (
    next.state !== 'ok' ||
    next.kg >= p.d.mass ||
    next.kg > p.s.budgetKg + 1e-9 ||
    next.liters > p.s.budgetL + 1e-9
  )
    return
  return next
}

export function linkedPack(p: Inputs, first: boolean) {
  const query = new URLSearchParams(location.search)
  const stack = first ? query.get('stack') : null
  if (!stack || !/^\d{1,5}x\d{1,5}$/.test(stack)) return
  const [s, n] = stack.split('x').map(Number)
  return candidate(p, s, n)
}

type Props = {
  value: Pack
  baseline: Inputs
  t: T
  onChange: (v: Pack) => void
}
export function PackChoice({ value, baseline, t, onChange }: Props) {
  const original = baseline.pack
  const [series, S] = useState(value.series)
  const [parallel, P] = useState(String(value.parallel))
  const choices = baseline.candidates.slice().sort((a, b) => a.series - b.series)
  const row = choices.find((c) => c.series === series)!
  const proposed = candidate(baseline, series, Number(parallel))
  const altered = value.series !== original.series || value.parallel !== original.parallel
  const same = value.series === series && value.parallel === Number(parallel)
  return (
    <>
      <p data-active-pack>
        <b>
          {value.series}S × {value.parallel}P
        </b>{' '}
        · {fmt(value.kg, 3)} kg · {fmt(value.nominalKwh, 3)} kWh · {t('終了時残量', 'Final SOC')}{' '}
        {fmt(value.endSoc, 2)}%{' · '}
        {altered
          ? t('熱解析用の指定構成', 'Custom thermal case')
          : t('電池探索の結果', 'Sizing result')}
      </p>
      <details data-pack-choice>
        <summary>
          {t('別の直列・並列数で熱解析する', 'Try a different series / parallel count')}
        </summary>
        <div className="en-flight-inputs">
          <label>
            {t('直列数', 'Series cells')}
            <select
              data-pack-series
              value={series}
              onChange={(e) => {
                const s = Number(e.target.value),
                  option = choices.find((c) => c.series === s)!
                S(s)
                P(
                  String(
                    Math.min(
                      option.maxParallel,
                      Math.max(option.minParallel, Math.round(Number(parallel) || 0)),
                    ),
                  ),
                )
              }}
            >
              {choices.map((r) => (
                <option value={r.series} key={r.series}>
                  {r.series}S
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('並列数', 'Parallel cells')} · {row.minParallel}–{row.maxParallel}
            <input
              data-pack-parallel
              type="number"
              min={row.minParallel}
              max={row.maxParallel}
              step="1"
              value={parallel}
              onChange={(e) => P(e.target.value)}
            />
          </label>
        </div>
        <p className="en-flight-note">
          {proposed
            ? fmt(proposed.kg, 3) +
              ' kg · ' +
              t('損失', 'Loss') +
              ' ' +
              fmt(proposed.lossKwh, 3) +
              ' kWh · ' +
              t('選定時の最高', 'Sizing peak') +
              ' ' +
              fmt(proposed.peakC, 3) +
              ' °C'
            : t('候補範囲の整数を選んでください。', 'Use an integer in the available range.')}
        </p>
        <div className="en-flight-tools">
          <button
            type="button"
            data-apply-pack
            disabled={!proposed || same}
            onClick={() => proposed && onChange(proposed)}
          >
            {t('熱解析に適用', 'Use for thermal study')}
          </button>
          <button
            type="button"
            data-original-pack
            onClick={() => {
              S(original.series)
              P(String(original.parallel))
              onChange(original)
            }}
          >
            {t('選定結果へ戻す', 'Restore sized pack')}
          </button>
        </div>
        <p className="en-flight-note">
          {t(
            '機体総質量と必要電力を固定し、熱解析とその後のFEMだけに反映します。熱接触UAはセル数に比例させます。',
            'Gross mass and power stay fixed. Only the thermal study and its FEM response change. Contact UA scales with cell count.',
          )}
        </p>
      </details>
    </>
  )
}
