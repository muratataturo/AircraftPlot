import { useMemo } from 'react'
import type { T } from '../types'
import { useArtifact } from '../artifacts'
import indexFile from '../../generated/s10-index.json'
import {
  keys,
  angles,
  nominal,
  pct,
  show,
  signed,
  type Panel,
  type State,
  type Study,
  type Change,
} from './data'
import { Wing } from './Wing'
import { pair, type Optical } from './tracks3d'
import { OpticalChecks, OpticalSummary } from './Optical'
import { Comparison, WindChartTabs, Tracks, Spectrum, Gauges, Markers, Note, Growth } from './Plots'
import { Design } from './Design'
import { Evidence } from './Evidence'

type Props = { app: string; t: T; c: State; set: Change }

function Inputs({ data, row, gauge, c, set, t }: Panel) {
  const ground = c.view === 'ground',
    vibration = c.view === 'vibration'
  const records = data.observations.cases
  return (
    <div className="s10-inputs">
      {ground ? (
        <>
          <div className="s10-knob">
            <span>{t('翼端の重り', 'Tip instruments')}</span>
            <div className="s10-choice">
              {(['LE', 'TE'] as const).map((side) => (
                <button
                  key={side}
                  data-s10-side={side}
                  onClick={() => set({ side })}
                  aria-pressed={c.side === side}
                >
                  {side === 'LE' ? t('前縁側', 'Leading edge') : t('後縁側', 'Trailing edge')}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="s10-knob">
            <span>{t('翼根迎角', 'Root angle')}</span>
            <div className="s10-choice" role="group" aria-label={t('公称迎角', 'Nominal angle')}>
              {angles.map((a) => (
                <button
                  key={a}
                  data-s10-angle={a}
                  aria-pressed={row.nominalDeg === a}
                  onClick={() =>
                    set({ id: 'a' + a + '-v' + Math.min(row.nominalMps, a === 10 ? 60 : 70) })
                  }
                >
                  {a}°
                </button>
              ))}
            </div>
          </div>
          <div className="s10-knob">
            <span>{t('風速', 'Speed')} (m/s)</span>
            <div className="s10-choice" role="group" aria-label={t('公称風速', 'Nominal speed')}>
              {keys(row.nominalDeg).map((id) => {
                const r = records.find((x) => x.id === id)!
                return (
                  <button
                    key={id}
                    data-s10-speed={r.nominalMps}
                    aria-pressed={row.id === id}
                    onClick={() => set({ id })}
                  >
                    {r.nominalMps}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
      {(ground || vibration) && (
        <label className="s10-knob">
          <span>{t('桁厚', 'Spar')}</span>
          <select
            value={gauge.sparMm}
            data-s10-thickness
            onChange={(e) => set({ thickness: Number(e.target.value) })}
          >
            {data.designs.map((d) => (
              <option key={d.tag} value={d.sparMm}>
                {show(d.sparMm)} mm {d.sparMm === nominal ? t('· 基準', '· Test') : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {(ground || vibration) && (
        <div className="s10-knob">
          <span>{t('振動モード', 'Mode')}</span>
          <div className="s10-choice" role="group" aria-label={t('振動モード', 'Mode')}>
            {[0, 1, 2].map((i) => (
              <button
                key={i}
                data-s10-mode={i + 1}
                aria-pressed={i === c.mode}
                onClick={() => set({ mode: i })}
              >
                {i + 1}
                {t('次', '')}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Numbers({ p }: { p: Panel }) {
  const { row, c, t, run, gauge, design } = p
  const mode = c.mode
  const wet = run.branches.roots[mode]?.[0]
  const xl = run.spar.axialMicro
  const test = t('基準翼の実測', 'Test wing')
  const items: [string, string][] =
    c.view === 'ground'
      ? [
          [test, show(gauge.measuredHz[mode]) + ' Hz'],
          [t('FEMの振動数', 'FE frequency'), show(gauge.hz[mode]) + ' Hz'],
          ['MAC · ' + t('全32点', 'All 32'), show(gauge.mac[mode][mode], 3)],
          [
            'MAC · ' + t('15 mm以内の', '≤15 mm · ') + gauge.nearCount + t('点', ''),
            show(gauge.mac15mm[mode][mode], 3),
          ],
        ]
      : c.view === 'strain'
        ? [
            [
              t('有効な測定値', 'Valid samples'),
              row.strainSamples.reduce((a, v) => a + v, 0).toLocaleString('en-US'),
            ],
            [t('桁の最大絶対ひずみ', 'Peak |strain|'), show(Math.abs(xl.value), 0) + ' µε'],
            [
              t('最大相当応力の推定', 'Peak stress proxy'),
              show(run.spar.misesMPa.value, 1) + ' MPa',
            ],
            [
              t('翼根の曲げモーメント', 'Root bending moment'),
              show(Math.abs(run.rootNm[0])) + ' N·m',
            ],
          ]
        : c.view === 'vibration'
          ? [
              [t('実測風速', 'Measured speed'), show(row.speedMps, 1) + ' m/s'],
              [t('構造のみ', 'Preloaded FEM'), show(run.structuralHz[mode]) + ' Hz'],
              [t('連成時', 'Coupled'), wet == null ? '—' : show(wet) + ' Hz'],
              [
                t('公表振動数', 'Published'),
                row.frequenciesHz[mode] === null ? '—' : show(row.frequenciesHz[mode]) + ' Hz',
              ],
            ]
          : c.view === 'design'
            ? [
                [t('選択した桁厚', 'Selected gauge'), show(design.sparMm) + ' mm'],
                [t('翼の質量', 'Wing mass'), show(design.kg * 1000, 1) + ' g'],
                [t('この条件のたわみ比', 'Tip motion here'), pct(run.tipRatio)],
                [
                  t('この条件の相当応力', 'Stress proxy here'),
                  show(run.spar.misesMPa.value, 1) + ' MPa',
                ],
              ]
            : [
                [t('実測たわみ比', 'Measured tip'), pct(row.tipRatio)],
                [t('解析たわみ比', 'Predicted tip'), pct(run.tipRatio)],
                [
                  t('たわみの差', 'Difference'),
                  signed(100 * (run.tipRatio - row.tipRatio)) + ' pt',
                ],
                [t('揚力係数', 'Lift coefficient') + ' CL', show(run.cl, 3)],
              ]
  return (
    <dl className="s10-numbers">
      {items.map(([k, v], i) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd data-s10-number={i}>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Workspace({ app, t, c, set, data }: Props & { data: Study }) {
  const pick = (m: number) => set({ marker: m })
  const ground = c.view === 'ground',
    designing = c.view === 'design',
    motion = c.view === 'vibration'
  const index = Math.max(
    0,
    data.observations.cases.findIndex((r) => r.id === c.id),
  )
  const row = data.observations.cases[index]
  const mm = ground || designing || motion ? c.thickness : nominal
  const i = data.designs.findIndex((d) => d.sparMm === mm)
  const design = data.designs[i],
    run = design.wind[index]
  const gauge = data.ground[ground ? c.side : 'TE'].gauges[i]
  const p: Panel = { t, data, c, set, row, design, run, gauge, index }
  const markers = c.view === 'wind' && c.chart === 'markers'
  const lookup = useArtifact('s10', markers ? indexFile.optical : undefined)
  const optical = useMemo(
    () => (lookup.bytes ? (JSON.parse(new TextDecoder().decode(lookup.bytes)) as Optical) : null),
    [lookup.bytes],
  )
  const opt = markers && optical ? pair(optical, p) : undefined
  const marker = opt?.active.i ?? c.marker
  if (c.view === 'onset' || c.view === 'motion' || c.view === 'signals') return null
  const desc = {
    wind: t(
      '迎角と風速を選んで、翼端のたわみと迎角を風洞の測定値と比べます。',
      'Select nominal conditions to compare wing deflection and tip incidence with a tunnel test.',
    ),
    ground: t(
      '風のない地上振動試験。MACは振動形の一致度で、1に近いほど似ています。',
      'Ground test without airflow. MAC compares mode shapes, with 1 indicating perfect agreement.',
    ),
    vibration: t(
      'たわんだ状態からの微小振動を、風洞試験で公表された振動数と比べます。',
      'Small vibrations about each deflected shape, compared with frequencies reported from the tunnel.',
    ),
    strain: t(
      '30本のひずみ記録を、主桁の有限要素から求めた分布と見比べます。',
      'Compare 30 strain channels with the strain distribution recovered on the main spar.',
    ),
    design: t(
      '実験した2.25 mmの基準翼に加え、桁厚を変えた6案を35条件で計算しました。上限と下限を変えると、適合した候補から最も軽い翼を選びます。',
      'The 2.25 mm test wing and six numerical variants, each solved for 35 loads. Adjust limits to find the lightest passing wing.',
    ),
  }[c.view]
  return (
    <div data-s10-loaded={row.id}>
      <p className="s10-lead">{desc}</p>
      <Inputs {...p} />
      {(ground || motion) && mm !== nominal ? (
        <p className="s10-caution">
          {t(
            '計測値は2.25 mmの基準翼です。変更後の桁厚は設計試算です。',
            'Measurements refer to the 2.25 mm test wing. Other gauges are numerical design variants.',
          )}
        </p>
      ) : null}
      <Numbers p={p} />
      <div className={'s10-grid' + (designing ? ' s10-design-view' : '')}>
        <div>
          <Wing {...p} marker={marker} pick={pick} opt={opt} />
          {opt && <OpticalChecks {...{ p, opt }} />}
          {!ground && (
            <p className="s10-run" data-s10-record>
              Run {row.run} · {t('実測平均', 'Test means')} {show(row.alphaDeg, 3)}° /{' '}
              {show(row.speedMps, 2)} m/s / {show(row.qPa, 1)} Pa
            </p>
          )}
          {c.view === 'vibration' && <Spectrum {...p} />}
        </div>
        <div className="s10-info">
          {c.view === 'wind' && (
            <>
              <WindChartTabs p={p} />
              {!markers ? (
                <Comparison {...p} />
              ) : opt ? (
                <OpticalSummary {...{ p, opt }} />
              ) : (
                <div role="status" className="s10-loading">
                  {lookup.error ? (
                    <button data-s10-retry onClick={lookup.retry}>
                      {t('計測点を再取得', 'Retry optical data')}
                    </button>
                  ) : (
                    t('カメラ位置を照合中…', 'Checking camera tracks…')
                  )}
                </div>
              )}
            </>
          )}
          {c.view === 'ground' && <Markers p={p} marker={marker} pick={pick} />}
          {c.view === 'vibration' && (
            <>
              <Tracks {...p} />
              <Growth {...p} />
            </>
          )}
          {c.view === 'strain' && <Gauges {...p} />}
          {designing && <Design {...p} />}
          {c.view === 'vibration' && (
            <p className="s10-caution">
              {t(
                '動圧ごとにその変形状態を起点として、構造の固有モードから連成振動を追跡します。測定値がない点には誤差をつけません。',
                'Each branch starts from the structural mode at its own deflected state. Missing observations are excluded from errors.',
              )}
            </p>
          )}
        </div>
      </div>
      {!ground && <Note t={t} />}
      <Evidence p={p} app={app} />
    </div>
  )
}
export default function Lab(props: Props) {
  const { t } = props
  const { bytes, error, retry } = useArtifact('s10', indexFile)
  const data = useMemo(
    () => (bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Study) : null),
    [bytes],
  )
  return data ? (
    <Workspace {...props} data={data} />
  ) : (
    <div role="status" className="s10-loading">
      {error ? (
        <button data-s10-retry onClick={retry}>
          {t('計算データを再取得', 'Retry study data')}
        </button>
      ) : (
        t('風洞のデータを照合中…', 'Verifying the test results…')
      )}
    </div>
  )
}
