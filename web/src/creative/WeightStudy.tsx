import { useMemo, useState } from 'react'
import { ArrowRight, Download, Link2 } from 'lucide-react'
import { useArtifact } from './artifacts'
import indexFile from '../generated/balance-index.json'
import { LiftTrace, traceStatus } from './volume/LiftTrace'
import { type Search, type WeightPoint } from './volume/weight'
import type { ExampleProps } from './WeightExample'
import { WeightView, type PlaneField, type SurfaceKind } from './WeightView'
import type { T } from './types'
import './volume/weight.css'

type Entry = {
  key: string
  body: string
  creative: string
  resolution: number
  fluidCells: number
  solidCells: number
  mesh: null | { volumeDifferencePct: number; pitchM: number }
  search: Search
  archive: { file: string; bytes: number; sha256: string }
  field?: PlaneField
  maxima: { pressureError: number; stressRelL2: number; inertiaRelL2: number; relativeL2: number }
}

function name(r: Entry, t: T) {
  if (!r.resolution)
    return (
      (
        {
          'body-one': t('揚力胴体', 'Lifting body'),
          'bwb-pair': t('翼胴一体型・適合格子', 'Blended wing · fitted'),
          'crm-pair': 'CRM',
          'fin85p-pair': t('尾翼付き形状', 'Finned body'),
        } as Record<string, string>
      )[r.key] ?? r.key
    )
  return (
    (
      {
        box: t('ボックス翼', 'Box wing'),
        bwb: t('翼胴一体型', 'Blended wing'),
        evlift: t('電動垂直離着陸機', 'Electric VTOL'),
        freya: 'FREYA',
        solar: t('太陽電池機', 'Solar aircraft'),
        'oa-a320': t('A320 概念形状', 'A320 concept'),
      } as Record<string, string>
    )[r.creative] ?? r.creative
  )
}
const family = (r: Entry) => (r.resolution ? r.creative : r.key)
const get = (r: Entry) =>
  r.search.selected !== null ? r.search.points[r.search.selected] : undefined
const unit = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 6 })
const comma = (n: number) => n.toLocaleString('en-US')
const meshTitle = (r: Entry, t: T) =>
  r.resolution ? r.resolution + t('分割', ' divisions') : t('表面適合', 'Fitted')

export default function WeightStudy(p: ExampleProps) {
  const { bytes, error, retry } = useArtifact('balance', indexFile)
  const rows = useMemo(
    () => (bytes ? (JSON.parse(new TextDecoder().decode(bytes)).cases as Entry[]) : undefined),
    [bytes],
  )
  if (error)
    return (
      <button type="button" onClick={retry}>
        {p.t('比較表を再読込', 'Retry comparison')}
      </button>
    )
  if (!rows) return <p role="status">{p.t('探索履歴を照合中…', 'Checking search results…')}</p>
  return <Results {...p} rows={rows} />
}
function Results({ t, lang, app, rows }: ExampleProps & { rows: Entry[] }) {
  const [q] = useState(() => new URLSearchParams(location.search))
  const [id, pick] = useState(() => (q.get('study') === 'balance' ? q.get('run') : null))
  const [kind, choose] = useState<SurfaceKind>(() =>
    q.get('field') === 'movement'
      ? 'movement'
      : q.get('field') === 'membrane'
        ? 'membrane'
        : 'pressure',
  )
  const [gain, amplify] = useState(() =>
    q.has('gain') && [0, 1, 5, 20, 100, 500].includes(Number(q.get('gain')))
      ? Number(q.get('gain'))
      : 1,
  )
  const [shared, copy] = useState('')
  const current = rows.find((x) => x.key === id) ?? rows.find((x) => x.key === 'box-32') ?? rows[0]
  const cluster = family(current)
  const group = rows.filter((r) => family(r) === cluster)
  const options = [...new Map(rows.map((x) => [family(x), name(x, t)])).entries()]
  const [linked, link] = useState(() => q.get('compare') === '1')
  const comparable = group.length === 3 && group.every((r) => r.field && get(r))
  const compare = linked && comparable
  const s = current.search
  const p = get(current)
  const target = s.target
  const { structure, flow } = target
  const repo = 'https://github.com/muratataturo/' + app
  const url = (item: Entry, field: SurfaceKind, zoom: number, mode = compare) => {
    const u = new URL(location.href)
    u.search = new URLSearchParams({
      lang,
      study: 'balance',
      run: item.key,
      field,
      gain: String(zoom),
      ...(mode ? { compare: '1' } : {}),
    }).toString()
    return u
  }
  const change = (r: Entry, field = kind, zoom = gain, mode = compare) => {
    const next = rows.filter((x) => family(r) === family(x))
    const paired = mode && next.length === 3 && next.every((x) => x.field && get(x))
    link(paired)
    pick(r.key)
    choose(field)
    amplify(zoom)
    copy('')
    try {
      history.replaceState(null, '', url(r, field, zoom, paired))
    } catch {
      /* The share button still works. */
    }
  }
  async function share() {
    const u = url(current, kind, gain).href
    try {
      await navigator.clipboard.writeText(u)
      copy('ok')
    } catch {
      copy(u)
    }
  }
  const setup = new URLSearchParams({
    lang,
    show: 'volume',
    case: 'euler',
    body: current.body,
    creative: current.creative,
    mach: String(flow.mach),
    sideslip: String(flow.sideslip),
    staticPa: String(flow.static_pa),
    angle: String(p?.angle ?? target.lower),
    method: flow.method,
    couple: JSON.stringify(structure),
    balance: [target.lower, target.upper, 100 * target.relativeTolerance, target.maxTrials].join(
      ',',
    ),
  })
  if (current.resolution) setup.set('grid', String(current.resolution))
  const angles = group
    .filter((x) => x.resolution)
    .map(get)
    .filter((r): r is WeightPoint => !!r)
    .map((r) => r.angle)
  const spread = angles.length > 1 ? Math.max(...angles) - Math.min(...angles) : null
  const solved = rows.filter((r) => !!get(r)).length
  return (
    <div data-bal-loaded={current.key}>
      <div className="bal-tools">
        <label>
          {t('設計', 'Design')}
          <select
            data-bal-design
            value={cluster}
            onChange={(e) => {
              const items = rows.filter((r) => family(r) === e.target.value)
              change(
                items.find((x) => x.resolution === current.resolution) ??
                  items.find((x) => x.resolution === 32) ??
                  items[0],
              )
            }}
          >
            {options.map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="bal-tabs">
          {comparable && (
            <button
              type="button"
              data-bal-compare
              aria-pressed={compare}
              onClick={() => change(current, kind, gain, !compare)}
            >
              {t('3格子を比較', 'Compare 3 grids')}
            </button>
          )}
          {group.map((r) => (
            <button
              key={r.key}
              type="button"
              data-bal-grid={r.key}
              aria-pressed={r === current}
              onClick={() => change(r)}
            >
              {meshTitle(r, t)}
            </button>
          ))}
        </div>
        <button data-bal-share type="button" onClick={share}>
          <Link2 />
          {shared === 'ok' ? t('コピー済み', 'Copied') : t('この条件を共有', 'Share case')}
        </button>
      </div>
      {shared && shared !== 'ok' && (
        <input
          aria-label={t('共有リンク', 'Share URL')}
          readOnly
          value={shared}
          onFocus={(e) => e.target.select()}
        />
      )}
      <div className="bal-details" data-compare={compare}>
        <div className="bal-left">
          {p && current.field ? (
            <WeightView
              t={t}
              models={(compare ? group : [current]).map((item) => ({
                meta: item.field!,
                point: get(item)!,
                title: meshTitle(item, t),
                active: item === current,
              }))}
              kind={kind}
              gain={gain}
              change={(field, g) => change(current, field, g)}
            />
          ) : (
            <div className="bal-wait">{traceStatus(t, s.state)}</div>
          )}
          <div className="bal-summary">
            <b>
              {name(current, t)} · {meshTitle(current, t)}
            </b>
            <p>
              Mach {flow.mach} · {comma(flow.static_pa)} Pa · β {flow.sideslip}° ·{' '}
              {unit(target.areaM2)} m²
            </p>
            <p>
              {t('流体', 'Fluid')} {comma(current.fluidCells)} · {t('構造', 'Solid')}{' '}
              {comma(current.solidCells)} TET4
            </p>
            <p>
              {t('総質量', 'Gross mass')} {unit(target.massKg)} kg · {t('搭載物', 'Payload')}{' '}
              {unit(structure.payloadKg)} kg · {t('外板', 'Skin')} {structure.skinThicknessMm} mm
            </p>
            {current.mesh && (
              <p>
                {t('格子間隔', 'Grid spacing')} {unit(current.mesh.pitchM)} m ·{' '}
                {t('参照体積との差', 'Volume difference')}{' '}
                {current.mesh.volumeDifferencePct.toFixed(2)}%
              </p>
            )}
          </div>
        </div>
        <div className="bal-info">
          <div className="wt-metrics">
            <div>
              <small>{t('必要迎角', 'Incidence')}</small>
              <strong data-bal-angle>{p ? p.angle.toFixed(4) + '°' : '–'}</strong>
            </div>
            <div>
              <small>{t('揚力差', 'Lift error')} · N</small>
              <strong>{p ? unit(p.deltaN) : '–'}</strong>
            </div>
            <div>
              <small>{t('最大変位', 'Peak motion')} · mm</small>
              <strong>{p ? p.maxDispMm.toFixed(3) : '–'}</strong>
            </div>
            <div>
              <small>{t('内部の最大応力', 'Core stress')} · MPa</small>
              <strong>{p ? p.maxMisesMPa.toFixed(3) : '–'}</strong>
            </div>
          </div>
          <p>
            {traceStatus(t, s.state)} · {s.points.length} {t('試行', 'trials')} ·{' '}
            {t('重量', 'Weight')} {unit(target.weightN)} N · {t('許容差', 'Tolerance')}{' '}
            {+(100 * target.relativeTolerance).toFixed(4)}%
          </p>
          <LiftTrace t={t} s={s} />
        </div>
      </div>
      {group.length > 1 && (
        <div className="bal-grid-compare">
          <h3>
            {t('格子を細かくするとどう変わる？', 'How sensitive are the results to the mesh?')}
          </h3>
          {spread != null && (
            <p>
              {t(
                '自動生成した格子の必要迎角の幅は',
                'Spread in incidence across the automatic meshes',
              )}{' '}
              <b data-bal-spread>{spread.toFixed(3)}°</b>
              {t(
                '。各格子の揚力が目標に近くても、形状や表面の圧力まで一致するとは限りません。',
                '. Matching lift does not establish convergence of the geometry or surface pressure.',
              )}
            </p>
          )}
          <div className="bal-scroll" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {[
                    t('格子', 'Mesh'),
                    t('流体要素', 'Fluid cells'),
                    'α °',
                    'CL',
                    'CD',
                    t('変位 mm', 'Motion mm'),
                    t('内部 MPa', 'Core MPa'),
                    t('外板 MPa', 'Skin MPa'),
                    t('重心 My N·m', 'CG My N·m'),
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.map((r) => {
                  const result = get(r)
                  return (
                    <tr key={r.key} data-active={current === r}>
                      <th scope="row">
                        <button
                          type="button"
                          aria-pressed={r === current}
                          onClick={() => change(r)}
                        >
                          {meshTitle(r, t)}
                        </button>
                      </th>
                      <td>{comma(r.fluidCells)}</td>
                      <td>{result?.angle.toFixed(4) ?? '–'}</td>
                      <td>{result?.cl.toFixed(6) ?? '–'}</td>
                      <td>{result?.cd.toFixed(5) ?? '–'}</td>
                      <td>{result?.maxDispMm.toFixed(3) ?? '–'}</td>
                      <td>{result?.maxMisesMPa.toFixed(3) ?? '–'}</td>
                      <td>{result?.skinMisesMPa?.toFixed(3) ?? '–'}</td>
                      <td>{result ? unit(result.pitchCgNm) : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="bal-warning">
        {t(
          '合わせたのは揚力のみです。推力・舵角・姿勢の釣り合いは別に調べる必要があります。非粘性の粗い格子では数値的な抗力が大きく、実機の飛行性能や強度の判断には使えません。',
          'Only lift is matched. Thrust and pitching moment remain open. Numerical drag can dominate on these coarse inviscid meshes. Do not use the results to infer real aircraft performance or strength.',
        )}
      </p>
      <details>
        <summary>
          {t('照合結果と配布データ', 'Checks and archive')} · {solved} / {rows.length}{' '}
          {t('条件で揚力が一致', 'matched')}
        </summary>
        <p>
          {t(
            '全試行で圧力を再積分しました。力と重心まわりのモーメントの無次元差の最大値',
            'Largest nondimensional difference after reintegrating pressure loads and CG moments over every trial',
          )}{' '}
          {current.maxima.pressureError.toExponential(2)} ·{' '}
          {t('界面変位の最大相対差', 'Largest relative wall gap')}{' '}
          {current.maxima.relativeL2.toExponential(2)}
        </p>
        <p>
          {t(
            '各試行の流体、内部、外板のVTKと反復履歴を含みます。',
            'The archive includes flow, solid and skin VTK fields and solver histories for every trial.',
          )}
        </p>
        <p className="bal-sha">SHA-256 {current.archive.sha256}</p>
      </details>
      <div className="bal-actions">
        <a data-bal-run href={'../?' + setup}>
          {t('この条件で解き直す', 'Solve this case')}
          <ArrowRight />
        </a>
        <a download href="./balance/comparison.csv">
          <Download />
          {t('全試行', 'All trials')} CSV
        </a>
        <a download href="./balance/checks.csv">
          <Download />
          {t('照合', 'Checks')} CSV
        </a>
        <a data-bal-archive href={repo + '/releases/download/v1.13.0/' + current.archive.file}>
          <Download />
          VTK · {(current.archive.bytes / 1048576).toFixed(1)} MiB
        </a>
        <a href={repo + '/tree/master/examples/volume/balance'}>{t('計算方法', 'Methods')} ↗</a>
      </div>
    </div>
  )
}
