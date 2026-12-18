import { useMemo, useState, useRef } from 'react'
import { Download, RotateCcw } from 'lucide-react'
import { download } from '../../common'
import { beam_grid, vtk_text, type Grid } from '../../generated/engineering'
import { units } from './format'
import { Panel, Pick } from './Pieces'
import type { ViewProps, Beam } from './types'

type Pixel = { x: number; y: number; z: number; s: number }
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(x, lo))
const vect = (points: Pixel[]) => points.map((p) => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ')
const grey = [202, 215, 231]
function stressColor(r: number, shade = 1) {
  const high = r < 0 ? [31, 82, 202] : [208, 83, 25]
  const q = clamp(Math.abs(r), 0, 1)
  return 'rgb(' + grey.map((n, j) => Math.round((n + q * (high[j] - n)) * shade)).join(',') + ')'
}

function project(grid: Grid, angle: number, elevation: number, gain: number, maxStress: number) {
  const rad = Math.PI / 180
  const cos = Math.cos(angle * rad),
    sin = Math.sin(angle * rad),
    up = Math.sin(elevation * rad),
    down = Math.cos(elevation * rad)
  function turn(x: number, y: number, z: number, s: number): Pixel {
    const toward = x * sin - y * cos
    return {
      x: x * cos + y * sin,
      y: toward * up - z * down,
      z: toward * down + z * up,
      s: maxStress === 0 ? 0 : s / maxStress,
    }
  }
  const raw = grid.points.map(([x, y, z]) => turn(x, y, z, 0))
  const pts = grid.points.map(([x, y, z, u, v, w, stress]) =>
    turn(x + gain * u, y + gain * v, z + gain * w, stress),
  )
  const all = [...raw, ...pts]
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y)
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  const k = Math.min(650 / Math.max(right - left, 1e-9), 222 / Math.max(bottom - top, 1e-9))
  for (const p of all) {
    p.x = 350 + (p.x - 0.5 * (left + right)) * k
    p.y = 128 + (p.y - 0.5 * (bottom + top)) * k
  }
  const polys: { depth: number; points: string; color: string }[] = []
  const face = (corners: Pixel[], shade: number) => {
    const [a, b, c] = corners
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) >= 0) return
    polys.push({
      depth: corners.reduce((s, p) => s + p.z / 4, 0),
      points: vect(corners),
      color: stressColor(
        corners.reduce((s, p) => s + p.s / 4, 0),
        shade,
      ),
    })
  }
  function blend(a: Pixel, b: Pixel, q: number): Pixel {
    return {
      x: a.x + q * (b.x - a.x),
      y: a.y + q * (b.y - a.y),
      z: a.z + q * (b.z - a.z),
      s: a.s + q * (b.s - a.s),
    }
  }
  for (const cell of grid.cells) {
    const [a, b, c, d, e, f, g, h] = cell.map((i) => pts[i])
    // Recover the linear through-depth stress for the side faces.
    const slices = cell[0] % 2 === 1 ? 8 : 1
    for (let j = 0; j < slices; j++) {
      const l = j / slices,
        u = (j + 1) / slices
      face(
        [blend(a, b, l), blend(a, b, u), blend(e, f, u), blend(e, f, l)],
        slices === 1 ? 1 : 0.91,
      )
    }
    face([c, d, h, g], 0.64)
    if (cell[0] < 8) face([d, c, b, a], 0.85)
    if (cell[4] >= pts.length - 8) face([e, f, g, h], 0.85)
  }
  polys.sort((a, b) => a.depth - b.depth)
  const contours = [0, 1, 2, 3].map((i) => vect(raw.filter((_, j) => j % 8 === i)))
  return { polys, contours }
}

const start = { x: -28, y: 23 }
export default function BeamView({ p, beam }: { p: ViewProps; beam: Beam }) {
  const { draft, settings, t } = p
  const [view, setView] = useState(start)
  const [gain, amplify] = useState<'1' | '5' | '10'>('1')
  const drag = useRef<{ id: number; x: number; y: number; from: typeof start } | null>(null)
  const grid = useMemo(() => beam_grid(draft.d, beam, settings), [draft.d, beam, settings])
  const { polys, contours } = useMemo(
    () => project(grid, view.x, view.y, Number(gain), beam.peakMpa),
    [grid, view, gain, beam.peakMpa],
  )
  const rotate = (x: number, y: number) =>
    setView({ x: clamp(Math.round(x), -75, 75), y: clamp(Math.round(y), -75, 75) })
  return (
    <Panel
      title={t('桁の変形と曲げ応力', 'Beam deformation and stress')}
      tools={
        <button
          type="button"
          className="en-link"
          data-study-vtk
          onClick={() =>
            download(
              new Blob([vtk_text(grid)], { type: 'application/octet-stream' }),
              draft.id + '-beam.vtk',
            )
          }
        >
          <Download />
          {t('変位・応力 VTK', 'Fields · VTK')}
        </button>
      }
    >
      <div className="en-beam-tools">
        <span>{t('変位の表示倍率', 'Displacement scale')}</span>
        <Pick
          value={gain}
          set={amplify}
          items={[
            ['1', '×1'],
            ['5', '×5'],
            ['10', '×10'],
          ]}
        />
        <button
          type="button"
          className="en-link"
          onClick={() => {
            setView(start)
            amplify('1')
          }}
        >
          <RotateCcw />
          {t('視点を戻す', 'Reset view')}
        </button>
      </div>
      <svg
        className="en-beam"
        data-gain={gain}
        viewBox="0 0 700 256"
        role="img"
        aria-label={t(
          '等価桁の変形と軸応力。破線は変形前の輪郭。',
          'Equivalent beam displacement and axial stress. Dashed lines show the original shape.',
        )}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: view }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const m = drag.current
          if (!m || m.id !== e.pointerId) return
          rotate(m.from.x + (e.clientX - m.x) * 0.5, m.from.y + (e.clientY - m.y) * 0.5)
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      >
        {polys.map((f, j) => (
          <polygon key={j} points={f.points} fill={f.color} stroke={f.color} strokeWidth={0.48} />
        ))}
        {contours.map((points, i) => (
          <polyline
            key={i}
            points={points}
            stroke="var(--muted)"
            strokeOpacity=".72"
            strokeDasharray="5 5"
            fill="none"
            strokeWidth="1.1"
          />
        ))}
      </svg>
      <div className="en-scale">
        <span>
          {t('圧縮', 'Compression')} {units(-beam.peakMpa, 'MPa')}
        </span>
        <i />
        <span>
          {t('引張', 'Tension')} {units(beam.peakMpa, 'MPa')}
        </span>
      </div>
      <div className="en-angles">
        {(['x', 'y'] as const).map((k) => (
          <label key={k}>
            {k === 'x' ? t('方位', 'Azimuth') : t('仰角', 'Elevation')}
            <input
              type="range"
              style={{ '--pct': (view[k] + 75) / 1.5 + '%' } as React.CSSProperties}
              min={-75}
              max={75}
              step={1}
              value={view[k]}
              onChange={(e) => setView({ ...view, [k]: Number(e.target.value) })}
            />
            <output>{view[k]}°</output>
          </label>
        ))}
      </div>
      <p className="en-caption">
        {t(
          'ドラッグで回転。破線は変形前です。1次元梁の結果を表示用の中空断面に展開しています。VTKには表示倍率を掛けず、変位をm、軸応力をMPaで保存します。',
          'Drag to rotate. Dashed outline shows the unloaded shape. A hollow display grid carries the 1D beam results. VTK exports unscaled displacements in m and axial stress in MPa.',
        )}
      </p>
    </Panel>
  )
}
