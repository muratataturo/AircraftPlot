import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import report from '../generated/pulse.json'
import { encode } from './catalog'
import { initialModes } from './volume/modes'
import { modeParams } from './volume/ModeStudy'
import { TimeTrace } from './volume/TimeTrace'
import { viscousCases } from './volume/viscous'
import './volume/pulse.css'

type Props = { t: Translator; lang: Locale; app: string }
const dataPath = './volume/prisms/pulse/'
const q = new URLSearchParams(location.search)
const active = q.get('study') === 'pulse'
const fields = ['maxM', 'rmsM', 'maxVonMisesPa', 'probeZM'] as const
type Field = (typeof fields)[number]
const locations = ['center', 'aft', 'pair'] as const
type Site = (typeof locations)[number]
const initial = locations.find((k) => active && k === q.get('site')) ?? 'center'
const measure = fields.find((k) => active && k === q.get('signal')) ?? 'maxM'
const limit = report.pulse.steps
const step = Number(q.get('frame'))
const initialCount = [1, 2, 4, 6, 8].find((k) => active && k === Number(q.get('retain'))) ?? 8
const cases = report.cases
const peakKey = (field: Field) => (field === 'probeZM' ? 'maxM' : field)
type Item = (typeof cases)[number]
type History = { site: string; columns: Record<string, number[]> }

async function load(item: Item, signal: AbortSignal): Promise<History> {
  const r = await fetch(dataPath + item.site + '.csv', { signal })
  if (!r.ok) throw Error('Missing pulse history')
  const bytes = await r.arrayBuffer()
  if (bytes.byteLength > 2 * 1024 ** 2) throw Error('Invalid pulse size')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== item.historySHA256)
    throw Error('Different response')
  const lines = new TextDecoder().decode(bytes).trim().split('\n')
  const headers = lines.shift()!.split(',')
  const values = lines.map((row) => row.split(',').map(Number))
  if (
    values.length !== limit + 1 ||
    values.some((a, i) => a[0] !== i || a.length !== headers.length || !a.every(Number.isFinite))
  )
    throw Error('Invalid samples')
  return {
    site: item.site,
    columns: Object.fromEntries(headers.map((k, i) => [k, values.map((a) => a[i])])),
  }
}

export function PulseExample({ t, lang, app }: Props) {
  const [site, select] = useState<Site>(initial)
  const [field, view] = useState<Field>(measure)
  const [count, retain] = useState(initialCount)
  const [table, fill] = useState<History>()
  const [failed, fail] = useState(false)
  const [live, begin] = useState(active)
  const [retry, attempt] = useState(0)
  const panel = useRef<HTMLElement>(null)
  const item = cases[locations.indexOf(site)]
  const trial = item.trials.find((r) => r.count === count)!
  const [at, seek] = useState(
    active && q.has('frame') && Number.isInteger(step) && step >= 0 && step <= limit
      ? step
      : item.maxima[peakKey(field)].step,
  )
  const probe = field === 'probeZM'
  const stress = field === 'maxVonMisesPa'
  const scale = stress ? 0.001 : 1e6
  const unit = stress ? 'kPa' : 'µm'
  const labels = {
    center: t('中央', 'Center'),
    aft: t('後方', 'Aft'),
    pair: t('左右分割', 'Split'),
  }
  const fieldsText = {
    maxM: t('最大変位', 'Peak displacement'),
    rmsM: t('質量加重RMS', 'Mass-weighted RMS'),
    maxVonMisesPa: t('最大相当応力', 'Peak von Mises'),
    probeZM: t('翼端のZ変位', 'Tip Z'),
  }
  useEffect(() => {
    if (live) return
    const watch = new IntersectionObserver(([event]) => {
      if (event.isIntersecting) begin(true)
    })
    watch.observe(panel.current!)
    return () => watch.disconnect()
  }, [live])
  useEffect(() => {
    if (!live) return
    const c = new AbortController()
    fail(false)
    load(item, c.signal)
      .then((data) => {
        if (!c.signal.aborted) fill(data)
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true)
      })
    return () => c.abort()
  }, [live, item, retry])
  const series = useMemo(() => {
    if (!table || table.site !== site) return
    const col = table.columns
    return [
      { name: t('非線形FEM', 'Nonlinear FEM'), values: col[field].map((v) => v * scale) },
      {
        name: t(count + 'モード', count + (count === 1 ? ' mode' : ' modes')),
        values: col[field + count].map((v) => v * scale),
      },
    ]
  }, [table, site, count, field, scale, t])
  const change = (s: Site, f: Field, n: number, frame: number) => {
    select(s)
    view(f)
    retain(n)
    seek(frame)
    begin(true)
    const params = new URLSearchParams({
      lang,
      study: 'pulse',
      site: s,
      signal: f,
      retain: String(n),
      frame: String(frame),
    })
    history.replaceState(history.state, '', '?' + params + location.hash)
  }
  const base = viscousCases['sa-electric32'].draft!
  const edit = new URLSearchParams({
    lang,
    creative: base.id,
    draft: encode(base),
    show: 'engineering',
    module: 'structure',
    pulse: 'wall',
  })
  modeParams({
    ...initialModes,
    resolution: 32,
    count: 8,
    payloadKg: item.modes.payloadKg,
    center: [site === 'aft' ? 0.65 : 0.42, site === 'pair' ? 0.38 : 0, 0.5],
    symmetric: site === 'pair',
  }).forEach((v, k) => edit.set(k, v))
  const github = 'https://github.com/muratataturo/' + app
  const peak = series
    ? series[0].values.reduce((j, v, i, a) => (Math.abs(v) > Math.abs(a[j]) ? i : j), 0)
    : 0
  const next = (s: Site) =>
    change(s, field, count, cases[locations.indexOf(s)].maxima[peakKey(field)].step)
  return (
    <section
      className="ex-crm ex-pulse pu"
      data-research="pulse"
      ref={panel}
      aria-labelledby="pu-example-title"
    >
      <div className="pu-intro">
        <small>RANS · TET4 · Newmark</small>
        <h2 id="pu-example-title">
          {t('力が消えたあと、翼はどう揺れる？', 'How does the wing move after the pulse?')}
        </h2>
        <p>
          {t(
            '電池423.94 kgを含む850 kgの電動機です。静止した機体に巡航時の壁面荷重を0から25%まで増やし、3 msでゼロに戻しました。電池の位置を変えて、自由振動が残る様子を比べます。',
            'Apply a 3 ms pulse to the 850 kg electric wing at rest. It peaks at 25% of the cruise wall load. Move the 423.94 kg battery and compare the free vibration that follows.',
          )}
        </p>
        <table className="ex-placement-table">
          <caption>
            {t('電池配置ごとの最大値 · 非線形FEM', 'Direct nonlinear peaks by battery location')}
          </caption>
          <thead>
            <tr>
              <th>{t('配置', 'Location')}</th>
              <th>{t('変位', 'Motion')} · µm</th>
              <th>{t('応力', 'Stress')} · kPa</th>
            </tr>
          </thead>
          <tbody>
            {locations.map((s, i) => (
              <tr key={s}>
                <th scope="row">
                  <button
                    type="button"
                    data-pulse-site={s}
                    aria-pressed={s === site}
                    onClick={() => next(s)}
                  >
                    {labels[s]}
                  </button>
                </th>
                <td>{(cases[i].maxima.maxM.value * 1e6).toFixed(3)}</td>
                <td>{(cases[i].maxima.maxVonMisesPa.value / 1e3).toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ex-crm-note">
          {t(
            '9,290四面体の中実モデルで、並進と微小回転を除外しました。初期応力なし、1次の減衰比2%、圧力と摩擦の分布は固定です。実機の突風やフラッターは予測できません。',
            'The filled solid has 9,290 tetrahedra. Six rigid motions are removed. Initial stress is zero, first-mode damping is 2% and the wall pattern is fixed. The pulse cannot predict flight gusts or flutter.',
          )}
        </p>
        <div className="ex-crm-links">
          <a href={'../?' + edit} data-edit-pulse>
            {t('荷重を変えて3Dで再計算', 'Edit pulse in 3D')} <ArrowRight size={15} />
          </a>
          <a href={dataPath + site + '.csv'} data-pulse-csv download>
            <Download size={14} /> {t('時刻歴', 'History')} CSV
          </a>
          <a href={github + '/releases/download/v1.9.0/dynamics.zip'}>
            {t('全15計算', 'All 15 runs')} · VTK
          </a>
        </div>
      </div>
      <div className="pu-results" data-pulse-result={site}>
        <div className="pu-head">
          <strong>
            {labels[site]} · {item.frequencies[0].toFixed(2)} Hz
          </strong>
          <span>{t('1次', 'Mode 1')}</span>
        </div>
        <div className="pu-fields">
          <label>
            {t('縦軸', 'Measure')}
            <select
              data-pulse-field
              value={field}
              onChange={(e) => {
                const k = e.target.value as Field
                change(site, k, count, item.maxima[peakKey(k)].step)
              }}
            >
              {fields.map((k) => (
                <option key={k} value={k}>
                  {fieldsText[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('モード数', 'Modes')}
            <select
              data-pulse-retain
              value={count}
              onChange={(e) => change(site, field, Number(e.target.value), at)}
            >
              {item.trials.map((x) => (
                <option key={x.count}>{x.count}</option>
              ))}
            </select>
          </label>
        </div>
        {failed ? (
          <p role="alert">
            {t('履歴を確認できません。', 'Could not verify the data.')}{' '}
            <button type="button" onClick={() => attempt(retry + 1)}>
              {t('再試行', 'Retry')}
            </button>
          </p>
        ) : series ? (
          <TimeTrace
            t={t}
            series={series}
            unit={unit}
            endMs={12}
            widthMs={3}
            cursor={at}
            show={(n) => change(site, field, count, n)}
          />
        ) : (
          <div className="pu-loader">{t('時刻歴を読み込み中', 'Loading time history')}</div>
        )}
        <div className="pu-jump">
          <button
            type="button"
            disabled={!series}
            data-pulse-peak
            onClick={() => change(site, field, count, peak)}
          >
            {t('最大値へ', 'Jump to peak')}
          </button>
          <button type="button" onClick={() => change(site, field, count, 480)}>
            {t('除荷完了', 'End of pulse')} · 3 ms
          </button>
        </div>
        <div className="pu-error" data-pulse-error>
          <div>
            {t('全節点の変位誤差', 'Full displacement error')}
            <b>{(trial.fieldError * 100).toFixed(2)}%</b>
          </div>
          <div>
            {t('表示中の波形の誤差', 'Trace error')}
            <b>{(trial.traceErrors[field] * 100).toFixed(2)}%</b>
          </div>
        </div>
        <p className="ex-crm-note">
          {t(
            '全1,921時刻の二乗和の平方根を直接計算と比較。全節点は質量で重み付けします。',
            'Relative L² errors over 1,921 samples against the direct solution. The full field is weighted by nodal mass.',
          )}
          {probe && ' ' + t('右翼端の節点', 'Positive Y tip node') + ' ' + item.probeNode + '.'}
        </p>
      </div>
      <details className="pu-checks">
        <summary>
          {t('時間刻みと材料モデルを検証', 'Check time step and material response')}
        </summary>
        <table className="ex-placement-table">
          <caption>
            {labels[site]} ·{' '}
            {t(
              '同じ荷重で全8,832自由度を直接積分',
              'Same load, all 8,832 DOFs integrated directly',
            )}
          </caption>
          <thead>
            <tr>
              <th>Δt · µs</th>
              <th>µm</th>
              <th>kPa</th>
              <th>{t('残差', 'Residual')}</th>
            </tr>
          </thead>
          <tbody>
            {item.refinement.map((r, i) => (
              <tr key={i}>
                <th scope="row">
                  {r.law === 'linear' ? t('線形 ', 'Linear ') : ''}
                  {+(r.dtS * 1e6).toFixed(4)}
                </th>
                <td>{(r.maxima.maxM.value * 1e6).toFixed(5)}</td>
                <td>{(r.maxima.maxVonMisesPa.value * 0.001).toFixed(4)}</td>
                <td>{r.relativeResidual.toExponential(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ex-crm-note">
          {t(
            '上4行は有限変形のネオフック材料、最下段は線形弾性です。この振幅では両者の差は小さく、時間分解能やモード数の影響が大きくなります。',
            'The first four runs use a finite-strain neo-Hookean solid. The last uses linear elasticity. At this amplitude the response is more sensitive to time resolution and modal truncation.',
          )}{' '}
          <a href={dataPath + 'study.json'} download>
            JSON
          </a>
          {' · '}
          <a href={github + '/tree/master/examples/volume/prisms#pulse'}>
            {t('計算方法', 'Method')} ↗
          </a>
        </p>
      </details>
    </section>
  )
}
