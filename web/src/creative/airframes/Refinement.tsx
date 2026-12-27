import type { Translator } from '../../common'
import type { Data, Position } from './data'
import { original } from './data'
import { unit, value, caption } from './Compare'
import { defect, format } from '../quadratic/model'

export default function Refinement({ data, p, t }: { data: Data; p: Position; t: Translator }) {
  const { parent, report } = data
  const { idx, four, k, c } = p
  const tr = report.transfer
  if (!parent || !tr) return null
  const key = four ? 'tet4' : 'tet10'
  const i = four ? 0 : 1
  const field = tr[key]
  const old = original(c)
  const cuts = [parent.rows[idx][key], report.rows[idx][key]]
  const r = report.rows[idx]
  const rows: [string, string, string][] = [
    [
      t('四面体', 'Tetrahedra'),
      format(parent.mesh.tetrahedra, 0),
      format(report.mesh.tetrahedra, 0),
    ],
    [
      t('最大変位', 'Peak displacement') + ' · mm',
      format(four ? old.peak4 : old.peak10, 3),
      format(four ? c.peak4 : c.peak10, 3),
    ],
    [t('曲げの差', 'Bending gap') + ' · %', format(old.mx[i], 2), format(c.mx[i], 2)],
    [t('せん断の差', 'Shear gap') + ' · %', format(old.fz[i], 2), format(c.fz[i], 2)],
    [
      t('切断面の外力', 'Applied') + ' · ' + unit(k),
      value(cuts[0].external[k]),
      value(cuts[1].external[k]),
    ],
    [
      t('応力から積分', 'Integrated') + ' · ' + unit(k),
      value(cuts[0].fromPlane[k]),
      value(cuts[1].fromPlane[k]),
    ],
    [
      t('断面の差', 'Cut gap') + ' · ' + unit(k),
      value(defect(cuts[0], k)),
      value(defect(cuts[1], k)),
    ],
  ]
  return (
    <section
      className="af-refinement"
      data-af-transfer
      aria-label={t('構造メッシュの影響', 'Sensitivity to mesh refinement')}
    >
      <div className="q-line">
        <strong>
          {t('構造メッシュを細かくすると', 'What changes on the finer mesh')} ·{' '}
          {four ? 'TET4' : 'TET10'}
        </strong>
        <span>
          {r.axis} = {format(r.stationM, 3)} m · {caption(k)}
        </span>
      </div>
      <p>
        {t(
          '外形・材料・支持条件と表面荷重を保ち、構造だけを細かくしました。機体全体の変位分布は細分化後を基準に',
          'Shape, material, supports and surface loads stay fixed. The displacement field over the solid changes by',
        )}{' '}
        <strong>{format(100 * field.relativeL2, 2)}%</strong>{' '}
        {t(
          '変化しています。節点での最大の変位差は',
          'relative to the refined field. The largest nodal difference is',
        )}{' '}
        <strong>{format(field.peakChangeMm, 4)} mm</strong>
        {t('です。', '.')}
      </p>
      <div
        className="af-table"
        tabIndex={0}
        role="region"
        aria-label={t('細分化の前後', 'Before and after subdivision')}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">{t('比較する量', 'Quantity')}</th>
              <th scope="col">{t('元の分割', 'Original')}</th>
              <th scope="col">{t('8分割後', 'Refined')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, a, b], i) => (
              <tr key={label} className={i === 6 ? 'af-focus' : ''}>
                <th scope="row">{label}</th>
                <td>{a}</td>
                <td>{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="q-note">
        {t(
          '曲げとせん断の差は左右18断面の集計です。下の3行は選んだ1断面の値です。変位分布の変化には体積で積分した相対L²ノルムを使います。1回の細分化ではメッシュ収束を判定できません。',
          'Bending and shear gaps use 18 spanwise cuts. The last three rows use only your selected cut. Field change is a relative volume L² norm. One refinement does not establish convergence.',
        )}
      </p>
      <details>
        <summary>{t('荷重の引き継ぎを検査', 'Check the load transfer')}</summary>
        <p>
          {t('元の節点に戻した荷重の最大成分差', 'Max load discrepancy after restriction')}{' '}
          {tr.restrictedLoadMaxN.toExponential(3)} N ·{' '}
          {t('元の変位に対する外力の仕事', 'Load work on the original displacement')}{' '}
          {format(tr.parentWorkJ, 7)} → {format(tr.restrictedWorkJ, 7)} J
        </p>
      </details>
    </section>
  )
}
