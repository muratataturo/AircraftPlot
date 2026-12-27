import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import input from '../generated/electric-cruise.json'
import { encode } from './catalog'
import type { Draft } from './types'
import { compute } from './engineering/compute'
import { labLink, viscousCases, type ViscousKey } from './volume/viscous'
import './prismExamples.css'

type Details = {
  case: ViscousKey
  prior: { budgetKg: number; evaluations: number; lowestC: number }
  points: Array<{ index: number; angle: number; CL: number; CD: number }>
  run: {
    grossKg: number
    speedMS: number
    qPa: number
    areaM2: number
    liftWeightRatio: number
    point: { angle: number; CL: number; CD: number; CMy: number; dragN: number }
    polar: { CD: number }
    drivePct: number
    leg: number
    selection: {
      evaluations: number
      limitC: number
      selected: { series: number; parallel: number; kg: number; peakCellC: number; endSoc: number }
    }
    peakCellC: number
    response: { stats: { maxDispMm: number; maxMisesMPa: number }; seconds: number }
  }
}
type Props = { lang: Locale; t: Translator; app: string }
const record = input as unknown as Details | null
const query = new URLSearchParams(location.search)
const read = (key: string, min: number, max: number, fallback: number) => {
  const n = Number(query.get(key))
  return query.get('study') === 'power' && Number.isInteger(n) && n >= min && n <= max
    ? n
    : fallback
}

function scenario(base: Draft, km: number, eta: number, profile: 'drag' | 'electric') {
  const d = { ...base.d, km, eta: eta / 100 }
  const engineering = {
    ...base.engineering!,
    settings: { ...base.engineering!.settings, electricEta: eta, profile },
  }
  const { result, settings } = compute(d, engineering)
  const m = result.mission
  const pack = result.battery
  if (m.state !== 'ok') throw Error('Expected a supported flight')
  return {
    draft: { ...base, d, engineering },
    budget: settings.budgetKg,
    power: m.legs.find((leg) => leg.kind === 'cruise')!.powerKw,
    energy: m.energyKwh,
    pack: pack.state === 'ok' ? pack.best : undefined,
  }
}

export function CruiseExample(props: Props) {
  if (!record) return null
  return <Cruise {...props} data={record} />
}

function Cruise({ t, lang, app, data }: Props & { data: Details }) {
  const study = viscousCases[data.case]
  const base = study.draft!
  const r = data.run
  const selected = r.selection.selected
  const [km, distance] = useState(() => read('km', 5, 100, base.d.km))
  const [eta, efficiency] = useState(() => read('eta', 60, 95, r.drivePct))
  const polar = useMemo(() => scenario(base, km, eta, 'electric'), [base, km, eta])
  const viscous = useMemo(() => scenario(base, km, eta, 'drag'), [base, km, eta])
  const original = km === base.d.km && eta === r.drivePct
  const trials = [polar, viscous]
  const update = (length: number, drive: number) => {
    distance(length)
    efficiency(drive)
    const next = new URL(location.href)
    next.searchParams.set('study', 'power')
    next.searchParams.set('km', String(length))
    next.searchParams.set('eta', String(drive))
    history.replaceState(null, '', next)
  }
  const edit = new URLSearchParams({
    creative: base.id,
    draft: encode(viscous.draft),
    lang,
    show: 'engineering',
    module: 'battery',
    flightheat: '1',
    sample: '3',
  })
  if (original) edit.set('stack', selected.series + 'x' + selected.parallel)
  const names = [t('簡易式', 'Polar'), 'RANS']
  const top = Math.max(polar.power, viscous.power)
  const response = r.response.stats
  const prefix = './volume/prisms/electric/'
  return (
    <section
      className="ex-crm ex-sa ex-power"
      data-research="power"
      aria-labelledby="ex-power-title"
    >
      <figure className="ex-study-chart">
        <div className="ex-chart-head">
          <strong>{t('巡航の電力', 'Cruise demand')} / kW</strong>
          <button type="button" data-power-reset onClick={() => update(base.d.km, r.drivePct)}>
            {t('基準に戻す', 'Reset')}
          </button>
        </div>
        <div className="ex-power-bars">
          {trials.map((v, i) => (
            <div key={i}>
              <span>{names[i]}</span>
              <span>
                <i style={{ width: (100 * v.power) / top + '%' }} />
              </span>
              <b data-electric-kw={i}>{v.power.toFixed(2)}</b>
            </div>
          ))}
        </div>
        <label>
          {t('巡航距離', 'Cruise distance')} <b>{km} km</b>
          <input
            type="range"
            min="5"
            max="100"
            step="1"
            data-power-km
            style={{ '--pct': ((km - 5) * 100) / 95 + '%' } as CSSProperties}
            value={km}
            onChange={(e) => update(e.target.valueAsNumber, eta)}
          />
        </label>
        <label>
          {t('駆動効率', 'Drive efficiency')} <b>{eta}%</b>
          <input
            type="range"
            min="60"
            max="95"
            step="1"
            data-power-eta
            style={{ '--pct': ((eta - 60) * 100) / 35 + '%' } as CSSProperties}
            value={eta}
            onChange={(e) => update(km, e.target.valueAsNumber)}
          />
        </label>
        <p className="ex-sa-hint">
          {t(
            '速度、形状、重量を固定し、距離と効率から電池を再選定します。下表は電気・簡易熱モデルでの最小質量です。',
            'Speed, geometry and gross mass stay fixed. Range and efficiency change the lightest pack that passes the electrical and lumped thermal model.',
          )}
        </p>
        <div className="ex-lift-grids" aria-live="polite">
          <table>
            <thead>
              <tr>
                <th>{t('計算', 'Model')}</th>
                <th>CD</th>
                <th>kWh</th>
                <th>{t('電池 kg', 'Pack kg')}</th>
              </tr>
            </thead>
            <tbody>
              {trials.map((v, i) => (
                <tr key={i} data-current={i === 1} data-power-model={i}>
                  <th scope="row">{names[i]}</th>
                  <td>{(i ? r.point.CD : r.polar.CD).toFixed(5)}</td>
                  <td>{v.energy.toFixed(2)}</td>
                  <td>{v.pack ? v.pack.kg.toFixed(2) : t('候補なし', 'No fit')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <figcaption>
          {t('電池の質量上限', 'Pack mass limit')} {viscous.budget.toFixed(1)} kg
          {' · '}
          {r.speedMS.toFixed(0)} m/s · {base.d.alt} m
        </figcaption>
      </figure>
      <div>
        <small>
          {t('電動の翼胴一体型', 'Electric blended wing')} · {r.grossKg} kg · N 32
        </small>
        <h2 id="ex-power-title">
          {t('抗力が変わると、必要な電池は？', 'How much battery does drag cost?')}
        </h2>
        <p data-power-point>
          {data.points.length === 1
            ? t(
                '最初の迎角で揚力が目標の許容差に入りました。',
                'The first angle met the lift tolerance. ',
              )
            : t('目標の揚力までの計算点数 ', 'Flow solutions to match weight ') +
              data.points.length +
              ' · '}
          α {r.point.angle.toFixed(4)}° · CL {r.point.CL.toFixed(5)} · L/W{' '}
          {r.liftWeightRatio.toFixed(5)}
          {t('。', '.')} {t('抗力', 'Drag')} {r.point.dragN.toFixed(1)} N · CMy{' '}
          {r.point.CMy.toFixed(4)}.
        </p>
        {original && (
          <p data-power-prior>
            {t('当初の電池上限', 'At the original pack limit of ')}
            {data.prior.budgetKg} kg{t('では、', ', all ')}
            {data.prior.evaluations}
            {t(
              '案すべてが冷却の弱い条件で温度超過。最も低いピークでも',
              ' candidates exceeded the thermal limit under weak cooling. The coolest reached ',
            )}
            {data.prior.lowestC.toFixed(2)} °C.{' '}
            {t('総質量を維持し、電池上限を', 'Keeping gross mass fixed, we raised the limit to ')}
            {viscous.budget} kg{t('に広げて再探索しました。', '.')}
          </p>
        )}
        <p data-power-outcome={original ? 'base' : 'edit'}>
          {original ? (
            <>
              {t('3D過渡熱の12条件で', 'Across 12 transient 3D thermal samples with a ')}
              {r.selection.limitC} °C {t('以下となる最軽量案は', 'limit, the lightest pack is ')}
              <strong>
                {selected.series}S × {selected.parallel}P · {selected.kg.toFixed(2)} kg
              </strong>
              . {t('全条件の最高温度', 'Peak across samples')} {selected.peakCellC.toFixed(3)} °C.{' '}
              {t('電池以外の残り', 'Remaining non-pack mass')}{' '}
              {(r.grossKg - selected.kg).toFixed(2)} kg.
            </>
          ) : viscous.pack ? (
            t(
              '変更した条件で簡易選定を更新しました。3Dの温度と構造を確かめるには電池の解析へ進んでください。',
              'The electrical sizing reflects your inputs. Open the battery study to check transient temperatures and deformation.',
            )
          ) : (
            t(
              'この条件のRANS抗力で電池の制約を満たす候補がありません。距離を短くするか、効率の影響を確認してください。',
              'No pack met all constraints at this drag. Try less distance or inspect the efficiency assumption.',
            )
          )}
        </p>
        {original && (
          <div className="ex-power-summary" data-power-summary>
            <span>
              {t('N 32 セル群の最高温度', 'N 32 cell peak')} <b>{r.peakCellC.toFixed(2)} °C</b>
            </span>
            <span>
              {t('最大変位', 'Displacement')} <b>{response.maxDispMm.toFixed(3)} mm</b>
            </span>
            <span>
              {t('最大ミーゼス応力', 'von Mises')} <b>{response.maxMisesMPa.toFixed(2)} MPa</b>
            </span>
          </div>
        )}
        <div className="ex-crm-links">
          <a data-power-open href={'../?' + edit}>
            {t('電池と3D過渡熱を開く', 'Battery and 3D heat')} <ArrowRight />
          </a>
          <a href={labLink(study, lang, 'mach')}>
            {t('流れ場と荷重', 'Flow and loads')} <ArrowRight />
          </a>
          <a data-power-table href={prefix + 'points.csv'} download>
            {t('全迎角', 'All angles')} CSV <Download />
          </a>
          <a data-power-rejected href={prefix + 'rejected.csv'} download>
            {t('当初の上限', 'Original limit')} CSV <Download />
          </a>
          <a href={prefix + 'samples.csv'} download>
            {t('電池探索', 'Pack trials')} CSV <Download />
          </a>
          <a
            href={
              'https://github.com/muratataturo/' +
              app +
              '/releases/download/v1.8.0/raw-electric32.zip'
            }
          >
            SU2 + VTK <Download />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '変位と応力は基準の N 32 で巡航終了時の荷重と熱ひずみを重ねた値です。機体や乗員が残りの質量に収まるかは未確認です。推進器の流れ、ピッチの釣合い、操舵、離着陸は含みません。',
            'N 32 loads and temperatures drive a static response at cruise end. The remaining allowance for structure, equipment and occupants is unverified. This concept omits propulsor flow, pitch trim, controls, takeoff and landing.',
          )}{' '}
          <a
            href={
              'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/prisms#power'
            }
          >
            {t('前提と再現方法', 'Assumptions and replay')} ↗
          </a>
        </p>
      </div>
    </section>
  )
}
