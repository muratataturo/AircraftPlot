import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import { fmt } from './engineering/format'
import { DurationChart, HeatPlot, Plan } from './RotorFigures'
import {
  reference,
  address,
  initial,
  replay,
  usePacks,
  type Aircraft,
  type Choice,
  type Run,
  type Tab,
  type Format,
} from './rotor'
import './rotor.css'

type Props = { t: Translator; lang: Locale; app: string }
const names: Record<string, [string, string]> = {
  calm: ['無風', 'Calm air'],
  photo: ['海面高度で写真モード', 'Sea level, photo mode'],
  photo20: ['高度20 mで写真モード', '20 m, photo mode'],
  bare20: ['高度20 m、追加ガードなし', '20 m, without optional guards'],
  video: ['海面高度、録画なし', 'Sea level, recording off'],
  standard: ['標準電池と標準プロペラ', 'Standard battery and propellers'],
  empty: ['積載なし', 'No payload'],
  raised: ['脚を上げて4K録画', 'Gear raised, recording 4K'],
  dual: ['電池2個で積載なし', 'Two batteries, no payload'],
}
const short = (g: number) => fmt(g * 1000, 2) + ' g'

function Published({
  a,
  choice,
  update,
  t,
}: {
  a: Aircraft
  choice: Choice
  update: (v: Partial<Choice>) => void
  t: Translator
}) {
  const rows = [
    ...reference.cases.filter((c) => c.id === a.id),
    ...reference.loaded.filter((c) => c.id === a.id),
  ]
  const r = rows[choice.load] ?? rows[0]
  const pub = r.publishedMin
  const model = reference.models[a.id as keyof typeof reference.models]
  const scores = reference.scores
  const condition = choice.load
    ? a.coaxial && a.batteries === 2
      ? t('貨物30 kg・電池2個', '30 kg cargo, two batteries')
      : choice.load === 1
        ? t('薬剤散布時', 'Spraying')
        : t('粒剤散布時', 'Spreading')
    : a.conditions
      ? t(...names[a.conditions])
      : ''
  return (
    <>
      {rows.length > 1 && (
        <div className="ro-tabs ro-light" aria-label={t('離陸時の総質量', 'Gross takeoff mass')}>
          {rows.map((r, i) => (
            <button
              key={r.condition}
              data-rotor-load={i}
              aria-pressed={i === choice.load}
              onClick={() => update({ load: i })}
            >
              {r.massKg} kg
            </button>
          ))}
        </div>
      )}
      <dl className="ro-numbers" data-rotor-result>
        <div>
          <dt>{t('公表値', 'Published')}</dt>
          <dd>{pub == null ? '—' : fmt(pub, 1) + ' min'}</dd>
        </div>
        <div>
          <dt>{t('質量モデル', 'Mass model')}</dt>
          <dd>{fmt(r.estimateMin, 1)} min</dd>
        </div>
        <div>
          <dt>{t('相対誤差', 'Relative error')}</dt>
          <dd>
            {r.errorPct == null ? '—' : (r.errorPct > 0 ? '+' : '') + fmt(r.errorPct, 1) + '%'}
          </dd>
        </div>
      </dl>
      <p>
        {pub == null ? (
          t(
            '同じ構成で比較できるホバリング時間は資料にありません。前進時の飛行時間は除外しました。',
            'No comparable hover time is listed for this configuration. Forward flight times are excluded.',
          )
        ) : (
          <>
            {condition}
            {' · '}
            {t('公表値との比較', 'Manufacturer comparison')}
          </>
        )}
        {r.extrapolated && <b> · {t('質量は学習範囲外', 'Outside training mass range')}</b>}
      </p>
      <p className="ex-crm-note">
        {t('理想動力', 'Ideal power')} {fmt(r.idealW, 1)} W · {t('円板荷重', 'Disk loading')}{' '}
        {fmt(r.loadingPa, 1)} Pa · {t('誘導速度', 'Induced speed')} {fmt(r.inducedMps)} m/s
      </p>
      <div className="ro-callout">
        {t('一定の効率で計算すると', 'With a fixed efficiency')} <b>{fmt(r.baselineMin, 1)} min</b>
        <p>
          {fmt(r.energyWh, 2)} Wh ÷ {fmt(r.baselineW, 1)} W · FM 0.72 × η 0.80
        </p>
      </div>
      <details className="ro-explain">
        <summary>{t('10機での誤差と計算方法', 'Errors across ten aircraft and method')}</summary>
        <table>
          <thead>
            <tr>
              <th>{t('推定法', 'Estimate')}</th>
              <th>MAE</th>
              <th>MAPE</th>
            </tr>
          </thead>
          <tbody>
            {[
              [t('一定の効率', 'Fixed factor'), scores.baselineMin],
              [t('中央値', 'Median'), scores.medianMin],
              [t('質量モデル', 'Mass model'), scores.estimateMin],
            ].map(([label, stat]) => {
              const s = stat as typeof scores.baselineMin
              return (
                <tr key={String(label)}>
                  <td>{String(label)}</td>
                  <td>{fmt(s.maeMin, 2)} min</td>
                  <td>{fmt(s.mapePct, 1)}%</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p>
          {t(
            '公表時間のある10機について、対象機を毎回除いて推定し、時間差の絶対値と絶対百分率を平均しました。積載3条件は別集計です。少数の同一メーカーの機体で選んだモデルで、飛行時間を保証しません。',
            'Each of the ten timed aircraft is held out in turn. MAE and MAPE average the absolute time and percentage errors. Three loaded cases are separate. The sample is small, covers one manufacturer and was used to choose the model.',
          )}
        </p>
        <p>
          {t('この機体以外の', 'Trained on')} {model.train.length}{' '}
          {t(
            '機から定格容量に対する理想仕事の比 z を推定。予備電力、補機や空力損失も含む指標です。',
            'other aircraft. z is the ratio of ideal work to rated energy, incorporating unused charge, accessory loads and aerodynamic losses.',
          )}
        </p>
        <code>
          logit(z) = {fmt(model.intercept, 4)} + {fmt(model.slope, 4)} ln(m/kg)
        </code>
        <p>
          {t('この条件での推定比', 'Estimated ratio')} {fmt(r.effectiveRatio, 3)} · ρ 1.225 kg/m³
        </p>
      </details>
    </>
  )
}

function Geometry({ a, t }: { a: Aircraft; t: Translator }) {
  const g = a.geometry
  return (
    <>
      <dl className="ro-numbers">
        <div>
          <dt>{t('軸数', 'Axes')}</dt>
          <dd>4</dd>
        </div>
        <div>
          <dt>{t('推進器', 'Propulsors')}</dt>
          <dd>{a.coaxial ? 8 : 4}</dd>
        </div>
        <div>
          <dt>{t('投影面積', 'Disk area')}</dt>
          <dd>{fmt(g.area, 4)} m²</dd>
        </div>
      </dl>
      <p>
        {a.coaxial
          ? t(
              '同軸の2基は同じ円板を共有します。干渉損失は個別に求めていません。',
              'Each coaxial pair shares one projected disk. Interference losses are unresolved.',
            )
          : t(
              '4つの円板へ推力を均等に配分します。ガードや機体の干渉は省略しています。',
              'Uniform thrust on four disks. Guard and airframe interference are omitted.',
            )}
      </p>
      <p>
        {t('資料の対角軸間距離', 'Published hub diagonal')}{' '}
        <b>{a.diagonalMm ? fmt(a.diagonalMm, 1) + ' mm' : '—'}</b>
        {' · '}
        {t('図の設定', 'Model')} <b>{fmt(g.hubDiagonalM * 1000, 1)} mm</b>
      </p>
      <p className="ex-crm-note">
        {g.hubBasis === 'given'
          ? t(
              '公表された対角距離で、各軸を正方形の角に配置しました。',
              'A square layout uses the published diagonal.',
            )
          : g.hubBasis === 'raised-gap'
            ? t(
                '公表値より軸間を広げ、概略形状で直径の7%の隙間を確保しました。',
                'This model widens the diagonal to allow a gap of 7% of diameter.',
              )
            : t(
                '対角距離がないため、直径の7%の隙間で正方形に並べています。',
                'No hub diagonal is listed. A square layout leaves a gap of 7% of diameter.',
              )}{' '}
        {t(
          '胴体と羽根は模式図です。外形寸法は軸間距離ではありません。',
          'Body and blades are illustrative. Envelope dimensions differ from hub spacing.',
        )}
      </p>
      <dl className="ro-spec">
        <div>
          <dt>{t('プロペラ', 'Propeller')}</dt>
          <dd>
            {a.prop}
            {a.pitchMm != null ? ' · ' + fmt(a.pitchMm, 2) + ' mm ' + t('ピッチ', 'pitch') : ''}
          </dd>
        </div>
        <div>
          <dt>{t('定格電力量', 'Nameplate')}</dt>
          <dd>
            {a.batteries} × {fmt(a.eachWh)} Wh
          </dd>
        </div>
        {a.sizeMm && (
          <div>
            <dt>{t('外形寸法', 'Dimensions')}</dt>
            <dd>
              {a.sizeMm.map((v) => fmt(v, 2)).join(' × ')} mm{' '}
              {a.propellerState === 'included'
                ? t('羽根込み', 'with props')
                : a.propellerState === 'excluded'
                  ? t('羽根除く', 'without props')
                  : t('資料の展開時', 'as listed')}
            </dd>
          </div>
        )}
        {'hoverRpm' in a && a.hoverRpm && (
          <div>
            <dt>{t('ホバリング時', 'Hover speed')}</dt>
            <dd>{fmt(a.hoverRpm)} rpm</dd>
          </div>
        )}
      </dl>
      {a.id === 'w80133523' && (
        <p className="ex-crm-note">
          {t(
            'Sparkは機種別FAQの概数5インチより、4726Fの寸法表の119.4 mmを優先しました。',
            'The 4726F table gives 119.4 mm for Spark. Its FAQ rounds the diameter to 5 inches.',
          )}
        </p>
      )}
    </>
  )
}

function Packs({
  run,
  choice,
  update,
  t,
  lang,
  a,
}: {
  run: Run
  choice: Choice
  update: (v: Partial<Choice>) => void
  t: Translator
  lang: Locale
  a: Aircraft
}) {
  const p = run.packs[choice.format]
  const selected = p.state === 'ok' ? p.trials?.at(-1) : undefined
  const next = choice.format === 'standard' ? 'compact' : 'standard'
  const other = run.packs[next]
  const alternative = other.state === 'ok' ? other.trials?.at(-1) : undefined
  const mark = p.response?.find((r) => r.seconds === choice.step * 5)
  return (
    <>
      {selected && p.trace && p.reference ? (
        <>
          <dl className="ro-numbers" data-rotor-best={selected.series + 'x' + selected.parallel}>
            <div>
              <dt>{t('最軽量の組合せ', 'Lightest pack')}</dt>
              <dd>
                {selected.series}S · {selected.parallel}P
              </dd>
            </div>
            <div>
              <dt>{t('電池質量', 'Pack mass')}</dt>
              <dd>{short(selected.kg)}</dd>
            </div>
            <div>
              <dt>{t('セル最高', 'Peak cell')}</dt>
              <dd>{fmt(selected.peakCellC)} °C</dd>
            </div>
          </dl>
          <p>
            {t(
              '電気条件を満たす' +
                fmt(p.feasible, 0) +
                '通りのうち、軽い順に' +
                p.trials!.length +
                '種類のセル数で過渡熱解析を行いました。最初に50 ℃以下となった組み合わせを表示しています。',
              'The electrical study admitted ' +
                fmt(p.feasible, 0) +
                ' configurations. We tested ' +
                p.trials!.length +
                (p.trials!.length === 1 ? ' cell count' : ' distinct cell counts') +
                ' in mass order to find the first pack at or below 50 °C.',
            )}
          </p>
          <p className="ex-crm-note" data-rotor-reserve>
            {t('上限まで', 'Temperature margin')} {fmt(selected.marginK)} K ·{' '}
            {t('終了時の残量', 'Final charge')} {fmt(selected.endSoc, 1)}% ·{' '}
            {t('電池の損失', 'Pack loss')} {fmt(selected.lossKwh * 1000, 2)} Wh
          </p>
          {p.trials!.length > 1 && (
            <p className="ex-crm-note">
              {t('最初の候補', 'First trial')} · {p.trials![0].cells} {t('セル', 'cells')} →{' '}
              {fmt(p.trials![0].peakCellC)} °C
            </p>
          )}
          <div className="ro-callout">
            <b>
              {t('温度による自由変形', 'Free thermal deformation')} · {5 * choice.step} s
            </b>
            {mark ? (
              <p data-rotor-stress>
                {fmt(mark.maxDispMm * 1000)} µm · {t('最大相当応力', 'Peak von Mises')}{' '}
                {fmt(mark.maxMisesMPa)} MPa · P99 {fmt(mark.misesP99MPa)} MPa
              </p>
            ) : (
              <p>
                {t(
                  '区間末の3時点は計算済みです。他の時刻は下のリンクから解けます。',
                  'Three segment ends are precomputed. Use the link to solve at this time.',
                )}
              </p>
            )}
            <p>
              {t('機体温度', 'Solid')} {fmt(p.trace[choice.step][2])} –{' '}
              {fmt(p.trace[choice.step][3])} °C
            </p>
          </div>
          <details className="ro-explain">
            <summary>{t('メッシュと独立計算の差', 'Mesh and independent checks')}</summary>
            <p>
              {fmt(run.elements, 0)} TET4 · {fmt(run.dofs, 0)} DOF · E 70 GPa · α 23 µm/m/K
            </p>
            <p>
              {t(
                '区間末の温度を別の時間積分法（BDF）と比較した最大差です。',
                'Maximum segment-end difference from an independent BDF integration.',
              )}
            </p>
            <p>
              {t('セル', 'Cell')} {fmt(p.reference.cellErrorK, 6)} K · {t('機体', 'Airframe')}{' '}
              {fmt(p.reference.solidErrorK, 6)} K
            </p>
            <p>
              {t(
                '一様な材料・質量で自由振動を解いた最初の4周波数です。実機の部材や支持条件とは異なります。',
                'First four free elastic frequencies of an idealized solid with uniform material and mass, independent of pack choice.',
              )}
            </p>
            <code>{run.modes.map((m) => fmt(m.hz, 1)).join(' · ')} Hz</code>
          </details>
        </>
      ) : (
        <div className="ro-callout" data-rotor-infeasible>
          <b>{t('制約を満たす電池なし', 'No feasible pack')}</b>
          <p>
            {t('最小質量', 'Minimum mass')} {short(p.lowerKg)} · {t('上限', 'Budget')}{' '}
            {short(p.massBudgetKg)}
          </p>
          <p>
            {t('最小体積', 'Minimum volume')} {fmt(p.lowerL * 1000)} mL · {t('上限', 'Budget')}{' '}
            {fmt(p.volumeBudgetL * 1000)} mL
          </p>
          <p>
            {p.feasible
              ? t(
                  '電気条件を満たす全てのセル数で温度上限を超えました。',
                  'Every otherwise eligible count exceeded the temperature limit.',
                )
              : t(
                  '電圧、電流、残量を満たす候補が搭載枠を超えました。この条件の熱履歴はありません。',
                  'Even the smallest electrically feasible pack exceeds the installation budget. There is no thermal history for this format.',
                )}
          </p>
        </div>
      )}
      <button
        className="ro-compare"
        data-format-alternative={next}
        onClick={() => update({ format: next })}
      >
        {next === 'compact' ? '10 g' : '70 g'} ·{' '}
        {alternative
          ? short(alternative.kg) + ' / ' + fmt(alternative.peakCellC) + ' °C'
          : t('候補なし', 'Infeasible')}{' '}
        <ArrowRight />
      </button>
      <div className="ex-crm-links">
        <a data-rotor-replay href={replay(a, choice.format, lang, choice.step, selected)}>
          {selected
            ? t('この時刻で3D熱・構造を解く', 'Solve 3D heat and deformation')
            : t('電池の制約を編集', 'Edit battery constraints')}
          <ArrowRight />
        </a>
      </div>
      <p className="ex-crm-note">
        {t(
          '総質量を固定し、一定効率で5分のホバリングと10分の冷却を計算。仮想の2種類のセルは比エネルギーをそろえ、容量・抵抗・放熱面積を変えています。実機電池の耐熱性を示しません。',
          'Fixed gross mass, fixed efficiency, five minutes in hover and ten cooling. Two hypothetical formats share specific energy but differ in capacity, resistance and heat transfer. These temperatures are for the model only.',
        )}
      </p>
    </>
  )
}

export function RotorExample({ t, lang, app }: Props) {
  const [choice, set] = useState(initial)
  const { key, tab, format, step } = choice
  const { runs, error, retry } = usePacks(tab === 'battery')
  const a = reference.references.find((v) => v.id === key)!
  const run = runs?.find((r) => r.id === key)
  const pack = run?.packs[format]
  const loaded =
    tab === 'times' && choice.load
      ? reference.loaded.filter((item) => item.id === key)[choice.load - 1]
      : undefined
  function update(patch: Partial<Choice>) {
    const next = { ...choice, ...patch }
    if (patch.key || patch.tab) next.load = 0
    set(next)
    address(next)
  }
  const edit = (id: string) => update({ key: id })
  const tabs: [Tab, string][] = [
    ['times', t('時間の比較', 'Hover times')],
    ['layout', t('軸の配置', 'Disk layout')],
    ['battery', t('電池と熱', 'Pack and heat')],
  ]
  return (
    <section className="ex-crm ex-rotor" data-research="rotor" aria-labelledby="rotor-title">
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <select
            data-rotor-design
            value={key}
            aria-label={t('機体を選択', 'Select multirotor')}
            onChange={(e) => edit(e.target.value)}
          >
            {reference.references.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <b>
            {a.upperMass ? '< ' : ''}
            {fmt(loaded?.massKg ?? a.grossKg, 3)} kg · Ø {fmt(a.diameterMm, 1)} mm
          </b>
        </div>
        <div className="ro-tabs">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              data-rotor-tab={id}
              onClick={() => update({ tab: id })}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'times' ? (
          <DurationChart t={t} id={key} choose={edit} loaded={loaded} />
        ) : tab === 'layout' ? (
          <Plan t={t} a={a} />
        ) : (
          <>
            <div className="ro-tabs ro-cell">
              {(['standard', 'compact'] as Format[]).map((f) => (
                <button
                  key={f}
                  data-rotor-cell={f}
                  aria-pressed={format === f}
                  onClick={() => update({ format: f })}
                >
                  {f === 'compact' ? '10 g' : '70 g'} / {t('セル', 'cell')}
                </button>
              ))}
            </div>
            {error ? (
              <div role="alert" className="ro-panel">
                {t('計算結果を取得できません。', 'Results unavailable.')}{' '}
                <button onClick={retry}>{t('再試行', 'Retry')}</button>
              </div>
            ) : !pack ? (
              <div className="ro-panel" role="status">
                {t('温度履歴を照合中…', 'Checking thermal histories…')}
              </div>
            ) : pack.trace ? (
              <HeatPlot pack={pack} step={step} choose={(step) => update({ step })} t={t} />
            ) : (
              <Plan t={t} a={a} />
            )}
          </>
        )}
      </figure>
      <div className="ro-body">
        <small>HOVER / 13 · {a.name}</small>
        <h2 id="rotor-title">
          {tab === 'times'
            ? t('ホバリングは何分続く？', 'How long can it hover?')
            : tab === 'layout'
              ? t('推力を支える円板を数える', 'Count the disks carrying thrust')
              : t('冷却も含めて電池を選ぶ', 'Size a pack with heat transfer')}
        </h2>
        {tab === 'times' ? (
          <Published a={a} choice={choice} update={update} t={t} />
        ) : tab === 'layout' ? (
          <Geometry a={a} t={t} />
        ) : run ? (
          <Packs a={a} choice={choice} run={run} t={t} update={update} lang={lang} />
        ) : null}
        <div className="ex-crm-links">
          <a data-rotor-edit href={'../?creative=' + a.id + '&lang=' + lang}>
            {t('基準機を編集', 'Edit base design')}
            <ArrowRight />
          </a>
          <a
            href={
              '?study=wake&wake=structure&design=' +
              a.id +
              '&cell=' +
              choice.format +
              '&lang=' +
              lang
            }
            data-rotor-wake
          >
            {t('後流込みの電池とFEM', 'Battery + FEM with wake')} <ArrowRight />
          </a>
          <a href={a.url} data-rotor-source>
            {t('メーカー仕様', 'Specifications')} ↗
          </a>
        </div>
        <div className="ex-research-files">
          <a
            data-rotor-csv
            href={tab === 'battery' ? './rotor/candidates.csv' : './rotor/hover.csv'}
            download
          >
            <Download />
            CSV
          </a>
          <a data-rotor-zip href="./rotor/examples.zip" download>
            <Download />
            {t('26設計', '26 designs')} ZIP
          </a>
          <a href={reference.sources.propellers}>{t('プロペラ表', 'Propeller table')} ↗</a>
          <a href={'https://github.com/muratataturo/' + app + '/tree/master/examples/rotor'}>
            {t('手順・仮定', 'Methods')} ↗
          </a>
        </div>
      </div>
    </section>
  )
}
