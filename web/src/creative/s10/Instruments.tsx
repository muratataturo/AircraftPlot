import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { T } from '../types'
import { csv } from '../../common'
import { useArtifact } from '../artifacts'
import manifest from '../../generated/s10-index.json'
import { show } from './data'
import type { Match, WithRecords } from './motionData'
import { bounds, evenly, Plot } from './Plots'
import { SignalMap } from './SignalMap'
import {
  meters,
  relative,
  type Spectrum,
  type Meter,
  type Trace,
  type Group,
  type Samples,
} from './spectrum'

type Panel = WithRecords & { trace: Trace; match: Match }
type Packet = Panel & { group: Group; raw: ArrayBuffer; column: number }
const labels = (t: T) => ({
  camera: t('カメラ Z', 'Camera Z'),
  strain: t('ひずみ', 'Strain'),
  gyro: t('ジャイロ', 'Gyroscopes'),
  accel: t('加速度', 'Accelerometers'),
})
function channelName(name: Meter, k: number, t: T) {
  if (name === 'camera') return 'Z ' + String(k + 1).padStart(2, '0')
  if (name === 'strain') return (k < 15 ? 'LE ' : 'TE ') + String((k % 15) + 1).padStart(2, '0')
  const axes = name === 'gyro' ? 2 : 3
  return (
    t('機器 ', 'Device ') + (1 + Math.floor(k / axes)) + t(' · 軸 ', ' · Axis ') + ((k % axes) + 1)
  )
}
function Status({ t, retry }: { t: T; retry?: () => void }) {
  return (
    <div className="s10-loading" role="status">
      {retry ? (
        <button data-s10-retry onClick={retry}>
          {t('計測データを再取得', 'Retry measurements')}
        </button>
      ) : (
        t('計測データを検証して周波数を計算中…', 'Checking measurements and computing spectra…')
      )}
    </div>
  )
}

function analyzeFrame(group: Group, tick: number, span: number, channel: number) {
  const count = (start: number, stop: number) =>
    group.events.reduce((a, [i, k, n]) => {
      const show = channel === -1 || k === channel
      return i >= start && i < stop && show ? a + n : a
    }, 0)
  return [count(tick, tick + span), count(0, Infinity)]
}
function Cautions({ p, tick }: { p: Packet; tick: number }) {
  const { c, group, t, column } = p
  const channel = group.ids[column] ?? -1
  const [local, all] = analyzeFrame(group, tick, c.windowSize, channel)
  const title = {
    camera: t('直前と座標が同じ点', 'Repeated marker positions'),
    strain: t('欠測サンプル', 'Missing samples'),
    gyro: t('絶対値が約100に達した点', 'Readings near ±100'),
    accel: t('絶対値が約8に達した点', 'Readings near ±8'),
  }[c.instrument]
  const list = (ids: number[]) => ids.map((k) => channelName(c.instrument, k, t)).join(', ')
  return (
    <div
      data-s10-quality
      className={all || group.ids.length !== group.count ? 's10-caution' : 's10-note'}
    >
      <p>
        {title} · {t('この区間', 'Window')} {local} / {t('全区間', 'Excerpt')} {all}
      </p>
      {group.missing.length > 0 && (
        <p>
          {t('一部欠測のため除外', 'Omitted for gaps')} · {list(group.missing)}
        </p>
      )}
      {group.constant.length > 0 && (
        <p>
          {t('固定値のため除外', 'Omitted as constant')} · {list(group.constant)}
        </p>
      )}
      {group.maxGapS != null && (
        <p>
          {t('元の記録の最大間隔', 'Largest original sampling gap')} {show(group.maxGapS * 1000, 2)}{' '}
          ms.{' '}
          {t(
            '補間前の値を数えました。上限付近の記録には飽和の可能性があります。',
            'Counts use readings before resampling. Extreme values suggest possible clipping.',
          )}
        </p>
      )}
      {c.instrument === 'camera' && (
        <p>
          {t(
            '著者が処理したカメラ座標です。点番号は試験ごとに異なります。',
            'Processed optical coordinates. Marker numbers are local to each run.',
          )}
        </p>
      )}
    </div>
  )
}

function Timeline({ p, s }: { p: Packet; s: Spectrum }) {
  const { c, t, match, set, trace, group, column } = p
  const n = c.windowSize
  const center0 = (trace.tick0 + n / 2) / 10
  const mark = match.test.referenceS
  const model = match.simulation.checks?.roots[(match.simulation.modeHi ?? 0) - 1]?.hz
  const tick = c.period >= 0 && c.period < s.count ? c.period : s.peakFrame
  const move = (period: number) => set({ period })
  const dt = (i: number) => center0 + i / 10
  const freq = s.hz,
    rows = s.hz.length,
    k = s.peaks[tick]
  const top = s.power[tick * rows + k]
  const value = (i: number, j: number) => relative(s.power[i * rows + j], s.maxPower)
  const q = (i: number) => trace.qPa.slice(i, i + n).reduce((a, b) => a + b, 0) / n
  const name =
    c.instrument +
    '-' +
    trace.run +
    '-' +
    (group.ids[column] != null ? group.ids[column] + 1 : 'all') +
    '-' +
    n
  const save = () =>
    csv(
      [
        [
          't_start_s',
          't_center_s',
          't_end_s',
          'mean_q_Pa',
          'peak_Hz',
          ...freq.map((f) => f + 'Hz_power'),
        ],
        ...Array.from({ length: s.count }, (_, i) => [
          (trace.tick0 + i) / 10,
          dt(i),
          (trace.tick0 + i + n) / 10,
          q(i),
          s.power[i * rows + s.peaks[i]] > 0 ? freq[s.peaks[i]] : '',
          ...s.power.slice(i * rows, (i + 1) * rows),
        ]),
      ],
      's10-' + name,
    )
  const data = [
    [t('中央時刻', 'Window center'), show(dt(tick), 2) + ' s'],
    [t('区間の最大ピーク', 'Window peak'), top > 0 ? show(freq[k], 3) + ' Hz' : '—'],
    [t('区間の平均動圧', 'Mean pressure'), show(q(tick), 1) + ' Pa'],
    [t('解析の増幅モード', 'Growing model mode'), model ? show(model, 2) + ' Hz' : '—'],
  ]
  const reference =
    model && model <= 60 && model >= 4 ? [{ value: model, color: '#b24e08', dashed: true }] : []
  const pressure = Array.from({ length: s.count }, (_, i) => ({ x: dt(i), y: q(i), id: String(i) }))
  return (
    <div data-s10-computed={name} data-s10-check={column === -1 ? 'all' : 'one'}>
      <dl className="s10-numbers">
        {data.map(([key, v], i) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd data-s10-number={i}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="s10-grid">
        <div>
          <h3>{t('振動が強まる時刻を選ぶ', 'Select a time in the spectrogram')} (Hz)</h3>
          <p className="s10-note">
            {t(
              '明るいほど強い振動です。縦の破線は開始時刻の中央値、横の破線は解析で得た区間上端の振動数です。',
              'Brighter colors indicate greater power. Dashed guides show the median start and the model frequency at the upper bracket.',
            )}
          </p>
          <SignalMap {...{ s, center0, model, t, mark }} at={tick} focus={move} />
          <label className="s10-slider">
            <span>{t('中央時刻', 'Center time')}</span>
            <input
              data-s10-time
              type="range"
              min={0}
              max={s.count - 1}
              value={tick}
              aria-valuetext={show(dt(tick), 2) + ' s'}
              onChange={(e) => move(Number(e.target.value))}
            />
            <b>{show(dt(tick), 2)} s</b>
          </label>
          <div className="s10-view-actions">
            <button onClick={() => move(Math.round(10 * (mark - center0)))} data-s10-median>
              {t('開始時刻へ', 'Go to onset')}
            </button>
            <button onClick={() => move(s.peakFrame)} data-s10-loud>
              {t('最大ピークへ', 'Strongest peak')}
            </button>
            <button onClick={save} data-s10-save-power>
              <Download />
              {t('全区間', 'All windows')} CSV
            </button>
          </div>
          <Cautions p={p} tick={tick} />
        </div>
        <div>
          <h3>{t('この区間の相対パワー', 'Relative power in this window')} (dB)</h3>
          <Plot
            bars
            x={{ lo: 4, hi: 60, ticks: [4, 15, 30, 45, 60] }}
            y={evenly(-54, 0, 3)}
            guides={reference}
            rows={[
              {
                label: labels(t)[c.instrument],
                color: '#046c76',
                values: freq.map((f, j) => ({ x: f, y: Math.max(-54, value(tick, j)) })),
              },
              ...(reference.length
                ? [{ label: t('増幅モード', 'Model'), color: '#b24e08', dash: true, values: [] }]
                : []),
            ]}
            label={t('周波数', 'Frequency') + ' (Hz)'}
            desc={t('周波数ごとの強さ', 'Hann spectrum')}
          />
          <div className="s10-reading">
            <span>
              {t('ピークの強さ', 'Peak level')}
              <b>{top > 0 ? show(value(tick, k), 1) + ' dB' : '—'}</b>
            </span>
            <span>
              {t('FFTの周波数間隔', 'FFT bin spacing')}
              <b>{show(freq[1] - freq[0], 3)} Hz</b>
            </span>
            <span>
              {t('時間幅の逆数', 'Inverse duration')}
              <b>{show(10 / n, 1)} Hz</b>
            </span>
          </div>
          <p className="s10-note">
            {t(
              '0 dBは今選んでいる計測器・チャンネル・時間幅で、全区間のうち最も強い点です。−54 dB以下は同じ色で表示します。',
              '0 dB is the largest value across all windows for these channels and duration. Values below −54 dB share the same color.',
            )}
          </p>
          <details className="s10-audit">
            <summary>
              {t('同じ時間軸で動圧を調べる', 'Inspect pressure on the same time axis')}
            </summary>
            <Plot
              bars
              x={evenly(center0, dt(s.count - 1), 4)}
              y={bounds(pressure.map((v) => v.y))}
              rows={[
                {
                  label: t('動圧の平均値', 'Mean pressure') + ' (Pa)',
                  values: pressure,
                  color: '#046c76',
                },
              ]}
              label={t('中央時刻', 'Window center') + ' (s)'}
              desc={t('動圧の時間変化', 'Pressure history')}
              id={String(tick)}
              choose={(k) => move(Number(k))}
              guides={[{ value: mark, color: '#b24e08', dashed: true }]}
            />
          </details>
        </div>
      </div>
    </div>
  )
}

function Result(p: Packet) {
  const { raw, group, column, c, t } = p
  const span = c.windowSize
  const [out, setOutput] = useState<Spectrum | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const job = new Worker(new URL('./spectra.worker.ts', import.meta.url), { type: 'module' })
    const packet: Samples = { values: new Float32Array(raw), group, channel: column, span }
    job.onmessage = (e) => {
      setOutput(e.data)
      job.terminate()
    }
    job.onerror = () => {
      setOutput(null)
      job.terminate()
    }
    job.postMessage(packet)
    return () => job.terminate()
  }, [attempt, raw, group, column, span])
  if (out === null)
    return (
      <div className="s10-caution" role="alert">
        {t('計算結果を確認できませんでした。', 'The spectrum could not be verified.')}
        <button
          onClick={() => {
            setOutput(undefined)
            retry(attempt + 1)
          }}
        >
          {t('再計算', 'Recompute')}
        </button>
      </div>
    )
  return out ? <Timeline p={p} s={out} /> : <Status t={t} />
}

function Controls(p: Panel) {
  const { t, c, set, match, trace, app, data } = p
  const m = c.instrument
  const group = trace.groups[m]
  const source = useArtifact('s10', group.field)
  const column = group.ids.indexOf(c.channel)
  const names = labels(t)
  const select = (instrument: Meter) => set({ instrument, channel: -1 })
  const n = c.windowSize
  const archive =
    'https://github.com/muratataturo/' + app + '/releases/download/v1.12.0/s10-instruments.zip'
  return (
    <div data-s10-instruments={trace.run}>
      <p className="s10-lead">
        {t(
          '同じ試験でも、計測器ごとに強く現れる振動は変わります。実測信号を0.1秒ずつずらして、ブラウザで周波数成分を計算します。',
          'Different instruments can emphasize different vibrations. Compute spectra in your browser from measured signals in windows spaced 0.1 s apart.',
        )}
      </p>
      <div className="s10-inputs">
        <label className="s10-knob">
          <span>{t('試験', 'Run')}</span>
          <select
            value={trace.run}
            data-s10-ramp
            onChange={(e) => set({ run: Number(e.target.value) })}
          >
            {data.flutter.map(({ test: r }) => (
              <option key={r.run} value={r.run}>
                {r.run} · {r.side} · {r.angle}°
              </option>
            ))}
          </select>
        </label>
        <div className="s10-choice" role="group" aria-label={t('計測器', 'Instruments')}>
          {meters.map((k) => (
            <button
              key={k}
              onClick={() => select(k)}
              aria-pressed={m === k}
              data-s10-instrument={k}
            >
              {names[k]}
            </button>
          ))}
        </div>
        <label className="s10-knob">
          <span>{t('信号', 'Channel')}</span>
          <select
            data-s10-channel
            value={group.ids[column] ?? -1}
            onChange={(e) => set({ channel: Number(e.target.value) })}
          >
            <option value={-1}>
              {t('合計', 'Sum')} · {group.ids.length}/{group.count}
            </option>
            {group.ids.map((k) => (
              <option value={k} key={k}>
                {channelName(m, k, t)}
              </option>
            ))}
          </select>
        </label>
        <div className="s10-knob">
          <span>{t('時間幅', 'Window')}</span>
          <div className="s10-choice">
            {([5, 10, 20] as const).map((v) => (
              <button
                key={v}
                data-s10-window={v}
                aria-pressed={v === n}
                onClick={() => {
                  const a = c.period >= 0 && c.period <= trace.ticks - n ? c.period : -1
                  const period =
                    a < 0 ? -1 : Math.max(0, Math.min(trace.ticks - v, Math.round(a + (n - v) / 2)))
                  set({ windowSize: v, period })
                }}
              >
                {v / 10} s
              </button>
            ))}
          </div>
        </div>
      </div>
      {source.bytes ? (
        <Result
          {...p}
          raw={source.bytes}
          group={group}
          column={column}
          key={[group.field.sha256, n, column].join('-')}
        />
      ) : (
        <Status t={t} retry={source.error ? source.retry : undefined} />
      )}
      <div className="s10-inset">
        <div>
          <h3>{t('各計測器で最も強い振動', 'Strongest vibration by instrument')}</h3>
          <p className="s10-note">
            {t(
              'この試験の全チャンネルを計測器別に合算しました。',
              'Power summed over available channels per instrument.',
            )}{' '}
            {show(trace.tick0 / 10, 1)} – {show((trace.tick0 + trace.ticks) / 10, 1)} s · {n / 10} s{' '}
            {t('窓', 'window')}
          </p>
          <div className="s10-table-wrap">
            <table className="s10-table" data-s10-maxima>
              <thead>
                <tr>
                  <th>{t('信号', 'Signal')}</th>
                  <th>{t('使用数', 'Used')}</th>
                  <th>{t('時刻 s', 'Time s')}</th>
                  <th>{t('ピーク Hz', 'Peak Hz')}</th>
                </tr>
              </thead>
              <tbody>
                {meters.map((k) => {
                  const g = trace.groups[k]
                  const a = g.reference[n]
                  return (
                    <tr key={k} data-current={(k === m && column < 0) || undefined}>
                      <th>
                        <button
                          onClick={() => set({ instrument: k, channel: -1, period: a.index })}
                        >
                          {names[k]}
                        </button>
                      </th>
                      <td>
                        {g.ids.length}/{g.count}
                      </td>
                      <td>{show((trace.tick0 + a.index + n / 2) / 10, 2)}</td>
                      <td>{show(a.peakHz, 3)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3>{t('フラッター試験とつなぐ', 'Relate this record to the stability test')}</h3>
          <p className="s10-note">
            Run {match.test.run} · {t('開始時刻の中央値', 'Median start')}{' '}
            {show(match.test.referenceS, 3)} s · {show(match.test.qPa, 1)} Pa
          </p>
          <p className="s10-note">
            {t(
              'ピークは最大の信号を示します。別のモードや高調波が強い場合もあり、ピークだけでフラッターの発生や振動モードは特定できません。',
              'A peak may be a harmonic or another mode. It cannot identify the flutter onset or mode by itself.',
            )}
          </p>
          <div className="s10-view-actions">
            <button data-s10-back-onset onClick={() => set({ view: 'onset' })}>
              {t('同じ試験の連成解析へ', 'View the coupled prediction')}
              <ArrowRight size={15} />
            </button>
            <a href={archive}>
              <Download size={14} />
              {t('元の時間軸と信号', 'Native clocks and signals')} ZIP
            </a>
          </div>
        </div>
      </div>
      <details className="s10-audit">
        <summary>{t('計算方法と信号の品質', 'Signal processing and data quality')}</summary>
        <p>
          {t(
            'カメラは著者が処理した上下座標を240 Hz、ひずみは1,000 Hzで使います。ジャイロ2台と加速度計2台は記録時刻から650 Hzへ線形補間します。補間による振幅の変化や折り返しの影響が残ります。',
            'Camera z uses processed positions at 240 Hz. Strain is sampled at 1,000 Hz. Two gyroscopes and two accelerometers are interpolated on their own clocks to 650 Hz. Interpolation can change amplitudes and allow aliasing.',
          )}
        </p>
        <p>
          {t(
            '欠測や固定値のチャンネルを全区間で除外し、各窓で直線トレンドを除き、ハン窓と2の累乗までのゼロ埋めを使います。表示は4〜60 Hzの片側振幅の二乗和です。ゼロ埋めで周波数の分解能は上がりません。',
            'Channels with gaps or constant values in the excerpt are omitted. Each window is linearly detrended, Hann tapered and padded to a power of two. Power sums squared one-sided amplitudes between 4 and 60 Hz. Padding does not increase resolution.',
          )}
        </p>
        <p>
          {t(
            '数値の出力は元の信号の単位の二乗です。計測器同士で振幅は比較できません。合計を選ぶと、ピークとパワーの総和、時間・振動数の一次モーメントをPythonの計算と照合します。',
            'CSV power is in squared native signal units. Compare frequencies across instruments, not absolute amplitudes. Sums are checked against Python for the peak, integrated bin values and their first time and frequency moments.',
          )}
        </p>
      </details>
    </div>
  )
}

export function Instruments(p: WithRecords) {
  const src = useArtifact('s10', manifest.sensors)
  const runs = useMemo(
    () => (src.bytes ? (JSON.parse(new TextDecoder().decode(src.bytes)).runs as Trace[]) : null),
    [src.bytes],
  )
  const match = p.data.flutter.find((r) => r.test.run === p.c.run) ?? p.data.flutter[0]
  const trace = runs?.find((r) => r.run === match.test.run)
  return trace ? (
    <Controls {...p} {...{ trace, match }} />
  ) : (
    <Status t={p.t} retry={src.error ? src.retry : undefined} />
  )
}
