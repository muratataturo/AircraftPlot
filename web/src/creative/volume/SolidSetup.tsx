import meta from '../../generated/volume.json'
import type { T } from '../types'
import { fieldTitle, labels } from './Controls'
import { shareSetup, mechanics, type Mechanics, type Setup } from './structure'

type Props = {
  t: T
  setup: Setup
  configure: (s: Setup) => void
  begin: () => void
  stale: boolean
  match?: boolean
}

export function SolidSetup({ t, setup, configure, begin, stale, match = false }: Props) {
  const { young, relaxation, structure: s } = setup
  const adjust = (changes: Partial<Mechanics>) =>
    configure({ ...setup, structure: { ...s, ...changes } })
  const free = s.support === 'inertia'
  const valid = !!shareSetup(setup)
  const budget = free && s.inertiaKg > 0 && s.payloadKg >= s.inertiaKg
  const support = (value: Mechanics['support']) => adjust({ support: value })
  function numeric(key: Exclude<keyof Mechanics, 'payloadLayout' | 'support'>) {
    const [, min, , max] = meta.fields[key]
    const x = s[key]
    const bad =
      !Number.isFinite(x) || x < min || x > max || (key === 'steps' && !Number.isInteger(x))
    const unit = labels[key][2]
    return (
      <label>
        {fieldTitle(key, t)}
        {unit ? ' (' + unit + ')' : ''}
        <input
          data-couple-field={key}
          required
          type="number"
          min={min}
          max={max}
          step={key === 'steps' ? 1 : 'any'}
          value={Number.isNaN(x) ? '' : x}
          aria-invalid={bad}
          onChange={(e) => adjust({ [key]: e.currentTarget.valueAsNumber })}
        />
        {bad && (
          <small className="vl-bad">
            {min} – {max}
          </small>
        )}
      </label>
    )
  }
  return (
    <div className="el-setup">
      <div className="el-parameters">
        <label>
          {t('支持条件', 'Restraint')}
          <select
            data-couple-support
            disabled={match}
            value={s.support}
            onChange={(e) => support(e.target.value as Mechanics['support'])}
          >
            <option value="clamp">{t('中央を固定', 'Centre clamp')}</option>
            <option value="inertia">{t('慣性リリーフ', 'Inertia relief')}</option>
          </select>
        </label>
        <label>
          {t('ヤング率', 'Young’s modulus')} (GPa)
          <input
            aria-label={t('連成のヤング率', 'Coupled modulus')}
            type="number"
            min=".001"
            max="1000"
            step="any"
            value={Number.isNaN(young) ? '' : young}
            aria-invalid={!(young >= 0.001 && young <= 1000)}
            onChange={(e) => configure({ ...setup, young: e.currentTarget.valueAsNumber })}
            data-outer-young
          />
        </label>
        {numeric('skinThicknessMm')}
        <label>
          {t('緩和係数', 'Relaxation')}
          <select
            value={relaxation}
            onChange={(e) => configure({ ...setup, relaxation: +e.target.value })}
          >
            {[1, 0.75, 0.5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {s.skinThicknessMm > 0 && (
        <>
          <p>
            {t(
              '外板は内部と変位を共有する弾性膜です。単独の曲げ剛性はありません。',
              'The bonded elastic membrane follows the core and has no independent bending stiffness.',
            )}
          </p>
          <div className="el-parameters">
            {numeric('skinYoungGpa')}
            {numeric('skinPoisson')}
            {numeric('skinDensity')}
          </div>
        </>
      )}
      {free && (
        <>
          <p>
            {match
              ? t(
                  '総質量に搭載物と外板を含めます。慣性リリーフで自由支持の機体の変形を求めます。',
                  'Total mass includes payload and skin. Inertia relief allows the aircraft to deform without a fixed support.',
                )
              : t(
                  '並進・角加速度に対応する慣性力で空気力とモーメントを釣り合わせます。スピンはゼロです。総質量が0のときは内部密度で質量を決めます。',
                  'Linear and angular accelerations balance aerodynamic loads at zero spin. Set total mass to zero to use the core density.',
                )}
          </p>
          <div className="el-parameters">
            {numeric('inertiaKg')}
            {!match && s.inertiaKg === 0 && numeric('solidDensity')}
            {numeric('payloadKg')}
            {s.payloadKg > 0 && (
              <>
                <label>
                  {t('搭載位置', 'Payload layout')}
                  <select
                    data-couple-layout
                    value={s.payloadLayout}
                    onChange={(e) =>
                      adjust({ payloadLayout: e.target.value as Mechanics['payloadLayout'] })
                    }
                  >
                    <option value="single">{t('1か所', 'Single')}</option>
                    <option value="pair">{t('左右に半分ずつ', 'Symmetric pair')}</option>
                  </select>
                </label>
                {numeric('payloadXPct')}
                {numeric('payloadYPct')}
                {numeric('payloadZPct')}
                {numeric('payloadRadiusPct')}
              </>
            )}
          </div>
          {s.payloadKg > 0 && (
            <p>
              {t(
                '位置は機体の外接直方体内で指定します。y は左端 −100%、中央 0%、右端 +100% です。左右に分ける場合、合計質量は変わりません。',
                'Use the bounding box. The y coordinate runs from −100% at the left tip to +100% at the right tip. A pair splits the total equally.',
              )}
            </p>
          )}
        </>
      )}
      <details>
        <summary>{t('材料と荷重の分割', 'Material and load increments')}</summary>
        <div className="el-parameters">
          {numeric('poisson')}
          {numeric('steps')}
          {numeric('tolerance')}
          {!free && (
            <>
              {numeric('mountPct')}
              {numeric('clampPct')}
            </>
          )}
        </div>
      </details>
      {!valid && (
        <div className="el-warn" role="alert">
          {budget
            ? t('搭載質量を総質量より小さくしてください。', 'Payload must be below total mass.')
            : t(
                '入力範囲と荷重の分割数を確認してください。',
                'Check all ranges and the integer load step count.',
              )}
          <button
            type="button"
            onClick={() => configure({ young: 70, relaxation: 1, structure: mechanics() })}
          >
            {t('既定値に戻す', 'Reset defaults')}
          </button>
        </div>
      )}
      <button type="button" data-outer-run disabled={stale || !valid} onClick={begin}>
        {match ? t('迎角を探索', 'Find incidence') : t('双方向連成を実行', 'Run two-way coupling')}
      </button>
    </div>
  )
}
