import { PressureInputs, PressureDetail } from './PressurePanel'
import { Download } from 'lucide-react'
import { type Panel, type State, ranking, show, signed } from './data'

type Limit = 'limitTip' | 'limitHz' | 'limitStress'
export function Design(p: Panel) {
  const { data, t, c, set, design } = p
  const options = ranking(data, c)
  const best = options.find((a) => a.pass)
  const current = options.find((a) => a.design === design)!
  const constraints: [Limit, string, string, number, number, number][] = [
    ['limitTip', t('たわみ比の上限', 'Max tip motion'), '%', 20, 55, 1],
    ['limitHz', t('地上1次の下限', 'Min dry mode 1'), 'Hz', 3, 8, 0.1],
    ['limitStress', t('相当応力の上限', 'Max stress proxy'), 'MPa', 150, 400, 5],
  ]
  const focus = (mm: number, id?: string) =>
    set({ thickness: mm, scanPoint: -1, ...(id ? { id } : {}) })
  function download() {
    const keys = [
      'spar_mm',
      'mass_kg',
      'dry_hz',
      'max_bend_pct',
      'bend_trial',
      'max_proxy_MPa',
      'stress_trial',
      'bend_limit_pct',
      'min_hz',
      'stress_limit_MPa',
      'pass',
      'minimum',
      'requires_decay',
      'max_growth_per_s',
      'growth_trial',
      'growth_branch',
      'growing_roots',
      'missing_roots',
      'require_scan_TE_7deg',
      'target_Pa',
      'scan_damping_ratio',
      'last_verified_decay_Pa',
      'pressure_test_pass',
    ]
    const out = options.map((a) => [
      a.design.sparMm,
      a.design.kg,
      a.hz,
      a.tip,
      a.bending.id,
      a.stress,
      a.peak.id,
      c.limitTip,
      c.limitHz,
      c.limitStress,
      +a.pass,
      +(a === best),
      +c.decay,
      a.highest?.rate ?? '',
      a.highest?.row.id ?? '',
      a.highest ? a.highest.mode + 1 : '',
      a.increasing,
      a.missing,
      +c.requireQ,
      c.targetQ,
      c.damped ? 0.01 : 0,
      a.cap ?? '',
      +a.meetsQ,
    ])
    const text = [keys, ...out].map((r) => r.join(',')).join('\r\n') + '\r\n'
    const object = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = object
    link.download = 's10-designs.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(object), 5000)
  }
  const slider = (k: Limit, v: number) => set({ [k]: v } as Partial<State>)
  return (
    <div className="s10-design">
      <div className="s10-headline">
        <h3>{t('35条件を満たす最軽量の桁厚', 'Lightest gauge across 35 conditions')}</h3>
        <button
          data-s10-reset
          onClick={() =>
            set({
              limitTip: 35,
              limitHz: 4,
              limitStress: 300,
              decay: false,
              requireQ: false,
              targetQ: 3200,
              damped: false,
              scanPoint: -1,
            })
          }
        >
          {t('条件を戻す', 'Reset limits')}
        </button>
      </div>
      {constraints.map(([k, title, unit, min, max, step]) => (
        <label key={k} className="s10-slider">
          <span>{title}</span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={c[k]}
            aria-label={title}
            data-s10-limit={k}
            onChange={(e) => slider(k, Number(e.target.value))}
          />
          <b>
            {show(c[k], step < 1 ? 1 : 0)} {unit}
          </b>
        </label>
      ))}
      <label className="s10-check">
        <input
          type="checkbox"
          data-s10-decay
          checked={c.decay}
          onChange={(e) => set({ decay: e.target.checked })}
        />
        {t(
          '35条件 × 3モードがすべて減衰する案に絞る',
          'Require decay of all three modes in all 35 cases',
        )}
      </label>
      <PressureInputs {...p} />
      <div className="s10-decision" data-none={!best || undefined}>
        <div role="status" data-s10-best>
          {best ? (
            <>
              <b>
                {show(best.design.sparMm)} mm · {show(best.design.kg * 1000, 1)} g
              </b>
              <span>
                {t('条件を満たす候補', 'Passing')} {options.filter((a) => a.pass).length}/
                {options.length}
              </span>
            </>
          ) : (
            <>
              <b>{t('該当する厚さがありません', 'No gauge meets these limits')}</b>
              <span>
                {t('表の未達項目を確認してください。', 'Review the flagged values below.')}
              </span>
            </>
          )}
        </div>
        {best && (
          <button data-s10-apply onClick={() => focus(best.design.sparMm, best.bending.id)}>
            {t('最大たわみを見る', 'See largest bend')}
          </button>
        )}
      </div>
      <div className="s10-table-wrap">
        <table className="s10-table">
          <thead>
            <tr>
              {['mm', 'g', 'Hz', '%', 'MPa', 'σ (1/s)', t('判定', 'Pass')].map((title) => (
                <th key={title}>
                  {title}
                  {c.requireQ && title === 'σ (1/s)' && <span className="s10-cap">q (Pa)</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {options.map((a) => (
              <tr key={a.design.tag} data-current={a === current || undefined}>
                <td>
                  <button
                    onClick={() => focus(a.design.sparMm)}
                    aria-pressed={a === current}
                    data-s10-mm={a.design.sparMm}
                  >
                    {show(a.design.sparMm)}
                  </button>
                </td>
                <td>{show(a.design.kg * 1000, 1)}</td>
                <td data-bad={a.hz < c.limitHz || undefined}>{show(a.hz)}</td>
                <td data-bad={a.tip > c.limitTip || undefined}>{show(a.tip, 1)}</td>
                <td data-bad={a.stress > c.limitStress || undefined}>{show(a.stress, 1)}</td>
                <td>
                  <span data-bad={(c.decay && !a.decays) || undefined}>
                    {a.highest ? signed(a.highest.rate, 2) : '—'}
                    {a.missing ? '*' : ''}
                  </span>
                  {c.requireQ && (
                    <span
                      className="s10-cap"
                      data-bad={!a.meetsQ || undefined}
                      data-s10-cap={a.design.sparMm}
                    >
                      {a.cap == null ? '—' : Math.floor(a.cap)}
                    </span>
                  )}
                </td>
                <td>
                  {a === best ? t('最軽量', 'Min') : a.pass ? t('適合', 'Yes') : t('未達', 'No')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.requireQ && current.scan && <PressureDetail {...p} scan={current.scan} />}
      <div className="s10-view-actions">
        <button
          data-s10-critical
          onClick={() =>
            set({
              id: current.peak.id,
              field: 'stress',
              upper: current.peak.spar.misesMPa.side > 0,
            })
          }
        >
          {t('最大応力を見る', 'Peak stress case')}
        </button>
        {current.highest && (
          <button
            data-s10-worst-growth
            onClick={() => {
              const r = current.highest!
              set({ view: 'vibration', mode: r.mode, id: r.row.id, field: 'shape' })
            }}
          >
            {t('増幅率が最大の条件', 'Peak growth case')}
          </button>
        )}
        <button data-s10-rank-csv onClick={download}>
          <Download size={14} />
          {t('判定を保存', 'Save ranking')} CSV
        </button>
      </div>
      <p className="s10-note">
        {t(
          'σ は算出できたモードの最大成長率です。正ならその条件で微小振動が増幅します。',
          'σ is the largest resolved growth rate. A positive value indicates local amplification.',
        )}
        {options.some((a) => a.missing > 0) &&
          t(' * は追跡できないモードを含む案です。', ' * Some modes could not be resolved.')}
      </p>
      <p className="s10-note">
        {t(
          '後縁重りの主桁だけを変更し、地上1次の振動数と全35条件の最大値で判定します。上限は試行用で、材料の許容値や安全性を示すものではありません。',
          'Only the main spar changes, with TE instrumentation. Screening uses dry mode 1 and the worst values over all 35 precomputed tests. Limits are illustrative. No strength or safety rating is implied.',
        )}
      </p>
    </div>
  )
}
