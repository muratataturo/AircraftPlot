import { useState } from 'react'
import type { Translator } from '../../../common'
import study from '../../../generated/flutter.json'
import { direct } from './data'

const nasa =
  'https://commonresearchmodel.larc.nasa.gov/wp-content/uploads/sites/7/2014/02/CRM_wingboxFEM_description_1.pdf#page=4'
export function Resolution({ t }: { t: Translator }) {
  return (
    <div className="fl-res">
      <table className="ex-placement-table">
        <caption>
          {t('同じ境界を空力格子ごとに解き直す', 'Same crossing, recomputed on each grid')}
        </caption>
        <thead>
          <tr>
            <th>{t('片翼パネル', 'Panels per side')}</th>
            <th>kPa</th>
            <th>psi</th>
            <th>Hz</th>
          </tr>
        </thead>
        <tbody>
          {study.resolution.map((g) => (
            <tr key={g.panels} data-ref={g.panels === 500}>
              <th scope="row">{g.panels.toLocaleString('en-US')}</th>
              <td>{(g.pressurePa / 1000).toFixed(2)}</td>
              <td>{g.pressurePsi.toFixed(3)}</td>
              <td>{g.frequencyHz.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {t(
          '500パネルの境界で、補間を使わず圧力差を再計算しました。翼箱が最大1 mm振動するときの値です。',
          'At the 500-panel crossing the pressure jump was solved directly. The peak wingbox motion is set to 1 mm.',
        )}
      </p>
      <p className="ex-crm-note">
        <a href={nasa}>{t('NASA解説図5', 'NASA Fig. 5')}</a>
        {t(
          ' のマーカーは約7.4 psi、4.9 Hzと読めます。図からの概算で、実験値ではありません。',
          ' shows a marker near 7.4 psi and 4.9 Hz. This is a visual estimate of a computed result.',
        )}
      </p>
      <p className="ex-crm-note">
        {t(
          '左右を個別に組み立てた圧力解との相対差',
          'Relative difference from the complete two-wing solve',
        )}{' '}
        {direct.fullPressureError?.toExponential(2)}.
      </p>
    </div>
  )
}

export function Checks({ t }: { t: Translator }) {
  const [tab, change] = useState('design')
  const names: Record<string, string> = {
    skinDown: t('外板など −10%', 'Skin group −10%'),
    skinUp: t('外板など +10%', 'Skin group +10%'),
    sparDown: t('桁 −10%', 'Spars −10%'),
    sparUp: t('桁 +10%', 'Spars +10%'),
    light: t('前後縁 −10%', 'Edge mass −10%'),
    heavy: t('前後縁 +10%', 'Edge mass +10%'),
    low: t('薄板・重い縁', 'Thin, heavy edge'),
    high: t('厚板・軽い縁', 'Thick, light edge'),
    noedge: t('集中質量なし', 'No edge mass'),
    rot0: t('並進のみで分配', 'Translation only'),
  }
  const rows = study.sensitivity.filter((v) =>
    tab === 'design'
      ? v.case in names
      : tab === 'modes'
        ? v.case === 'retained' || (v.case === 'w32' && v.modes > 20)
        : v.case === 'damping' || v.case === 'scan',
  )
  const label = (r: (typeof rows)[number]) =>
    names[r.case] ??
    (r.case === 'damping'
      ? 'ζ = ' + 100 * r.damping + '%'
      : r.case === 'scan'
        ? 'Δk = ' + r.increment
        : String(r.modes))
  return (
    <details className="fl-checks">
      <summary>{t('精度を確かめる', 'Check the numerical sensitivity')}</summary>
      <div>
        <div>
          <div className="fl-buttons">
            {Object.entries({
              design: t('構造の再計算', 'Rebuilt structure'),
              modes: t('モード数', 'Mode count'),
              damping: t('減衰と刻み幅', 'Damping and step'),
            }).map(([key, title]) => (
              <button
                key={key}
                type="button"
                data-fl-check={key}
                aria-pressed={key === tab}
                onClick={() => change(key)}
              >
                {title}
              </button>
            ))}
          </div>
          <table className="ex-placement-table">
            <caption>
              {t('Pythonでの周波数探索 · 基準格子', 'Python frequency scan · reference grid')}
            </caption>
            <thead>
              <tr>
                <th>{tab === 'modes' ? t('採用数', 'Modes') : t('条件', 'Case')}</th>
                <th>psi</th>
                <th>Hz</th>
                {tab === 'design' && <th>{t('動圧差', 'Δq')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, j) => {
                const delta = study.design.checks.find((v) => v.case === r.case)?.relativePa
                const hit = r.neutral[0]
                return (
                  <tr key={j}>
                    <th scope="row">{label(r)}</th>
                    <td>{hit ? hit.pressurePsi.toFixed(3) : '—'}</td>
                    <td>{hit ? hit.frequencyHz.toFixed(3) : '—'}</td>
                    {tab === 'design' && (
                      <td>{delta === undefined ? '—' : (100 * delta).toFixed(3) + '%'}</td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div>
          <p>
            {t(
              '8案を元の65,616自由度の構造から再計算し、各案の固有モードと空気力を作り直しました。動圧差は画面の20モード近似値を再計算値で割り、1を引いた値です。',
              'For eight designs the full 65,616-DOF structure, modes and aerodynamic forces were rebuilt. Δq measures how far the on-screen estimate differs from each new pressure, relative to that pressure.',
            )}
          </p>
          <p>
            {t(
              '板厚を変える2群はPSHELL 16〜21（外板・リブほか）と22〜27（桁）です。20個の集中質量を変えても補強梁の寸法は維持します。',
              'The two gauge controls cover PSHELL 16–21 (skins, ribs and other panels) and 22–27 (spars). Changing the 20 concentrated masses leaves the reinforcing beams unchanged.',
            )}
          </p>
          <p className="ex-crm-note">
            {t(
              '「—」は比較対象がないか、14.87 psiまでの有限の探索で境界を検出できなかった条件です。見落としの可能性があります。',
              'A dash marks a missing comparison or no crossing detected within 14.87 psi. A finite scan can miss roots.',
            )}
          </p>
          <p className="ex-crm-note">
            {t(
              '周波数刻みΔkは無次元です。ζは無風時の各モードに同じ値を設定しています。',
              'Δk is dimensionless. ζ sets the same damping ratio for each dry mode.',
            )}
          </p>
        </div>
      </div>
    </details>
  )
}
