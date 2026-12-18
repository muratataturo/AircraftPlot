import { useState } from 'react'
import { ArrowRightLeft, Check, Clipboard, FileJson, Wind } from 'lucide-react'
import { download } from '../../common'
import { app } from '../../creativeHost'
import { scenario } from '../metrics'
import type { Draft, T } from '../types'
import { volume, type Inputs } from './inputs'
import { surfaceSchema, type LocalStudy } from './stl'

type Props = { t: T; draft: Draft; s: Inputs; local?: LocalStudy; auto: (mach: number) => void }

export function Coupling({ t, draft, s, local, auto }: Props) {
  const [method, choose] = useState('su2')
  const browser = method === 'local'
  const direct = method === 'direct'
  const [mach, setMach] = useState('0.35')
  const [copied, setCopied] = useState('')
  const [failed, setFailed] = useState(false)
  const input = local ? '--stl body.stl --surface-json surface.json' : '--read design.json'
  const command =
    'python -m ' +
    app.toLowerCase() +
    '.creative.volume.coupling run ' +
    input +
    ' --mach ' +
    mach +
    (browser ? ' --browser' : ' --solver SU2_CFD')
  const within = Math.abs(s.angle) <= 15 && Math.abs(s.sideslip) <= 10
  const url =
    './?' +
    new URLSearchParams({
      creative: 'bwb',
      show: 'volume',
      case: 'euler',
      lang: t('ja', 'en'),
      mach,
      angle: String(s.angle),
      sideslip: String(s.sideslip),
    })
  const save = () => {
    const study = local
      ? { schema: surfaceSchema, geometry: local.geometry, volume: volume(s) }
      : scenario({ ...draft, volume: volume(s) })
    download(
      new Blob([JSON.stringify(study, null, 2)], { type: 'application/json' }),
      local ? 'surface.json' : 'design.json',
    )
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(command)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  const area = !local || local.geometry.areaM2 > 0
  return (
    <details className="vl-coupling" data-coupling>
      <summary>
        <ArrowRightLeft />
        {t('自分の機体で静的な双方向連成', 'Two-way static coupling')}
      </summary>
      <label className="vl-input">
        {t('流れの解法', 'Flow solver')}
        <select data-coupling-method value={method} onChange={(e) => choose(e.target.value)}>
          <option value="su2">SU2 · Python</option>
          <option value="direct">Euler 3D · {t('自動格子', 'Auto mesh')}</option>
          <option value="local">Euler 3D · Gmsh</option>
        </select>
      </label>
      <p>
        {direct
          ? t(
              'ブラウザで機体の内外に四面体格子を作り、流れと変形を計算します。',
              'Build both grids and couple the flow to the structure in this browser.',
            )
          : browser
            ? t(
                'PCのPythonで2種類の体積格子を作り、ブラウザでCFDと非線形FEMを解きます。SU2本体は不要です。',
                'Create both volume meshes in Python, then run CFD and nonlinear FEM in the browser. No SU2 executable required.',
              )
            : t(
                'PCでSU2とPythonを使い、変形した機体の周囲の流れを繰り返し解きます。',
                'Recompute the flow around the deformed aircraft with Python and SU2 on your computer.',
              )}
      </p>
      <label className="vl-input">
        {t('マッハ数', 'Mach number')}
        <select value={mach} onChange={(e) => setMach(e.target.value)}>
          {['0.2', '0.35', '0.5', '0.7', '0.78', '0.85', '0.9'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      {direct ? (
        <>
          <p>
            {t(
              '迎角、横滑り角、弾性定数、支持と荷重の分割を引き継ぎます。',
              'Keeps the incidence, sideslip, elastic constants, support and load steps.',
            )}{' '}
            · ν = {s.poisson} · 101,325 Pa
          </p>
          <button
            type="button"
            disabled={!area || !within}
            data-coupling-auto
            onClick={() => auto(+mach)}
          >
            <Wind />
            {t('この条件で格子を生成', 'Mesh with these conditions')}
          </button>
          {!area && (
            <p role="alert">{t('基準面積を入力してください。', 'Enter the reference area.')}</p>
          )}
          {!within && (
            <p role="alert">
              {t(
                '迎角は±15°、横滑り角は±10°以内です。',
                'Use angles within ±15° and sideslip within ±10°.',
              )}
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            {browser
              ? t(
                  '格子ファイルは形状のみです。流れの収束後、ブラウザで材料・外板・支持・質量配分を指定してください。',
                  'The grids carry geometry only. After the flow settles, set the material, skin, support and mass distribution in the browser.',
                )
              : t(
                  '迎角・横滑り・材料定数と支持条件を引き継ぎます。',
                  'Uses the current incidence, sideslip, elastic constants and supports.',
                )}{' '}
            Euler · TET4 · Neo-Hookean · 101,325 Pa · 288.15 K · q ={' '}
            {Math.round(0.7 * 101325 * Number(mach) ** 2)} Pa.
          </p>
          {area ? (
            <>
              <p>
                {local
                  ? t(
                      '元のSTLを body.stl として、保存したJSONと同じ場所に置いてください。',
                      'Place the original STL beside the saved JSON as body.stl.',
                    )
                  : t(
                      '最長辺64分割相当の格子から閉じた形状を作ります。独立した部品は結合してから実行してください。',
                      'Creates a closed skin from a 64-cell mask along the longest axis. Join disconnected parts first.',
                    )}
              </p>
              <code data-coupling-command>{command}</code>
              <div>
                <button type="button" onClick={save} data-coupling-download>
                  <FileJson />
                  {local ? 'surface.json' : 'design.json'}
                </button>
                <button type="button" onClick={copy}>
                  {copied === command ? <Check /> : <Clipboard />}
                  {copied === command ? t('コピー済み', 'Copied') : t('コマンド', 'Copy CLI')}
                </button>
              </div>
              {failed && (
                <p role="status">
                  {t(
                    '上のコマンドを選択してコピーしてください。',
                    'Select and copy the command above.',
                  )}
                </p>
              )}
              {browser ? (
                <>
                  <p>
                    {t(
                      'run/base の body.eg3・loads.stl・loads.tet を「自分のEG3格子を開く」で同時に選びます。',
                      'Choose body.eg3, loads.stl and loads.tet together from run/base with “Open a local EG3 grid”.',
                    )}
                  </p>
                  {within ? (
                    <a data-coupling-browser href={url} target="_blank" rel="noreferrer">
                      {t('この気流条件でEuler 3Dを開く', 'Open Euler 3D with these conditions')} ↗
                    </a>
                  ) : (
                    <p role="alert">
                      {t(
                        'Euler 3Dの迎角は±15°、横滑り角は±10°以内です。',
                        'Euler 3D requires incidence within ±15° and sideslip within ±10°.',
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {t(
                    '収束した段階の loads.stl・loads.tet・loads.json を上の読込欄で同時に開きます。',
                    'Load loads.stl, loads.tet and loads.json together from the converged stage using the file input above.',
                  )}
                </p>
              )}
            </>
          ) : (
            <p>
              {t(
                'STLの基準面積を正の値に設定してください。',
                'Set a positive STL reference area first.',
              )}
            </p>
          )}
          <a
            href={'https://github.com/muratataturo/' + app + '/blob/master/VOLUME.md#su2-run'}
            target="_blank"
            rel="noreferrer"
          >
            {t('必要なソフトと実行手順', 'Install and run locally')} ↗
          </a>
        </>
      )}
    </details>
  )
}
