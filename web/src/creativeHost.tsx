import { useMemo } from 'react'
import {
  Box,
  Cuboid,
  Eye,
  EyeOff,
  FileBox,
  FileImage,
  FileSpreadsheet,
  Moon,
  Sun,
} from 'lucide-react'
import { Viewport } from './Viewport'
import { download } from './common'
import { groups, initial, obj, pointsCSV, type Display, type Settings } from './model'
import { surfaces } from './generated/loft'
import type { Action, Draft, StageProps, T, View } from './creative/types'
export const app = 'AircraftPlot'
export const destination = 'IAEA'
export const start = 'bwb'

function geometry(draft: Draft, explode: boolean): Display[] {
  const length = draft.d.length
  const shifts: Record<string, number[]> = {
    cockpit: [-0.12, 0, 0.09],
    cabin: [0, 0.06, 0],
    main_wing: [0, 0.13, -0.055],
    upper_wing: [0, 0.13, 0.13],
    hori_wing: [0.14, 0.135, 0.02],
    vert_wing: [0.11, 0, 0.13],
    propeller: [-0.12, 0.16, 0.055],
    engine: [-0.04, 0.13, -0.16],
    arm: [0, 0.18, 0],
    gear: [0, 0.015, -0.18],
    panels: [0, 0.13, 0.075],
    strut: [0, 0.11, 0.0],
  }
  return surfaces(draft.d, true).map(([group, material, side, points, triangles]) => {
    const positions = new Float32Array(points)
    const xyz = explode ? positions.slice() : positions
    const dist = shifts[group]
    if (explode && dist)
      for (let i = 0; i < xyz.length; i += 3) {
        xyz[i] += length * dist[0]
        xyz[i + 1] += length * dist[1] * side
        xyz[i + 2] += length * dist[2]
      }
    return {
      group,
      material,
      positions,
      xyz,
      indices: new Uint32Array(triangles),
      delta: {},
      active: [],
      vertices: xyz.length / 3,
      triangles: triangles.length / 3,
    }
  })
}
function visible(parts: Display[], hidden: string[]) {
  const names = Array.from(new Set(parts.map((p) => p.group)))
  return names.every((x) => hidden.includes(x)) ? [] : names.filter((x) => hidden.includes(x))
}
export function Stage({ draft, t, view, setView, full, expand }: StageProps) {
  const parts = useMemo(() => geometry(draft, view.explode), [draft, view.explode])
  const s = useMemo<Settings>(
    () => ({
      ...initial('a320'),
      ...view,
      hidden: visible(parts, view.hidden),
      values: { length: draft.d.length },
      paint: draft.paint,
    }),
    [draft, parts, view],
  )
  return (
    <div className="cr-orbit" data-theme={view.dark ? 'dark' : 'light'}>
      <Viewport
        t={t}
        s={s}
        parts={parts}
        update={setView}
        fullscreen={full}
        expand={expand}
        failed={false}
        retry={() => {}}
        compact
      />
    </div>
  )
}
const more: Record<string, [string, string]> = {
  upper_wing: ['上翼', 'Upper wing'],
  arm: ['アーム・軸', 'Arms and shafts'],
  panels: ['太陽電池', 'Solar cells'],
  gear: ['スキッド・浮舟', 'Skids and floats'],
  strut: ['支柱・接続部', 'Struts and joints'],
  engine: ['エンジン・モーター', 'Engines and motors'],
  propeller: ['プロペラ・ローター', 'Propellers and rotors'],
}
export function extra({
  draft,
  t,
  view,
  setView,
}: {
  draft: Draft
  view: View
  t: T
  setView: (s: Partial<View>) => void
}) {
  const parts = useMemo(() => geometry(draft, false), [draft])
  const names = Array.from(new Set(parts.map((p) => p.group)))
  const hidden = visible(parts, view.hidden)
  return (
    <div className="cr-parts">
      <button onClick={() => setView({ dark: !view.dark })}>
        {view.dark ? <Sun /> : <Moon />}
        {view.dark ? t('明るい背景', 'Light canvas') : t('暗い背景', 'Dark canvas')}
      </button>
      <button disabled={!hidden.length} onClick={() => setView({ hidden: [] })}>
        <Box />
        {t('全て表示', 'Show all')}
      </button>
      {names.map((k) => {
        const on = !hidden.includes(k)
        return (
          <button
            key={k}
            disabled={on && hidden.length === names.length - 1}
            aria-pressed={on}
            onClick={() => setView({ hidden: on ? [...hidden, k] : hidden.filter((x) => x !== k) })}
          >
            {t(...(more[k] || groups[k]))}
            {on ? <Eye /> : <EyeOff />}
          </button>
        )
      })}
    </div>
  )
}
export function meshActions(draft: Draft, view: View, t: T, fail: () => void): Action[] {
  const selected = () => {
    const parts = geometry(draft, view.explode)
    const hidden = visible(parts, view.hidden)
    return parts.filter((p) => !hidden.includes(p.group))
  }
  const name = draft.id + (view.explode ? '-exploded' : '')
  return [
    {
      label: t('カラー3Dモデル (.glb)', 'Color mesh (.glb)'),
      icon: <Cuboid />,
      run: () =>
        import('./glb')
          .then((m) => m.glb(selected(), draft.paint))
          .then((b) => download(b, name + '.glb'))
          .catch(fail),
    },
    {
      label: t('3Dモデル (.obj)', 'Mesh (.obj)'),
      icon: <FileBox />,
      run: () => download(obj(selected()), name + '.obj'),
    },
    {
      label: t('点群データ (.csv)', 'Vertices (.csv)'),
      icon: <FileSpreadsheet />,
      run: () => download(pointsCSV(selected()), name + '-points.csv'),
    },
    {
      label: t('3D画像 (.png)', '3D image (.png)'),
      icon: <FileImage />,
      run: () => import('./export').then((m) => m.snapshot(name, view.dark)).catch(fail),
    },
  ]
}
