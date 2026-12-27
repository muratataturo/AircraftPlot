import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Archive,
  ArrowUpRight,
  BatteryCharging,
  BookOpen,
  Boxes,
  BookmarkPlus,
  BookmarkCheck,
  Columns3,
  ChartSpline,
  Check,
  Clipboard,
  FileJson,
  FileSpreadsheet,
  Gauge,
  PanelLeft,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  MoveHorizontal,
  Thermometer,
  X,
} from 'lucide-react'
import { IconButton, query, type Locale } from '../../common'
import { app, destination } from '../../creativeHost'
import { ModeStudy } from '../volume/ModeStudy'
import { Mini } from '../Drawing'
import { href } from '../catalog'
import { saveCases } from '../metrics'
import type { Draft, Entry, T, View } from '../types'
import { labels, short, exportRows, exportStudy, units } from './format'
import { BatteryPanel } from './Battery'
import { Controls } from './Controls'
import { MissionPanel, ThermalPanel } from './Thermal'
import { PlasticityPanel, StructurePanel } from './Structures'
import { compute } from './compute'
import CompareRows from './CompareRows'
import { RestraintPanel } from './Restraint'
import { modules, emptyStudy, exercises, preset } from './study'
import type { Module, ViewProps } from './types'
import './engineering.css'

const icons = {
  mission: Gauge,
  thermal: Thermometer,
  restraint: MoveHorizontal,
  structure: Ruler,
  plasticity: Activity,
  battery: BatteryCharging,
}
const panels = {
  mission: MissionPanel,
  thermal: ThermalPanel,
  restraint: RestraintPanel,
  structure: StructurePanel,
  plasticity: PlasticityPanel,
  battery: BatteryPanel,
}
type Props = {
  openVolume: () => void
  draft: Draft
  record: Entry
  lookup: Map<string, Entry>
  pins: Draft[]
  view: View
  lang: Locale
  t: T
  close: () => void
  revise: (next: Draft) => void
  pin: () => void
  pinned: boolean
  unpin: (index: number) => void
  change: (draft: Draft, group: string) => void
}

export default function Engineering({
  openVolume,
  draft,
  record,
  pins,
  view,
  lang,
  t,
  close,
  change,
  revise,
  pin,
  lookup,
  pinned,
  unpin,
}: Props) {
  const [active, choose] = useState<Module>(() => {
    const module = query.get('module') as Module
    return modules.includes(module) ? module : 'mission'
  })
  const [edit, toggle] = useState(false)
  const [compare, setCompare] = useState(
    () => query.get('compare') === 'table6' || query.get('compare') === '1',
  )
  const [common, setCommon] = useState(() => query.get('common') === '1')
  const [shared, copied] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null),
    scroller = useRef<HTMLDivElement>(null)
  const input = useMemo(() => draft.engineering ?? emptyStudy(), [draft.engineering])
  const { settings, result } = useMemo(() => compute(draft.d, input), [draft.d, input])
  const concrete = preset(draft.id)
  const m = result.mission,
    b = result.structure,
    q = result.thermal,
    section = result.plasticity.section,
    battery = result.battery
  const moduleValues = {
    mission: m.state === 'ok' ? units(m.energyKwh, 'kWh', 2) : '—',
    thermal: q.state === 'ok' ? units(q.peakC, '°C', 1) : '—',
    restraint: result.restraint.state === 'ok' ? units(result.restraint.peakMpa, 'MPa', 1) : '—',
    structure: b.state === 'ok' ? units(b.peakMpa, 'MPa', 1) : '—',
    plasticity:
      section.state === 'ok'
        ? units(section.yieldedPct, '%') + ' ' + t('塑性域', 'yielded')
        : section.state === 'cutoff'
          ? t('未収束', 'Cutoff')
          : t('試験片', 'Coupon'),
    battery:
      battery.state === 'ok'
        ? units(battery.best.kg, 'kg', 2)
        : battery.state === 'fuel'
          ? t('電動化', 'Convert')
          : t('条件を確認', 'Check limits'),
  }
  const navigate = (module: Module) => {
    choose(module)
    toggle(false)
    if (scroller.current) scroller.current.scrollTop = 0
  }
  useEffect(() => {
    const ref = dialog.current!
    ref.showModal()
    return () => ref.close()
  }, [])
  useEffect(() => {
    if (!shared) return
    const timeout = setTimeout(() => copied(false), 1800)
    return () => clearTimeout(timeout)
  }, [shared])
  const update: ViewProps['update'] = (patch, segments) => {
    const next = {
      ...input,
      settings: { ...input.settings, ...patch },
      segments: segments ?? input.segments,
    }
    change(
      { ...draft, engineering: next },
      'study.' + (segments ? 'segments' : Object.keys(patch).join('.')),
    )
  }
  const adopt = () => {
    const r = result.resize
    if (r?.state !== 'ok') return
    revise({
      ...draft,
      d: r.design,
      engineering: { ...input, settings: { ...input.settings, ...r.overrides } },
    })
    setCommon(false)
    setCompare(true)
    navigate('battery')
  }
  const props: ViewProps = {
    t,
    draft,
    record,
    input,
    settings,
    result,
    go: navigate,
    update,
    adopt,
  }
  const Panel = panels[active]
  const compared = [
    draft,
    ...pins.map((p) => (common ? { ...p, engineering: draft.engineering } : p)),
  ]
  const link = (target?: string) => {
    const url = new URL(href(draft, lang, pins, target, view))
    url.searchParams.set('show', 'engineering')
    url.searchParams.set('module', active)
    if (compare && pins.length) {
      url.searchParams.set('compare', '1')
      if (common) url.searchParams.set('common', '1')
    }
    return url.href
  }
  const share = async () => {
    const url = link()
    try {
      await navigator.clipboard.writeText(url)
      copied(true)
    } catch {
      window.prompt(t('解析の共有リンク', 'Copy study link'), url)
    }
  }
  const reset = () => change({ ...draft, engineering: undefined }, '')
  const useExample = () => {
    if (!concrete) return
    change({ ...draft, engineering: concrete }, '')
    navigate(exercises[draft.id].module)
  }
  return (
    <dialog
      ref={dialog}
      className="en-window"
      data-module={active}
      aria-labelledby="en-title"
      onCancel={close}
      onClick={(event) => {
        if (event.target === dialog.current) close()
      }}
    >
      <div className="en-window-body">
        <header className="en-head">
          <Mini d={draft.d} paint={draft.paint} />
          <div className="en-id">
            <span>
              {app} · {t('工学解析', 'Engineering')}
            </span>
            <h2 id="en-title">{draft.name}</h2>
          </div>
          <div className="en-actions">
            <button
              type="button"
              className="en-volume"
              data-open-volume
              onClick={openVolume}
              aria-label={t('全機3DのFEMとCFD', '3D lab for full-airframe FEM and CFD')}
            >
              <Boxes />
              <span>{t('全機3D', '3D lab')}</span>
            </button>
            <button
              type="button"
              data-study-json
              onClick={() => exportStudy(draft, record, input, { ...result, settings })}
              aria-label={t('JSONで条件と結果を保存', 'Export inputs and results as JSON')}
            >
              <FileJson />
              <span>JSON</span>
            </button>
            <button
              type="button"
              data-study-csv
              onClick={() => exportRows(draft.id, result)}
              aria-label={t(
                'CSVで全モジュールの数表を保存',
                'Export series for all modules as CSV',
              )}
            >
              <FileSpreadsheet />
              <span>CSV</span>
            </button>
            <button
              type="button"
              className="en-share"
              aria-label={
                shared ? t('コピー完了', 'Copied') : t('共有リンクをコピー', 'Share study link')
              }
              onClick={share}
            >
              {shared ? <Check /> : <Clipboard />}
              <span aria-live="polite">
                {shared ? t('コピー完了', 'Copied') : t('共有', 'Share')}
              </span>
            </button>
            <a
              href={link(destination)}
              className="en-cross"
              target="_blank"
              rel="noreferrer"
              aria-label={t(destination + 'でこの解析を開く', 'Open this study in ' + destination)}
            >
              <span>{destination}</span>
              <ArrowUpRight />
            </a>
          </div>
          <IconButton
            className="en-close"
            title={t('解析を閉じる', 'Close engineering')}
            onClick={close}
          >
            <X />
          </IconButton>
        </header>
        <nav className="en-modules" aria-label={t('解析モジュール', 'Engineering modules')}>
          {modules.map((k) => {
            const Icon = icons[k]
            return (
              <button
                type="button"
                key={k}
                aria-pressed={active === k}
                data-module-tab={k}
                onClick={() => navigate(k)}
              >
                <Icon />
                <span>
                  <b>{t(...labels[k])}</b>
                  <strong>{t(...short[k])}</strong>
                  <small>{moduleValues[k]}</small>
                </span>
              </button>
            )
          })}
        </nav>
        <div className="en-mobile-row">
          <span>
            {t(...labels[active])} · {moduleValues[active]}
          </span>
          <button
            data-edit-conditions
            type="button"
            onClick={() => toggle(!edit)}
            aria-expanded={edit}
          >
            {edit ? <ChartSpline /> : <SlidersHorizontal />}
            {edit ? t('結果に戻る', 'See results') : t('条件を編集', 'Edit inputs')}
          </button>
        </div>
        <div className="en-body" data-edit={edit}>
          <aside className="en-inputs" key={active} aria-label={t('解析条件', 'Inputs')}>
            <Controls
              {...props}
              active={active}
              reset={reset}
              changeAircraft={(next, field) => change(next, 'study.aircraft.' + field)}
            />
            <button type="button" className="en-return" onClick={() => toggle(false)}>
              <PanelLeft />
              {t('結果に戻る', 'See results')}
            </button>
          </aside>
          <div className="en-results" ref={scroller}>
            <div className="en-result-header">
              <h3>{t(...labels[active])}</h3>

              <p>
                {t('教育用の概算', 'Concept study')} · {units(draft.d.mass, 'kg')}
              </p>
              <div className="en-compare-tools">
                {pins.length > 0 && (
                  <button
                    type="button"
                    className="en-link"
                    data-study-toggle
                    aria-expanded={compare}
                    onClick={() => setCompare(!compare)}
                  >
                    <Columns3 />
                    {compare ? t('比較を閉じる', 'Hide comparison') : t('基準と比較', 'Compare')} (
                    {pins.length})
                  </button>
                )}
                {pins.length < 3 && (
                  <button
                    type="button"
                    className="en-link"
                    data-study-pin
                    disabled={pinned}
                    onClick={() => {
                      pin()
                      setCompare(true)
                    }}
                  >
                    {pinned ? <BookmarkCheck /> : <BookmarkPlus />}
                    {pinned ? t('追加済み', 'Pinned') : t('基準に追加', 'Pin inputs')}
                  </button>
                )}
              </div>
            </div>
            {compare && pins.length > 0 && (
              <section className="en-panel en-compare">
                <div className="en-panel-head">
                  <h3>
                    {t('比較', 'Compare')} · {t(...labels[active])}
                  </h3>
                  <button
                    className="en-link"
                    data-study-compare-csv
                    type="button"
                    onClick={() => saveCases(compared, lookup)}
                  >
                    <FileSpreadsheet />
                    {t('全項目の比較CSV', 'All metrics CSV')}
                  </button>
                  <label className="cr-check">
                    <input
                      type="checkbox"
                      data-study-common
                      checked={common}
                      onChange={(e) => setCommon(e.target.checked)}
                    />
                    {t('編集中の解析条件を全案に適用', 'Use current overrides for each design')}
                  </label>
                </div>
                <div
                  className="en-table"
                  tabIndex={0}
                  role="region"
                  aria-label={t('解析値の比較', 'Analysis comparison')}
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{t('指標', 'Metric')}</th>
                        {[draft, ...pins].map((item, i) => (
                          <th scope="col" key={i}>
                            <div>
                              {i === 0 ? t('編集中', 'Current') : t('基準 ', 'Pin ') + i}
                              {i > 0 && (
                                <button
                                  type="button"
                                  aria-label={t('基準を外す ', 'Unpin ') + i}
                                  onClick={() => unpin(i - 1)}
                                >
                                  <X />
                                </button>
                              )}
                            </div>
                            <strong>{item.name}</strong>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <CompareRows
                        drafts={[draft, ...pins]}
                        t={t}
                        active={active}
                        common={common}
                      />
                    </tbody>
                  </table>
                </div>
                <p className="en-caption">
                  {common
                    ? t(
                        '解析の上書き値と指定区間だけを揃えます。未指定項目の初期値は各機体の寸法や質量で変わります。',
                        'Only overrides and custom duty are matched. Defaults still scale with each design.',
                      )
                    : t(
                        '各案の条件で再計算しています。比較表の横線は対象外または解が得られない項目です。',
                        'Each design uses its own settings. Dashes denote unavailable results.',
                      )}
                  {active === 'structure' &&
                    t(
                      ' 半翼長の10%を超えるたわみは小変形仮定に注意してください。',
                      ' Above 10% of semi-span, the small-deflection assumption may be unreliable.',
                    )}
                </p>
              </section>
            )}
            {active === 'structure' && <ModeStudy {...props} address={() => link()} />}
            <Panel {...props} />
            <div className="en-links">
              {concrete && (
                <button type="button" onClick={useExample}>
                  <RotateCcw />
                  {t('この機体の解析例の条件を使う', 'Load example assumptions')}
                </button>
              )}
              <a href="./examples/engineering/engineering-examples.zip" download>
                <Archive />
                {t('解析例 5機分', '5 worked examples')} · ZIP
              </a>
              <a
                href={'https://github.com/muratataturo/' + app + '/blob/master/ENGINEERING.md'}
                target="_blank"
                rel="noreferrer"
              >
                <BookOpen />
                {t('計算方法と検証', 'Models and validation')}
              </a>
            </div>
            <p className="en-disclaimer">
              {t(
                '材料・熱・電池の初期値は仮定です。実機の製造、運航、認証、安全判断には使用できません。',
                'Assumed material, thermal and cell data. Unsuitable for fabrication, operation, certification or safety decisions.',
              )}
            </p>
          </div>
        </div>
      </div>
    </dialog>
  )
}
