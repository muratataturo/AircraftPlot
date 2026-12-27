import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Link2 } from 'lucide-react'
import { readArtifact } from '../artifacts'
import type { ExampleProps } from '../WeightExample'
import index from '../../generated/quadratic-index.json'
import { view, format, inflate, type Study, type View, type Result, type Station } from './model'
import { Aircraft, Section } from './Panels'
import { Diagram } from './Diagram'
import { Recompute } from './Recompute'

export default function Explorer(props: ExampleProps) {
  const { t } = props
  const [data, set] = useState<{ db: Study; v: View }>()
  const [attempt, reload] = useState(0)
  const [error, fail] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    const fetchAll = async () => {
      const [meta, bin] = await Promise.all([
        readArtifact('quadratic', index.comparison, ctl.signal),
        readArtifact('quadratic', index.view, ctl.signal),
      ])
      const db = JSON.parse(new TextDecoder().decode(meta)) as Study
      const v = view(await inflate(bin))
      if (!ctl.signal.aborted) set({ db, v })
    }
    void fetchAll().catch(() => {
      if (!ctl.signal.aborted) fail(true)
    })
    return () => ctl.abort()
  }, [attempt])
  if (error)
    return (
      <button
        data-q-retry
        onClick={() => {
          fail(false)
          reload(attempt + 1)
        }}
      >
        {t('全幅モデルを再読込', 'Retry full-span model')}
      </button>
    )
  if (!data) return <p role="status">{t('表示データを確認中…', 'Checking display data…')}</p>
  return <StudyPanel {...props} {...data} />
}
function initial(rows: Station[]) {
  const q = new URLSearchParams(location.search)
  if (q.get('study') !== 'quadratic') return 9
  const side = q.get('side') === 'left' ? -1 : 1
  const k = rows.findIndex((r) => r.eta === Number(q.get('eta') ?? '.502') && r.side === side)
  return k < 0 ? 9 : k
}
function StudyPanel({ app, lang, t, db, v }: ExampleProps & { db: Study; v: View }) {
  const { rows, mesh, tet4, tet10, flow } = db
  const [idx, pick] = useState(() => initial(rows))
  const [result, done] = useState<Result>()
  const [which, show] = useState<'tet4' | 'tet10' | 'solution'>(() => {
    const a = new URLSearchParams(location.search)
    return a.get('study') === 'quadratic' && a.get('order') === '4' ? 'tet4' : 'tet10'
  })
  const [link, share] = useState(false)
  const row = rows[idx]
  const custom = which === 'solution' ? result : undefined
  const q4 = which === 'tet4'
  const selected = custom ?? (q4 ? tet4 : tet10)
  const u = custom?.surface ?? (q4 ? v.u4 : v.u10)
  const s = custom?.stress ?? (q4 ? v.s4 : v.s10)
  const cuts = custom?.cuts ?? rows.map((x) => x.tet10)
  const cut = q4 ? row.tet4 : cuts[idx]
  const query = (i: number, order: string) =>
    new URLSearchParams({
      lang,
      study: 'quadratic',
      eta: rows[i].eta.toFixed(3),
      side: rows[i].side === 1 ? 'right' : 'left',
      order: order === 'tet4' ? '4' : '10',
    })
  const choose = (i: number, k = which) => {
    pick(i)
    show(k)
    try {
      history.replaceState(history.state, '', '?' + query(i, k))
    } catch {
      /* use the share link below */
    }
  }
  const root = 'https://github.com/muratataturo/' + app
  const linkUrl = new URL('?' + query(idx, which), location.href)
  const limit = Math.max(tet10.peakMm, selected.peakMm)
  const tag = custom ? t('直近の計算', 'Last run') : q4 ? 'TET4' : 'TET10'
  return (
    <div className="q-body">
      <div className="q-summary">
        <div>
          <span>TET4 · {t('最大変位', 'Peak displacement')}</span>
          <strong>
            {format(tet4.peakMm, 2)} <small>mm</small>
          </strong>
          <span>
            {format(mesh.vertices, 0)} {t('節点', 'nodes')}
          </span>
        </div>
        <div>
          <span>TET10 · {t('最大変位', 'Peak displacement')}</span>
          <strong data-q-peak>
            {format(tet10.peakMm, 2)} <small>mm</small>
          </strong>
          <span>
            {format(mesh.nodes, 0)} {t('節点', 'nodes')}
          </span>
        </div>
        <div>
          <span>{t('変位の比', 'Displacement ratio')}</span>
          <strong>
            {format(tet10.peakMm / tet4.peakMm, 2)}
            <small> ×</small>
          </strong>
          <span>{t('基準の荷重・材料', 'Baseline load and material')}</span>
        </div>
      </div>
      <p>
        {t('四面体', 'Tetrahedra')} {format(mesh.tetrahedra, 0)} · M {flow.mach} · α{' '}
        {format(flow.angle, 4)}° · CL {format(flow.CL, 5)} · {t('基準', 'Baseline')} 70 GPa · ν 0.30
      </p>
      <div className="q-line q-options">
        <div className="q-buttons" role="group" aria-label={t('表示する解', 'Displayed solution')}>
          <button data-q-four aria-pressed={q4} onClick={() => choose(idx, 'tet4')}>
            TET4 · {t('一次', 'Linear')}
          </button>
          <button data-q-ten aria-pressed={which === 'tet10'} onClick={() => choose(idx, 'tet10')}>
            TET10 · {t('二次', 'Quadratic')}
          </button>
          {result && (
            <button data-q-latest aria-pressed={!!custom} onClick={() => choose(idx, 'solution')}>
              {t('直近の計算', 'Last run')}
            </button>
          )}
        </div>
        <div className="q-buttons" role="group" aria-label={t('左右の翼', 'Side')}>
          <button data-q-left aria-pressed={row.side < 0} onClick={() => choose(idx - (idx % 2))}>
            {t('左翼', 'Left wing')}
          </button>
          <button
            data-q-right
            aria-pressed={row.side > 0}
            onClick={() => choose(idx - (idx % 2) + 1)}
          >
            {t('右翼', 'Right wing')}
          </button>
        </div>
      </div>
      <div className="q-line q-stations">
        <div className="q-buttons">
          <button
            aria-label={t('一つ内側の断面', 'Move inboard')}
            disabled={idx < 2}
            onClick={() => choose(idx - 2)}
          >
            <ChevronLeft />
          </button>
          <label>
            {t('断面', 'Station')}{' '}
            <select data-q-station value={idx} onChange={(e) => choose(Number(e.target.value))}>
              {rows.map(
                (r, i) =>
                  row.side === r.side && (
                    <option value={i} key={i}>
                      η {r.eta.toFixed(3)}
                    </option>
                  ),
              )}
            </select>
          </label>
          <button
            aria-label={t('一つ外側の断面', 'Move outboard')}
            disabled={idx >= rows.length - 2}
            onClick={() => choose(idx + 2)}
          >
            <ChevronRight />
          </button>
        </div>
        <span data-q-position>y = {format(row.yM, 3)} m</span>
        <span data-q-current>
          {tag} · {format(selected.peakMm, 3)} mm ·{' '}
          {custom
            ? '×' + custom.settings.factor + ' · ' + custom.settings.young + ' GPa'
            : '×1 · 70 GPa'}
        </span>
      </div>
      <div className="q-layout">
        <Aircraft v={v} u={u} t={t} idx={idx} rows={rows} select={(i) => choose(i)} limit={limit} />
        <Section v={v} stress={s} rows={rows} t={t} idx={idx} cut={cut} />
      </div>
      <Diagram
        t={t}
        rows={rows}
        cuts={cuts}
        idx={idx}
        select={choose}
        custom={!!custom}
        firstOrder={q4}
      />
      <Recompute
        url={linkUrl.href}
        t={t}
        rows={rows}
        result={result}
        done={(r) => {
          done(r)
          choose(idx, 'solution')
        }}
      />
      <details className="q-details">
        <summary>
          {t('計算条件と、結果をどこまで使えるか', 'Model assumptions and verification')}
        </summary>
        <p>
          {t(
            '翼と胴体を均質な中実体として扱い、胴体中央の一部を固定しました。実機の桁や外板、接合部、自重、塑性、空力への変形の影響はこの例には含めていません。実機のたわみや安全率を示す数値ではありません。',
            'This is a homogeneous solid with a restrained fuselage region. Spars, skins, joints, gravity, plasticity and aerodynamic feedback are absent. These values do not represent actual aircraft deflection or safety margins.',
          )}
        </p>
        <p>
          SU2 · {format(flow.cells, 0)} HEX · {format(flow.dynamicPa, 1)} Pa.{' '}
          {t(
            '圧力と粘性力は一定です。表面節点の力を保つ連続な一次分布を復元し、二次の形状関数で荷重を積分しました。',
            'Fixed pressure and viscous loads. A continuous linear traction field recovers the original nodal forces. Quadratic shape functions then integrate its virtual work.',
          )}
        </p>
        <p>
          {t(
            '両要素とも有限変形の圧縮性ネオフック材料です。積分点を4点から14点に変えたときの全節点の最大変位差は',
            'Both elements use compressible neo-Hookean finite deformation. The largest nodal displacement change with 14 instead of 4 integration points is ',
          )}
          {format(db.fourteen.maxDifferenceUm, 6)} µm.{' '}
          {t(
            'CFD壁面の力を投影位置で直接加えた場合との差は',
            'Direct transfer of CFD wall forces at the projected points changes a nodal displacement by at most ',
          )}
          {format(db.direct.maxDifferenceUm, 3)} µm.
        </p>
        <p>
          {t('基準TET10の自由度', 'Baseline TET10 free degrees of freedom')}{' '}
          {format(3 * (mesh.nodes - mesh.clamped), 0)} · Newton {tet10.stats.newton} · PCG{' '}
          {tet10.stats.iterations} · {t('相対残差', 'Relative residual')}{' '}
          {tet10.stats.relative.toExponential(2)} · min J {format(tet10.stats.minJ, 7)} ·{' '}
          {format(tet10.stats.strainEnergyJ, 2)} J
        </p>
        <p>
          {t(
            '最大変位は節点で比較しています。断面の誤差は応力場の一貫性の指標です。要素次数だけでは格子収束や実験との一致を証明できません。',
            'Peaks compare nodal values. Section gaps measure stress consistency. Changing element order alone cannot establish mesh convergence or agreement with measurements.',
          )}
        </p>
      </details>
      <div className="bal-actions">
        <a
          data-q-pressure
          href={
            '?' +
            new URLSearchParams({
              study: 'pressure',
              lang,
              level: '131',
              point: '2',
              eta: row.eta.toFixed(3),
              match: 'lift',
            })
          }
        >
          {t('右翼の風洞圧力と比較', 'Right-wing tunnel pressure')} <ArrowRight />
        </a>
        <a data-q-table href="./quadratic/sections.csv" download>
          {t('基準3解の断面力', 'Baseline section loads')} CSV <Download />
        </a>
        <a href={root + '/releases/download/v1.16.0/crm-tet10.zip'}>
          ParaView <Download />
        </a>
        <a href={root + '/tree/master/examples/volume/prisms/quadratic'}>
          {t('計算手順', 'Reproduce')} <ArrowRight />
        </a>
        <button onClick={() => share(!link)} aria-expanded={link}>
          <Link2 />
          {t('基準断面のリンク', 'Link to baseline section')}
        </button>
      </div>
      {link && (
        <input
          aria-label={t('断面のURL', 'Section URL')}
          readOnly
          value={linkUrl.href}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  )
}
