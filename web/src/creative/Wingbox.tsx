import { useEffect, useRef, useState, type KeyboardEvent, type CSSProperties } from 'react'
import { Download, RotateCcw, Move3d, ZoomIn, ZoomOut } from 'lucide-react'
import type { Locale, Translator } from '../common'
import catalog from '../generated/volume-wingbox.json'
import { drawWing, type View } from './drawWing'
import {
  diverging,
  members,
  parts,
  range,
  readWing,
  source,
  spectrum,
  type Field,
  type Load,
  type Response,
  type Wing,
} from './wingModel'

const camera = { yaw: 0.94, pitch: 0.76, zoom: 1, center: 0.48 }
const fields: Field[] = ['displacement', 'component', 'shell', 'beam', 'energy']
const number = (x: number) => Number(x.toPrecision(4)).toString()
const units = (v: number) => number(v * 1000) + ' mm'
const kinds: Load[] = ['gvw', 'viscous', 'normal']
const modes: Response[] = ['linear', 'nonlinear']

function download(m: Wing, id: string) {
  const body = [
    'eid,prop,component,mean_displacement_mm,energy_J,shell_mean_membrane_equivalent_MPa,beam_axial_MPa',
  ]
  for (let i = 0; i < m.at.length; i++) {
    const bar = m.cells[m.at[i]] === 2
    body.push(
      [
        m.eid[i],
        m.prop[i],
        members[m.group[i]],
        m.displacement[i],
        m.energy[i],
        bar ? '' : m.shell[i],
        bar ? m.beam[i] : '',
      ].join(','),
    )
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body.join('\n') + '\n'], { type: 'text/csv' }))
  a.download = 'V15-' + id + '.csv'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

function Mesh({
  t,
  view,
  set,
  m,
  selected,
  pick,
}: {
  t: Translator
  view: View
  set: (v: Partial<View>) => void
  m: Wing
  selected: number
  pick: (i: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const buffer = useRef<Int32Array | null>(null)
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; id: number } | null>(null)
  useEffect(() => {
    const c = ref.current!
    let frame = 0
    function draw() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const k = Math.min(
          2.25,
          Math.max(1.5, window.devicePixelRatio),
          1500 / Math.max(1, c.clientWidth),
        )
        c.width = Math.max(1, Math.round(c.clientWidth * k))
        c.height = Math.max(1, Math.round(c.clientHeight * k))
        buffer.current = drawWing(c, m, view, selected)
        c.dataset.drawn = m.meta.sha256
      })
    }
    const resize = new ResizeObserver(draw)
    resize.observe(c)
    draw()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [m, view, selected])
  function key(e: KeyboardEvent) {
    const step = 0.12
    switch (e.key) {
      case 'ArrowLeft':
        set({ yaw: view.yaw - step })
        break
      case 'ArrowRight':
        set({ yaw: view.yaw + step })
        break
      case 'ArrowUp':
        set({ pitch: view.pitch + step })
        break
      case 'ArrowDown':
        set({ pitch: view.pitch - step })
        break
      case 'Home':
        set(camera)
        break
      default:
        return
    }
    e.preventDefault()
  }
  return (
    <canvas
      ref={ref}
      className="wb-canvas"
      tabIndex={0}
      aria-label={t(
        '半翼の立体図。ドラッグまたは矢印キーで回転、ホームキーで復帰。クリックで要素を選択。',
        '3D semi-span. Drag or use arrows to rotate. Home resets the camera. Click to inspect an element.',
      )}
      onKeyDown={key}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = {
          x: e.clientX,
          y: e.clientY,
          yaw: view.yaw,
          pitch: view.pitch,
          id: e.pointerId,
        }
      }}
      onPointerMove={(e) => {
        const a = drag.current
        if (!a || e.pointerId !== a.id) return
        const dx = e.clientX - a.x,
          dy = e.clientY - a.y
        if (Math.hypot(dx, dy) > 3) set({ yaw: a.yaw + dx * 0.008, pitch: a.pitch - dy * 0.009 })
      }}
      onPointerUp={(e) => {
        const a = drag.current,
          c = e.currentTarget
        if (!a || e.pointerId !== a.id) return
        drag.current = null
        if (!buffer.current || Math.hypot(e.clientX - a.x, e.clientY - a.y) > 3) return
        const box = c.getBoundingClientRect()
        const x = Math.floor(((e.clientX - box.left) * c.width) / box.width),
          y = Math.floor(((e.clientY - box.top) * c.height) / box.height)
        const idx = buffer.current[y * c.width + x] ?? -1
        pick(idx === selected ? -1 : idx)
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
    />
  )
}

export function Wingbox({ t, lang, app }: { t: Translator; lang: Locale; app: string }) {
  const query = new URLSearchParams(location.search)
  const [load, choose] = useState<Load>(kinds.find((k) => k === query.get('load')) ?? 'gvw')
  const [law, mode] = useState<Response>(query.get('law') === 'linear' ? 'linear' : 'nonlinear')
  const [view, update] = useState<View>({
    ...camera,
    field: fields.find((k) => k === query.get('field')) ?? 'displacement',
    scale: 1,
    skin: false,
    bars: true,
    outline: true,
  })
  const [selected, pick] = useState(-1)
  const [missing, miss] = useState(false)
  const [visible, activate] = useState(false)
  const [attempt, retry] = useState(0)
  const [failed, error] = useState(false)
  const [mesh, put] = useState<Wing>()
  const frame = useRef<HTMLElement>(null)
  const { field, skin, bars, outline, scale, zoom, center } = view
  const info = catalog[load][law],
    m = mesh?.meta === info ? mesh : undefined
  const { limit, unit } = range(field, info)
  const stops = field === 'beam' ? diverging : spectrum
  const isBar = field === 'beam',
    isShell = field === 'shell'
  const options: Record<Field, string> = {
    displacement: t('変位の大きさ', 'Displacement'),
    component: t('部材', 'Components'),
    shell: t('シェルの膜相当応力', 'Shell membrane equivalent'),
    beam: t('はりの軸応力', 'Beam axial stress'),
    energy: t('要素のひずみエネルギー', 'Element strain energy'),
  }
  const names = [
    t('外板', 'Skins'),
    t('桁', 'Spars'),
    t('リブ', 'Ribs'),
    t('ウェブ', 'Webs'),
    t('その他', 'Other'),
    t('縦通材', 'Stringers'),
    t('リブキャップ', 'Rib caps'),
    t('補強材', 'Stiffeners'),
  ]
  const loads: Record<Load, string> = {
    gvw: t('NASA 指定荷重 · GVW', 'NASA deck · GVW'),
    viscous: t('RANS · 圧力＋摩擦', 'RANS · Pressure + shear'),
    normal: t('RANS · 圧力のみ', 'RANS · Pressure only'),
  }
  function set(v: Partial<View>) {
    if ('field' in v || 'skin' in v || 'bars' in v) pick(-1)
    update((prev) => ({ ...prev, ...v }))
  }
  useEffect(() => {
    const watch = new IntersectionObserver(
      ([v]) => {
        if (v.isIntersecting) {
          activate(true)
          watch.disconnect()
        }
      },
      { rootMargin: '400px' },
    )
    watch.observe(frame.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    error(false)
    readWing(load, law, controller.signal).then(put, () => {
      if (!controller.signal.aborted) error(true)
    })
    return () => controller.abort()
  }, [visible, load, law, attempt])
  const pickedBeam = m && selected >= 0 && m.cells[m.at[selected]] === 2
  const compare = catalog[load]
  const difference = 100 * (compare.nonlinear.maxDispM / compare.linear.maxDispM - 1)
  return (
    <section
      ref={frame}
      className="ex-crm ex-wing"
      data-research="wingbox"
      aria-labelledby="ex-wb-title"
    >
      <div className="wb-title">
        <div>
          <small>NASA CRM · V15 / SHELL + BEAM</small>
          <h2 id="ex-wb-title">
            {t('翼箱を開いて荷重の伝わり方を見る', 'Look inside the wingbox')}
          </h2>
        </div>
        <div className="wb-chooser">
          <select
            aria-label={t('翼箱の荷重', 'Wingbox load')}
            data-wb-load
            value={load}
            onChange={(e) => {
              choose(e.target.value as Load)
              set({ scale: 1 })
            }}
          >
            {kinds.map((k) => (
              <option value={k} key={k}>
                {loads[k]}
              </option>
            ))}
          </select>
          <div
            className="ex-beta"
            aria-label={t('翼箱の変形モデル', 'Wingbox kinematics')}
            role="group"
          >
            {modes.map((k) => (
              <button key={k} data-wb-law={k} aria-pressed={law === k} onClick={() => mode(k)}>
                {k === 'linear' ? t('線形', 'Linear') : t('幾何学的非線形', 'Geometric nonlinear')}
              </button>
            ))}
          </div>
        </div>
      </div>
      <figure className="wb-model">
        <div className="ex-chart-head">
          <select
            aria-label={t('翼箱の表示量', 'Wingbox field')}
            data-wb-field
            value={field}
            onChange={(e) => set({ field: e.target.value as Field })}
          >
            {fields.map((k) => (
              <option value={k} key={k}>
                {options[k]}
              </option>
            ))}
          </select>
          <div className="wb-zoom">
            <button
              onClick={() => set({ zoom: Math.max(1, zoom / 1.5) })}
              disabled={zoom === 1}
              aria-label={t('縮小', 'Zoom out')}
            >
              <ZoomOut />
            </button>
            <b>{Number(zoom.toFixed(1))}×</b>
            <button
              onClick={() => set({ zoom: Math.min(6, zoom * 1.5) })}
              disabled={zoom === 6}
              aria-label={t('拡大', 'Zoom in')}
            >
              <ZoomIn />
            </button>
            <button onClick={() => set(camera)} aria-label={t('視点を戻す', 'Reset camera')}>
              <RotateCcw />
            </button>
          </div>
        </div>
        <div className="wb-viewport">
          {m ? (
            <Mesh t={t} m={m} view={view} set={set} selected={selected} pick={pick} />
          ) : (
            <div className="wb-placeholder" role="status">
              {failed ? (
                <button onClick={() => retry(attempt + 1)}>
                  {t('データを再取得', 'Retry loading VTK')}
                </button>
              ) : (
                t('翼箱を読み込み中…', 'Loading wingbox…')
              )}
            </div>
          )}
          <span>
            <Move3d />
            {t('ドラッグで回転・タップで要素を選択', 'Drag to rotate · Tap to inspect')}
          </span>
        </div>
        <div className="wb-key">
          {field === 'component' ? (
            <div className="wb-parts">
              {names.map((n, i) => (
                <span key={n}>
                  <i style={{ background: parts[i] }} />
                  {n}
                </span>
              ))}
            </div>
          ) : (
            <>
              <b>{isBar ? '−' + number(limit) : '0'}</b>
              <i style={{ background: 'linear-gradient(90deg,' + stops.join(',') + ')' }} />
              <b>
                {number(limit)} {unit}
              </b>
              <span>
                {field === 'displacement' ? t('節点最大', 'Nodal max') : isBar ? 'P99 |σ|' : 'P99'}
              </span>
            </>
          )}
        </div>
        <div className="wb-options">
          <label>
            <input
              type="checkbox"
              checked={skin && !isBar}
              disabled={isBar}
              onChange={(e) => set({ skin: e.target.checked })}
            />
            {t('外板', 'Skins')}
          </label>
          <label>
            <input
              type="checkbox"
              checked={(bars || isBar) && !isShell}
              disabled={isBar || isShell}
              onChange={(e) => set({ bars: e.target.checked })}
            />
            {t('はり', 'Beams')}
          </label>
          <label>
            <input
              type="checkbox"
              checked={outline}
              onChange={(e) => set({ outline: e.target.checked })}
            />
            {t('原形', 'Outline')}
          </label>
          <label>
            {t('変形倍率', 'Deformation')}
            <select data-wb-scale value={scale} onChange={(e) => set({ scale: +e.target.value })}>
              {(load === 'gvw' ? [0, 0.5, 1, 2, 3] : [0, 1, 2, 5, 10, 25]).map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
        </div>
        {zoom > 1 && (
          <label className="wb-center">
            {t('翼根', 'Root')}
            <input
              type="range"
              min="0"
              max="1"
              step=".01"
              aria-label={t('注目する翼幅位置', 'Span station')}
              style={
                {
                  '--pct': center * 100 + '%',
                  '--accent': '#79ded0',
                  '--track': '#53788e',
                } as CSSProperties
              }
              value={center}
              onChange={(e) => set({ center: +e.target.value })}
            />
            {t('翼端', 'Tip')}
          </label>
        )}
      </figure>
      <div className="wb-info">
        <div className="wb-metrics" aria-live="polite">
          <div>
            <span>{t('最大変位', 'Max displacement')}</span>
            <b data-wb-max>{units(info.maxDispM)}</b>
          </div>
          <div>
            <span>{t('垂直荷重', 'Vertical load')}</span>
            <b>{number(info.loadN[2] / 1000)} kN</b>
          </div>
          <div>
            <span>{t('ひずみエネルギー', 'Strain energy')}</span>
            <b>{number(info.strainEnergyJ / 1000)} kJ</b>
          </div>
          <div>
            <span>{t('力の相対残差', 'Relative residual')}</span>
            <b>{info.relativeResidual.toExponential(2)}</b>
          </div>
        </div>
        <p className="wb-trend">
          {t('最大変位は線形から非線形で', 'Maximum displacement, linear to nonlinear')}{' '}
          <b>
            {units(compare.linear.maxDispM)} → {units(compare.nonlinear.maxDispM)}
          </b>{' '}
          ({difference > 0 ? '+' : ''}
          {difference.toFixed(3)}%)
        </p>
        <form
          className="wb-search"
          onSubmit={(e) => {
            e.preventDefault()
            if (!m) return
            const value = String(new FormData(e.currentTarget).get('eid') ?? '').trim()
            const i = value ? m.eid.indexOf(Number(value)) : -1
            miss(i < 0 && !!value)
            if (i >= 0) {
              const bar = m.cells[m.at[i]] === 2
              if (isShell && bar) set({ field: 'beam' })
              if (isBar && !bar) set({ field: 'shell' })
              if (m.group[i] === 0) set({ skin: true })
              if (bar) set({ bars: true })
            }
            pick(i)
          }}
        >
          <label>
            {t('要素番号', 'Element ID')}
            <input
              inputMode="numeric"
              name="eid"
              autoComplete="off"
              onInput={() => miss(false)}
              aria-invalid={missing}
              placeholder={selected >= 0 && m ? String(m.eid[selected]) : 'EID'}
            />
          </label>
          <button type="submit" disabled={!m}>
            {t('検索', 'Find')}
          </button>
          {selected >= 0 && (
            <button
              type="reset"
              onClick={() => {
                pick(-1)
                miss(false)
              }}
            >
              {t('解除', 'Clear')}
            </button>
          )}
          {missing && <span role="alert">{t('該当なし', 'Unknown ID')}</span>}
        </form>
        <div className="wb-read" data-wb-pick aria-live="polite">
          {m && selected >= 0 ? (
            <>
              <b>
                {names[m.group[selected]]} · EID {m.eid[selected]} / PID {m.prop[selected]}
              </b>
              <span>
                {pickedBeam ? t('軸応力', 'Axial stress') : t('膜相当応力', 'Membrane equivalent')}{' '}
                <b>{number(pickedBeam ? m.beam[selected] : m.shell[selected])} MPa</b>
              </span>
              <span>
                {t('節点変位の大きさの平均', 'Mean nodal magnitude')}{' '}
                {number(m.displacement[selected])} mm · {number(m.energy[selected])} J
              </span>
            </>
          ) : (
            <>
              <b>{t('全要素の応力範囲', 'Across all elements')}</b>
              <span>
                {t('膜相当応力の最大値', 'Peak membrane equivalent')}{' '}
                {number(info.shellMembranePeakMPa)} MPa
              </span>
              <span>
                {t('はりの軸応力', 'Beam axial')} {number(info.beamAxialMinMPa)} …{' '}
                {number(info.beamAxialMaxMPa)} MPa
              </span>
            </>
          )}
        </div>
        <p className="ex-crm-note">
          {load === 'gvw'
            ? t(
                'NASA の右半翼に公開デッキの静荷重を加えた結果です。',
                'Static loads from the NASA V15 deck on the right semi-span.',
              )
            : t(
                '主翼・胴体の定常 RANS から右主翼外側の荷重を写した参考計算です。形状と範囲が異なります。',
                'Exploratory load projection from the outer right wing of a separate steady wing–body RANS mesh.',
              )}{' '}
          {t(
            'シェル21,355枚とはり14,134本を弾性体として計算済みです。応力表示は曲げ成分を含みません。P99を超える色は飽和します。',
            'Precomputed with 21,355 elastic shells and 14,134 beams. Stress readouts exclude bending. P99 scales clip the top percentile.',
          )}{' '}
          <a
            href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/wingbox'}
          >
            {t('モデルと再計算', 'Model and rerun')} ↗
          </a>
        </p>
        <div className="ex-research-files">
          <a href={source(load, law)} download>
            <Download />
            VTK
          </a>
          <button disabled={!m} onClick={() => m && download(m, load + '-' + law)}>
            <Download />
            {t('要素', 'Elements')} CSV
          </button>
          <a href="./volume/wingbox-airframe.zip" download>
            <Download />
            {t('全6解', 'All 6')} ZIP
          </a>
          <a href={'../?creative=bwb&show=volume&case=rans&plot=pressure&lang=' + lang}>
            {t('RANS の圧力', 'RANS pressure')} ↗
          </a>
        </div>
      </div>
    </section>
  )
}
