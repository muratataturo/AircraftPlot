import { useEffect, useRef } from 'react'
import { relative, type Spectrum } from './spectrum'
import type { T } from '../types'
import { show } from './data'

type Props = {
  t: T
  s: Spectrum
  at: number
  center0: number
  mark: number
  model?: number
  focus: (index: number) => void
}

const colors = [
  [13, 28, 49],
  [22, 60, 96],
  [1, 120, 143],
  [44, 176, 165],
  [154, 220, 170],
  [255, 222, 113],
]
function color(level: number) {
  const t = Math.max(0, Math.min(1, 1 + level / 54)) * (colors.length - 1)
  const a = Math.min(colors.length - 2, Math.floor(t))
  return colors[a].map((x, i) => Math.round(x + (t - a) * (colors[a + 1][i] - x)))
}

function Raster({ s }: { s: Spectrum }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')
    if (!ctx) return
    const nx = s.count,
      ny = s.hz.length
    const data = ctx.createImageData(nx, ny)
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const ind = ((ny - 1 - j) * nx + i) * 4
        const db = relative(s.power[i * ny + j], s.maxPower)
        data.data.set(color(db), ind)
        data.data[ind + 3] = 255
      }
    }
    ctx.putImageData(data, 0, 0)
  }, [s])
  return <canvas width={s.count} height={s.hz.length} aria-hidden ref={ref} />
}

export function SignalMap({ s, at, center0, mark, model, t, focus }: Props) {
  const width = 435,
    height = 205,
    left = 34,
    top = 12
  const bands = s.hz.length,
    step = s.hz[1] - s.hz[0]
  const y = (f: number) => top + height * (1 - (0.5 + (f - s.hz[0]) / step) / bands)
  const x = (k: number) => left + (width * (k + 0.5)) / s.count
  const pixel = x(at)
  const m = x((mark - center0) * 10)
  const times = Array.from({ length: 5 }, (_, i) => Math.round(((s.count - 1) * i) / 4))
  return (
    <div className="s10-spectrogram" data-s10-map>
      <svg
        viewBox="0 0 490 260"
        role="img"
        aria-label={t(
          '実験の経過時間と周波数に対する相対パワー',
          'Relative power by time and frequency',
        )}
      >
        {[5, 15, 30, 45, 60].map((h) => (
          <text
            key={h}
            x={left - 6}
            y={Math.min(top + height, Math.max(top, y(h))) + 4}
            textAnchor="end"
          >
            {h}
          </text>
        ))}
        {times.map((k) => (
          <text key={k} x={x(k)} y={top + height + 17} textAnchor="middle">
            {show(center0 + k / 10, 2)}
          </text>
        ))}
        <text x={left + width / 2} y={256} textAnchor="middle">
          {t('区間の中央時刻', 'Window center')} (s)
        </text>
        <foreignObject x={left} y={top} width={width} height={height}>
          <Raster s={s} />
        </foreignObject>
        {model != null && model > 4 && model < 60 && (
          <path
            d={'M' + left + ' ' + y(model) + 'h' + width}
            stroke="#ffad87"
            strokeWidth="2.2"
            strokeDasharray="6 5"
          />
        )}
        <path
          d={'M' + m + ' ' + top + 'v' + height}
          stroke="#f8faff"
          strokeWidth={1.6}
          strokeDasharray="3 5"
          opacity=".96"
        />
        <path d={'M' + pixel + ' ' + top + 'v' + height} stroke="white" strokeWidth={1.8} />
        {s.power[at * bands + s.peaks[at]] > 0 && (
          <circle
            cx={pixel}
            cy={y(s.hz[s.peaks[at]])}
            r={5.5}
            fill="#132f4b"
            stroke="white"
            strokeWidth={2}
          />
        )}
        <rect
          data-s10-map-area
          x={left}
          y={top}
          width={width}
          height={height}
          fill="transparent"
          style={{ cursor: 'crosshair' }}
          onClick={(e) => {
            const matrix = e.currentTarget.getScreenCTM()
            if (!matrix) return
            const { x } = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
            focus(Math.max(0, Math.min(s.count - 1, Math.floor(((x - left) * s.count) / width))))
          }}
        />
      </svg>
      <div className="s10-color-key">
        <span>≤ −54 dB</span>
        <span
          style={{
            background:
              'linear-gradient(90deg,' +
              colors.map((c) => 'rgb(' + c.join(',') + ')').join(',') +
              ')',
          }}
        />
        <span>0 dB</span>
      </div>
    </div>
  )
}
