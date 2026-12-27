import { useMemo, useState } from 'react'
import type { Translator } from '../../common'
import { ArrowRight, Download, Link2 } from 'lucide-react'
import index from '../../generated/pressure-index.json'
import matched from '../../generated/matched-lift.json'
import { useArtifact } from '../artifacts'
import type { ExampleProps } from '../WeightExample'
import { WallView } from './Map'
import { Probe } from './Probe'
import { Facilities } from './Facilities'
import { Strips } from './Strips'
import {
  fmt,
  initial,
  levelName,
  lookup,
  next,
  query,
  signed,
  slotFor,
  unique,
  worst,
  type Settings,
  type Sample,
  type Study,
  type Database,
  pairedReadings,
  switchTap,
  type Select,
} from './model'

export default function Explorer(props: ExampleProps) {
  const { bytes, error, retry } = useArtifact('pressure', index)
  const data = useMemo(
    () => (bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Database) : null),
    [bytes],
  )
  if (error)
    return (
      <button data-cp-reload onClick={retry}>
        {props.t('風洞の比較データを再読込', 'Retry pressure comparison')}
      </button>
    )
  if (!data) return <p role="status">{props.t('圧力データを照合中…', 'Checking pressure data…')}</p>
  return <Gallery {...props} data={data} />
}

function Scorecard({ t, c, state }: { t: Translator; c: Sample; state: Settings }) {
  const name = state.facility === 'ames' ? 'Ames' : 'NTF'
  const value = c[state.match]
  const s = value.all,
    v = value.reference
  return (
    <>
      <div className="cp-summary">
        <div>
          <small>{t('平均絶対誤差', 'Mean absolute error')}</small>
          <strong data-cp-mae>{fmt(s.mae)}</strong>
          <small>
            {s.n}
            {t('点 · 9断面', ' taps · 9 sections')}
          </small>
        </div>
        <div>
          <small>{t('二乗平均平方根誤差', 'Root mean square error')}</small>
          <strong data-cp-rms>{fmt(s.rms)}</strong>
          <small>
            {t('平均差', 'Mean bias')} {signed(s.bias)}
          </small>
        </div>
        <div>
          <small>{t('最大絶対誤差', 'Peak absolute error')}</small>
          <strong>{fmt(s.max)}</strong>
          <small>{t('圧力係数', 'Pressure coefficient')}</small>
        </div>
        <div>
          <small>{t('風洞のデータ', 'Tunnel repeats')}</small>
          <strong data-cp-runs>{value.weights.map((w) => w.run).join(' · ')}</strong>
          <small>
            {value.weights.length}
            {t('回の試験', ' runs')}
          </small>
        </div>
      </div>
      <p className="cp-reference">
        {t('全機の揚力係数', 'Full-span lift coefficient')} &nbsp; CFD {fmt(c.point.CL, 5)} / {name}{' '}
        {fmt(v.lift, 5)} · {t('迎角', 'Angle')} CFD {fmt(c.point.angle, 3)}° / {name}{' '}
        {fmt(v.alpha, 3)}° · {t('抗力の差', 'Drag gap')} {signed(10000 * (c.point.CD - v.drag), 1)}{' '}
        {t('カウント', 'counts')}
      </p>
    </>
  )
}
type Audit = { t: Translator; c: Sample; data: Study; state: Settings; choose: Select }
function Details({ t, c, data, state, choose }: Audit) {
  const ames = state.facility === 'ames'
  const comp = c[state.match]
  const s = data.layout[state.station],
    profile = c.profiles[state.station]
  return (
    <>
      <details data-cp-summary>
        <summary>{t('格子と迎角を変えた全計算点', 'All grids and incidence points')}</summary>
        <p>
          {t(
            '行を選ぶと、同じ圧力孔を別の計算で比較できます。格子ごとに間引く方向が違うので、セル数だけで精度の向上は判断できません。',
            'Select a row to compare the same tap. The grids coarsen in different directions, so cell count alone cannot establish convergence.',
          )}
        </p>
        <div
          className="cp-scroll"
          role="region"
          tabIndex={0}
          aria-label={t('格子別の誤差', 'Errors by grid')}
        >
          <table>
            <thead>
              <tr>
                <th>{t('格子 · セル', 'Grid · cells')}</th>
                <th>α</th>
                <th>CL</th>
                <th>CD</th>
                <th>CMy</th>
                <th>y⁺ {t('中央値', 'median')}</th>
                <th>MAE</th>
                <th>RMSE</th>
                <th>max |ΔCp|</th>
              </tr>
            </thead>
            <tbody>
              {data.cases.map((item) => {
                const r = item.point,
                  v = item[state.match].all
                return (
                  <tr key={item.level + '-' + r.index} data-active={item === c}>
                    <th scope="row">
                      <button
                        data-cp-trial={item.level + '-' + r.index}
                        aria-pressed={item === c}
                        onClick={() => choose({ level: item.level, point: r.index })}
                      >
                        {levelName(item)} · {fmt(r.angle, 3)}° {item.selected ? '✓' : ''}
                      </button>
                    </th>
                    <td>{fmt(r.angle, 4)}°</td>
                    <td>{fmt(r.CL, 6)}</td>
                    <td>{fmt(r.CD, 6)}</td>
                    <td>{fmt(r.CMy, 5)}</td>
                    <td>{fmt(r.medianYPlus, 2)}</td>
                    <td>{fmt(v.mae)}</td>
                    <td>{fmt(v.rms)}</td>
                    <td>{fmt(v.max)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p>
          ✓{' '}
          {t(
            'CL 0.500 ± 0.0005に達した点。MAEとRMSEは現在の照合条件でのCp誤差です。',
            'Reached CL 0.500 ± 0.0005. The two error metrics use the current matching rule.',
          )}
        </p>
      </details>
      <details data-cp-audit>
        <summary>
          {t('測点の照合手順と試験ごとの補間', 'Tap locations and experimental brackets')}
        </summary>
        <p>
          {t(
            '試験ごとに、選んだ計算の迎角または揚力係数を挟む隣接2点を探します。補正済みの迎角または揚力係数から求めた重みで線形補間し、試験間で平均します。範囲外の試験は省きます。',
            'Each run contributes two adjacent states bracketing the actual CFD angle or lift. Interpolate using the corrected angle or lift and average across eligible runs. Runs outside their measured range are omitted.',
          )}{' '}
          <code>{ames ? 'ALPWICS · CS2S_CL' : 'AWALL · CLWALL'}</code>
        </p>
        <div
          className="cp-scroll"
          role="region"
          aria-label={t('試験ごとの補間', 'Interpolation by run')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('試験', 'Run')}</th>
                <th>{t('記録番号', 'Points')}</th>
                <th>{t('右の重み', 'Right weight')}</th>
                <th>α</th>
                <th>CL</th>
                <th>CD</th>
                <th>CMy</th>
                <th>Cp</th>
              </tr>
            </thead>
            <tbody>
              {comp.weights.map((w, i) => (
                <tr key={w.run} data-cp-run={w.run}>
                  <th scope="row">
                    {ames ? 'Ames' : 'NTF'} {w.run}
                  </th>
                  <td>
                    {w.lo} → {w.hi}
                  </td>
                  <td>{fmt(w.weight, 6)}</td>
                  <td>{fmt(w.alpha, 4)}°</td>
                  <td>{fmt(w.lift, 6)}</td>
                  <td>{fmt(w.drag, 6)}</td>
                  <td>{fmt(w.pitch, 5)}</td>
                  <td>{fmt(comp.taps[i][state.slot], 5)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {ames
            ? t(
                '原記録245列のうち、同じ位置と面に複数ある値は平均して1点とします。重複15列と端点12点を除いた218点を等しく重み付けします。',
                'The 245 entries include 15 repeats at identical positions on the same side. Averaging these and excluding twelve edge locations gives 218 equally weighted taps.',
              )
            : t(
                '記録230点から欠測5点と、対応位置が曖昧な前縁・後縁12点を除き、残る213点を等しく重み付けします。測点の密度が異なるため翼面積による平均とは異なります。',
                'The 213 comparable taps carry equal weight. Of 230 entries, five are missing and twelve lie at ambiguous edge locations. Tap density varies across the wing.',
              )}{' '}
          {!ames &&
            t(
              '試験の平均と、AIAA DPW4が別途二次補間したCL 0.5での係数には差があります。',
              'These per-run interpolations are distinct from the DPW4 quadratic fit at CL 0.5.',
            )}
        </p>
        <p>
          {t('実機寸法換算の翼幅位置', 'Full-scale span location')} {fmt(s.y, 5)} m ·{' '}
          {t('格子上の投影翼弦', 'Projected grid chord')} {fmt(profile.chord)} m ·{' '}
          {t('公表翼弦', 'Reference chord')} {fmt(s.nominalChord)} m.
        </p>
        <p>
          {t(
            '圧力係数を格子辺で補間し、断面の上面と下面で翼弦方向の測点に移します。別に四角形要素を逆写像して求めた値を照合しました。',
            'Cp is interpolated along mesh edges and then along each cut. A second check inverts the original quadrilateral map.',
          )}
        </p>
        <div className="cp-methods">
          <span>
            {t('四角形から求めたCp', 'Bilinear Cp')} <b>{fmt(c.bilinear[state.slot], 6)}</b>
          </span>
          <span>
            {t('2手法の最大差', 'Peak method gap')} <b>{c.q1.max.toExponential(2)}</b>
          </span>
          <span>
            {t('左右の最大差', 'Peak side mismatch')} <b>{c.maxMirror.toExponential(2)}</b>
          </span>
          <span>
            {t('逆写像の最大誤差', 'Peak map residual')} <b>{c.maxInverseM.toExponential(2)} m</b>
          </span>
        </div>
        <p>
          {t(
            '数値手法どうしの照合には翼面内部218点を使用。機体は主翼と胴体のみで、風洞支持部や試験中の弾性変形は再現していません。',
            'The numerical checks include all 218 interior locations. This rigid wing–body model omits tunnel support hardware and deformation during the experiment.',
          )}
        </p>
        <div className="cp-sources">
          <a href={data.database}>{t('NASA 試験検索', 'NASA data search')} ↗</a>
          <a href={data.panel}>{t('測点の位置', 'Tap locations')} ↗</a>
          {Object.keys(data.sources).map((s) => (
            <a key={s} href={s}>
              {s.split('/').at(-1)} ↗
            </a>
          ))}
        </div>
      </details>
    </>
  )
}

function Gallery({ t, lang, app, data: db }: ExampleProps & { data: Database }) {
  const [state, set] = useState(() => initial(db))
  const [notice, inform] = useState<{ before: number; after: number }>()
  const ames = state.facility === 'ames'
  const data = ames ? db.ames : db
  const folder = './pressure/' + (ames ? 'ames-' : '')
  const pair = useMemo(() => pairedReadings(db, state), [db, state])
  const [share, show] = useState(false)
  const { c, ref, rows } = useMemo(() => lookup(data, state), [data, state])
  const link = new URL(location.href)
  link.search = query(data, state, lang).toString()
  link.hash = ''
  const choose: Select = (change) => {
    const target = (change.facility ?? state.facility) === 'ames' ? db.ames : db
    const moved = target === data ? undefined : switchTap(data, target, state)
    inform(moved && moved.before !== moved.after ? moved : undefined)
    const n = next(
      target,
      state,
      moved ? { ...change, station: moved.station, slot: moved.slot } : change,
    )
    set(n)
    const u = new URL(link.href)
    u.search = query(target, n, lang).toString()
    try {
      history.replaceState(history.state, '', u)
    } catch {
      /* The portable URL remains available. */
    }
  }
  const solid =
    c.selected &&
    matched.cases.find((r) => r.level === c.level && r.selected === c.point.index)?.solid
  const peak = worst(rows.flat())
  const station = data.layout[peak.index]
  const best = c === unique(data).find((v) => v.level === state.level)
  const paired = c.point.index < 2
  const other = unique(data).filter((a) => a.level !== state.level)
  const compare = other.map((a) =>
    paired ? data.cases.find((s) => s.level === a.level && s.point.index === c.point.index)! : a,
  )
  return (
    <div data-cp-loaded={c.level + '-' + c.point.index}>
      <div className="cp-tools">
        <div className="cp-pills" role="group" aria-label={t('風洞', 'Tunnel')}>
          <button
            data-cp-site="ntf"
            aria-pressed={!ames}
            onClick={() => choose({ facility: 'ntf' })}
          >
            NTF 197
          </button>
          <button
            data-cp-site="ames"
            aria-pressed={ames}
            onClick={() => choose({ facility: 'ames' })}
          >
            Ames 216
          </button>
        </div>
        <label>
          {t('格子', 'Grid')}
          <select
            aria-label={t('格子', 'Grid')}
            data-cp-level
            value={state.level}
            onChange={(e) => choose({ level: e.target.value })}
          >
            {unique(data).map((a) => (
              <option value={a.level} key={a.level}>
                {levelName(a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('迎角', 'Angle')}
          <select
            aria-label={t('迎角', 'Angle')}
            data-cp-point
            value={c.point.index}
            onChange={(e) => choose({ point: Number(e.target.value) })}
          >
            {data.cases
              .filter((a) => a.level === state.level)
              .map((a) => (
                <option key={a.point.index} value={a.point.index}>
                  {fmt(a.point.angle, 4)}° {a.selected ? '· CL ≈ 0.5' : ''}
                </option>
              ))}
          </select>
        </label>
        <div className="cp-pills">
          <button
            aria-pressed={state.match === 'lift'}
            data-cp-match="lift"
            onClick={() => choose({ match: 'lift' })}
          >
            {t('同じ揚力係数', 'Same lift')}
          </button>
          <button
            aria-pressed={state.match === 'alpha'}
            data-cp-match="alpha"
            onClick={() => choose({ match: 'alpha' })}
          >
            {t('同じ迎角', 'Same angle')}
          </button>
        </div>
        <button aria-expanded={share} data-cp-share onClick={() => show(!share)}>
          <Link2 />
          {t('共有', 'Share')}
        </button>
      </div>
      {share && (
        <input
          data-cp-url
          value={link.href}
          aria-label={t('この測点の共有URL', 'Link to this pressure tap')}
          onFocus={(e) => e.currentTarget.select()}
          readOnly
        />
      )}
      {notice && (
        <p className="bal-warning" data-cp-moved role="status">
          {t(
            '同じ測点がないため、同じ断面・同じ面の最寄りの点に移動しました。',
            'This tap is absent here. Selected the nearest tap on the same side and section.',
          )}{' '}
          x/c {fmt(notice.before, 2)} → {fmt(notice.after, 2)}
        </p>
      )}
      <Scorecard c={c} state={state} t={t} />
      <div className="cp-pair">
        <WallView data={data} c={c} t={t} state={state} rows={rows} choose={choose} />
        <Probe
          other={pair.selected?.[ames ? 'ntf' : 'ames'].mean ?? null}
          c={c}
          t={t}
          state={state}
          choose={choose}
          row={rows[state.station]}
        />
      </div>
      <div className="cp-compare">
        <button data-cp-worst onClick={() => choose(slotFor(peak))}>
          {t('全断面の最大差', 'Largest gap')} · η {station.eta.toFixed(3)} · x/c {fmt(peak.x, 2)}{' '}
          <ArrowRight />
        </button>
        {compare.map((a) => (
          <button
            key={a.level}
            data-cp-compare={a.level}
            onClick={() => choose({ level: a.level, point: a.point.index })}
          >
            {t('格子', 'Grid')} {a.level} · ΔCp{' '}
            {signed(
              lookup(data, { ...state, level: a.level, point: a.point.index }).rows[
                state.station
              ].find((p) => p.slot === state.slot)!.error,
            )}
            <ArrowRight />
          </button>
        ))}
      </div>
      <small>
        {best
          ? t(
              '格子の比較はそれぞれ揚力係数0.5に近い計算点を使います。',
              'Grid links select each solution close to CL 0.5.',
            )
          : paired
            ? t(
                '格子の比較は同じ迎角の計算点を使います。',
                'Grid links use simulations at this incidence.',
              )
            : t(
                '他の格子では目標揚力に達した点を開きます。',
                'Other grids open at their matched-lift points.',
              )}
      </small>
      {ref.weights.length === 1 && (
        <p className="bal-warning" data-cp-single>
          {ames
            ? t(
                'この条件を挟むのは試験126だけです。試験130と133は外挿しません。',
                'Only run 126 brackets this condition. Runs 130 and 133 are outside their measured range.',
              )
            : t(
                'この条件を挟むのは試験44だけです。試験51と53は外挿しません。',
                'Only run 44 brackets this condition. Runs 51 and 53 are outside their measured range.',
              )}
        </p>
      )}
      <Facilities t={t} db={db} state={state} pair={pair} choose={choose} />
      <Strips t={t} db={db} state={state} pair={pair} choose={choose} c={c} />
      <Details t={t} data={data} c={c} state={state} choose={choose} />
      <div className="bal-actions">
        <a
          data-cp-lift
          href={
            '?' +
            new URLSearchParams({
              study: 'lift',
              level: c.level,
              point: String(c.point.index),
              lang,
            })
          }
        >
          {t('揚力と抗力を見る', 'Lift and drag')} <ArrowRight />
        </a>
        {solid && (
          <a data-cp-solid href={'?' + new URLSearchParams({ lang, study: 'prisms', run: solid })}>
            {t('この計算の荷重でFEM', 'FEM at this point')} <ArrowRight />
          </a>
        )}
        {solid && c.level === '131' && (
          <a
            data-cp-quadratic
            href={
              '?' +
              new URLSearchParams({
                lang,
                study: 'quadratic',
                eta: data.layout[state.station].eta.toFixed(3),
                side: 'right',
              })
            }
          >
            {t('同じ断面の曲げを見る', 'Bending at this station')} <ArrowRight />
          </a>
        )}
        <a data-cp-samples href={folder + 'taps.csv'} download>
          {t('測点', 'Taps')} CSV <Download />
        </a>
        <a href={folder + 'weights.csv'} download>
          {t('補間', 'Weights')} CSV <Download />
        </a>
        <a href={folder + 'comparisons.csv'} download>
          {t('誤差', 'Errors')} CSV <Download />
        </a>
        <a
          data-cp-archive
          href={
            'https://github.com/muratataturo/' + app + '/releases/download/v1.15.0/crm-pressure.zip'
          }
        >
          {t('全幅と測点', 'Wall and taps')} · ParaView <Download />
        </a>
        <a
          href={
            'https://github.com/muratataturo/' +
            app +
            '/tree/master/examples/volume/prisms/pressure'
          }
        >
          {t('再現手順', 'Reproduce')} ↗
        </a>
      </div>
    </div>
  )
}
