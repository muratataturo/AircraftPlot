import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useArtifact } from '../artifacts'
import { Scene, initial } from '../WeightView'
import { colors, type Point } from '../volume/surface'
import type { T } from '../types'
import { coordinates, loadValues, display, exportFields } from './fields'
import { quantities, gains, unit, type Quantity, type Local, type Case } from './model'

export type View = { field: Quantity; gain: number; half: boolean }
export function MapView({
  item,
  index,
  t,
  local,
  view,
  setView,
}: {
  item: Case
  index: number
  t: T
  local?: Local
  view: View
  setView: (v: View) => void
}) {
  const pos = item.positions[index]
  const record = item.records[index]
  const g = useArtifact('placement', item.geometry)
  const f = useArtifact('placement', record.field)
  const shape = useMemo(
    () =>
      local?.shape ?? (g.bytes && item.geometry ? coordinates(g.bytes, item.geometry) : undefined),
    [local?.shape, g.bytes, item.geometry],
  )
  const live = local?.values[index]
  const data = useMemo(
    () => live ?? (f.bytes && shape ? loadValues(f.bytes, shape) : undefined),
    [live, f.bytes, shape],
  )
  const { field, gain, half } = view
  const mesh = useMemo(
    () => (shape && data ? display(shape, data, field, half) : undefined),
    [shape, data, field, half],
  )
  const [camera, set] = useState({ ...initial, yaw: -36, pitch: 32 })
  const [edges, grid] = useState(false)
  const [spots, marks] = useState(true)
  const map = useMemo(
    () => ({
      cgX: pos.cgX,
      cgY: record.lift.points[pos.selected].cgY,
      cgZ: pos.cgZ,
      cgShiftM: pos.cgShiftM,
      contact: [pos.contactXM, pos.contactYM, pos.contactZM] as Point,
    }),
    [pos, record],
  )
  const label: Record<Quantity, string> = {
    temperature: t('機体温度', 'Solid temperature'),
    stress: t('内部応力', 'Solid stress'),
    movement: t('変位', 'Displacement'),
    membrane: t('外板応力', 'Skin stress'),
    pressure: t('圧力係数', 'Pressure'),
    mass: t('電池の質量分布', 'Pack mass'),
  }
  const suffix = item.key + '-station-' + index
  const caption =
    field === 'movement'
      ? t('変位の大きさ', 'Displacement magnitude')
      : field === 'pressure'
        ? t('機体表面の圧力係数', 'Surface pressure coefficient')
        : field === 'mass'
          ? t('1節点あたりの電池質量', 'Battery mass per node')
          : field === 'temperature'
            ? t('巡航終了時の節点温度', 'End-of-cruise nodal temperature')
            : field === 'stress'
              ? t('各四面体のミーゼス応力', 'Von Mises stress per tetrahedron')
              : t('外板のミーゼス応力', 'Membrane von Mises stress')
  const valueUnit = unit(field)
  return (
    <div className="pl-map">
      <div className="pl-channels" role="group" aria-label={t('表示する物理量', 'Quantity')}>
        {quantities.map((k) => (
          <button
            key={k}
            data-place-field={k}
            aria-pressed={field === k}
            onClick={() => setView({ ...view, field: k })}
          >
            {label[k]}
          </button>
        ))}
      </div>
      {!shape || !data || !mesh ? (
        <div role="status" className="pl-loading">
          {g.error || f.error ? (
            <button
              data-place-retry
              onClick={() => {
                g.retry()
                f.retry()
              }}
            >
              {t('3Dデータを再読込', 'Retry 3D fields')}
            </button>
          ) : (
            t('節点と要素を照合中…', 'Checking mesh and fields…')
          )}
        </div>
      ) : (
        <>
          <Scene
            t={t}
            kind={field}
            gain={gain}
            mesh={edges}
            cg={spots}
            camera={camera}
            set={set}
            label={caption}
            unit={valueUnit}
            point={map}
            field={mesh}
            scale={mesh.range}
          />
          <div className="bal-legend" data-place-range>
            <span>{+mesh.range[0].toPrecision(4)}</span>
            <i
              style={{
                background:
                  'linear-gradient(90deg,' +
                  colors[field === 'mass' ? 'movement' : field].join(',') +
                  ')',
              }}
            />
            <span>
              {+mesh.range[1].toPrecision(4)} {valueUnit}
            </span>
          </div>
        </>
      )}
      <div className="pl-controls">
        <label>
          {t('変形', 'Deformation')}
          <select
            aria-label={t('変形倍率', 'Displacement scale')}
            data-place-gain
            value={gain}
            onChange={(e) => setView({ ...view, gain: +e.target.value })}
          >
            {gains.map((v) => (
              <option key={v} value={v}>
                {v ? v + '×' : t('変形前', 'Off')}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            data-place-cut
            checked={field !== 'pressure' && half}
            disabled={field === 'pressure'}
            onChange={(e) => setView({ ...view, half: e.target.checked })}
          />
          {t('半分を表示', 'Cutaway')}
        </label>
        <label>
          <input
            type="checkbox"
            data-place-edges
            checked={edges}
            onChange={(e) => grid(e.target.checked)}
          />
          {t('格子', 'Edges')}
        </label>
        <label>
          <input type="checkbox" checked={spots} onChange={(e) => marks(e.target.checked)} />
          {t('位置', 'Markers')}
        </label>
      </div>
      {spots && (
        <div className="pl-symbols">
          <span>
            <i />
            {t('機体重心', 'Aircraft CG')} {pos.cgX.toFixed(3)} m
          </span>
          <span>
            <i />
            {t('電池質量の中心', 'Battery centroid')} {pos.contactXM.toFixed(3)} m
          </span>
        </div>
      )}
      <p>
        {caption} ·{' '}
        {t(
          '色の範囲は表示部分に合わせて変わります。位置マーカーは実寸の座標です。',
          'Scale follows the visible faces. Markers use unscaled positions.',
        )}
        {field === 'mass' &&
          t('質量の配分は節点の間隔で変わります。', ' Nodal masses depend on mesh spacing.')}
      </p>
      {shape && data && (
        <div className="pl-controls pl-download">
          {[false, true].map((wall) => (
            <button
              key={String(wall)}
              data-place-vtk={wall ? 'skin' : 'solid'}
              onClick={() => exportFields(suffix, shape, data, wall)}
            >
              <Download />
              {wall ? t('外板', 'Skin') : t('内部', 'Volume')} VTK
            </button>
          ))}
          <small>
            {shape.nodes.toLocaleString('en-US')} {t('節点', 'nodes')} ·{' '}
            {shape.elements.toLocaleString('en-US')} TET4
          </small>
        </div>
      )}
    </div>
  )
}
