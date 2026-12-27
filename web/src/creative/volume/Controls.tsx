import { useEffect, useState } from 'react'
import { RotateCcw, Play, Square, BookOpen, SlidersHorizontal } from 'lucide-react'
import meta from '../../generated/volume.json'
import { app } from '../../creativeHost'
import type { Draft, T } from '../types'
import type { SurfaceControls } from './stl'
import { Coupling } from './Coupling'
import { PackLoad } from './PackLoad'
import { SurfacePanel } from './SurfacePanel'
import {
  cases,
  hasFlow,
  hasSolid,
  hasPlastic,
  stepsFor,
  webLimit,
  type Field,
  type Inputs,
} from './inputs'

export const labels: Record<Field, [string, string, string, number | 'any']> = {
  resolution: ['最長辺の分割数', 'Cells on longest axis', '', 1],
  margin: ['外側の余白 / 最長辺', 'Margin / extent', '', 0.025],
  angle: ['迎角', 'Angle of attack', '°', 0.5],
  sideslip: ['横滑り角', 'Sideslip', '°', 0.5],
  reynolds: ['レイノルズ数', 'Reynolds number', '', 1],
  lengths: ['流れが進む距離 / 最長辺', 'Convective lengths', '', 0.25],
  pressurePa: ['圧力に換算する動圧', 'Pressure scale', 'Pa', 'any'],
  gLoad: ['荷重倍数', 'Load factor', 'g', 'any'],
  biasPct: ['右側への偏り', 'Right-side bias', '%', 'any'],
  mountPct: ['支持・基準点の前後位置', 'Mount / reference x', '%', 'any'],
  clampPct: ['支持幅 / 最長辺', 'Clamp width / extent', '%', 'any'],
  inertiaKg: ['総質量の指定', 'Gross mass override', 'kg', 'any'],
  solidDensity: ['内部の有効密度', 'Effective core density', 'kg/m³', 'any'],
  payloadKg: ['搭載質量の合計', 'Total payload', 'kg', 'any'],
  payloadXPct: ['前後位置 x', 'Longitudinal x', '%', 'any'],
  payloadYPct: ['左右位置 y', 'Lateral y', '%', 'any'],
  payloadZPct: ['高さ z', 'Height z', '%', 'any'],
  payloadRadiusPct: ['分布半径 / 最長辺', 'Radius / extent', '%', 'any'],
  youngGpa: ['ヤング率 E', 'Young’s modulus', 'GPa', 'any'],
  poisson: ['ポアソン比 ν', 'Poisson ratio', '', 0.01],
  skinThicknessMm: ['外板厚さ', 'Skin thickness', 'mm', 'any'],
  skinYoungGpa: ['外板のヤング率', 'Skin modulus', 'GPa', 'any'],
  skinPoisson: ['外板のポアソン比', 'Skin Poisson ratio', '', 0.01],
  skinDensity: ['外板密度', 'Skin density', 'kg/m³', 'any'],
  yieldMpa: ['初期降伏応力', 'Initial yield stress', 'MPa', 'any'],
  hardeningGpa: ['硬化係数 H', 'Hardening modulus H', 'GPa', 'any'],
  heatKw: ['総発熱量', 'Heat input', 'kW', 'any'],
  ambientC: ['外気・基準温度', 'Ambient / reference', '°C', 'any'],
  conductivity: ['熱伝導率', 'Thermal conductivity', 'W/mK', 'any'],
  film: ['熱伝達率', 'Film coefficient', 'W/m²K', 'any'],
  alphaMicro: ['線膨張係数', 'Thermal expansion', 'µm/mK', 'any'],
  steps: ['荷重の分割数', 'Load steps', '', 1],
  tolerance: ['相対残差の許容値', 'Relative tolerance', '', 'any'],
}
export const fieldTitle = (k: Field, t: T) => t(labels[k][0], labels[k][1])

function Numeric({
  field,
  value,
  update,
  t,
}: {
  field: Field
  value: number
  update: (v: number) => void
  t: T
}) {
  const [raw, edit] = useState(String(value))
  useEffect(() => {
    edit((s) => (s.trim() && Number(s) === value ? s : String(value)))
  }, [value])
  const [, min, , max] = meta.fields[field],
    integer = meta.integer.includes(field)
  const bad =
    !raw.trim() ||
    !Number.isFinite(+raw) ||
    +raw < min ||
    +raw > max ||
    (integer && !Number.isInteger(+raw))
  const text = fieldTitle(field, t),
    unit = labels[field][2]
  return (
    <label className="vl-input" data-volume-field={field}>
      <span>{text}</span>
      <span className="vl-num">
        <input
          aria-label={text + (unit ? ' (' + unit + ')' : '')}
          type="number"
          required
          step={integer ? 1 : 'any'}
          min={min}
          max={max}
          value={raw}
          aria-invalid={bad}
          onChange={(e) => {
            const v = e.currentTarget.valueAsNumber
            edit(e.currentTarget.value)
            if (Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v)))
              update(v)
          }}
        />
        {unit && <small>{unit}</small>}
      </span>
      {bad && (
        <small className="vl-bad">
          {min} – {max}
          {integer ? t(' の整数', ' · integer') : ''}
        </small>
      )}
    </label>
  )
}
type Props = {
  s: Inputs
  t: T
  draft: Draft
  busy: boolean
  patch: (data: Partial<Inputs>) => void
  reset: (example?: string) => void
  run: () => void
  cancel: () => void
  version: number
  auto: (mach: number) => void
  surface: SurfaceControls
}
export function Controls({
  s,
  t,
  draft,
  busy,
  run,
  cancel,
  patch,
  reset,
  version,
  surface,
  auto,
}: Props) {
  const local = surface.local
  const num = (k: Field) => (
    <Numeric key={k} field={k} value={s[k]} update={(x) => patch({ [k]: x })} t={t} />
  )
  const external = local?.pressure && s.mode === 'coupled'
  const fitted = external && s.pressureGrid === 'tet4'
  const solid = hasSolid(s),
    flow = hasFlow(s) && !external,
    heat = s.mode === 'heat'
  const gross = local?.geometry.massKg ?? draft.d.mass
  const issue = webLimit(s)
  const placement = (
    <>
      <label className="vl-input">
        {t('搭載位置', 'Placement')}
        <select
          data-volume-choice="payloadLayout"
          value={s.payloadLayout}
          onChange={(e) =>
            patch({
              payloadLayout: e.target.value as Inputs['payloadLayout'],
            })
          }
        >
          <option value="single">{t('1か所', 'One region')}</option>
          <option value="pair">{t('左右に等分', 'Split equally at ±y')}</option>
        </select>
      </label>
      {num('payloadXPct')}
      {num('payloadYPct')}
      {num('payloadZPct')}
      {num('payloadRadiusPct')}
      <p>
        {t(
          '構造格子を囲む箱の最小から最大へ x, z は0〜100%、y は左端−100%、中央0%、右端100%です。球内の4節点以上に、中心ほど大きな重みを与えます。',
          'Use the solid mesh bounds. x and z run from 0 to 100%, y from −100% at the left edge through 0 to +100% at the right. The spherical region needs at least four nodes. Weights taper to zero at the edge.',
        )}
      </p>
    </>
  )
  const available = Object.hasOwn(cases, draft.id)
  return (
    <form
      className="vl-controls"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !issue) run()
      }}
    >
      <div className="vl-input-body">
        <div className="vl-settings">
          <b>
            <SlidersHorizontal />
            {t('計算条件', 'Inputs')}
          </b>
          <button type="button" onClick={() => reset()} disabled={busy}>
            <RotateCcw />
            {t('初期値', 'Reset')}
          </button>
        </div>
        <p>
          {s.skinThicknessMm > 0
            ? t(
                '中実の内部に厚さ' + s.skinThicknessMm + ' mmの弾性膜を密着させます。',
                'A ' + s.skinThicknessMm + ' mm elastic membrane is bonded to the solid core.',
              )
            : local
              ? t(
                  'STL全体を単一の均質な中実体と仮定します。',
                  'The entire STL is treated as one homogeneous, filled solid.',
                )
              : t(
                  'カタログ形状の概算です。内部は中実、構造は均質材と仮定します。',
                  'Illustrative outer shape. Structure assumes a homogeneous solid.',
                )}
        </p>
        {!local && available && (
          <button
            className="vl-preset"
            type="button"
            onClick={() => reset(draft.id)}
            disabled={busy}
          >
            {t('この機体の実験例を使う', 'Load worked example')}
          </button>
        )}
        {!local && draft.id === 'box' && (
          <button
            data-volume-plastic
            className="vl-preset"
            type="button"
            onClick={() => reset('plastic')}
            disabled={busy}
          >
            {t('弾塑性と除荷の実験例', 'Try plasticity and unloading')}
          </button>
        )}
        {!local && draft.id === 'box' && (
          <button
            data-volume-finite
            className="vl-preset"
            type="button"
            onClick={() => reset('finite')}
            disabled={busy}
          >
            {t('大変形と降伏の実験例', 'Try large-strain yielding')}
          </button>
        )}
        {!local && draft.id === 'evlift' && (
          <button
            data-volume-heat
            className="vl-preset"
            type="button"
            onClick={() => reset('heat')}
            disabled={busy}
          >
            {t('モーターの発熱と熱応力', 'Try motor heating and stress')}
          </button>
        )}
        <SurfacePanel
          controls={surface}
          busy={busy}
          t={t}
          key={local?.geometry.sha256 ?? 'catalog'}
        />
        <fieldset key={version} disabled={busy}>
          {s.mode === 'coupled' && !external && (
            <Coupling auto={auto} draft={draft} local={local ?? undefined} s={s} t={t} />
          )}
          <div className="vl-group">
            <h4>{t('計算格子', 'Grid')}</h4>
            {external && local.tetra && (
              <label className="vl-input">
                {t('構造要素', 'Solid mesh')}
                <select
                  data-volume-choice="pressureGrid"
                  value={s.pressureGrid}
                  onChange={(e) =>
                    patch({
                      pressureGrid: e.target.value as Inputs['pressureGrid'],
                    })
                  }
                >
                  <option value="tet4">{t('四面体', 'TET4')}</option>
                  <option disabled={s.skinThicknessMm > 0 || s.thermalLoad !== 'off'} value="hex8">
                    {t('六面体', 'HEX8')}
                  </option>
                </select>
              </label>
            )}
            {fitted ? (
              <p>
                {t(
                  '外形の三角形と節点を共有する四面体格子です。分割の変更はPythonで格子を再生成してください。',
                  'Fitted tetrahedra share the STL vertices. Regenerate the mesh in Python to refine it.',
                )}
              </p>
            ) : (
              <>
                {num('resolution')}
                <div className="vl-chips">
                  {[24, 32, 40, 48].map((n) => (
                    <button
                      type="button"
                      key={n}
                      aria-pressed={s.resolution === n}
                      onClick={() => patch({ resolution: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {!local && (
                  <label className="vl-input">
                    {t('プロペラ・ローター', 'Blades')}
                    <select
                      data-volume-choice="blades"
                      value={s.blades}
                      onChange={(e) => patch({ blades: e.target.value as Inputs['blades'] })}
                    >
                      <option value="omit">{t('省略', 'Omit')}</option>
                      <option value="fixed">{t('静止状態', 'Frozen')}</option>
                    </select>
                  </label>
                )}
                <p>
                  {t(
                    '薄い部材も格子1個以上の厚さになります。回転や推力は計算しません。',
                    'Thin parts occupy at least one cell. No rotation or thrust.',
                  )}
                </p>
              </>
            )}
          </div>
          {heat && (
            <div className="vl-group">
              <h4>
                {t('定常熱伝導', 'Steady conduction')}
                <span>FVM</span>
              </h4>
              {!local && (
                <label className="vl-input">
                  {t('発熱領域', 'Heat source')}
                  <select
                    data-volume-choice="source"
                    value={s.source}
                    onChange={(e) => patch({ source: e.target.value as Inputs['source'] })}
                  >
                    <option value="all">{t('全域', 'All cells')}</option>
                    <option value="body">{t('胴体・内部', 'Body / core')}</option>
                    <option value="wing">{t('主翼', 'Wings')}</option>
                    <option value="motor">{t('動力部', 'Motors')}</option>
                  </select>
                </label>
              )}
              {num('heatKw')}
              {num('ambientC')}
              {num('conductivity')}
              {num('film')}
              <p>
                {t(
                  '発熱量は指定した領域に等分します。外表面から一様な熱伝達率で放熱し、放射と過渡変化は省略します。',
                  'Heat is shared across the selected cells. All exterior faces see the same convection coefficient. Radiation and transients are excluded.',
                )}
              </p>
              <label className="vl-input">
                {t('熱応力の計算', 'Expansion')}
                <select
                  data-volume-choice="heatApply"
                  value={s.heatApply}
                  onChange={(e) => patch({ heatApply: e.target.value as Inputs['heatApply'] })}
                >
                  <option value="stress">{t('温度と応力', 'Stress too')}</option>
                  <option value="temperature">{t('温度のみ', 'Heat only')}</option>
                </select>
              </label>
              {solid && (
                <>
                  {num('alphaMicro')}
                  <p>
                    {t(
                      '外気温からの温度上昇を段階的に与えます。圧力や自重は加えません。',
                      'Ramp the temperature rise from ambient. No pressure or gravity loads.',
                    )}
                  </p>
                </>
              )}
            </div>
          )}
          {fitted && (
            <div className="vl-group" data-thermal-load>
              <h4>
                {t('空気力と発熱', 'Air loads and heat')}
                <span>TET4</span>
              </h4>
              <label className="vl-input">
                {t('内部発熱', 'Heat source')}
                <select
                  data-volume-choice="thermalLoad"
                  value={s.thermalLoad}
                  onChange={(e) => patch({ thermalLoad: e.target.value as Inputs['thermalLoad'] })}
                >
                  <option value="off">{t('なし', 'Off')}</option>
                  <option value="uniform">{t('体積に比例', 'Uniform by volume')}</option>
                  <option value="station">{t('搭載位置に集中', 'At payload station')}</option>
                </select>
              </label>
              {draft.d.energy === 'battery' && (
                <PackLoad t={t} draft={draft} apply={(p) => patch(p)} />
              )}
              {s.thermalLoad !== 'off' && (
                <>
                  {num('heatKw')}
                  {num('ambientC')}
                  {num('conductivity')}
                  {num('film')}
                  {num('alphaMicro')}
                  {s.thermalLoad === 'station' &&
                    (s.support === 'inertia' && s.payloadKg > 0 ? (
                      <p>
                        {t(
                          '下の搭載物と同じ位置・範囲で発熱します。',
                          'Heat uses the payload positions and radius below.',
                        )}
                      </p>
                    ) : (
                      placement
                    ))}
                  <p>
                    {t(
                      '四面体で熱伝導を解きます。熱伝達率は一様な指定値です。外板を使う場合は内部と同じ表面温度と線膨張係数を仮定します。',
                      'Heat conducts through the solid with a prescribed uniform film coefficient. A bonded skin shares the core surface temperature and expansion coefficient.',
                    )}
                  </p>
                </>
              )}
            </div>
          )}
          {flow && (
            <div className="vl-group">
              <h4>
                {t('流れの条件', 'Flow conditions')}
                <span>D3Q19</span>
              </h4>
              {num('angle')}
              {num('sideslip')}
              {num('reynolds')}
              {num('margin')}
              {num('lengths')}
              {!solid && (
                <>
                  {num('mountPct')}
                  <p>
                    {t(
                      '流体力のモーメント基準に使います。',
                      'Used as the streamwise moment reference.',
                    )}
                  </p>
                </>
              )}
              <p>
                {t(
                  '低速・低Reの模型流れです。最長辺を基準に粘性を設定します。',
                  'Low-speed, low-Re model flow. Viscosity is set from the longest dimension.',
                )}
              </p>
              <p>
                {t('計算ステップ', 'Lattice steps')} <b>{stepsFor(s).toLocaleString('en-US')}</b> ·
                Ma {(Math.sqrt(3) * meta.speed).toFixed(3)}
              </p>
            </div>
          )}
          {solid && (
            <div className="vl-group">
              <h4>{heat ? t('支持条件', 'Supports') : t('荷重と支持', 'Loads and supports')}</h4>
              {heat ? null : s.mode === 'coupled' ? (
                <>
                  {num('pressurePa')}
                  {external && local.pressure?.vectors ? (
                    <>
                      <label className="vl-input">
                        {t('転送する荷重', 'Wall load')}
                        <select
                          data-volume-choice="wallLoad"
                          value={s.wallLoad}
                          onChange={(e) =>
                            patch({
                              wallLoad: e.target.value as Inputs['wallLoad'],
                            })
                          }
                        >
                          <option value="total">
                            {local.pressure.normalViscous
                              ? t('圧力＋摩擦＋粘性法線応力', 'Pressure + shear + normal stress')
                              : t('圧力と摩擦', 'Pressure + shear')}
                          </option>
                          {local.pressure.normalViscous && (
                            <option value="shear">{t('圧力＋摩擦', 'Pressure + shear')}</option>
                          )}
                          <option value="pressure">{t('圧力のみ', 'Pressure only')}</option>
                        </select>
                      </label>
                      <p>
                        {t(
                          '保存したRANSの壁面荷重を使います。動圧の変更は荷重だけに反映します。',
                          'Uses a saved RANS wall solution. Changing q scales only the loads.',
                        )}
                      </p>
                    </>
                  ) : external && local.pressure?.solver === 'Euler 3D' ? (
                    <p>
                      {t(
                        'Euler 3Dの圧力係数は固定です。動圧の変更は構造荷重だけに反映します。',
                        'Euler 3D pressure coefficients are held fixed. Changing q scales only the applied loads.',
                      )}
                    </p>
                  ) : external ? (
                    <p>
                      {t(
                        'SU2で計算済みの圧力係数を使用。動圧を変えると荷重だけを比例変更します。CFDタブからは別の低Re解析を実行できます。',
                        'Uses a precomputed SU2 pressure field. Dynamic pressure scales only the load. The Flow tab runs a separate low-Re study.',
                      )}
                    </p>
                  ) : (
                    <p>
                      {t(
                        '終盤の平均表面Cpにこの動圧を掛けます。流れから圧力のみを片方向に転送します。',
                        'Late-time mean surface Cp × this dynamic pressure. One-way, pressure only.',
                      )}
                    </p>
                  )}
                </>
              ) : (
                <>
                  {!local && (
                    <label className="vl-input">
                      {t('上向きの荷重', 'Lift distribution')}
                      <select
                        data-volume-choice="load"
                        value={s.load}
                        onChange={(e) => patch({ load: e.target.value as Inputs['load'] })}
                      >
                        <option value="upper">{t('全上面', 'All upper faces')}</option>
                        <option value="wing">{t('主翼上面', 'Main wings')}</option>
                      </select>
                    </label>
                  )}
                  {num('gLoad')}
                  {num('biasPct')}
                  <p>
                    {t(
                      '総質量から計算した力を各上面に配分。負なら下向きです。',
                      'Force from gross mass is distributed across upward faces. Negative reverses it.',
                    )}
                  </p>
                </>
              )}
              <label className="vl-input">
                {t('支持条件', 'Restraint')}
                <select
                  data-volume-choice="support"
                  value={s.support}
                  onChange={(e) => patch({ support: e.target.value as Inputs['support'] })}
                >
                  <option value="clamp">{t('中央固定', 'Central clamp')}</option>
                  <option value="inertia">{t('慣性リリーフ', 'Inertia relief')}</option>
                </select>
              </label>
              {s.support === 'clamp' ? (
                <>
                  {num('mountPct')}
                  {num('clampPct')}
                  <p>
                    {t(
                      '中央の指定範囲を完全固定します。',
                      'The central mount blocks all three displacements.',
                    )}
                  </p>
                </>
              ) : (
                <>
                  <p>
                    {t(
                      '固定点を設けず、重心の並進加速度と角加速度から慣性力を求めます。変位は機体とともに動く座標系での値です。',
                      'A free body balances the loads through translation and angular acceleration. Displacements are relative to the moving frame.',
                    )}
                  </p>
                  {flow && num('mountPct')}
                  {flow && (
                    <p>
                      {t(
                        'モーメントの基準にだけ使います。',
                        'This sets the flow moment reference only.',
                      )}
                    </p>
                  )}
                  {num('inertiaKg')}
                  <p>
                    {gross > 0
                      ? t('0 で元の総質量を使用します。', 'Zero uses the original gross mass.') +
                        ' ' +
                        Number(gross.toPrecision(7)).toLocaleString('en-US') +
                        ' kg'
                      : s.mode === 'solid'
                        ? t(
                            '荷重倍数を使うときは総質量を指定してください。',
                            'Enter a gross mass for a g-load.',
                          )
                        : t(
                            '0 で体積と密度から内部質量を算出します。',
                            'Zero uses core volume and density.',
                          )}{' '}
                    {(s.inertiaKg || gross) > 0
                      ? t(
                          '外板と搭載質量もこの総質量に含み、残りを内部に一様に配分します。',
                          'The total includes skin and payload. The rest is distributed uniformly through the core.',
                        )
                      : t(
                          '内部に外板と搭載質量を加算します。',
                          'Skin and payload are added to the core.',
                        )}
                  </p>
                  {!s.inertiaKg && !gross && s.mode !== 'solid' && num('solidDensity')}
                  {num('payloadKg')}
                  {s.payloadKg > 0 && placement}
                </>
              )}
            </div>
          )}
          {solid && (
            <div className="vl-group">
              <h4>
                {t('構成則と解法', 'Material and solver')}
                <span>{fitted ? 'TET4' : 'HEX8'}</span>
              </h4>
              <label className="vl-input">
                {t('変形モデル', 'Model')}
                <select
                  data-volume-choice="law"
                  value={s.law}
                  onChange={(e) => patch({ law: e.target.value as Inputs['law'] })}
                >
                  <option value="neo">{t('非線形', 'Large strain')}</option>
                  <option value="j2">{t('微小ひずみ J2', 'Small-strain J2')}</option>
                  <option value="finiteJ2">{t('有限ひずみ J2', 'Finite-strain J2')}</option>
                  <option value="linear">{t('線形', 'Linear')}</option>
                </select>
              </label>
              {s.skinThicknessMm > 0 && (
                <p>
                  {t('以下は内部の材料定数です。', 'The properties below apply to the solid core.')}
                </p>
              )}
              {num('youngGpa')}
              {num('poisson')}
              {hasPlastic(s) && (
                <>
                  {num('yieldMpa')}
                  {num('hardeningGpa')}
                  <label className="vl-input">
                    {t('最大荷重の後', 'After peak load')}
                    <select
                      data-volume-choice="cycle"
                      value={s.cycle}
                      onChange={(e) => patch({ cycle: e.target.value as Inputs['cycle'] })}
                    >
                      <option value="hold">{t('そのまま', 'Hold')}</option>
                      <option value="unload">{t('除荷する', 'Unload')}</option>
                    </select>
                  </label>
                  {s.cycle === 'unload' && (
                    <p>
                      {heat
                        ? t(
                            '温度を外気温まで戻します。変位と応力は冷却後、温度図は加熱時の状態です。',
                            'Return to ambient temperature. Displacement and stress are after cooling. The temperature map is the heated state.',
                          )
                        : t(
                            '同じ分割数で荷重をゼロまで戻します。図は除荷後の状態を示します。',
                            'Return to zero load with the same step count. The plots show the unloaded state.',
                          )}
                    </p>
                  )}
                </>
              )}
              {num('steps')}
              {num('tolerance')}
              <p>
                {s.law === 'neo'
                  ? t(
                      '圧縮性Neo-Hookean超弾性体。塑性や破壊を扱いません。',
                      'Compressible neo-Hookean solid. Plasticity and fracture excluded.',
                    )
                  : s.law === 'finiteJ2'
                    ? t(
                        '変形勾配を弾性と塑性に乗算分解します。対数ひずみと線形等方硬化を用います。破壊や損傷は含みません。',
                        'Multiplicative elastic and plastic deformation with logarithmic strain and linear isotropic hardening. Fracture and damage are excluded.',
                      )
                    : s.law === 'j2'
                      ? t(
                          '微小ひずみのJ2塑性と線形等方硬化。大回転や破断は扱いません。',
                          'Small-strain J2 plasticity with linear isotropic hardening. No large rotations or fracture.',
                        )
                      : t('微小変形の線形弾性体。', 'Small-strain linear elasticity.')}
              </p>
            </div>
          )}
          {fitted && (
            <div className="vl-group" data-membrane-controls>
              <h4>
                {t('外板と内部', 'Skin and core')}
                <span>TRI3 · TET4</span>
              </h4>
              {num('skinThicknessMm')}
              {s.skinThicknessMm > 0 && (
                <>
                  {num('skinYoungGpa')}
                  {num('skinPoisson')}
                  {num('skinDensity')}
                </>
              )}
              <p>
                {t(
                  '全面に密着した等方性の弾性膜です。慣性リリーフでは外板質量も慣性力に反映します。外板自体の曲げ、しわ、はく離は含みません。0 mmで外板を外すと六面体に切り替えられます。',
                  'A bonded isotropic elastic membrane on every exterior face. Inertia relief includes skin mass. Skin bending, wrinkling and debonding are excluded. Set 0 mm to remove it and enable HEX8.',
                )}
              </p>
              {s.skinThicknessMm > 0 && s.law === 'finiteJ2' && (
                <p>
                  {t(
                    '塑性は内部だけに適用します。外板は有限変形の超弾性膜です。',
                    'Only the core yields. The skin is a finite-strain hyperelastic membrane.',
                  )}
                </p>
              )}
              {s.skinThicknessMm > 0 && s.law === 'j2' && (
                <p>
                  {t(
                    '塑性は内部だけに適用します。外板は線形弾性です。',
                    'Only the core yields. The skin stays linearly elastic.',
                  )}
                </p>
              )}
            </div>
          )}
        </fieldset>
        <a
          href={'https://github.com/muratataturo/' + app + '/blob/master/VOLUME.md'}
          target="_blank"
          rel="noreferrer"
          className="vl-doc"
        >
          <BookOpen />
          {t('計算式・検証・適用範囲', 'Equations, checks and limits')}
        </a>
      </div>
      <div className="vl-run">
        {issue && (
          <p className="vl-bad">
            {fieldTitle(issue, t)} · {t('Web上限', 'Web max')} {meta.fields[issue][3]}
          </p>
        )}
        {busy ? (
          <button key="stop" type="button" data-volume-cancel onClick={cancel}>
            <Square />
            {t('計算を停止', 'Stop solving')}
          </button>
        ) : (
          <button key="solve" type="submit" data-volume-run disabled={!!issue}>
            <Play />
            {t('計算を実行', 'Run analysis')}
          </button>
        )}
      </div>
    </form>
  )
}
