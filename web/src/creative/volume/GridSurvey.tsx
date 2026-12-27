import { ArrowUpRight, Download } from 'lucide-react'
import { replayParams } from '../revision'
import { viscousStudies } from './viscous'
import { app } from '../../creativeHost'
import type { T } from '../types'

// These are topology and operating-envelope checks. They are independent
// of the coarser lattice flow and HEX8 values in the comparison table.
type Optional = number | null
type Sample = [
  condition: string,
  mesh: string,
  prism: string,
  battery: string,
  transient: string,
  mach: Optional,
  reynolds: Optional,
  solidCells: Optional,
  cells: Optional,
  volumeDifferencePct: Optional,
  peakCellC: Optional,
  peakTimeS: Optional,
  endCellC: Optional,
  sizingPeakC: Optional,
  targetC: Optional,
  series: Optional,
  parallel: Optional,
  cellErrorK: Optional,
  solidErrorK: Optional,
]
type Selection = {
  worstC: number
  exceed: number
  initialKg: number
  evaluations: number
  previousCells: number
  previousPeakC: number
  series: number
  parallel: number
  kg: number
  peakCellC: number
  marginK: number
  endSoc: number
  lossKwh: number
  cellErrorK: number
  solidErrorK: number
}
type Sweep = {
  kg: number
  series: number
  parallel: number
  worstC: number
  exceed: number
  targetC: number
}
type Margin = Partial<Sweep> & { state: 'ok' | 'infeasible'; evaluations: number; solves: number }
export type Survey = {
  modes?: (number[] | null)[]
  boxModes?: (number[] | null)[]
  jobs: Record<string, [string, string]>
  baseline: Record<string, Sweep>
  margin: Record<string, Margin>
  sizing: Record<string, Selection>
  fields: string[]
  rows: Sample[]
  states: Record<string, Record<string, number>>
}
export const fields =
  'condition,mesh,prism,battery,transient,mach,reynolds,solidCells,cells,volumeDifferencePct,peakCellC,peakTimeS,endCellC,sizingPeakC,targetC,series,parallel,cellErrorK,solidErrorK'
export const screenings = [
  'ready',
  'outside',
  'stopped',
  'thermal',
  'above',
  'sensitive',
  'heavier',
  'battery',
] as const
export const matchesSurvey = (filter: string, r: Sample, base?: Sweep, robust?: Margin) => {
  if (filter === 'sensitive') return !!base && base.exceed > 0
  if (filter === 'heavier') return !!base && robust?.kg != null && robust.kg > base.kg + 1e-8
  if (filter === 'above')
    return r[4] === 'solved' && r[10] != null && r[14] != null && r[10] > r[14]
  if (filter === 'ready') return r[2] === 'ready'
  if (filter === 'outside') return r[2] === 'outside'
  if (filter === 'stopped') return r[1] === 'stopped' || r[2] === 'stopped' || r[4] === 'stopped'
  if (filter === 'battery') return r[3] !== 'other'
  if (filter === 'thermal') return r[4] === 'solved'
  return true
}
export function surveyName(key: string, t: T) {
  switch (key) {
    case 'ready':
      return t('RANS格子を確認済み', 'RANS grid checked')
    case 'outside':
      return t('巡航条件が範囲外', 'Cruise outside envelope')
    case 'stopped':
      return t('格子・熱計算の停止', 'Grid or heat stopped')
    case 'battery':
      return t('電池を使用', 'Battery designs')
    case 'sensitive':
      return t('12条件で上限超過あり', 'Above target in any sample')
    case 'heavier':
      return t('12条件と余裕で電池を増量', 'Added mass for 12 samples and margin')
    case 'above':
      return t('熱解析で設定上限を超えた案', 'Heat above target')
    case 'thermal':
      return t('過渡熱を計算済み', 'Transient heat solved')
    default:
      return t('格子・熱の全条件', 'All grids and packs')
  }
}
export function GridSurvey({
  sample: r,
  selection: next,
  initial,
  margin,
  gridHash,
  id,
  t,
  lang,
}: {
  sample: Sample
  selection?: Selection
  initial?: Sweep
  margin?: Margin
  gridHash?: string
  id: string
  t: T
  lang: string
}) {
  const [
    state,
    mesh,
    job,
    battery,
    thermal,
    m,
    re,
    solid,
    cells,
    diff,
    peak,
    time,
    end,
    sizing,
    target,
    series,
    parallel,
    cellError,
    solidError,
  ] = r
  const text = (n: Optional, digits = 4) =>
    n == null ? '—' : Number(n.toPrecision(digits)).toString()
  const base = './?' + new URLSearchParams({ creative: id, lang, ...replayParams(id) })
  const related = viscousStudies.filter((s) => !s.geometry && s.design === id)
  const current = related.find(
    (s) =>
      gridHash &&
      s.gridHash === gridHash &&
      s.angle === 5 &&
      s.sideslip === 0 &&
      m != null &&
      re != null &&
      Math.abs(s.mach - m) < 1e-10 &&
      Math.abs(s.re / re - 1) < 1e-10,
  )
  const study = current ?? related[0]
  const reason = () => {
    if (mesh !== 'ok') return t('格子作成で停止', 'Meshing stopped')
    if (job === 'stopped') return t('壁面層の検査で停止', 'Wall grid stopped')
    if (state === 'noWing') return t('固定翼巡航の想定外', 'No fixed-wing cruise')
    if (state === 'slow' || state === 'fast') return t('Mの範囲外', 'Mach out of range')
    if (state === 'reynolds') return t('Reの範囲外', 'Re out of range')
    return t('巡航条件が範囲外', 'Cruise outside envelope')
  }
  return (
    <div className="vb-survey" data-grid-survey={job}>
      <strong>{t('設計巡航での格子検査', 'Grid check at design cruise')}</strong>
      <p>
        {job === 'ready'
          ? current
            ? t('この巡航条件の流れを計算済み', 'Cruise RANS solution available')
            : t('格子合格・この巡航条件の流れは未計算', 'Grid passed · no cruise solution listed')
          : reason()}
        {m != null && (
          <>
            {' '}
            · M {text(m)} · Re {re?.toExponential(2)}
          </>
        )}
      </p>
      {study && (
        <p>
          <a
            className="vb-table-link"
            data-cruise-study={study.id}
            target="_blank"
            rel="noreferrer"
            href={'./examples/?' + new URLSearchParams({ study: 'prisms', lang, run: study.id })}
          >
            {current
              ? t('設計巡航での全幅RANS', 'Full-span RANS at cruise')
              : t('別条件の全幅RANS', 'Full-span RANS at a different operating point')}{' '}
            · M {text(study.mach)} · CL {text(study.ca.CL, 5)} ↗
          </a>
        </p>
      )}
      {solid != null && (
        <p>
          TET4 {solid.toLocaleString('en-US')}
          {cells != null && ' · ' + t('流体', 'Fluid') + ' ' + cells.toLocaleString('en-US')}
          {' · '}
          {t('体積差', 'Volume change')} {text(diff, 3)}%
        </p>
      )}
      {thermal === 'solved' && (
        <>
          <p data-preflight-heat>
            {series}S × {parallel}P ·{t('セル群の最高温度', 'Peak cell group')}{' '}
            <b>{text(peak, 5)} °C</b> · {text(time)} s · {t('終了時', 'End')} {text(end, 5)} °C
          </p>
          <p>
            {t('選定時の最高温度', 'Sizing peak')} {text(sizing, 5)} °C · {t('設定上限', 'Target')}{' '}
            {text(target)} °C
            {peak != null && target != null && peak > target && (
              <strong>{t('過渡解析では上限超過', 'Transient exceeds target')}</strong>
            )}
          </p>
          <p data-grid-bdf>
            {t('BDFとの差（区間端）', 'BDF difference at segment ends')} · {t('セル群', 'Cells')}{' '}
            {text(cellError, 2)} K · {t('構造', 'Solid')} {text(solidError, 2)} K
          </p>
        </>
      )}
      {battery !== 'other' && thermal !== 'solved' && (
        <p>
          {battery === 'ok'
            ? t('過渡熱で停止', 'Transient heat stopped')
            : t('電池構成なし', 'No feasible pack')}
        </p>
      )}
      {next && (
        <section className="vb-sized" data-grid-sized={next.evaluations}>
          <strong>{t('3D過渡熱を含めて再選定', 'Re-sized with transient heat')}</strong>
          <p>
            <b>
              {next.series}S × {next.parallel}P · {text(next.peakCellC, 6)} °C
            </b>
          </p>
          <p>
            {text(next.kg, 6)} kg (+{text(next.kg - next.initialKg, 4)} kg) · {t('余裕', 'Margin')}{' '}
            {text(next.marginK, 3)} K
          </p>
          <p>
            {t('軽い順に調べたセル数', 'Distinct counts tested')} · {next.evaluations}
            <br />
            {t('直前の候補', 'Previous')} {next.previousCells} · {text(next.previousPeakC, 6)} °C
          </p>
          <p data-selection-samples>
            {t('12条件での最高温度', 'Peak over 12 samples')} <b>{text(next.worstC, 6)} °C</b> ·{' '}
            {t('上限超過', 'Above target')} {next.exceed}/12
          </p>
          <a
            className="vb-table-link"
            target="_blank"
            rel="noreferrer"
            href={
              './examples/?study=sizing&design=' +
              encodeURIComponent(id) +
              '&pack=sized&lang=' +
              lang
            }
          >
            {t('12条件をグラフで比較', 'Compare the 12 samples')} ↗
          </a>
          <p className="vb-survey-note">
            {t(
              '機体総質量と飛行条件を固定。基準の放熱・格子での最小質量です。',
              'Minimum mass for this grid and cooling model. Mission and gross mass stay fixed.',
            )}
          </p>
          <div className="vb-rerun">
            <a
              target="_blank"
              rel="noreferrer"
              data-grid-sized-link
              href={
                base +
                '&show=engineering&module=battery&flightheat=1&stack=' +
                next.series +
                'x' +
                next.parallel
              }
            >
              {t('この構成を計算', 'Replay this pack')} <ArrowUpRight />
            </a>
            <a
              data-grid-sized-archive
              href={
                'https://github.com/muratataturo/' +
                app +
                '/releases/download/v1.8.0/sized-packs.zip'
              }
            >
              <Download /> {t('再選定の履歴', 'Re-sized histories')} ZIP
            </a>
          </div>
        </section>
      )}
      {initial && (
        <section className="vb-sized" data-grid-sweep>
          <strong>{t('冷却・格子・時間刻みの12条件', 'Twelve thermal samples')}</strong>
          <p>
            {t('当初案の最高温度', 'Original peak')} {text(initial.worstC, 5)} °C ·{' '}
            {t('上限超過', 'Exceedances')} {initial.exceed}/12
          </p>
          {margin?.state === 'ok' && margin.kg != null && (
            <p data-grid-margin>
              {t('各条件で', 'Each sample ≤ ')} {margin.targetC} °C{t('以下', '')} ·{' '}
              <b>
                {margin.series}S × {margin.parallel}P
              </b>
              <br />
              {text(margin.kg, 6)} kg (+{text(Math.max(0, margin.kg - initial.kg), 5)} kg) ·{' '}
              {t('最高', 'Peak')} {text(margin.worstC ?? null, 8)} °C
            </p>
          )}
          {margin?.state === 'infeasible' && (
            <p>
              {t(
                '余裕を含めると実行可能な候補がありません。',
                'No pack met the additional margin.',
              )}
            </p>
          )}
          <div className="vb-rerun">
            <a
              data-sweep-open
              href={
                './examples/?' +
                new URLSearchParams({ study: 'sizing', design: id, sample: '10', lang })
              }
              target="_blank"
              rel="noreferrer"
            >
              {t('温度と質量を比較', 'Compare heat and mass')} <ArrowUpRight />
            </a>
            {margin && (
              <a
                data-margin-zip
                href={
                  'https://github.com/muratataturo/' +
                  app +
                  '/releases/download/v1.8.0/margin-packs.zip'
                }
              >
                <Download /> {t('選定・温度履歴', 'Sizing and histories')} ZIP
              </a>
            )}
          </div>
        </section>
      )}
      <div className="vb-rerun">
        {mesh === 'ok' && state !== 'noWing' && (
          <a
            target="_blank"
            rel="noreferrer"
            data-grid-job
            href={base + '&show=volume&case=euler&body=design&grid=24&flight=design&viscous=1'}
          >
            {t('巡航格子を開く', 'Set up cruise')} <ArrowUpRight />
          </a>
        )}
        {battery !== 'other' && (
          <a
            target="_blank"
            rel="noreferrer"
            data-grid-battery
            href={
              base +
              '&show=engineering&module=battery' +
              (thermal === 'solved' ? '&flightheat=1' : '')
            }
          >
            {thermal === 'solved'
              ? t('熱履歴を再計算', 'Replay heat')
              : t('電池を再設計', 'Resize pack')}{' '}
            <ArrowUpRight />
          </a>
        )}
        {thermal === 'solved' && (
          <a
            data-grid-histories
            href={
              'https://github.com/muratataturo/' +
              app +
              '/releases/download/v1.8.0/battery-histories.zip'
            }
          >
            <Download /> {t('全電池機の履歴', 'All pack histories')} ZIP
          </a>
        )}
        <a download href="./examples/volume/survey.zip" data-grid-archive>
          <Download />
          {t('検査全件', 'Survey')} ZIP
        </a>
      </div>
      <p className="vb-survey-note">
        {t(
          '24分割の推定形状と192分割時の体積を比較。上の低Re計算とは格子・条件が異なります。',
          'Volume compares the 24-cell approximation to a 192-cell sample. The low-Re run above uses a different grid and conditions.',
        )}
      </p>
    </div>
  )
}
