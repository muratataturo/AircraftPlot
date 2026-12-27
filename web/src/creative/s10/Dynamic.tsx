import { useMemo } from 'react'
import { ArrowUpRight, Download } from 'lucide-react'
import { useArtifact } from '../artifacts'
import manifest from '../../generated/s10-index.json'
import { show, sci } from './data'
import type { Props, Records, WithRecords } from './motionData'
import { Instruments } from './Instruments'
import { Playback } from './Playback'
import { Crossings } from './Crossings'
import { Plot, evenly } from './Plots'
import type { Phasors } from './motionData'

export function Figures({ items }: { items: [string, string][] }) {
  return (
    <dl className="s10-numbers">
      {items.map(([name, value], i) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd data-s10-number={i}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function ClipPlayer(p: WithRecords) {
  const { t, data, c, set } = p
  const mode = c.match
  const { clip } = data
  const capture = useArtifact('s10', clip.field)
  const read = useMemo(
    () => (capture.bytes ? new Float32Array(capture.bytes) : null),
    [capture.bytes],
  )
  const sync = clip.synchronized
  const n = clip.repeatedEdges.filter((k) => k === 0).length
  return (
    <div data-s10-capture>
      <p className="s10-lead">
        {t(
          '翼根迎角10°の風洞で振動が続いた区間です。32点の動きと翼端迎角を同じ時刻で再生できます。',
          'A sustained oscillation at 10° root incidence. Play the 32 optical tracks and the published tip angle on the same clock.',
        )}
      </p>
      <Figures
        items={[
          [t('平均風速（著者の換算）', 'Mean speed, analyzed'), show(clip.meanSpeedMps) + ' m/s'],
          [t('翼端迎角の主ピーク', 'Tip angle peak'), show(clip.peakHz, 3) + ' Hz'],
          [
            t('翼端迎角の最小〜最大', 'Tip angle range'),
            show(clip.extentDeg[0], 1) + '° – ' + show(clip.extentDeg[1], 1) + '°',
          ],
          [
            t('標本数 / 毎秒', 'Frames / rate'),
            clip.frameCount.toLocaleString('en-US') + ' / ' + clip.rateHz + ' Hz',
          ],
        ]}
      />
      {read ? (
        <Playback {...p} clip={clip} values={read} />
      ) : (
        <div role="status" className="s10-loading">
          {capture.error ? (
            <button data-s10-retry onClick={capture.retry}>
              {t('動きの記録を再取得', 'Retry motion data')}
            </button>
          ) : (
            t('計測点を確認中…', 'Verifying marker data…')
          )}
        </div>
      )}
      <div className="s10-inset">
        <div>
          <h3>{t('記録と解析の振動形は似ている？', 'How well do the shapes agree?')}</h3>
          <p className="s10-note">
            {t(
              '翼端迎角の主ピークで、振幅と位相の分布を比較します。MACは1に近いほど振動形が似ています。地上試験の実測と、風を受けてたわんだ翼の線形化モデルをそれぞれ比較対象にしています。',
              'Complex MAC compares phase and amplitude patterns at the strongest tip-angle peak. Values close to one indicate similar shapes. Columns compare the recording with a dry ground test and with local aeroelastic modes.',
            )}
          </p>
          <p className="s10-note">
            {t(
              '固定の1点を除く31点と、直前と同じ座標が一度も続かない',
              'We use 31 moving markers and repeat the comparison with ',
            )}
            {n}
            {t('点の両方で比較します。', ' markers without repeated positions.')}
          </p>
          <p className="s10-note">
            {t('解析の入力', 'Model inputs')} · LE · {show(clip.baseState.angleDeg, 3)}° ·{' '}
            {show(clip.baseState.qPa, 1)} Pa
          </p>
        </div>
        <div className="s10-table-wrap">
          <table className="s10-table" data-s10-correlations>
            <thead>
              <tr>
                <th>{t('次数', 'Mode')}</th>
                <th>{t('地上 MAC', 'Dry MAC')}</th>
                <th>{t('連成 Hz', 'Coupled Hz')}</th>
                <th>MAC · 31</th>
                <th>MAC · {n}</th>
              </tr>
            </thead>
            <tbody>
              {clip.scores.map((m, k) => (
                <tr key={k} data-current={k === mode || undefined}>
                  <th>
                    <button
                      data-s10-match={k + 1}
                      aria-pressed={k === mode}
                      disabled={!m}
                      onClick={() => set({ match: k })}
                    >
                      {k + 1}
                    </button>
                  </th>
                  <td>{show(clip.gvtMac[k], 3)}</td>
                  <td>{show(m?.hz)}</td>
                  <td>{show(m?.mac, 3)}</td>
                  <td>{show(m?.cleanMac, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="s10-note">
            {t(
              '翼端にある安全装置の仕様が異なります。解析で振動の持続や振幅を予測したものではありません。',
              'The release device differs from the nominal LE deck. A linearized mode cannot predict the amplitude or persistence of this oscillation.',
            )}
          </p>
        </div>
      </div>
      <div className="s10-inset s10-phasors">
        {[0, 1].map((i) => {
          const points = (a: Phasors) =>
            a.map((q, j) => ({ id: String(j), x: j + 1, y: q?.[i] ?? null }))
          const curve = clip.shapes.modes[mode]
          if (!curve) return null
          const component = i === 0 ? t('同相成分', 'Real part') : t('直交成分', 'Imaginary part')
          const label = t('計測点番号', 'Marker number')
          const yRange = evenly(-1, 1, 4)
          return (
            <div key={i}>
              <h3>{component}</h3>
              <Plot
                x={{ lo: 0, hi: 33, ticks: [1, 8, 16, 24, 32] }}
                y={yRange}
                label={label}
                desc={component}
                rows={[
                  {
                    values: points(curve),
                    label: t('連成解析', 'Coupled') + ' ' + (mode + 1),
                    color: '#006975',
                    only: true,
                  },
                  {
                    values: points(clip.shapes.measured),
                    label: t('実測', 'Measured'),
                    color: '#b0510c',
                    dots: true,
                    only: true,
                  },
                ]}
                id={String(c.point)}
                choose={(s) => set({ point: Number(s) })}
              />
              <div className="s10-reading">
                <span>
                  {label}
                  <b>M{String(c.point + 1).padStart(2, '0')}</b>
                </span>
                <span>
                  {t('実測', 'Measured')}
                  <b>{show(clip.shapes.measured[c.point]?.[i], 3)}</b>
                </span>
                <span>
                  {t('連成解析', 'Coupled')}
                  <b>{show(curve[c.point]?.[i], 3)}</b>
                </span>
              </div>
            </div>
          )
        })}
      </div>
      <p className="s10-note">
        {t(
          '表の次数を選ぶと、翼端迎角を基準に上下変位の複素振幅を表示します。実測の最大振幅を1にそろえ、解析値は全点共通の複素係数で最小二乗近似しました。',
          'Select a mode in the table to compare vertical motion relative to tip-angle phase. The largest measured amplitude is normalized to one. One least-squares complex scale aligns each model with all valid points.',
        )}
      </p>
      <details className="s10-audit">
        <summary>
          {t('試験を特定した手順と座標系', 'How the recording was identified and aligned')}
        </summary>
        {sync && (
          <p data-s10-synced>
            Run {sync.run} · {show(sync.time0S, 4)} – {show(sync.time1S, 4)} s.{' '}
            {t('風速チャンネルの平均は', 'Raw velocity mean ')}
            {show(sync.rawSpeedMps)} m/s.{' '}
            {t(
              '加工済みの風速は、動圧を',
              'The analyzed speed follows the pressure conversion with ',
            )}
            {show(sync.conversionDensity)} kg/m³{t(' で風速に換算した値と一致します。', '.')}{' '}
            {t(
              '全フレームで点の順序と各点の一定オフセットだけを補正しました。座標の最大差',
              'Reordering and one constant translation per marker align all frames. Largest coordinate difference',
            )}
            {' ' + sci(sync.maxCameraDifferenceM)} m.
          </p>
        )}
        <p>
          {t(
            '試験4307は元ファイルにTE、実験一覧と加工データにはLEと記載されています。後者を採用し、基準翼のLEモデルで計算しました。光学座標を公称10°戻し、翼根3点の中心を合わせ、翼弦位置と半径から地上試験の点と一対一に対応付けています。',
            'Run 4307 carries a TE label in the raw file, while the workbook and analyzed file indicate LE. We use the nominal LE model. To infer marker pairs, we undo the nominal 10° rotation, align three root centroids and assign by chord position and radial distance.',
          )}
        </p>
        <p>
          {t('地上試験への対応付けの最大距離', 'Largest matching distance to ground markers')}{' '}
          {show(Math.max(...clip.distanceM) * 1000)} mm.{' '}
          {t(
            '比較には翼根座標系の上下成分を用います。',
            'Shape comparisons use the root-frame vertical component.',
          )}
        </p>
      </details>
    </div>
  )
}

export default function Dynamic(p: Props) {
  const { t, c, app } = p
  const source = useArtifact('s10', manifest.motion)
  const data = useMemo(
    () => (source.bytes ? (JSON.parse(new TextDecoder().decode(source.bytes)) as Records) : null),
    [source.bytes],
  )
  const recording = c.view === 'motion'
  const url = 'https://github.com/muratataturo/' + app
  return !data ? (
    <div className="s10-loading" role="status">
      {source.error ? (
        <button data-s10-retry onClick={source.retry}>
          {t('試験を再取得', 'Retry records')}
        </button>
      ) : (
        t('実験記録を照合中…', 'Verifying experiment records…')
      )}
    </div>
  ) : (
    <>
      {c.view === 'signals' ? (
        <Instruments {...p} data={data} />
      ) : recording ? (
        <ClipPlayer {...p} data={data} />
      ) : (
        <Crossings {...p} data={data} />
      )}
      <div className="s10-files">
        <a download href="./s10/motion.csv">
          <Download size={14} />
          {t('2,972コマの座標', '2,972 frames')} CSV
        </a>
        <a download href="./s10/crossings.csv">
          <Download size={14} />
          {t('フラッター11試験', '11 flutter tests')} CSV
        </a>
        <a href={url + '/releases/download/v1.12.0/s10-dynamics.zip'}>
          <Download size={14} />
          {t('振動形と解析履歴', 'Modes and traces')} ZIP
        </a>
        <a href={url + '/tree/v1.12.0/examples/s10'}>
          {t('計算法と検証', 'Model and checks')}
          <ArrowUpRight size={15} />
        </a>
      </div>
      <p className="s10-credit">
        {t('原著', 'Source')} ·{' '}
        <a href="https://doi.org/10.2514/1.J066240">Revivo &amp; Raveh (2026)</a> ·{' '}
        <a href="https://doi.org/10.5281/zenodo.19114860">Technion · Zenodo</a> ·{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.{' '}
        {t(
          '実測データを集計し、公開モデルを使って本プロジェクトで独自に解析しました。',
          'Data reprocessed and numerical analysis performed here using the published model.',
        )}{' '}
        <a href="./s10/MOTION.txt">{t('出典と加工', 'Attribution')}</a>
      </p>
    </>
  )
}
