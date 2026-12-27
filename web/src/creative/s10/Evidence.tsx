import { ArrowUpRight, Download } from 'lucide-react'
import { type Panel, show, sci, pct, readings } from './data'

function spread(a: number | undefined, b: number | undefined) {
  return a == null || b == null ? '—' : show(Math.abs(a - b), 4) + ' Hz'
}
export function Evidence({ p, app }: { p: Panel; app: string }) {
  const { t, c, data, row, run, design, gauge } = p
  const g = c.view === 'ground'
  const r = run.branches.roots[c.mode]
  const file = g ? 's10-modes.zip' : 's10-' + design.tag + '.zip'
  const repo = 'https://github.com/muratataturo/' + app
  const paper = 'https://doi.org/10.2514/1.J066240'
  const src = 'https://doi.org/10.5281/zenodo.19114860'
  const cli =
    'python -m ' +
    app.toLowerCase() +
    '.creative.volume.s10 s10-result ' +
    (g
      ? '--ground --configuration ' +
        c.side +
        ' --spar-mm ' +
        gauge.sparMm +
        ' --modes ' +
        gauge.hz.length
      : '--case ' + row.id + ' --spar-mm ' + design.sparMm + ' --response')
  return (
    <>
      <details className="s10-audit">
        <summary>{t('計算条件・誤差・再現手順', 'Model, checks and reproduction')}</summary>
        <div className="s10-audit-grid">
          <div>
            <h4>{t('実験の読み方', 'Test record')}</h4>
            {g ? (
              <>
                <p>
                  {t(
                    '翼端の計測器を前縁側と後縁側に取り付けた2構成です。計測した上下振幅の32点を同じ重みで比べています。',
                    'Two installations of the tip instrumentation, near the leading and trailing edges. All 32 measured vertical amplitudes have equal weight.',
                  )}
                </p>
                <dl>
                  <dt>{t('位置補正の最大距離', 'Largest offset')}</dt>
                  <dd>{show(Math.max(...gauge.distanceM) * 1000)} mm</dd>
                  <dt>{t('固有値の最大相対残差', 'Largest modal residual')}</dt>
                  <dd>{sci(Math.max(...gauge.residual))}</dd>
                </dl>
              </>
            ) : (
              <>
                <p>
                  {t(
                    'ワイヤで翼を引いていない試験の記録から平均動圧と平均迎角を取り出しました。翼端の計測値は著者が図に掲載した座標です。',
                    'Mean pressure and incidence come from static runs without the pull wire. Tip data come from the authors’ figure coordinates.',
                  )}
                </p>
                <dl>
                  <dt>Run</dt>
                  <dd>{row.run} · TE</dd>
                  <dt>{t('実際の迎角', 'Mean incidence')}</dt>
                  <dd>{show(row.alphaDeg, 4)}°</dd>
                  <dt>{t('風速', 'Speed')}</dt>
                  <dd>{show(row.speedMps, 3)} m/s</dd>
                  <dt>{t('動圧の標準偏差', 'Pressure SD')}</dt>
                  <dd>{show(row.qStdPa)} Pa</dd>
                  <dt>{t('ひずみの欠測なし', 'Complete strain channels')}</dt>
                  <dd>{readings(row)} / 30</dd>
                  <dt>{t('カメラの有効軌跡', 'Valid camera tracks')}</dt>
                  <dd>{row.cameraTracks}</dd>
                  <dt>{t('全フレームで有効', 'Complete tracks')}</dt>
                  <dd>
                    {row.completeTracks} / {row.cameraTracks}
                  </dd>
                  <dt>{t('カメラのフレーム数', 'Camera frames')}</dt>
                  <dd>{row.frames}</dd>
                </dl>
              </>
            )}
          </div>
          <div>
            <h4>{t('大変形と空気力', 'Large motion and loading')}</h4>
            <p>
              {t(
                '6,975節点、シェル6,878枚、はり971本。剛体結合と翼根の固定を適用し39,798自由度を解きます。',
                '6,975 nodes, 6,878 shells and 971 beams. Rigid links and a clamped root leave 39,798 independent DOFs.',
              )}
            </p>
            {!g && (
              <>
                <p>
                  {t(
                    '空力格子を翼の変形に追従させ、同じ補間の転置で荷重を戻します。桁の応力は面のひずみから推定します。',
                    'The lattice follows the wing. Its transposed kinematic map transfers loads. Stress is estimated from face strains.',
                  )}
                </p>
                <dl>
                  <dt>{t('たわみ比', 'Tip ratio')} · 24 × 4</dt>
                  <dd>{pct(run.coarseTip, 3)}</dd>
                  <dt>{t('たわみ比', 'Tip ratio')} · 60 × 10</dt>
                  <dd>{pct(run.tipRatio, 3)}</dd>
                  <dt>{t('反復回数', 'Iterations')}</dt>
                  <dd>
                    {run.iterationsCoarse} + {run.iterations}
                  </dd>
                  <dt>{t('負のピボット', 'Negative pivots')}</dt>
                  <dd>{run.negatives}</dd>
                  <dt>{t('力のつり合い誤差', 'Force imbalance')}</dt>
                  <dd>{sci(run.forceError)}</dd>
                  <dt>{t('モーメント誤差', 'Moment imbalance')}</dt>
                  <dd>{sci(run.momentError)}</dd>
                  <dt>{t('貫通速度の残差', 'Normal flow residual')}</dt>
                  <dd>{sci(run.noPenetration)}</dd>
                </dl>
              </>
            )}
          </div>
          <div>
            <h4>{t('振動数を確かめる', 'Frequency checks')}</h4>
            {g ? (
              <p>
                {t(
                  '無荷重の剛性行列と整合質量行列から固有振動数とモードを求め、前縁・後縁それぞれの実験と照合します。',
                  'The dry eigenproblem uses the unloaded stiffness and consistent mass. Each mass location has its own experimental reference.',
                )}
              </p>
            ) : (
              <p>
                {t(
                  '変形後のつり合い点で構造と非定常空気力を線形化し、24モードのp–k法で各振動数を追跡します。固定した後流形状と構造減衰ゼロを仮定します。',
                  'Linear perturbations of the deflected structure and unsteady vortex lattice. The p–k analysis retains 24 modes with fixed wake geometry and no structural damping.',
                )}
              </p>
            )}
            {!g && (
              <dl>
                <dt>
                  {t('構造のみ', 'Structural')} · {c.mode + 1}
                </dt>
                <dd>{show(run.structuralHz[c.mode], 3)} Hz</dd>
                <dt>
                  {t('連成時', 'Coupled')} · {c.mode + 1}
                </dt>
                <dd>{show(r?.[0], 3)} Hz</dd>
                <dt>{t('連成の相対残差', 'Direct residual')}</dt>
                <dd>{r ? sci(r[2]) : '—'}</dd>
                {run.branches.fewerModes && (
                  <>
                    <dt>{t('12 ↔ 24モードの差', '12 ↔ 24 modes')}</dt>
                    <dd>{spread(run.branches.fewerModes[c.mode]?.[0], r?.[0])}</dd>
                  </>
                )}
                {run.branches.longWake && (
                  <>
                    <dt>{t('後流32 ↔ 64翼弦長の差', '32 ↔ 64 chord wake')}</dt>
                    <dd>{spread(run.branches.longWake[c.mode]?.[0], r?.[0])}</dd>
                  </>
                )}
              </dl>
            )}
            {!g && (
              <p>
                {t(
                  '局所的な応答の推定です。フラッター限界や失速後の振動を予測する用途には使えません。',
                  'These are local response estimates. Flutter clearance and post-stall motion are outside the model.',
                )}
              </p>
            )}
          </div>
        </div>
        <p>
          {t('Pythonで再現', 'Recompute with Python')} ·{' '}
          <a href={repo + '/tree/v1.12.0/examples/s10'}>
            {t('導入手順と計算式', 'Setup and equations')}
          </a>
        </p>
        <code>{cli}</code>
        <p>
          {t(
            '全35条件の基準翼で、96パネルと600パネルの最大たわみ差は半翼幅の',
            'For the reference gauge, the largest difference between 96 and 600 panels is ',
          )}
          {pct(data.errors.grid.max, 3)}
          {t(
            'です。試験条件を外れた設計や実機の安全を保証するものではありません。',
            ' of the semi-span. These results do not establish flight safety.',
          )}
        </p>
      </details>
      <div className="s10-files">
        <a href="./s10/comparison.csv" download>
          <Download size={14} />
          {t('設計と計算結果', 'All cases')} CSV
        </a>
        <a href={'./s10/measurements.json'} download>
          <Download size={14} />
          {t('計測データ', 'Observations')} JSON
        </a>
        <a href={repo + '/releases/download/v1.12.0/' + file}>
          <Download size={14} />
          {g ? t('振動モード', 'Mode shapes') : show(design.sparMm) + ' mm'} · VTK
        </a>
        {c.view === 'design' && (
          <>
            <a href="./s10/pressure.csv" download>
              <Download size={14} />
              {t('動圧と減衰', 'Pressure scans')} CSV
            </a>
            <a href={repo + '/releases/download/v1.12.0/s10-pressure.zip'}>
              <Download size={14} />
              {t('探索の全計算', 'Scan states')} ZIP
            </a>
          </>
        )}
        <a href={paper}>
          {t('論文', 'Paper')} <ArrowUpRight size={14} />
        </a>
      </div>
      <p className="s10-credit">
        {t('出典と加工', 'Data and derivatives')} ·{' '}
        <a href={src}>B. Revivo &amp; D. Raveh, Technion (2026)</a> ·{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.{' '}
        {t(
          '試験データを集計し、著者のモデルから本プロジェクトで再計算しました。',
          'Test records summarized and simulations computed here using the published decks.',
        )}{' '}
        <a href="./s10/DATA.txt">{t('利用条件', 'Attribution')}</a>
      </p>
    </>
  )
}
