import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, StepBack, StepForward } from 'lucide-react'
import type { T } from '../types'
import { MotionMap } from './MotionMap'
import { frame, modalPose, type Shape, type Clip, type Props } from './motionData'
import { show, signed, type Vec } from './data'
import { bounds, evenly, Plot } from './Plots'

function useClock(size: number, initial: number, rate: number) {
  const [tick, move] = useState(initial)
  const [playing, toggle] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(initial)
  function seek(i: number) {
    latest.current = i
    move(i)
  }
  useEffect(() => {
    if (!playing) return
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) toggle(false)
    })
    const leave = () => {
      if (document.visibilityState === 'hidden') toggle(false)
    }
    io.observe(root.current!)
    document.addEventListener('visibilitychange', leave)
    const t = performance.now(),
      start = latest.current
    let id = 0
    function step(now: number) {
      const j = start + Math.floor((Math.max(0, now - t) * rate) / 1000)
      seek(j % size)
      id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(id)
      io.disconnect()
      document.removeEventListener('visibilitychange', leave)
    }
  }, [playing, size, rate])
  return { tick, seek, playing, toggle, root }
}

function PlayButton({ playing, go, t }: { playing: boolean; go: () => void; t: T }) {
  return (
    <button data-s10-play onClick={go}>
      {playing ? <Pause size={14} /> : <Play size={14} />}
      {playing ? t('止める', 'Pause') : t('再生', 'Play')}
    </button>
  )
}

function Marker({ t, point, pick }: { t: T; point: number; pick: (i: number) => void }) {
  return (
    <label className="s10-slider">
      <span>{t('計測点', 'Marker')}</span>
      <input
        type="range"
        min={1}
        max={32}
        step={1}
        data-s10-point
        value={point + 1}
        onChange={(e) => pick(Number(e.target.value) - 1)}
      />
      <b>M{String(point + 1).padStart(2, '0')}</b>
    </label>
  )
}

export function ModeCycle({
  p,
  reference,
  shape,
  hz,
}: {
  p: Props
  reference: Vec[]
  shape: Shape
  hz: number
}) {
  const { c, set, t } = p
  const { tick, seek, playing, toggle, root } = useClock(120, 0, 72)
  const pose = modalPose(reference, shape, (tick * Math.PI) / 60)
  const choose = (point: number) => set({ point })
  return (
    <div ref={root}>
      <MotionMap
        {...{ t, pose, reference, choose }}
        point={c.point}
        gain={1}
        label={t('局所振動形', 'Local mode shape')}
        caption={show(hz, 2) + ' Hz'}
      />
      <div className="s10-play-controls">
        <PlayButton t={t} playing={playing} go={() => toggle(!playing)} />
        <input
          type="range"
          min={0}
          max={119}
          step={1}
          data-s10-phase
          aria-label={t('位相', 'Phase')}
          value={tick}
          onChange={(e) => {
            toggle(false)
            seek(Number(e.target.value))
          }}
        />
        <b>{3 * tick}°</b>
      </div>
      <Marker t={t} point={c.point} pick={choose} />
      <p className="s10-note">
        {t(
          '区間上端の複素振動形を32点に移し、最大ベクトルの大きさを14 mmにそろえました。線は点のつながりを示す補助線です。再生は一定振幅、毎秒0.6周期です。',
          'Mode at the upper pressure projected onto 32 markers, scaled to a maximum complex vector norm of 14 mm. Lines are visual guides. Playback holds amplitude constant at 0.6 cycles per second.',
        )}
      </p>
    </div>
  )
}

function movingGraph(t: T, clip: Clip, values: Float32Array, i: number, seek: (k: number) => void) {
  const len = 96,
    start = Math.max(0, Math.min(clip.frameCount - len - 1, i - Math.floor(len * 0.5)))
  const series = Array.from({ length: len + 1 }, (_, j) => ({
    x: (start + j) / clip.rateHz,
    y: values[(start + j) * 99 + 1],
    id: String(start + j),
  }))
  return (
    <Plot
      x={evenly(start / clip.rateHz, (start + len) / clip.rateHz, 4)}
      y={bounds(clip.extentDeg)}
      label={t('記録の時刻', 'Recording time') + ' (s)'}
      desc={t('翼端迎角', 'Tip angle')}
      bars
      rows={[
        {
          values: series,
          label: t('誘導速度を含む翼端迎角', 'Tip angle with induction'),
          color: '#006e74',
        },
      ]}
      id={String(i)}
      choose={(s) => seek(Number(s))}
    />
  )
}

type PlaybackProps = Props & { clip: Clip; values: Float32Array }
export function Playback(p: PlaybackProps) {
  const { c, set, t, clip, values } = p
  const [slow, speed] = useState(16)
  const { tick, seek, playing, toggle, root } = useClock(
    clip.frameCount,
    c.frame,
    clip.rateHz / slow,
  )
  const reach = useMemo(
    () =>
      clip.meanXYZM.map(([x, y, z], k) => {
        let maxSquared = 0
        for (let i = k * 3 + 3; i < values.length; i += 99) {
          const r2 = (values[i] - x) ** 2 + (values[i + 1] - y) ** 2 + (values[i + 2] - z) ** 2
          maxSquared = Math.max(maxSquared, r2)
        }
        return Math.sqrt(maxSquared)
      }),
    [values, clip],
  )
  const value = frame(values, tick)
  const jump = (frame: number) => {
    toggle(false)
    seek(frame)
    set({ frame })
  }
  const choose = (point: number) => {
    toggle(false)
    set({ frame: tick, point })
  }
  const k = c.point
  const repeated = clip.repeatedEdges[k]
  const ignored = repeated === clip.frameCount - 1
  return (
    <div className="s10-grid">
      <div ref={root}>
        <MotionMap
          reach={reach}
          reference={clip.meanXYZM}
          pose={value.xyz}
          excluded={clip.repeatedEdges.indexOf(clip.frameCount - 1)}
          physical
          point={k}
          choose={choose}
          gain={c.gain}
          t={t}
          label={'LE · 10° · ' + show(tick / clip.rateHz, 3) + ' s'}
          caption={t('平均からの動き', 'Motion') + ' ×' + c.gain}
        />
        <div className="s10-play-controls">
          <button
            aria-label={t('1コマ前', 'Previous frame')}
            disabled={tick === 0}
            onClick={() => jump(tick - 1)}
          >
            <StepBack size={15} />
          </button>
          <PlayButton
            playing={playing}
            go={() => {
              if (playing) jump(tick)
              else toggle(true)
            }}
            t={t}
          />
          <button
            aria-label={t('1コマ先', 'Next frame')}
            disabled={tick === clip.frameCount - 1}
            onClick={() => jump(tick + 1)}
          >
            <StepForward size={15} />
          </button>
          <select
            aria-label={t('再生速度', 'Playback rate')}
            value={slow}
            onChange={(e) => speed(Number(e.target.value))}
          >
            {[8, 16, 32, 64].map((v) => (
              <option key={v} value={v}>
                1 / {v} ×
              </option>
            ))}
          </select>
        </div>
        <label className="s10-slider">
          <span>{t('フレーム', 'Frame')}</span>
          <input
            type="range"
            min={0}
            max={clip.frameCount - 1}
            step={1}
            data-s10-frame
            value={tick}
            onChange={(e) => jump(Number(e.target.value))}
          />
          <b data-s10-tick>
            {tick} / {clip.frameCount - 1}
          </b>
        </label>
        <div className="s10-knob">
          <span>{t('変位の倍率', 'Displacement scale')}</span>
          <div className="s10-choice">
            {[1, 4, 8].map((gain) => (
              <button
                key={gain}
                aria-pressed={gain === c.gain}
                data-s10-gain={gain}
                onClick={() => set({ gain, frame: tick })}
              >
                ×{gain}
              </button>
            ))}
          </div>
        </div>
        <Marker t={t} point={k} pick={choose} />
        <p className="s10-note">
          {t(
            '点は240 Hzで記録したカメラ座標です。線は位置の目安、破線は時間平均です。色とΔZは表示倍率にかかわらず計測値を示します。×印のM03は全区間が固定値です。',
            'Optical coordinates at 240 Hz. Lines connect markers and dashes show their mean. Color and ΔZ always show recorded values. M03, marked ×, is constant throughout.',
          )}
        </p>
        <div className="s10-reading">
          {value.xyz[k].map((x, i) => (
            <span key={i}>
              {'XYZ'[i]} (mm) <b>{show(1000 * x, 2)}</b>
            </span>
          ))}
        </div>
        {repeated > 0 && (
          <p className="s10-caution" data-s10-repeat>
            {ignored
              ? t(
                  '全フレームで同じ座標のため、振動形の比較から除きました。',
                  'Constant throughout. Excluded from mode comparisons.',
                )
              : t('直前と座標が同じフレーム数', 'Frames with identical preceding coordinates') +
                ' ' +
                repeated}
          </p>
        )}
      </div>
      <div>
        <h3>{t('実測を0.4秒ずつ見る', 'Inspect a 0.4 s window')} (°)</h3>
        {movingGraph(t, clip, values, tick, jump)}
        <div className="s10-reading">
          <span>
            {t('翼端迎角', 'Tip angle')}
            <b data-s10-alpha>{show(value.angle)}°</b>
          </span>
          <span>
            {t('誘導速度を除く', 'Without induction')}
            <b>{show(value.geometric)}°</b>
          </span>
          <span>
            {t('風速', 'Speed')}
            <b>{show(value.speed)} m/s</b>
          </span>
        </div>
        <div className="s10-spectrum">
          <h3>{t('全区間の周波数成分', 'Full-record spectrum')} (°)</h3>
          <Plot
            x={evenly(0, 60, 4)}
            y={evenly(0, Math.ceil(Math.max(...clip.spectrumDeg)), 4)}
            bars
            label={t('周波数', 'Frequency') + ' (Hz)'}
            desc={t('翼端迎角のスペクトル', 'Tip angle spectrum')}
            guides={[{ value: clip.peakHz, color: '#ab5316', dashed: true }]}
            rows={[
              {
                values: clip.spectrumDeg.map((y, i) => ({ x: i * clip.binHz, y })),
                label: t('翼端迎角の振幅', 'Tip angle amplitude'),
                color: '#006e74',
              },
            ]}
          />
          <p className="s10-note">
            {t(
              '平均を引いてハン窓をかけた振幅スペクトル。周波数間隔',
              'Amplitude spectrum after removing the mean and applying a Hann window. Frequency spacing',
            )}
            {' ' + show(clip.binHz, 4)} Hz.
          </p>
          {!ignored && (
            <div className="s10-reading">
              <span>
                {t('主ピーク', 'Main peak')}
                <b>{show(clip.peakHz, 3)} Hz</b>
              </span>
              <span>
                {t('翼根座標系での上下振幅', 'Root-frame z amplitude')}
                <b>{show(clip.amplitudeMm[k], 3)} mm</b>
              </span>
              <span>
                {t('迎角に対する位相差', 'Phase vs angle')}
                <b>{signed(clip.phaseDeg[k], 1)}°</b>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
