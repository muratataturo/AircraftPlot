import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Download, Play, Square } from 'lucide-react'
import { samples } from '../../generated/thermal-sensitivity.json'
import { csv } from '../../common'
import type { T } from '../types'
import { pairedGrid } from '../volume/paired'
import { task } from '../volume/task'
import { fmt } from './format'
import type { Candidate } from './types'
import type { Options, Source } from './flightHeat'
import type { Attempt, Response, SearchRequest, SearchState } from './thermalSearch.worker'

type Props = {
  source: Source
  candidates: Candidate[]
  input: Options
  enabled: boolean
  busy: boolean
  setBusy: (v: boolean) => void
  onSelect: (row: Attempt) => void
  t: T
}

export function ThermalSearch({
  source,
  candidates,
  input,
  enabled,
  busy,
  setBusy,
  onSelect,
  t,
}: Props) {
  const [sweep, vary] = useState(false)
  const [progress, sample] = useState<[number, number]>()
  const [limit, setLimit] = useState('128')
  const [margin, adjust] = useState('0')
  const [count, total] = useState(0)
  const [last, record] = useState<Attempt>()
  const [status, finish] = useState<SearchState | 'stopped' | 'error' | 'idle'>('idle')
  const rows = useRef<Attempt[]>([])
  const controller = useRef<AbortController | null>(null)
  const target = source.s.maxCellC - Number(margin)
  const valid =
    enabled &&
    limit !== '' &&
    margin !== '' &&
    Number.isInteger(+limit) &&
    +limit >= 1 &&
    +limit <= 5000 &&
    +margin >= 0 &&
    +margin <= 100 &&
    Number.isFinite(target)
  const reset = () => {
    total(0)
    sample(undefined)
    record(undefined)
    finish('idle')
    rows.current = []
  }
  const stop = () => {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    finish('stopped')
  }
  useEffect(() => () => controller.current?.abort(), [])
  async function run() {
    if (!valid || busy) return
    reset()
    const c = new AbortController()
    controller.current = c
    setBusy(true)
    try {
      const scenarios = sweep
        ? samples.map(([n, h, dt, ratio]) => [n, h, dt, source.s.cellUA * ratio])
        : [[input.resolution, input.film, input.dt, input.contactW / source.pack.cells]]
      // Test the reduced contact coefficient first for early rejection.
      if (sweep)
        scenarios.unshift(
          ...scenarios.splice(
            samples.findIndex((v) => v[3] === 0.5),
            1,
          ),
        )
      const grids: Record<number, ArrayBuffer> = {}
      for (const [resolution] of scenarios) {
        if (grids[resolution]) continue
        const { grid } = await pairedGrid({ d: source.d, resolution, scale: 8 }, c.signal)
        if (!grid.tet) throw Error('mesh')
        grids[resolution] = await grid.tet.arrayBuffer()
      }
      let completed = 0
      const options: SearchRequest = {
        source: { d: source.d, pack: source.pack, s: source.s, legs: source.legs },
        grids,
        samples: scenarios,
        variants: candidates.map(({ series, minParallel, maxParallel }) => ({
          series,
          minParallel,
          maxParallel,
        })),
        input,
        limit: +limit,
        margin: +margin,
      }
      const result = await task<SearchState>(
        c.signal,
        () => new Worker(new URL('./thermalSearch.worker.ts', import.meta.url), { type: 'module' }),
        options,
        (value) => {
          const reply = value as Response
          if ('issue' in reply) throw reply.issue
          if ('outcome' in reply) return reply.outcome
          if ('active' in reply) {
            sample([reply.active, reply.sample])
            return
          }
          rows.current.push(...reply.trials)
          record(reply.trials.reduce((a, b) => (a.peakCellC >= b.peakCellC ? a : b)))
          total(++completed)
        },
      )
      if (!c.signal.aborted) finish(result)
    } catch {
      if (!c.signal.aborted) finish('error')
    } finally {
      if (!c.signal.aborted) {
        controller.current = null
        setBusy(false)
      }
    }
  }
  function exportData() {
    if (!rows.current.length) return
    const keys = Object.keys(rows.current[0]) as (keyof Attempt)[]
    csv(
      [
        ['state', 'requiredSamples', ...keys],
        ...rows.current.map((row) => [status, sweep ? 12 : 1, ...keys.map((k) => row[k] ?? '')]),
      ],
      'thermal-search',
    )
  }
  return (
    <details className="en-resize" data-thermal-search>
      <summary>
        {t(
          '3D温度の条件を加えて最軽量の電池を探す',
          'Find the lightest pack with a 3D thermal constraint',
        )}
      </summary>
      <p>
        {t(
          '上の配置・格子・放熱条件で、電気と搭載の制約を満たす構成を軽い順に計算します。同じ総セル数は1回だけ調べ、接触UAをセル数に比例させます。総質量は固定です。',
          'Test feasible electrical and packaging options in mass order with the settings above. Each cell count runs once, at fixed gross mass. Contact UA scales with cell count.',
        )}
      </p>
      <label className="en-sweep">
        <input
          type="checkbox"
          data-sizing-sweep
          checked={sweep}
          disabled={busy}
          onChange={(e) => {
            reset()
            vary(e.target.checked)
            adjust(e.target.checked ? '1' : '0')
          }}
        />
        {t('12条件すべてで温度を確認', 'Require all 12 thermal samples')}
      </label>
      {sweep && (
        <p data-sweep-details>
          {t(
            '配置と熱伝導率は維持し、上の格子・放熱・刻み・接触UAを例題の12条件に置き換えます。格子24・32・48と放熱係数20・25・30の9組に、刻み半減とセルごとのUAを0.5倍・1.5倍にした3組を追加。1条件でも超過した候補はそこで終了します。',
            'Keep placement and conductivity. Replace grid, film, step and contact UA with the 12 example conditions. Cross grids 24, 32 and 48 with films 20, 25 and 30. Also halve the time step or use 0.5× or 1.5× cell contact UA at the baseline. Stop a count at its first failure.',
          )}
        </p>
      )}
      <div className="en-flight-inputs">
        <label>
          {t('追加の温度余裕 / K', 'Extra margin / K')}
          <input
            data-sizing-margin
            type="number"
            disabled={busy}
            min={0}
            max={100}
            step="any"
            value={margin}
            onChange={(e) => {
              reset()
              adjust(e.target.value)
            }}
          />
        </label>
        <label>
          {t('探索打切り回数', 'Trial limit')}
          <input
            data-sizing-limit
            type="number"
            disabled={busy}
            min={1}
            max={5000}
            step={1}
            value={limit}
            onChange={(e) => {
              reset()
              setLimit(e.target.value)
            }}
          />
        </label>
      </div>
      <div className="en-flight-tools">
        {busy ? (
          <button type="button" data-stop-sizing onClick={stop}>
            <Square size={14} />
            {t('探索停止', 'Stop search')}
          </button>
        ) : (
          <button type="button" data-run-sizing disabled={!valid} onClick={() => void run()}>
            <Play size={14} />
            {t('探索する', 'Start search')}
          </button>
        )}
        {valid && (
          <span>
            {t('許容する最高温度', 'Peak target')} ≤ {fmt(target, 4)} °C
          </span>
        )}
        {busy && (
          <progress
            value={count}
            max={Number(limit)}
            aria-label={t('探索の進み具合', 'Search progress')}
          />
        )}
      </div>
      <div role="status" data-sizing-state={busy ? 'running' : status}>
        {busy && sweep && progress && (
          <p data-sweep-progress>
            {t('候補', 'Count')} {progress[0]} · {t('試行', 'Sample')} {progress[1]} / 12
          </p>
        )}
        {last && (
          <p data-sizing-count={count}>
            {count} ·{' '}
            <b>
              {last.series}S × {last.parallel}P
            </b>{' '}
            · {fmt(last.kg, 4)} kg · {fmt(last.peakCellC, 5)} °C
          </p>
        )}
        {sweep && status === 'ok' && last && (
          <p data-sweep-worst>
            {t('12条件で最も高温になった条件', 'Warmest of 12 samples')} · N {last.resolution} · h{' '}
            {fmt(last.film, 4)} · Δt {fmt(last.maxStepS, 3)} s · UA {fmt(last.contactW, 6)} W/K
          </p>
        )}
        {status === 'incomplete' && (
          <p>
            {t(
              '探索上限で打ち切りました。最小質量は未確定です。',
              'Trial limit reached. Minimum mass is unresolved.',
            )}
          </p>
        )}
        {status === 'infeasible' && (
          <p>
            {t(
              '指定範囲では全条件を満たす案がありません。',
              'No count in this search space meets the constraints.',
            )}
          </p>
        )}
        {status === 'stopped' && (
          <p>{t('停止しました。最小質量は未確定です。', 'Stopped. Minimum mass is unresolved.')}</p>
        )}
        {status === 'error' && (
          <p role="alert">
            {t(
              '計算に失敗したため探索を中断しました。条件と格子を確認してください。',
              'A solve failed. Search stopped. Review the inputs and grid.',
            )}
          </p>
        )}
        {status === 'ok' && last && (
          <p>
            {t('この設定での最小質量', 'Minimum for these settings')} · {t('終了時残量', 'End SOC')}{' '}
            {fmt(last.endSoc, 2)}% · {t('損失', 'Loss')} {fmt(last.lossKwh, 3)} kWh
          </p>
        )}
      </div>
      {!busy && last && (
        <div className="en-flight-tools">
          {status === 'ok' && (
            <button
              type="button"
              data-use-sizing
              disabled={!enabled}
              onClick={() => onSelect(last)}
            >
              {sweep
                ? t('採用して最高温度の条件で再計算', 'Apply and replay the warmest sample')
                : t('採用して熱履歴を計算', 'Apply and run thermal history')}
              <ArrowRight size={14} />
            </button>
          )}
          <button type="button" data-sizing-csv onClick={exportData}>
            <Download size={14} />
            {t('探索履歴', 'Search history')} CSV
          </button>
        </div>
      )}
      <p className="en-flight-note">
        {t(
          '時間がかかる場合があります。途中で停止できます。新しい構成を採用すると、このパネルの探索結果は消えます。',
          'You can stop a long search at any time. Applying a new pack clears this search.',
        )}
      </p>
    </details>
  )
}
