import { isViscous, viscousCases, viscousStudies, studyName } from './viscous'
import { useState, useRef, useEffect } from 'react'
import { FileUp, Box, ArrowLeft } from 'lucide-react'
import type { T } from '../types'
import {
  transportCase,
  crmCases,
  isCRM,
  meshCounts,
  scale,
  type Unit,
  type SurfaceControls,
} from './stl'

function ViscousMenu({
  t,
  attach,
  busy,
  value,
}: {
  t: T
  attach: SurfaceControls['attach']
  busy: boolean
  value?: string
}) {
  return (
    <label className="vl-input vl-wide-menu">
      {t('全幅 RANS の計算例', 'Full-span RANS cases')}
      <select
        data-viscous-demo
        disabled={busy}
        value={value ?? ''}
        onChange={(e) => {
          const key = e.target.value
          if (isViscous(key)) attach(undefined, key)
        }}
      >
        <option value="" disabled>
          {t('機体を選択', 'Select airframe')}
        </option>
        {viscousStudies.map((s) => (
          <option key={s.id} value={s.id}>
            {studyName(s, t)}
          </option>
        ))}
      </select>
    </label>
  )
}

function Value({
  name,
  unit,
  value,
  change,
}: {
  name: string
  unit: string
  value: number
  change: (v: number) => void
}) {
  const [text, edit] = useState(String(value))
  useEffect(() => {
    edit((s) => (s.trim() && Number(s) === value ? s : String(value)))
  }, [value])
  const invalid = !text.trim() || !Number.isFinite(+text) || +text < 0 || +text > 1e7
  return (
    <label className="vl-input">
      <span>{name}</span>
      <span className="vl-num">
        <input
          type="number"
          aria-label={name + ' (' + unit + ')'}
          step="any"
          min={0}
          max={1e7}
          required
          value={text}
          aria-invalid={invalid}
          onChange={(e) => {
            edit(e.target.value)
            const n = e.target.valueAsNumber
            if (n >= 0 && n <= 1e7) change(n)
          }}
        />
        <small>{unit}</small>
      </span>
      {invalid && <small className="vl-bad">0 – 10,000,000</small>}
    </label>
  )
}

export function SurfacePanel({
  t,
  controls,
  busy,
}: {
  t: T
  controls: SurfaceControls
  busy: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const { local, attach, leave, update } = controls
  const crm = local?.demo && isCRM(local.demo) ? crmCases[local.demo] : undefined
  return (
    <div className="vl-stl">
      {local && (
        <fieldset data-stl-active disabled={busy}>
          <h4>
            {isViscous(local.demo)
              ? 'RANS · ' + studyName(viscousCases[local.demo], t)
              : local.demo === 'bwb35'
                ? 'Creative Mode · BWB'
                : crm
                  ? crm.folder === 'rans'
                    ? 'NASA CRM · DPW5'
                    : crm.folder === 'vertical' || crm.folder === 'elastic'
                      ? 'CRM · ONERA VTP'
                      : 'NASA CRM · DPW6'
                  : t('ローカル形状', 'Local geometry')}
            <span>STL</span>
          </h4>
          <div className="vl-stl-info">
            {(local.triangles.length / 10).toLocaleString('en-US')} {t('三角形', 'triangles')} ·
            SHA256 {local.geometry.sha256.slice(0, 8)}…
          </div>
          {isViscous(local.demo) && (
            <ViscousMenu t={t} attach={attach} busy={busy} value={local.demo} />
          )}
          {crm && (
            <label className="vl-input">
              {t('研究機の構成', 'Configuration')}
              <select
                data-crm-config
                value={crm.folder}
                onChange={(e) =>
                  attach(undefined, transportCase(e.target.value, crm.mach, crm.beta))
                }
              >
                <option value="crm">{t('水平尾翼まで', 'WBNPT')} · Euler</option>
                <option value="vertical">{t('垂直尾翼付き', 'WBNPTV')} · Euler</option>
                <option value="elastic">
                  {t('垂直尾翼・静的空力弾性', 'WBNPTV · static FSI')}
                </option>
                <option value="rans">{t('主翼と胴体', 'Wing–body')} · RANS</option>
              </select>
            </label>
          )}
          {crm?.folder === 'vertical' && (
            <>
              <p>
                {t(
                  '主翼・胴体・ナセル・パイロン・水平尾翼にONERAの垂直尾翼を追加した独自の合成形状。ナセル内は通風、推力はゼロです。',
                  'Independent combination of the DPW6 wing, body, flow-through nacelles, pylons and horizontal tail with the ONERA fin. No thrust.',
                )}
              </p>
              <div className="vl-stl-actions">
                {(['fin35', 'fin85'] as const).map((demo) => (
                  <button
                    key={demo}
                    data-fin-mode={demo}
                    type="button"
                    aria-pressed={crm.mach === crmCases[demo].mach}
                    className="vl-preset"
                    disabled={busy || demo === local.demo}
                    onClick={() => attach(undefined, demo)}
                  >
                    M {crmCases[demo].mach}
                  </button>
                ))}
              </div>
              {crm.mach === 0.85 && (
                <div className="vl-stl-actions">
                  {(['fin85n', 'fin85', 'fin85p'] as const).map((demo) => (
                    <button
                      key={demo}
                      data-fin-beta={demo}
                      type="button"
                      aria-pressed={demo === local.demo}
                      className="vl-preset"
                      disabled={busy || demo === local.demo}
                      onClick={() => attach(undefined, demo)}
                    >
                      β {crmCases[demo].beta}°
                    </button>
                  ))}
                </div>
              )}
              <p>
                {t(
                  '横滑り角はマッハ0.85で変更できます。切替時には荷重と初期設定を読み直します。',
                  'Sideslip is available at M 0.85. Switching cases reloads loads and defaults.',
                )}
              </p>
            </>
          )}
          {local.pressure?.motionM && (
            <>
              <p>
                {t(
                  '変形後の壁面で圧力の向きと面積を更新しています。ここで材料や荷重を変えると、最後の流れ場を固定して構造だけを解き直します。',
                  'The last deformed CFD wall sets the pressure normals and areas. Local edits rerun the structure with that flow field held fixed.',
                )}
              </p>
              {crm?.folder === 'elastic' && (
                <div className="vl-stl-actions">
                  <button
                    type="button"
                    data-elastic-toggle="fin85"
                    onClick={() => attach(undefined, 'fin85')}
                  >
                    {t('変形前の流れと比較', 'Compare original flow')}
                  </button>
                </div>
              )}
            </>
          )}
          {local.demo === 'fin85' && (
            <div className="vl-stl-actions">
              <button
                type="button"
                data-elastic-toggle="flex85"
                onClick={() => attach(undefined, 'flex85')}
              >
                {t('変形をCFDに反映した例', 'Open static aeroelastic case')}
              </button>
            </div>
          )}
          {crm?.folder === 'rans' && (
            <p>
              {t(
                '主翼と胴体のみ。粘性・乱流を含む対称半機の圧縮性流れを反転して全幅に展開しました。断熱壁、推力なし。',
                'Wing and body only. A symmetric half-domain turbulent compressible solution is mirrored to the full span. Adiabatic wall, no thrust.',
              )}{' '}
              <a
                data-wingbox-link
                href={'./examples/?study=wingbox&load=viscous&lang=' + t('ja', 'en')}
              >
                {t('翼箱へ荷重を写す例', 'Load transfer to the wingbox')} ↗
              </a>
            </p>
          )}
          {crm?.folder === 'crm' && (
            <>
              <p>
                {t(
                  'NASA公開の研究機の独自試算です。主翼・胴体・ナセル・パイロン・水平尾翼を含み、垂直尾翼と推力は含みません。',
                  'Independent study of wing, body, nacelles, pylons and horizontal tail. No vertical fin or thrust.',
                )}
              </p>
              <div className="vl-stl-actions">
                {(crm.muscl ? (['crm35m', 'crm85m'] as const) : (['crm', 'crm85'] as const)).map(
                  (demo) => (
                    <button
                      key={demo}
                      data-crm-mode={demo}
                      type="button"
                      aria-pressed={crm.mach === crmCases[demo].mach}
                      className="vl-preset"
                      disabled={busy || crm.mach === crmCases[demo].mach}
                      onClick={() => attach(undefined, demo)}
                    >
                      M {crmCases[demo].mach}
                    </button>
                  ),
                )}
              </div>
              <div className="vl-stl-actions">
                {(crm.mach === 0.35
                  ? (['crm', 'crm35m'] as const)
                  : (['crm85', 'crm85m'] as const)
                ).map((demo) => (
                  <button
                    key={demo}
                    type="button"
                    data-crm-method={demo}
                    aria-pressed={crm.muscl === crmCases[demo].muscl}
                    disabled={busy || crm.muscl === crmCases[demo].muscl}
                    className="vl-preset"
                    onClick={() => attach(undefined, demo)}
                  >
                    {crmCases[demo].muscl ? 'Roe · MUSCL' : t('Roe · 一次', 'Roe · 1st')}
                  </button>
                ))}
              </div>
              {crm.mach === 0.85 && crm.muscl && (
                <div className="vl-stl-actions">
                  {(['ref85n', 'crm85m', 'ref85p'] as const).map((demo) => (
                    <button
                      key={demo}
                      type="button"
                      data-reference-beta={demo}
                      aria-pressed={demo === local.demo}
                      className="vl-preset"
                      disabled={busy || demo === local.demo}
                      onClick={() => attach(undefined, demo)}
                    >
                      β {crmCases[demo].beta}°
                    </button>
                  ))}
                </div>
              )}
              <p>
                {t(
                  '切替時は圧力と初期条件を読み直します。静圧は101,325 Paで固定です。',
                  'Switching reloads the pressure and initial settings. Static pressure stays at 101,325 Pa.',
                )}
              </p>
            </>
          )}
          {!local.pressure && (
            <label className="vl-input">
              {t('元の長さの単位', 'STL length unit')}
              <select
                disabled={!!local.pressure}
                data-stl-unit
                value={local.geometry.unit}
                onChange={(e) => update({ unit: e.target.value as Unit })}
              >
                {Object.keys(scale).map((k) => (
                  <option value={k} key={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(!local.pressure || local.settings.mode === 'solid') && (
            <Value
              name={t('総質量', 'Gross mass')}
              unit="kg"
              value={local.geometry.massKg}
              change={(massKg) => update({ massKg })}
            />
          )}
          {!local.pressure && (
            <Value
              name={t('基準面積', 'Reference area')}
              unit="m²"
              value={local.geometry.areaM2}
              change={(areaM2) => update({ areaM2 })}
            />
          )}
          {local.pressure && (
            <p data-external-profile>
              {local.pressure.solver}
              {local.pressure.solver === 'Euler 3D'
                ? ' · ' + local.pressure.method
                : local.pressure.method === 'roe-muscl'
                  ? ' · MUSCL'
                  : local.pressure.vectors
                    ? ' · SA'
                    : ''}{' '}
              · M {local.pressure.mach} · α {local.pressure.angle}° · β {local.pressure.sideslip}°
              <br />S {local.geometry.areaM2} m² · {local.pressure.cells.toLocaleString('en-US')}{' '}
              {t('流体要素', 'flow cells')}
              {local.pressure.vectors && (
                <> · Re {local.pressure.reynolds!.toLocaleString('en-US')}</>
              )}
              {local.tetra && (
                <>
                  <br />
                  {meshCounts(local.tetra).e.toLocaleString('en-US')} TET4
                </>
              )}
            </p>
          )}
          {(!local.pressure || local.settings.mode === 'solid') && (
            <p>
              {t(
                '面積0で格子の前面投影面積を使います。荷重倍数を指定する場合は質量が必要です。',
                'Area 0 uses the grid frontal projection. Enter mass for a distributed g-load.',
              )}
            </p>
          )}
          {local.triangles.length > 300000 &&
            !(
              local.settings.mode === 'coupled' &&
              local.settings.pressureGrid === 'tet4' &&
              local.tetra
            ) && (
              <p>
                {t(
                  '3万面を超える形状は計算格子で表示します。',
                  'Above 30,000 triangles, plots use the solution grid.',
                )}
              </p>
            )}
          <button type="button" className="vl-preset" data-leave-stl onClick={leave}>
            <ArrowLeft />
            {t('カタログ機に戻る', 'Return to catalog model')}
          </button>
        </fieldset>
      )}
      <details>
        <summary>
          <FileUp />
          {local
            ? t('別のSTLを開く', 'Open another STL')
            : t('自分のSTLを開く', 'Open your own STL')}
        </summary>
        <p>
          {t(
            '閉じた立体 · Xは後方、Yは右、Zは上。32 MiB・15万面まで。保存したJSONは元のSTLと一緒に選択してください。',
            'Closed solid · +x aft, +y right, +z up. Up to 32 MiB and 150,000 triangles. Select a saved JSON together with its STL.',
          )}
        </p>
        <p>
          {t(
            'SU2の荷重にはSTL・JSONと必要に応じてTETを選択します。プリズム格子の断面には同じ結果のflow.fields.jsonとflow.vtk.gzも追加します。',
            'Select STL, JSON and optional TET together. For hybrid flow sections include flow.fields.json and flow.vtk.gz from that result.',
          )}
        </p>
        <input
          type="file"
          hidden
          ref={input}
          data-stl-file
          multiple
          accept=".stl,.json,.tet,.vtk,.gz"
          aria-label={t('STLと条件JSON', 'STL and JSON')}
          disabled={busy}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? [])
            if (list.length) attach(list)
            e.target.value = ''
          }}
        />
        <div className="vl-stl-actions">
          <button
            type="button"
            className="vl-preset"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp />
            {t('ファイルを選択', 'Select files')}
          </button>
          <button
            type="button"
            className="vl-preset"
            disabled={busy}
            data-stl-demo
            onClick={() => attach()}
          >
            <Box />
            {t('全翼機で試す', 'Try demo')}
          </button>
        </div>
        <button
          type="button"
          className="vl-preset"
          disabled={busy}
          data-su2-demo
          onClick={() => attach(undefined, 'su2')}
        >
          <Box />
          {t('SU2の圧力 → 四面体FEM', 'SU2 pressure → TET4')}
        </button>
        <button
          type="button"
          className="vl-preset"
          data-crm-demo
          disabled={busy}
          onClick={() => attach(undefined, 'crm')}
        >
          <Box />
          {t('NASA CRM · 水平尾翼まで', 'NASA CRM · WBNPT')}
        </button>
        <button
          className="vl-preset"
          type="button"
          disabled={busy}
          data-fin-demo
          onClick={() => attach(undefined, 'fin85')}
        >
          <Box />
          {t('垂直尾翼と横滑り · Euler', 'Vertical tail and sideslip · Euler')}
        </button>
        <button
          className="vl-preset"
          type="button"
          disabled={busy}
          data-bwb-demo
          onClick={() => attach(undefined, 'bwb35')}
        >
          <Box />
          {t('BWB · 自作機の連成例', 'BWB · Custom coupling')}
        </button>
        <button
          type="button"
          className="vl-preset"
          disabled={busy}
          data-elastic-demo
          onClick={() => attach(undefined, 'flex85')}
        >
          <Box />
          {t('変形をCFDに反映 · 静的空力弾性', 'Static aeroelasticity · CFD + FEM')}
        </button>
        <button
          className="vl-preset"
          type="button"
          disabled={busy}
          data-rans-demo
          onClick={() => attach(undefined, 'rans')}
        >
          <Box />
          {t('主翼・胴体の壁面摩擦 · RANS', 'Wing–body skin friction · RANS')}
        </button>
        <ViscousMenu t={t} attach={attach} busy={busy} />
        <p>
          {t(
            '端末内で処理します。閉じると形状は破棄されます。',
            'Processed on this device. Closing discards the geometry.',
          )}
        </p>
        <div className="vl-stl-links">
          {t('全翼機の例', 'Demo files')}
          <a href="./examples/volume/lifting-body.stl" download>
            STL
          </a>
          <a href="./examples/volume/lifting-body.json" download>
            JSON
          </a>
        </div>
        <div className="vl-stl-links">
          SU2
          {['stl', 'json', 'tet'].map((ext) => (
            <a key={ext} href={'./examples/volume/su2/loads.' + ext} download>
              {ext.toUpperCase()}
            </a>
          ))}
        </div>
      </details>
    </div>
  )
}
