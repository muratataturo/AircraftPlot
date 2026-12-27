import { useEffect, useState, type CSSProperties } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Link2 } from 'lucide-react'
import type { ExampleProps } from '../WeightExample'
import type { Translator } from '../../common'
import { isViscous, labLink, viscousCases } from '../volume/viscous'
import { format } from '../quadratic/model'
import Refinement from './Refinement'
import { Compare, Order } from './Compare'
import {
  axisOf,
  cases,
  componentOf,
  csv,
  fineCSV,
  finer,
  original,
  subdivided,
  open,
  start,
  url,
  type Case,
  type Data,
  type Position,
} from './data'
import type { Axis } from './planes'

function label(c: Case, t: Translator) {
  return (
    t(c.ja, c.en) +
    (c.id === 'yaw' ? ' · β +3°' : c.coupledT4 ? t(' · 連成後', ' · after FSI') : '')
  )
}

function Scores({
  t,
  current,
  choose,
}: {
  t: Translator
  current: Case
  choose: (c: Case) => void
}) {
  const [show, set] = useState(false)
  return (
    <div className="af-scores">
      <button className="af-list" aria-expanded={show} data-af-grid onClick={() => set(!show)}>
        {show
          ? t('一覧を閉じる', 'Close comparison')
          : t('11条件を一覧で比較', 'Compare all 11 cases')}{' '}
        {show ? '−' : '+'}
      </button>
      {show && (
        <>
          <p>
            {t(
              '元のメッシュでの比較です。左右18断面で差の絶対値を足し、対応する外力の絶対値の合計で割った値です。各列は4節点 → 10節点の順です。',
              'Original mesh. Sum of absolute discrepancies divided by the sum of absolute applied resultants across 18 span cuts. Columns show TET4 → TET10.',
            )}
          </p>
          <div
            className="af-table"
            tabIndex={0}
            role="region"
            aria-label={t('全11条件', 'All eleven cases')}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('条件を選択', 'Select case')}</th>
                  <th scope="col">E · GPa</th>
                  <th scope="col">{t('最大変位', 'Peak')} · mm</th>
                  <th scope="col">{t('曲げ Mx', 'Bending Mx')} · %</th>
                  <th scope="col">{t('せん断 Fz', 'Shear Fz')} · %</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((c) => (
                  <tr key={c.id} className={c.id === current.id ? 'af-focus' : ''}>
                    <th scope="row">
                      <button
                        data-af-case={c.id}
                        aria-pressed={c.id === current.id}
                        onClick={() => choose(c)}
                      >
                        {label(c, t)}
                      </button>
                    </th>
                    <td>{c.E}</td>
                    {[[c.peak4, c.peak10], c.mx, c.fz].map((a, i) => (
                      <td key={i}>
                        {format(a[0], i ? 2 : 3)} → <strong>{format(a[1], i ? 2 : 3)}</strong>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="q-note">
            {t(
              '24 と 32 では表面形状と流体格子も変わります。弾性率や動圧の違う条件を機体性能の順位には使えません。',
              'The 24 and 32 variants also change surface geometry and the flow grid. Elastic modulus and dynamic pressure vary across cases, so the displacements cannot rank aircraft.',
            )}
          </p>
        </>
      )}
    </div>
  )
}

function StationPicker({
  t,
  data,
  p,
  change,
}: {
  t: Translator
  data: Data
  p: Position
  change: (u: Partial<Position>) => void
}) {
  const {
    report: { rows },
  } = data
  const { idx, four } = p
  const r = rows[idx]
  const ids = rows
    .flatMap((x, i) => (x.axis === r.axis ? [i] : []))
    .sort((a, b) => rows[a].stationM - rows[b].stationM)
  const i = ids.indexOf(idx)
  const axes: Axis[] = ['y', 'x', 'z']
  const titles = { y: t('幅', 'Span'), x: t('長さ', 'Length'), z: t('高さ', 'Height') }
  return (
    <>
      <div className="q-line af-controls">
        <div className="q-buttons" role="group" aria-label={t('断面の向き', 'Plane normal')}>
          {axes
            .filter((a) => rows.some((r) => a === r.axis))
            .map((a) => (
              <button
                key={a}
                data-af-axis={a}
                aria-pressed={r.axis === a}
                onClick={() => {
                  if (a !== r.axis)
                    change({
                      idx:
                        a === 'y' ? 13 : a === 'x' ? 23 : rows.length > 28 ? 29 : rows.length - 1,
                      k: componentOf(a),
                    })
                }}
              >
                {a} · {titles[a]}
              </button>
            ))}
        </div>
        <Order t={t} four={four} choose={(four) => change({ four })} />
      </div>
      <div className="af-station">
        <button
          aria-label={t('前の断面', 'Previous station')}
          disabled={i === 0}
          onClick={() => change({ idx: ids[i - 1] })}
        >
          <ChevronLeft />
        </button>
        <input
          type="range"
          min={0}
          max={ids.length - 1}
          step={1}
          value={i}
          style={{ '--pct': (100 * i) / (ids.length - 1) + '%' } as CSSProperties}
          data-af-range
          aria-label={t('断面位置', 'Station')}
          aria-valuetext={format(r.stationM, 3) + ' m'}
          onChange={(e) => change({ idx: ids[+e.target.value] })}
        />
        <button
          aria-label={t('次の断面', 'Next station')}
          disabled={i === ids.length - 1}
          onClick={() => change({ idx: ids[i + 1] })}
        >
          <ChevronRight />
        </button>
        <select
          aria-label={t('基準面を選択', 'Choose reference plane')}
          value={idx}
          data-af-station
          onChange={(e) => change({ idx: +e.target.value })}
        >
          {ids.map((id) => {
            const x = rows[id]
            return (
              <option key={id} value={id}>
                {r.axis} = {format(x.stationM, 3)} m{' '}
                {x.fraction ? ' · ' + format(x.fraction * 100, 0) + '%' : ''}
              </option>
            )
          })}
        </select>
      </div>
      <div className="af-side">
        {t('集計範囲', 'Loaded region')} &nbsp;{' '}
        <strong>
          {r.axis} {r.side > 0 ? '>' : '<'} {format(r.stationM, 3)} m
        </strong>{' '}
        &nbsp; · &nbsp; {format(r.triangles, 0)} {t('三角形', 'triangles')}
      </div>
    </>
  )
}

function Result({
  p,
  t,
  data,
  change,
}: {
  p: Position
  t: Translator
  data: Data
  change: (u: Partial<Position>) => void
}) {
  const { report: d, view } = data
  const { flow } = d
  const field =
    p.changes && data.delta && d.transfer
      ? {
          u: p.four ? data.delta.u4 : data.delta.u10,
          limit: p.four ? d.transfer.tet4.peakChangeMm : d.transfer.tet10.peakChangeMm,
        }
      : undefined
  const { c, k, idx, four } = p
  return (
    <div data-af-loaded={c.id}>
      <p className="af-condition">
        M {flow.mach} · α {format(flow.angle, 3)}° · β {flow.sideslip}° · q{' '}
        {format(flow.dynamicPa, 1)} Pa · C<sub>L</sub> {format(flow.CL, 5)} · C<sub>D</sub>{' '}
        {format(flow.CD, 5)} · E {c.E} GPa
      </p>
      <StationPicker t={t} data={data} p={p} change={change} />
      {data.delta && (
        <>
          <div className="q-line af-colors">
            <strong>{t('機体表面の色', 'Airframe colors')}</strong>
            <div className="q-buttons" role="group" aria-label={t('色で表示する量', 'Color field')}>
              <button
                data-af-displacement
                aria-pressed={!field}
                onClick={() => change({ changes: false })}
              >
                {t('変位', 'Displacement')}
              </button>
              <button
                data-af-difference
                aria-pressed={!!field}
                onClick={() => change({ changes: true })}
              >
                {t('分割前との変位差', 'Change from original')}
              </button>
            </div>
          </div>
          {field && (
            <p className="q-note" data-af-changenote>
              {t(
                '色は同じ位置での変位ベクトルの差の大きさです。形状は8分割後の変位で動きます。断面図は応力を示します。',
                'Colors show the magnitude of the displacement change at each location. The refined displacement sets the shape. The section still shows stress.',
              )}
            </p>
          )}
        </>
      )}
      <Compare
        t={t}
        view={view}
        four={four}
        rows={d.rows}
        index={idx}
        component={k}
        limit={field?.limit ?? Math.max(c.peak4, c.peak10)}
        difference={field?.u}
        select={(idx) => change({ idx })}
        change={(k) => change({ k })}
      />
      <Refinement t={t} data={data} p={p} />
      <div className="af-audit">
        <div>
          <span>{t('左右18断面の曲げの差', 'Bending gap · 18 cuts')}</span>
          <strong>
            {format(c.mx[0], 2)} → {format(c.mx[1], 2)}%
          </strong>
        </div>
        <div>
          <span>{t('左右18断面のせん断の差', 'Shear gap · 18 cuts')}</span>
          <strong>
            {format(c.fz[0], 2)} → {format(c.fz[1], 2)}%
          </strong>
        </div>
        <div>
          <span>{t('4点と14点での最大変位差', 'Max field gap · 4 vs 14 pt')}</span>
          <strong>{c.gapUm.toPrecision(3)} µm</strong>
        </div>
      </div>
      <p className="q-note">
        {t(
          '左右で差の絶対値を足し、外力の絶対値の合計で割った割合です。矢印は4節点から10節点への変化です。',
          'Arrows compare TET4 to TET10. Each percentage divides the sum of absolute discrepancies by the sum of absolute applied resultants.',
        )}
      </p>
      {c.id.startsWith('box') && (
        <p className="af-warn">
          {t(
            '箱翼は、力の釣り合いが収束しても断面せん断力の差が100%を超えています。この応力値から寸法を決めることはできません。',
            'The box wing retains over 100% shear discrepancy despite convergence. These stresses cannot support sizing decisions.',
          )}
        </p>
      )}
      <details>
        <summary>{t('計算の収束と仮定', 'Convergence and assumptions')}</summary>
        <p>
          {t('流体セル', 'Flow cells')} {format(c.cells, 0)} · {t('四面体', 'Tetrahedra')}{' '}
          {format(d.mesh.tetrahedra, 0)} · {t('自由度', 'Free DOFs')}{' '}
          {format(3 * (c.nodes - d.mesh.clamped), 0)}
        </p>
        <p>
          Newton {d.tet10.stats.newton} · PCG {d.tet10.stats.iterations} · min J{' '}
          {format(d.tet10.stats.minJ, 7)} ·{' '}
          {t('再積分した内力の相対残差', 'Reintegrated force residual')}{' '}
          {d.tet10.check.relativePhysical.toExponential(3)}
        </p>
        <p>
          {t(
            '固定支持の中実モデルです。桁やリブを持つ実機の強度を示すものではありません。積分点を増やした比較では、格子や形状の誤差は評価できません。',
            'A homogeneous clamped solid omits internal spars and ribs. This comparison of volume integration rules cannot assess mesh error, geometry error or aircraft strength.',
          )}
        </p>
      </details>
    </div>
  )
}

export default function Explorer({ t, app, lang }: ExampleProps) {
  const [p, set] = useState(start)
  const [shared, share] = useState(false)
  const [data, put] = useState<Data>()
  const [failed, fail] = useState('')
  const [attempt, retry] = useState(0)
  const { c } = p
  const fine = finer(c),
    refined = subdivided(c)
  const folder = refined ? './refined/' : './airframes/'
  const change = (v: Partial<Position>) => {
    const next = { ...p, ...v }
    set(next)
    history.replaceState(history.state, '', url(next, lang))
  }
  const choose = (next: Case) => {
    const a = axisOf(c, p.idx)
    const idx = next.count > p.idx && axisOf(next, p.idx) === a ? p.idx : 13
    change({ c: refined ? (finer(next) ?? next) : next, idx })
  }
  useEffect(() => {
    const ctrl = new AbortController()
    void open(c, ctrl.signal)
      .then((d) => {
        if (!ctrl.signal.aborted) put(d)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(c.report.sha256)
      })
    return () => ctrl.abort()
  }, [c, attempt])
  const study = 'sa-' + c.id
  const git = 'https://github.com/muratataturo/' + app
  return (
    <div className="af-body">
      <div className="q-line af-top">
        <label>
          {t('機体と流れの条件', 'Airframe and flow')}
          <select
            data-af-select
            value={c.id}
            onChange={(e) => choose(cases.find((d) => d.id === e.target.value)!)}
          >
            {cases.map((v) => (
              <option key={v.id} value={v.id}>
                {label(v, t)}
              </option>
            ))}
          </select>
        </label>
        <button
          className="af-link"
          aria-expanded={shared}
          onClick={() => share(!shared)}
          data-af-share
        >
          <Link2 />
          {t('この断面を共有', 'Share cut')}
        </button>
      </div>
      {shared && (
        <input
          type="url"
          aria-label={t('断面の共有URL', 'Section URL')}
          data-af-url
          value={url(p, lang)}
          readOnly
          onFocus={(e) => e.target.select()}
        />
      )}
      <Scores current={c} choose={choose} t={t} />
      {fine ? (
        <div className="q-line af-mesh">
          <strong>{t('構造メッシュ', 'Structural mesh')}</strong>
          <div className="q-buttons" role="group" aria-label={t('メッシュ分割', 'Mesh refinement')}>
            <button
              data-af-coarse
              aria-pressed={!refined}
              onClick={() => change({ c: original(c) })}
            >
              {t('元の分割', 'Original')}
            </button>
            <button data-af-fine aria-pressed={refined} onClick={() => change({ c: fine })}>
              {t('各要素を8分割', '8 per tetrahedron')}
            </button>
          </div>
        </div>
      ) : (
        <p className="q-note">
          {t(
            '構造だけを8分割した比較は箱翼・全翼機・筒胴機の8条件で選べます。',
            'Structural refinement is available for eight box-wing, blended-wing and tube-and-wing conditions.',
          )}{' '}
          <button
            className="af-list"
            data-af-sample
            onClick={() =>
              change({
                c: finer(cases.find((b) => b.id === 'box24')!)!,
                idx: 13,
                k: 'FzN',
                four: false,
              })
            }
          >
            {t('箱翼の例へ', 'View box wing')} →
          </button>
        </p>
      )}
      <div className="q-summary">
        <div>
          <span>{t('4節点の最大変位', 'TET4 peak')}</span>
          <strong>
            {format(c.peak4, 4)} <small>mm</small>
          </strong>
        </div>
        <div>
          <span>{t('10節点の最大変位', 'TET10 peak')}</span>
          <strong>
            {format(c.peak10, 4)} <small>mm</small>
          </strong>
        </div>
        <div>
          <span>{t('10節点要素の全節点数', 'TET10 nodes')}</span>
          <strong>{format(c.nodes, 0)}</strong>
        </div>
      </div>
      {c.coupledT4 && (
        <p className="af-warn">
          {t(
            '4節点の流体構造連成で得た最終荷重を使っています。10節点の変形は流体に戻していません。',
            'Loads are frozen after TET4 fluid–structure coupling. TET10 deflection is not fed back to the flow.',
          )}
        </p>
      )}
      {data?.spec === c ? (
        <Result p={p} t={t} data={data} change={change} />
      ) : failed === c.report.sha256 ? (
        <p role="alert">
          {t('結果の照合に失敗しました。', 'Could not verify the fields.')}{' '}
          <button
            onClick={() => {
              fail('')
              retry(attempt + 1)
            }}
          >
            {t('再試行', 'Retry')}
          </button>
        </p>
      ) : (
        <p role="status">{t('変位と断面を読み込み中…', 'Loading displacements and cuts…')}</p>
      )}
      <div className="af-actions">
        {isViscous(study) && (
          <a
            data-af-lab
            href={
              labLink(viscousCases[study], lang, 'movement') +
              '&order=10' +
              (refined ? '&mesh=refined' : '')
            }
          >
            {t('条件を変えて10節点で解く', 'Rerun TET10 in the lab')} <ArrowRight />
          </a>
        )}
        {refined ? (
          <>
            <a data-af-ref-csv download href="./refined/comparison.csv">
              {t('細分化の前後', 'Refinement study')} CSV <Download />
            </a>
            <a data-af-csv download href={folder + fineCSV.file}>
              {t('細分化した全654行', 'All 654 refined rows')} CSV <Download />
            </a>
          </>
        ) : (
          <a data-af-csv download href={folder + csv.file}>
            {t('全906行', 'All 906 rows')} CSV <Download />
          </a>
        )}
        <a download href={folder + c.report.file}>
          {c.id} JSON <Download />
        </a>
        {refined ? (
          <a data-af-vtu href={git + '/releases/download/v1.18.0/refined-tet10.zip'}>
            ParaView · 252 MiB <Download />
          </a>
        ) : (
          <a data-af-vtu href={git + '/releases/download/v1.17.0/airframes-tet10.zip'}>
            ParaView · 134 MiB <Download />
          </a>
        )}
        <a
          href={git + '/tree/master/examples/volume/prisms/' + (refined ? 'refined' : 'airframes')}
        >
          {t('手法と再現手順', 'Methods and reproduction')} ↗
        </a>
      </div>
    </div>
  )
}
