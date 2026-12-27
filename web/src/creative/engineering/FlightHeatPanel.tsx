import { useEffect, useRef, useState } from 'react'
import { Download, Play, Square, Thermometer } from 'lucide-react'
import { csv, download } from '../../common'
import { Chart } from './Chart'
import { Panel, Notice, Table } from './Pieces'
import { fmt, legLabel } from './format'
import { run, vtk, defaults, type Source, type Output, type Options } from './flightHeat'
import { columns } from './flightFields'
import { FlightResponse } from './FlightResponse'
import { PackChoice, candidate, linkedPack } from './PackChoice'
import { ThermalSearch } from './ThermalSearch'
import type { Candidate } from './types'
import { FlightSurface } from './FlightSurface'
import type { T } from '../types'
import { samples } from '../../generated/thermal-sensitivity.json'
import './flight.css'

type Props = Source & { t: T; candidates: Candidate[] }
const warn = (value: number, t: T) => {
  if (value === -14)
    return t(
      '熱源範囲の節点が不足しています。範囲を広げるか位置を移してください。',
      'Too few nodes at the station. Enlarge or move the contact.',
    )
  if (value === -15 || value === -16)
    return t(
      '熱収支、温度範囲または反復を確認できません。条件や時間刻みを見直してください。',
      'Temperature, energy or iteration check failed. Review inputs and step size.',
    )
  if (value === -13 || value === -2)
    return t(
      '長いミッションか大きな格子です。時間刻みを広げるか格子を粗くしてください。',
      'Try a larger time step or smaller grid.',
    )
  if (value > 0)
    return t(
      '機体から連続した3D格子を作れません。分割数や形状を見直してください。',
      'Could not create a connected solid. Check shape and grid resolution.',
    )
  return t('格子と熱の条件を確認してください。', 'Check mesh and thermal inputs.')
}

export function FlightHeat(p: Props) {
  // Cancel obsolete solves if the airframe, mission or chosen pack changes.
  const identity = JSON.stringify([p.d, p.s, p.legs, p.pack.series, p.pack.parallel])
  const [initial] = useState(identity)
  return <Cycle {...p} first={identity === initial} key={identity} />
}

function Cycle(p: Props & { first: boolean }) {
  const { t, s, d } = p
  const [initialPack] = useState(() => linkedPack(p, p.first))
  const [pack, pickPack] = useState(initialPack ?? p.pack)
  const study = { ...p, pack }
  const invalidLink = p.first && new URLSearchParams(location.search).has('stack') && !initialPack
  const box = useRef<HTMLDivElement>(null)
  const [input, edit] = useState(() => {
    const values = defaults(study)
    const q = new URLSearchParams(location.search)
    if (!p.first || q.get('flightheat') !== '1') return values
    const parts = Number(q.get('startup'))
    if (Number.isInteger(parts) && parts >= 1 && parts <= 128) values.startup = parts
    const sample = q.get('sample')
    if (sample != null && /^(?:[0-9]|1[01])$/.test(sample)) {
      const [resolution, film, dt, scale] = samples[Number(sample)]
      const placement =
        q.get('cool') === 'paired'
          ? { pair: true, y: 38 }
          : q.get('cool') === 'aft'
            ? { x: 65 }
            : {}
      return { ...values, ...placement, resolution, film, dt, contactW: values.contactW * scale }
    }
    switch (q.get('cool')) {
      case 'paired':
        return { ...values, pair: true, y: 38 }
      case 'aft':
        return { ...values, x: 65 }
      case 'weak':
        return { ...values, contactW: values.contactW / 2 }
      case 'strong':
        return { ...values, contactW: values.contactW * 2 }
      case 'vent':
        return { ...values, film: 50 }
      case 'insulated':
        return { ...values, film: 0 }
      default:
        return values
    }
  })
  const [focused, focus] = useState<keyof Options>()
  const [data, load] = useState<Output>()
  const [waiting, wait] = useState<number>()
  const [error, fail] = useState(0)
  const controller = useRef<AbortController | null>(null)
  const [cursor, point] = useState(0)
  const busy = waiting !== undefined
  const [searching, setSearching] = useState(false)
  const valid =
    pack.kg < d.mass &&
    input.dt >= 0.01 &&
    input.dt <= 60 &&
    Number.isInteger(input.startup) &&
    input.startup >= 1 &&
    input.startup <= 128 &&
    input.film >= 0 &&
    input.film <= 5000 &&
    input.conductivity >= 0.01 &&
    input.conductivity <= 2000 &&
    Object.values(input).every((v) => typeof v === 'boolean' || Number.isFinite(v))
  const change = (delta: Partial<Options>) => {
    edit({ ...input, ...delta })
    load(undefined)
    fail(0)
  }
  const stop = () => {
    controller.current?.abort()
    controller.current = null
    wait(undefined)
  }
  async function solve(target: Source = study, options: Options = input, keepStep?: number) {
    const c = new AbortController()
    controller.current?.abort()
    controller.current = c
    wait(0)
    fail(0)
    load(undefined)
    try {
      const out = await run(target, options, c.signal, wait, keepStep)
      if (c.signal.aborted) return
      const transition = out.frames.findIndex(
        (f, i) => out.trace[f.index].leg === 0 && out.trace[out.frames[i + 1]?.index]?.leg !== 0,
      )
      const retained = out.frames.findIndex((f) => f.index === keepStep)
      point(retained >= 0 ? retained : transition < 0 ? out.frames.length - 1 : transition)
      load(out)
    } catch (e) {
      if (!c.signal.aborted) fail(typeof e === 'number' ? e : -1)
    } finally {
      if (!c.signal.aborted) stop()
    }
  }
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    let tick = 0
    if (p.first && !invalidLink && q.get('flightheat') === '1' && valid) {
      tick = requestAnimationFrame(() => {
        box.current?.scrollIntoView({ block: 'start' })
        const step = q.get('femAt')
        void solve(
          study,
          input,
          step && /^[1-9][0-9]{0,4}$/.test(step) && +step <= 20000 ? +step : undefined,
        )
      })
    }
    return () => {
      cancelAnimationFrame(tick)
      controller.current?.abort()
    }
  }, [])
  const number = (
    k: Exclude<keyof Options, 'pair' | 'resolution'>,
    label: string,
    low: number,
    high: number,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={low}
        max={high}
        step="any"
        value={
          Number.isFinite(input[k])
            ? focused === k
              ? input[k]
              : Number(input[k].toPrecision(9))
            : ''
        }
        onFocus={() => focus(k)}
        onBlur={() => focus(undefined)}
        data-mission-heat-input={k}
        onChange={(e) => change({ [k]: e.target.valueAsNumber })}
      />
    </label>
  )
  const snapshot = data?.frames[cursor]
  const row = data && snapshot ? data.trace[snapshot.index] : undefined
  const peak = data ? Math.max(...data.trace.map((x) => x.cellC)) : 0
  const max = data ? Math.max(...data.trace.map((x) => x.maxC)) : 0
  let floor = s.initialC
  let below = 0
  if (data)
    for (const r of data.trace) {
      floor = Math.min(floor, r.ambientC)
      below = Math.max(below, floor - r.minC, floor - r.cellC)
    }
  const last = data?.trace.at(-1)
  const end = data?.frames.flatMap((f, i) => {
    const row = data.trace[f.index]
    return row.leg >= 0 && data.trace[f.index + 1]?.leg !== row.leg ? [{ i, row }] : []
  })
  const format = (value: number) => fmt(value, 3)
  function summary() {
    if (!data) return
    const meta = {
      schema: 'aero-pack-trace/1',
      tetraSHA256: data.hash,
      gridSHA256: data.grid,
      settings: input,
      config: {
        cellCp: s.cellCp,
        cellGrams: s.cellGrams,
        specificHeat: s.specificHeat,
        initialC: s.initialC,
      },
      grossKg: d.mass,
      packKg: pack.kg,
      series: pack.series,
      parallel: pack.parallel,
      legs: p.legs,
      trace: data.trace,
    }
    download(
      new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' }),
      'thermal-history.json',
    )
  }
  return (
    <div ref={box} data-flight-heat className="en-flight">
      <Panel
        title={t('電池と機体の3D過渡熱解析', 'Transient heat in the pack and 3D airframe')}
        tools={<Thermometer size={18} />}
      >
        <p>
          {t(
            '各区間の電池損失を時間順に加え、機体と外気に熱が移る様子を計算します。セル群から機体への熱の伝わり方を変えて比較できます。',
            'Follow losses across every segment and trace heat from the cell group through the airframe to ambient. Vary the thermal contact and compare outcomes.',
          )}
        </p>
        {pack.kg >= d.mass && (
          <Notice warning>
            {t(
              '電池が総質量を超えています。質量の設定を見直してください。',
              'Leave positive airframe mass after subtracting the pack.',
            )}
          </Notice>
        )}
        {invalidLink && (
          <Notice warning>
            {t(
              'リンクの電池構成は条件を満たしません。選定結果を表示します。',
              'The requested arrangement is unavailable. Showing the sizing result.',
            )}
          </Notice>
        )}
        <fieldset disabled={busy || searching}>
          <PackChoice
            key={pack.series + 'x' + pack.parallel}
            t={t}
            value={pack}
            baseline={p}
            onChange={(next) => {
              pickPack(next)
              change({ contactW: (input.contactW * next.cells) / pack.cells })
            }}
          />
          <div className="en-flight-inputs">
            <label>
              {t('格子分割', 'Resolution')}
              <select
                value={input.resolution}
                data-flight-resolution
                onChange={(e) => change({ resolution: Number(e.target.value) })}
              >
                {[24, 32, 48, 64].map((n) => (
                  <option value={n} key={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {number('dt', t('最大時間刻み s', 'Max step · s'), 0.01, 60)}
            <label>
              {t('各区間の最初の刻み', 'First step per leg')}
              <select
                value={input.startup}
                data-flight-startup
                onChange={(e) => change({ startup: Number(e.target.value) })}
              >
                {[...new Set([1, 4, 8, 16, 32, 64, 100, 128, input.startup])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? t('そのまま', 'Unsplit') : t(n + '分割', n + ' substeps')}
                    </option>
                  ))}
              </select>
            </label>
            {number('contactW', t('セル群から機体へ W/K', 'Contact · W/K'), 0, 1e9)}
            {number('film', t('熱伝達率 W/(m²·K)', 'Film · W/(m²·K)'), 0, 5000)}
            {number('conductivity', t('熱伝導率 W/(m·K)', 'Conductivity · W/(m·K)'), 0.01, 2000)}
          </div>
          <details data-cycle-location>
            <summary>{t('電池の位置と接触範囲', 'Pack station and contact radius')}</summary>
            <div className="en-flight-inputs">
              <label>
                {t('配置', 'Layout')}
                <select
                  value={input.pair ? 'pair' : 'single'}
                  data-flight-layout
                  onChange={(e) => change({ pair: e.target.value === 'pair' })}
                >
                  <option value="single">{t('1か所', 'Single')}</option>
                  <option value="pair">{t('左右1組', 'Symmetric pair')}</option>
                </select>
              </label>
              {number('x', t('前端から %', 'From nose · %'), 0, 100)}
              {number('y', t('半幅の %', 'Half span · %'), -100, 100)}
              {number('z', t('下端から %', 'From bottom · %'), 0, 100)}
              {number('radius', t('接触半径 / 最長辺 %', 'Radius / extent · %'), 1, 100)}
            </div>
          </details>
        </fieldset>
        <div className="en-flight-tools">
          {busy ? (
            <button type="button" onClick={stop} data-stop-flight>
              <Square size={14} />
              {t('停止', 'Stop')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void solve()}
              disabled={!valid || searching}
              data-run-flight
            >
              <Play size={14} />
              {t('3Dで熱履歴を計算', 'Run thermal history')}
            </button>
          )}
          {busy ? (
            <progress value={waiting} max={1} aria-label={t('計算の進み具合', 'Solve progress')} />
          ) : (
            <button type="button" disabled={searching} onClick={() => change(defaults(study))}>
              {t('初期値に戻す', 'Reset')}
            </button>
          )}
        </div>
        {!!error && <p role="alert">{warn(error, t)}</p>}
        <ThermalSearch
          key={JSON.stringify([input, pack.series, pack.parallel])}
          t={t}
          candidates={p.candidates}
          source={study}
          input={input}
          enabled={valid && !busy}
          busy={searching}
          setBusy={setSearching}
          onSelect={({ series, parallel, resolution, film, maxStepS, contactW }) => {
            const choice = candidate(p, series, parallel)
            if (!choice) {
              fail(-1)
              return
            }
            const next = { ...input, resolution, film, dt: maxStepS, contactW }
            pickPack(choice)
            edit(next)
            void solve({ ...study, pack: choice }, next)
          }}
        />
        {data && row && last && end && (
          <div data-flight-ready={data.trace.length - 1}>
            {below > 1e-5 && (
              <Notice warning>
                <span data-flight-undershoot>
                  {t('初期温度とそれまでの外気温の下限を', 'The computed temperature falls ')}{' '}
                  {fmt(below, 5)} K{' '}
                  {t(
                    '下回りました。時間刻みを細かくし、格子と形状を確認してください。',
                    'below the lowest initial or ambient temperature so far. Refine time steps and check geometry and mesh.',
                  )}
                </span>
              </Notice>
            )}
            {peak > s.maxCellC && (
              <Notice warning>
                <span data-flight-over>
                  {t(
                    '3D過渡熱でセル群の目標を超えました。',
                    'Cell-group temperature exceeds the target in the 3D model.',
                  )}{' '}
                  +{fmt(peak - s.maxCellC, 3)} °C
                </span>
              </Notice>
            )}
            <div className="en-flight-outcome">
              <span>
                {t('セル群の最高温度', 'Peak cell group')} <b data-flight-peak>{format(peak)} °C</b>
              </span>
              <span>
                {t('機体の最高温度', 'Peak airframe')} <b>{format(max)} °C</b>
              </span>
              <span>
                {t('発熱量', 'Generated')} <b>{format(last.generatedJ / 3.6e6)} kWh</b>
              </span>
            </div>
            {peak > s.maxCellC && (
              <Notice warning>
                {t(
                  'この熱接触の仮定ではセル上限を超えます。',
                  'This contact model exceeds the cell temperature limit.',
                )}
              </Notice>
            )}
            <div className="en-flight-plot">
              <FlightSurface data={data} t={t} index={cursor} />
              <Chart
                t={t}
                rows={data.frames.map((f) => data.trace[f.index])}
                x="minute"
                xTitle={t('時間', 'Time') + ' (min)'}
                yTitle={t('温度', 'Temperature') + ' (°C)'}
                lines={[
                  ['cellC', t('セル群', 'Cells')],
                  ['contactC', t('接触部', 'Contact')],
                  ['meanC', t('機体平均', 'Airframe mean')],
                ]}
                cursor={cursor}
                onCursor={point}
              />
            </div>
            <div className="en-flight-outcome">
              <span>
                {t('時刻', 'Time')} <b>{format(row.seconds)} s</b>
              </span>
              <span>
                {t('セル群 → 機体', 'Cells → solid')} <b>{format(row.toBodyW / 1000)} kW</b>
              </span>
              <span>
                {t('機体 → 外気', 'Solid → air')} <b>{format(row.toAirW / 1000)} kW</b>
              </span>
            </div>
            <Table
              headers={[
                t('区間終了時', 'Segment end'),
                'min',
                t('セル群', 'Cells') + ' °C',
                t('機体平均', 'Mean') + ' °C',
                t('機体最高', 'Max') + ' °C',
              ]}
              rows={end.map(({ i, row }) => [
                <button
                  key={i}
                  type="button"
                  className="en-link"
                  aria-pressed={i === cursor}
                  data-flight-leg={row.leg}
                  onClick={() => point(i)}
                >
                  {legLabel(p.legs[row.leg].kind, t, row.leg)}
                </button>,
                fmt(row.minute),
                format(row.cellC),
                format(row.meanC),
                format(row.maxC),
              ])}
            />
            <div className="en-flight-tools">
              <button
                type="button"
                onClick={() => download(vtk(data, cursor), 'thermal-' + snapshot!.index + '.vtk')}
                data-flight-vtk
              >
                <Download size={14} />
                {t('この時刻', 'Snapshot')} VTK
              </button>
              <button type="button" onClick={summary} data-flight-json>
                JSON
              </button>
              <button
                type="button"
                onClick={() =>
                  csv(
                    [
                      ['leg', 'ambientC', ...columns],
                      ...data.trace.map((r) => [r.leg, r.ambientC, ...columns.map((k) => r[k])]),
                    ],
                    'thermal-history',
                  )
                }
                data-flight-csv
              >
                CSV
              </button>
            </div>
            <p>
              {data.contact.length.toLocaleString('en-US')} {t('節点', 'nodes')} ·{' '}
              {data.trace.length - 1} {t('ステップ', 'steps')} ·{' '}
              {t('最大熱収支誤差', 'Maximum energy imbalance')}{' '}
              {Math.max(...data.trace.map((x) => x.imbalanceJ)).toExponential(2)} J
            </p>
            {end && end.length > 0 && (
              <FlightResponse
                source={study}
                data={data}
                bc={input}
                t={t}
                ends={end.map(({ i, row }) => ({ frame: i, leg: row.leg, seconds: row.seconds }))}
                select={point}
              />
            )}
          </div>
        )}
        <p className="en-flight-note">
          {t(
            '選定時の放熱 UA を初期値として、ここではセル群と構造の間に適用します。外気への放熱は外面で計算します。構造は等価な中実体、セル群は一様温度です。結果は選定済みの電池構成に対する別の冷却シナリオです。',
            'The sizing UA initializes contact between the cells and the solid here. Only the exterior exchanges heat with air. This separate cooling scenario uses a filled equivalent solid and a uniform cell-group temperature for the selected pack.',
          )}{' '}
          {t('初期温度', 'Initial')} {s.initialC} °C ·{' '}
          {t('機体とセルの比熱', 'Solid and cell specific heat')} {s.specificHeat} / {s.cellCp}{' '}
          J/(kg·K)
        </p>
      </Panel>
    </div>
  )
}
