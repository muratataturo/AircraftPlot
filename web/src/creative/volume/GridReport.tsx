import { Download } from 'lucide-react'
import { download } from '../../common'
import type { T } from '../types'
import type { Grid } from './euler'
import type { MeshReport } from './paired'

const count = (x: number) => x.toLocaleString('en-US')
export function GridReport({ t, grid, report: r }: { t: T; grid: Grid; report: MeshReport }) {
  const diff = (r.volumeDifferencePct > 0 ? '+' : '') + r.volumeDifferencePct.toFixed(1) + '%'
  const files: [string, () => Blob][] = [
    ['body.eg3', () => new Blob([grid.raw])],
    ['loads.stl', () => grid.stl!],
    ['loads.tet', () => grid.tet!],
    [
      'mesh.json',
      () => new Blob([JSON.stringify(r, null, 2) + '\n'], { type: 'application/json' }),
    ],
  ]
  return (
    <div className="el-mesh" data-paired-grid={r.resolution}>
      <div className="el-mesh-counts">
        {[
          [t('流体要素', 'Flow cells'), count(r.fluidCells)],
          [t('共有面', 'Wall faces'), count(r.skinFaces)],
          [t('構造要素', 'Solid cells'), count(r.solidCells)],
          [t('体積差', 'Volume shift'), diff],
        ].map(([k, x]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{x}</b>
          </div>
        ))}
      </div>
      <p>
        {t(
          '体積差は192分割の占有格子が基準です。薄い翼や隙間は形が変わるため、別の分割数でも計算し、抗力と変形の差を確認してください。',
          'Volume shift is relative to a 192-cell occupancy grid. Thin wings and gaps can change shape. Check drag and deformation at another resolution.',
        )}
      </p>
      <details className="el-audit">
        <summary>{t('格子を点検・保存', 'Inspect and save the mesh')}</summary>
        <dl>
          {[
            [t('表面付近の格子幅', 'Near-wall pitch'), r.pitchM.toPrecision(5) + ' m'],
            [t('遠方境界までの半幅', 'Farfield half-width'), r.halfWidthM.toPrecision(5) + ' m'],
            [
              t('最小要素品質・流体 / 構造', 'Min quality · air / solid'),
              r.fluidQualityMin.toFixed(4) + ' / ' + r.solidQualityMin.toFixed(4),
            ],
            [t('領域の体積収支誤差', 'Domain volume imbalance'), r.volumeError.toExponential(2)],
            [t('平滑化の回数', 'Smoothing passes'), String(r.smoothingSteps)],
            [
              t('構造体積 / 参照体積', 'Solid / reference volume'),
              r.solidVolumeM3.toPrecision(5) + ' / ' + r.referenceVolumeM3.toPrecision(5) + ' m³',
            ],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p>
          {t(
            '初期格子です。EG3・STL・TETをまとめて開くと、同じ格子でもう一度解析できます。',
            'These are the initial grids. Open the EG3, STL and TET together to repeat the analysis.',
          )}
        </p>
        <div className="el-outputs">
          {files.map(([name, blob]) => (
            <button
              key={name}
              type="button"
              data-mesh-file={name}
              onClick={() => download(blob(), name)}
            >
              <Download />
              {name}
            </button>
          ))}
        </div>
      </details>
    </div>
  )
}
