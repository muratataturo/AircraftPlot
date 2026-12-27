import { useMemo, useRef, useState } from 'react'
import { RotateCcw, Move3d } from 'lucide-react'
import type { Vec } from './data'
import type { T } from '../types'

type View = { yaw: number; pitch: number }
const home: View = { yaw: 69, pitch: 37 }
function camera(reference: Vec[], view: View, reach: number[], gain: number) {
  const a = (view.yaw * Math.PI) / 180,
    b = (view.pitch * Math.PI) / 180,
    ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b)
  const spin = ([x, y, z]: Vec) =>
    [x * ca + y * sa, (x * sa - y * ca) * sb - z * cb, (x * sa - y * ca) * cb + z * sb] as Vec
  const ref = reference.map(spin)
  // Fit the whole clip, including amplified excursions, in one stationary camera.
  const ax = (i: number) => ref.flatMap((p, j) => [p[i] - gain * reach[j], p[i] + gain * reach[j]])
  const minX = Math.min(...ax(0)),
    maxX = Math.max(...ax(0)),
    minY = Math.min(...ax(1)),
    maxY = Math.max(...ax(1))
  const width = 540,
    height = 282
  const scale = Math.min(422 / (maxX - minX + 0.001), 180 / (maxY - minY + 0.001))
  const screen = (v: Vec): Vec => {
    const r = spin(v)
    return [
      width * 0.5 + scale * (r[0] - (minX + maxX) * 0.5),
      height * 0.48 + scale * (r[1] - (minY + maxY) * 0.5),
      r[2],
    ]
  }
  return { screen, scale }
}

// The lines connect only observed locations. They are guides, not a structural mesh.
function net(ref: Vec[], skip: number) {
  const order = ref
    .map((v, i) => ({ i, y: v[1] }))
    .filter((a) => a.i !== skip)
    .sort((a, b) => a.y - b.y)
  const groups: number[][] = []
  for (const { i, y } of order) {
    const row = groups[groups.length - 1]
    if (!row || y - ref[row[0]][1] > 0.012) groups.push([i])
    else row.push(i)
  }
  const result: [number, number][] = []
  for (const row of groups) {
    row.sort((i, j) => ref[i][0] - ref[j][0])
    for (let k = 1; k < row.length; k++) result.push([row[k - 1], row[k]])
  }
  for (let i = 1; i < groups.length; i++) {
    const a = groups[i - 1],
      b = groups[i]
    for (let j = 0; j < Math.min(a.length, b.length); j++) {
      const k = j / Math.max(1, Math.min(a.length, b.length) - 1)
      result.push([a[Math.round(k * (a.length - 1))], b[Math.round(k * (b.length - 1))]])
    }
  }
  return result
}

type Params = {
  reference: Vec[]
  pose: Vec[]
  reach?: number[]
  excluded?: number
  gain: number
  t: T
  point: number
  choose: (p: number) => void
  label: string
  caption: string
  physical?: boolean
}
export function MotionMap({
  reference,
  pose,
  reach,
  excluded = -1,
  gain,
  t,
  point,
  choose,
  label,
  caption,
  physical = false,
}: Params) {
  const [view, orient] = useState(home)
  const drag = useRef<({ x: number; y: number; id: number; max: number } & View) | null>(null)
  const frame = useMemo(
    () => camera(reference, view, reach ?? reference.map(() => 0.014), gain),
    [reference, view, reach, gain],
  )
  const edges = useMemo(() => net(reference, excluded), [reference, excluded])
  const base = reference.map(frame.screen)
  const projected = pose.map((v, i) =>
    frame.screen(v.map((x, k) => reference[i][k] + gain * (x - reference[i][k])) as Vec),
  )
  const color = (v: number) =>
    v > 1
      ? '#ff9666'
      : v > 0.25
        ? '#ffd4a4'
        : v < -1
          ? '#54cbff'
          : v < -0.25
            ? '#97e4fa'
            : '#ecf4ee'
  const active = projected[point]
  const path = (points: Vec[]) =>
    edges
      .map(
        ([a, b]) =>
          'M' +
          points[a][0].toFixed(2) +
          ',' +
          points[a][1].toFixed(2) +
          'L' +
          points[b][0].toFixed(2) +
          ',' +
          points[b][1].toFixed(2),
      )
      .join('')
  const value = (pose[point][2] - reference[point][2]) * 1000
  const rotate = (yaw: number, pitch: number) =>
    orient({ yaw, pitch: Math.max(-88, Math.min(88, pitch)) })
  const length = frame.scale * 0.05
  return (
    <div className="s10-canvas-wrap s10-optics" data-s10-optics>
      <div className="s10-canvas-head">
        <span>
          <Move3d size={15} aria-hidden />
          {label}
        </span>
        <span>{caption}</span>
      </div>
      <div className="s10-scene-tools">
        <button onClick={() => orient({ ...home, yaw: 90, pitch: 5 })}>{t('側面', 'Side')}</button>
        <button onClick={() => orient(home)} aria-label={t('視点を戻す', 'Reset view')}>
          <RotateCcw size={15} />
        </button>
      </div>
      <svg
        viewBox="0 0 540 282"
        role="img"
        aria-label={
          label +
          ' · ' +
          t('矢印キーで回転、Homeで視点を戻す', 'Arrow keys rotate. Home restores the view.')
        }
        tabIndex={0}
        onPointerDown={(e) => {
          drag.current = { ...view, x: e.clientX, y: e.clientY, max: 0, id: e.pointerId }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const p = drag.current
          if (!p || p.id !== e.pointerId) return
          const dx = e.clientX - p.x,
            dy = e.clientY - p.y
          p.max = Math.max(p.max, Math.hypot(dx, dy))
          if (p.max > 3) rotate(p.yaw + dx * 0.55, p.pitch - dy * 0.6)
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onPointerUp={(e) => {
          const p = drag.current
          drag.current = null
          if (!p || p.id !== e.pointerId || p.max > 3) return
          const matrix = e.currentTarget.getScreenCTM()
          if (!matrix) return
          const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
          let best = 22 / Math.hypot(matrix.a, matrix.b),
            found = -1
          projected.forEach(([u, v], i) => {
            const d = Math.hypot(x - u, y - v)
            if (d < best) {
              found = i
              best = d
            }
          })
          if (found >= 0) choose(found)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Home') orient(home)
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
            rotate(view.yaw, view.pitch + (e.key === 'ArrowUp' ? 8 : -8))
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            rotate(view.yaw + (e.key === 'ArrowRight' ? 8 : -8), view.pitch)
          else return
          e.preventDefault()
        }}
      >
        <path
          d={path(base)}
          stroke="#d4e2ef"
          opacity=".65"
          strokeDasharray="4 5"
          strokeWidth="1.1"
          fill="none"
        />
        <path d={path(projected)} stroke="#9ceeea" strokeWidth="1.8" fill="none" />
        {projected.map(([x, y], i) =>
          i === excluded ? (
            <path
              key={i}
              stroke="#e5c673"
              d={'M' + (x - 4) + ',' + (y - 4) + 'l8,8m0,-8l-8,8'}
              strokeWidth={2.3}
            />
          ) : (
            <g key={i}>
              <line
                x1={base[i][0]}
                y1={base[i][1]}
                x2={x}
                y2={y}
                stroke="#86a9b9"
                strokeWidth={0.9}
              />
              <circle
                cx={x}
                cy={y}
                r={i === point ? 6.5 : 4.5}
                fill={color((pose[i][2] - reference[i][2]) * 1000)}
                stroke="#112f43"
                strokeWidth="1.8"
              />
            </g>
          ),
        )}
        <circle cx={active[0]} cy={active[1]} r={10} fill="none" stroke="#ffefa0" strokeWidth="2" />
        <text
          x={Math.min(508, Math.max(active[0], 24))}
          y={active[1] > 36 ? active[1] - 17 : active[1] + 27}
          textAnchor="middle"
          fill="white"
          paintOrder="stroke"
          stroke="#13354b"
          strokeWidth="3"
          fontWeight={660}
          fontSize={16}
        >
          M{String(point + 1).padStart(2, '0')}
        </text>
        <path
          d={'M' + (518 - length) + ',256v5h' + length + 'v-5'}
          stroke="#d2e2ee"
          strokeWidth={1.7}
          fill="none"
        />
        <text x="518" y="248" textAnchor="end" fontSize="13" fill="#d3ebf6">
          50 mm
        </text>
      </svg>
      <div className="s10-motion-readout">
        <span>{t('ドラッグで回転 · 点を選択', 'Drag to rotate · Select a point')}</span>
        <b style={{ color: color(value) }} data-s10-motion-z>
          {point === excluded
            ? t('固定値', 'Constant')
            : physical
              ? 'ΔZ ' + value.toFixed(2) + ' mm'
              : t('表示上のΔZ ', 'Display ΔZ ') + value.toFixed(2) + ' mm'}
        </b>
      </div>
    </div>
  )
}
