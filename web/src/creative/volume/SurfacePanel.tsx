import { useState, useRef, useEffect } from 'react'
import { FileUp, Box, ArrowLeft } from 'lucide-react'
import type { T } from '../types'
import { crmCases, isCRM, meshCounts, scale, type Unit, type SurfaceControls } from './stl'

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
            {crm ? 'NASA CRM · DPW6' : t('ローカル形状', 'Local geometry')}
            <span>STL</span>
          </h4>
          <div className="vl-stl-info">
            {(local.triangles.length / 10).toLocaleString('en-US')} {t('三角形', 'triangles')} ·
            SHA256 {local.geometry.sha256.slice(0, 8)}…
          </div>
          {crm && (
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
                      aria-pressed={demo === local.demo}
                      className="vl-preset"
                      disabled={busy || demo === local.demo}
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
                    aria-pressed={demo === local.demo}
                    disabled={busy || demo === local.demo}
                    className="vl-preset"
                    onClick={() => attach(undefined, demo)}
                  >
                    {crmCases[demo].muscl ? 'Roe · MUSCL' : t('Roe · 一次', 'Roe · 1st')}
                  </button>
                ))}
              </div>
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
              SU2 Euler{local.pressure.method === 'roe-muscl' ? ' · MUSCL' : ''} · M{' '}
              {local.pressure.mach} · α {local.pressure.angle}° · β {local.pressure.sideslip}°<br />
              S {local.geometry.areaM2} m² · {local.pressure.cells.toLocaleString('en-US')}{' '}
              {t('流体要素', 'flow cells')}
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
            'SU2の圧力連携では、STL・JSONと必要に応じてTETを同時に開きます。',
            'For SU2 loads, select the STL and JSON together, plus the optional TET mesh.',
          )}
        </p>
        <input
          type="file"
          hidden
          ref={input}
          data-stl-file
          multiple
          accept=".stl,.json,.tet"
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
          {t('NASA CRM · 旅客機の全機解析', 'NASA CRM · full transport')}
        </button>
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
