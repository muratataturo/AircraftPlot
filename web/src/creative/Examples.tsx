import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  Archive,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  Boxes,
  Check,
  ChevronRight,
  Download,
  FileJson,
  Globe,
  Link2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Wind,
} from 'lucide-react'
import { useLanguage, type Locale, type Translator } from '../common'
import { evaluate } from '../generated/kernel'
import crmReference from '../generated/volume-crm-reference.json'
import { ResearchExamples } from './ResearchExamples'
import { encode, fresh, studies } from './catalog'
import { Mini, Projection, type Angle } from './Drawing'
import { fieldName, fields } from './fields'
import { guides, type Guide } from './guides'
import { exercises } from './engineering/study'
import { formatted, metricTitle, saveJSON, type Metric } from './metrics'
import { number, type Draft, type Design } from './types'
import '../base.css'
import './examples.css'

const root = document.getElementById('root')!
const app = root.dataset.app!
const other = app === 'IAEA' ? 'AircraftPlot' : 'IAEA'
const cases = guides.map((g) => {
  const record = studies.find((r) => r.id === g.id)!
  return { ...g, record, start: fresh(record) }
})
type Example = (typeof cases)[number]

function selection() {
  const [key, query] = location.hash.slice(1).split('?')
  const example = cases.find((item) => item.id === key) ?? cases[0]
  const raw = new URLSearchParams(query).get(example.field)
  const n = Number(raw)
  const valid =
    key === example.id && raw?.trim() && Number.isFinite(n) && n >= example.min && n <= example.max
  const original = example.start.d[example.field]
  const parsed = valid ? snap(n, example) : original
  return {
    example,
    value: parsed === snap(original, example) ? original : parsed,
    adjusting: false,
  }
}
function snap(n: number, guide: Guide) {
  const index = Math.round((n - guide.min) / guide.step)
  return Number((guide.min + index * guide.step).toFixed(5))
}
function editor(lang: Locale, draft: Draft, baseline?: Draft, target?: string) {
  const url = target
    ? new URL('https://muratataturo.github.io/' + target + '/')
    : new URL('../', location.href)
  url.searchParams.set('creative', draft.id)
  url.searchParams.set('lang', lang)
  if (baseline) {
    url.searchParams.set('draft', encode(draft))
    url.searchParams.set('pin', encode(baseline))
  }
  return url.href
}

function View({ draft, t }: { draft: Draft; t: Translator }) {
  const [angle, select] = useState<Angle>('iso')
  return (
    <div className="ex-view">
      <div className="ex-projection">
        <Projection draft={draft} angle={angle} />
      </div>
      <div className="ex-views" role="group" aria-label={t('機体の向き', 'View angle')}>
        {(
          [
            ['iso', t('立体', '3D')],
            ['top', t('上面', 'Top')],
            ['side', t('側面', 'Side')],
            ['front', t('正面', 'Front')],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={angle === key} onClick={() => select(key)}>
            {label}
          </button>
        ))}
      </div>
      <span className="ex-dimensions">
        {t('全長', 'Length')} {number(draft.d.length)} m <b>·</b> {t('翼幅', 'Span')}{' '}
        {number(draft.d.span)} m
      </span>
    </div>
  )
}

// A common horizontal axis follows the same variable and range as the slider.
// The open and filled dots are the original and current designs respectively.
function Trend({ metric, example, value }: { metric: Metric; example: Example; value: number }) {
  const { min, max, field, start } = example
  const read = (n: number) => evaluate({ ...start.d, [field]: n })[metric]!
  const line = useMemo(
    () => Array.from({ length: 41 }, (_, i) => read(i === 40 ? max : min + ((max - min) * i) / 40)),
    [example, metric],
  )
  const low = Math.min(...line),
    high = Math.max(...line)
  const y = (n: number) => (high === low ? 14 : 24 - ((n - low) * 20) / (high - low))
  const x = (n: number) => 5 + ((n - min) * 90) / (max - min)
  const before = start.d[field]
  return (
    <svg className="ex-trend" viewBox="0 0 100 28" aria-hidden="true">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        points={line.map((n, i) => 5 + (i * 90) / 40 + ',' + y(n)).join(' ')}
      />
      <circle
        cx={x(before)}
        cy={y(read(before))}
        r="3.2"
        fill="white"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx={x(value)} cy={y(read(value))} r="3.6" fill="currentColor" />
    </svg>
  )
}
function Readout({ example, d, t }: { example: Example; d: Design; t: Translator }) {
  const now = evaluate(d),
    base = evaluate(example.start.d)
  return (
    <dl className="ex-metrics" aria-live="polite" aria-atomic="true">
      {example.metrics.map((key) => {
        const current = formatted(key, now[key], true)
        const previous = formatted(key, base[key], true)
        return (
          <div key={key} data-metric={key}>
            <dt>{metricTitle(key, t, d)}</dt>
            <dd>
              <strong>{current.value}</strong> <span>{current.unit}</span>
            </dd>
            <dd className="ex-original">
              {t('初期', 'Original')} {previous.value}
            </dd>
            <dd>
              <Trend example={example} metric={key} value={d[example.field]} />
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
function Experiment({
  address,
  example,
  draft,
  change,
  t,
  lang,
}: {
  address: string
  example: Example
  draft: Draft
  change: (v: number, adjusting?: boolean) => void
  t: Translator
  lang: Locale
}) {
  const { start, record, field, min, max, step, trial, id } = example
  const original = start.d[field]
  const value = draft.d[field]
  const adjust = (input: HTMLInputElement, moving = false) => {
    const v = input.valueAsNumber
    change(v === snap(original, example) ? original : v, moving)
  }
  const edited = original !== value
  const unit = fields[field][2]
  const label = fieldName(field, t, draft.d.layout)
  const format = (n: number) => number(n, fields[field][3]) + (unit ? ' ' + unit : '')
  const baseline = edited ? start : undefined
  const explore = editor(lang, start) + '&show=explore'
  const engineering =
    editor(lang, draft, baseline) +
    '&show=engineering&module=' +
    exercises[id].module +
    '&preset=' +
    id
  const labNames: Record<string, [string, string]> = {
    box: ['翼の降伏と除荷後の変形', 'Wing yielding and residual curvature'],
    bwb: ['荷重倍数1.5での翼のたわみ', 'Wing deflection at 1.5 g'],
    evlift: ['電池の最適化と機体質量の反復計算', 'Battery sizing and mass iteration'],
    solar: ['気温と冷却による部品温度の変化', 'Component heating and cooling'],
    freya: ['電動化を仮定した電池の選定', 'Pack sizing for an electric conversion'],
  }
  return (
    <article className="ex-card" data-example={id}>
      <div className="ex-heading">
        <div>
          <p>{record.name}</p>
          <h2>{t(...example.title)}</h2>
        </div>
        <Share t={t} address={address} />
      </div>
      <View draft={field === 'diameter' || field === 'span' ? draft : start} t={t} />
      <div className="ex-experiment">
        <p className="ex-prompt">{t(...example.prompt)}</p>
        <div className="ex-adjust">
          <label htmlFor="ex-control">
            {label} <strong>{format(value)}</strong>
          </label>
          <div className="ex-quick">
            <button type="button" className="ex-try" onClick={() => change(trial)}>
              {t(format(trial) + 'で試す', 'Try ' + format(trial))}
            </button>
            <button
              type="button"
              className="ex-reset"
              aria-label={t('初期値に戻す', 'Reset to original')}
              title={t('初期値に戻す', 'Reset to original')}
              disabled={!edited}
              onClick={() => change(original)}
            >
              <RotateCcw />
            </button>
          </div>
        </div>
        <div className="ex-range">
          <span>{number(min, 4)}</span>
          <input
            type="range"
            id="ex-control"
            min={min}
            max={max}
            step={step}
            value={value}
            style={
              {
                '--pct': ((value - min) / (max - min)) * 100 + '%',
              } as React.CSSProperties
            }
            aria-valuetext={format(value)}
            onChange={(event) => adjust(event.currentTarget, true)}
            onPointerUp={(event) => adjust(event.currentTarget)}
            onKeyUp={(event) => adjust(event.currentTarget)}
            onBlur={(event) => adjust(event.currentTarget)}
          />
          <span>{number(max, 4)}</span>
        </div>
        <Readout example={example} d={draft.d} t={t} />
        <div className="ex-actions">
          <a className="ex-main" href={editor(lang, draft, baseline)}>
            <Sparkles />
            {t('Creative Mode で開く', 'Open in Creative Mode')}
            <ArrowRight />
          </a>
          <a className="ex-other" href={editor(lang, draft, baseline, other)}>
            {other === 'IAEA'
              ? t('IAEA で解析', 'Analyze in IAEA')
              : t('AircraftPlot で3D編集', 'Edit in AircraftPlot')}
            <ArrowUpRight />
          </a>
        </div>
        {edited && (
          <p className="ex-hint">
            {t('初期案も比較用に引き継ぎます。', 'The original will be pinned for comparison.')}
          </p>
        )}
        <a className="ex-engineering" href={engineering}>
          <Activity />
          <span>
            <b>{t('工学解析', 'Engineering')}</b>
            {t(...labNames[id])}
          </span>
          <ArrowRight />
        </a>
        <a
          className="ex-volume"
          href={
            editor(lang, draft, baseline) +
            '&show=volume&case=' +
            id +
            (id === 'bwb' ? '&plot=pressure' : '')
          }
        >
          <Boxes />
          <span>
            <b>{t('全機3D', '3D lab')}</b>
            {id === 'box'
              ? t('非線形FEMで左右の変形を比較', 'Compare asymmetric loading with FEM')
              : id === 'solar'
                ? t('CFDで翼の後流を調べる', 'Inspect the wake in CFD')
                : t('CFDの圧力をFEMへ転送', 'Transfer CFD pressure to FEM')}
          </span>
          <ArrowRight />
        </a>
        <a
          className="ex-volume ex-auto"
          data-example-design-flow
          href={editor(lang, draft, baseline) + '&show=volume&case=euler&body=design&grid=32'}
        >
          <Wind />
          <span>
            <b>{t('この設計で全機CFD', 'CFD on this design')}</b>
            {t('流体と構造を自動で格子分割', 'Mesh air and structure together')}
          </span>
          <ArrowRight />
        </a>
        {id === 'evlift' && (
          <a
            className="ex-volume ex-heat"
            href={editor(lang, draft, baseline) + '&show=volume&case=heat'}
          >
            <Activity />
            <span>
              <b>{t('3D熱応力', 'Thermoelasticity')}</b>
              {t('モーターの発熱と機体の膨張', 'Motor heating and airframe expansion')}
            </span>
            <ArrowRight />
          </a>
        )}
        {id === 'box' && (
          <a
            className="ex-volume ex-plastic"
            href={editor(lang, draft, baseline) + '&show=volume&case=plastic'}
          >
            <Boxes />
            <span>
              <b>{t('3D弾塑性', '3D plasticity')}</b>
              {t('除荷後に残る変形を調べる', 'Inspect permanent set after unloading')}
            </span>
            <ArrowRight />
          </a>
        )}
        {id === 'box' && (
          <a
            className="ex-volume ex-finite"
            href={editor(lang, draft, baseline) + '&show=volume&case=finite&plot=plastic'}
            data-example-finite
          >
            <Boxes />
            <span>
              <b>{t('有限ひずみ弾塑性', 'Finite-strain plasticity')}</b>
              {t(
                '4 g相当の荷重を8段階で加え、除荷する',
                'Apply and remove a 4 g load in eight steps each',
              )}
            </span>
            <ArrowRight />
          </a>
        )}
        {id === 'box' && (
          <div className="ex-sweep">
            <a
              href={editor(lang, start) + '&show=volume-data&batch=table6'}
              className="ex-box-volume"
            >
              <Boxes />
              {t('600案の全機FEMとCFDを比較', 'Compare 3D FEM and CFD for 600 variants')}
              <ChevronRight />
            </a>
            <a href={explore} className="ex-explore">
              <SlidersHorizontal />
              {t('600案を生成・比較', 'Explore 600 designs')}
              <ChevronRight />
            </a>
            <a href={explore + '&cap=24.05&goal=15'} className="ex-filtered">
              {t('翼幅 ≤ 24.05 m、揚抗比 ≥ 15 の4案', '4 matches · span ≤ 24.05 m, L/D ≥ 15')}
              <ChevronRight />
            </a>
            <a
              href={editor(lang, start) + '&show=engineering&module=structure&compare=table6'}
              className="ex-beams"
            >
              {t('4案の応力・たわみを比較', 'Compare stress and deflection for the four designs')}
              <ChevronRight />
            </a>
          </div>
        )}
      </div>
      <div className="ex-info">
        <p>{t(...example.note)}</p>
        <a href={record.link} target="_blank" rel="noreferrer">
          <BookOpen />
          {record.author} · {record.where}
          <ArrowUpRight />
        </a>
      </div>
      <div className="ex-downloads">
        {edited ? (
          <button onClick={() => saveJSON(draft, record)}>
            <FileJson />
            {t('変更案のJSON', 'Edited JSON')}
          </button>
        ) : (
          <a href={'./' + id + '.json'} download>
            <FileJson />
            {t('初期案のJSON', 'Original JSON')}
          </a>
        )}
        <a href={'./' + id + '.glb'} download>
          <Box />
          {t('初期案の3Dモデル', 'Original 3D model')} · GLB
        </a>
        {id === 'box' && (
          <a href="./box-600.csv" download>
            <Table2 />
            {t('600案のCSV', '600-case CSV')}
          </a>
        )}
        {id === 'box' && (
          <a href="./engineering/box-600-engineering.csv" download>
            <Table2 />
            {t('600案の工学解析CSV', '600-case engineering CSV')}
          </a>
        )}
      </div>
    </article>
  )
}
function Share({ t, address }: { t: Translator; address: string }) {
  const [state, set] = useState<'idle' | 'ok' | 'error'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => set('idle'), 2200)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <button
      className="ex-share"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(address)
          set('ok')
        } catch {
          set('error')
          window.prompt(t('このリンクをコピーしてください', 'Copy this link'), address)
        }
      }}
      title={t('この設計例のリンクをコピー', 'Copy example link')}
    >
      {state === 'ok' ? <Check /> : <Link2 />}
      <span aria-live="polite">
        {state === 'ok'
          ? t('コピー完了', 'Copied')
          : state === 'error'
            ? t('URLを選択してください', 'Select the URL')
            : t('リンクをコピー', 'Copy link')}
      </span>
    </button>
  )
}
function Gallery() {
  const { lang, t, toggle } = useLanguage()
  const [{ example, value, adjusting }, set] = useState(selection)
  const [study, focus] = useState(() => new URLSearchParams(location.search).get('study'))
  const sections = [
    ['crm', t('機体表面の圧力', 'Surface pressure')],
    ['euler', t('全機CFDを解く', 'Run CFD')],
    ['prisms', t('全幅RANSと変形', 'Full-span RANS + FEM')],
    ['levels', t('粘性流れと格子差', 'RANS grid comparison')],
    ['lift', t('同じ揚力で風洞と比較', 'Matched-lift comparison')],
    ['power', t('抗力から電池を選ぶ', 'Drag to battery sizing')],
    ['rotor', t('ホバリングと電池', 'Hover and battery sizing')],
    ['wake', t('後流と機体荷重', 'Rotor wakes and loads')],
    ['modes', t('電池配置と固有振動', 'Battery placement and vibration')],
    ['pulse', t('荷重と振動の時間変化', 'Dynamic response')],
    ['flutter', t('主翼のフラッター', 'Wing flutter')],
    ['gvt', t('X-57の地上振動試験', 'X-57 vibration test')],
    ['wallheat', t('発熱と空力荷重', 'Heat + aerodynamic loads')],
    ['flightheat', t('電池と3D過渡熱', 'Pack + 3D heat history')],
    ['sizing', t('温度条件と最軽量案', 'Thermal sizing')],
    ['expansion', t('熱変形と応力の時間変化', 'Thermal stress over time')],
    ['x57', t('X-57の電池比較', 'X-57 battery study')],
    ['paired', t('自動格子の比較', 'Mesh sensitivity')],
    ['equilibrium', t('搭載物と双方向連成', 'Coupled loads')],
    ['elastic', t('静的空力弾性', 'Static aeroelasticity')],
    ['wingbox', t('翼箱の内部', 'Wingbox')],
    ['material', t('降伏と除荷', 'Yielding')],
    ['tunnel', t('風洞のねじれ', 'Tunnel twist')],
    ['vertical', t('横滑りと尾翼', 'Sideslip')],
    ['skin', t('外板の厚さ', 'Skin thickness')],
    ['rans', t('粘性と抗力', 'Viscous drag')],
    ['cycle', t('全機の残留変位', 'Permanent set')],
    ['relief', t('慣性リリーフ', 'Inertia relief')],
  ]
  useEffect(() => {
    if (!study) return
    const section = Array.from(document.querySelectorAll<HTMLElement>('[data-research]')).find(
      (v) => v.dataset.research === study,
    )
    if (!section) return
    const frame = requestAnimationFrame(() => section.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [study])
  const { start, field } = example
  const draft = useMemo(
    () => (value === start.d[field] ? start : { ...start, d: { ...start.d, [field]: value } }),
    [start, field, value],
  )
  useEffect(() => {
    const update = () => {
      focus(new URLSearchParams(location.search).get('study'))
      set(selection())
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    document.title = t(...example.title) + ' · Examples · ' + app
  }, [lang, example])
  const url = new URL(location.href)
  url.searchParams.set('lang', lang)
  url.hash = example.id + (value === start.d[field] ? '' : '?' + field + '=' + value)
  const activeURL = url.href
  for (const key of ['study', 'load', 'law', 'field', 'run']) url.searchParams.delete(key)
  const address = url.href
  const target = study ? activeURL : address
  useEffect(() => {
    // WebKit limits history mutations. Recalculate and share immediately,
    // but only commit the URL when the slider stops or pauses.
    const from = location.href
    if (from === target) return
    const commit = () => {
      if (location.href === from) history.replaceState(null, '', target)
    }
    if (!adjusting) return commit()
    const timer = window.setTimeout(commit, 250)
    return () => window.clearTimeout(timer)
  }, [target, adjusting])
  const change = (n: number, moving = false) => {
    focus(null)
    set({ example, value: n, adjusting: moving })
  }
  return (
    <>
      <header className="ex-top">
        <nav className="ex-wrap" aria-label={t('メニュー', 'Main menu')}>
          <a className="brand" href={'../?lang=' + lang}>
            <img src="../icon.svg" alt="" />
            {app}
          </a>
          <a href={editor(lang, draft, draft === start ? undefined : start)} className="ex-brand">
            <Sparkles />
            Creative Mode
          </a>
          <button className="language" type="button" onClick={toggle}>
            <Globe />
            {t('EN', '日本語')}
          </button>
          <a
            className="ex-archive"
            download
            href="./creative-examples.zip"
            title={t('5機の設計例をまとめて保存（ZIP）', 'Download all five examples (ZIP)')}
          >
            <Archive />
            <span>{t('全例を保存', 'Download all')}</span> ZIP
          </a>
        </nav>
      </header>
      <main className="ex-wrap">
        <div className="ex-intro">
          <h1>Examples</h1>
          <p>
            {t(
              'Creative Mode で試してほしい5つの設計',
              'Five aircraft designs to try in Creative Mode',
            )}
          </p>
        </div>
        <nav
          className="ex-index"
          aria-label={t('流体・構造解析の例', 'Flow and structural examples')}
        >
          <span>CFD / FEM</span>
          {sections.map(([k, name]) => (
            <a
              key={k}
              href={'?lang=' + lang + '&study=' + k + url.hash}
              data-study={k}
              onClick={(e) => {
                if (e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
                const node = document.querySelector<HTMLElement>('[data-research="' + k + '"]')
                if (!node) return
                try {
                  history.replaceState(null, '', e.currentTarget.href)
                } catch {
                  return
                }
                e.preventDefault()
                focus(k)
                node.scrollIntoView({ block: 'start' })
              }}
            >
              {name}
            </a>
          ))}
        </nav>
        <div className="ex-grid">
          <nav className="ex-selector" aria-label={t('設計例', 'Aircraft examples')}>
            {cases.map((entry, i) => (
              <a
                key={entry.id}
                href={'#' + entry.id}
                onClick={(e) => {
                  if (e.button !== 0 || e.altKey || e.metaKey || e.shiftKey || e.ctrlKey) return
                  // Update the editor in the same event as the navigation. A queued
                  // hashchange can otherwise erase the first edit on the new aircraft.
                  const next = '#' + entry.id
                  if (location.hash !== next) {
                    try {
                      history.pushState(null, '', next)
                    } catch {
                      return // Let the browser follow the anchor.
                    }
                  }
                  e.preventDefault()
                  focus(null)
                  set(selection())
                }}
                data-case={entry.id}
                aria-current={example === entry ? 'page' : undefined}
                title={t(...entry.title)}
              >
                <Mini d={entry.start.d} paint={entry.start.paint} />
                <div>
                  <small>
                    0{i + 1} <b>/</b> {entry.record.name.split(' · ')[0]}
                  </small>
                  <strong>{t(...entry.title)}</strong>
                  <span>
                    {fieldName(entry.field, t, entry.start.d.layout)} →{' '}
                    {metricTitle(entry.metrics[0], t, entry.start.d)}
                  </span>
                </div>
                <span className="ex-short">{t(...entry.short)}</span>
                <ChevronRight />
              </a>
            ))}
          </nav>
          <Experiment
            key={example.id}
            address={address}
            example={example}
            draft={draft}
            change={change}
            t={t}
            lang={lang}
          />
        </div>
        <section className="ex-crm" data-research="crm" aria-labelledby="ex-crm-title">
          <figure>
            <img
              src="../crm.jpg"
              width={942}
              height={397}
              loading="lazy"
              alt={t(
                '全機の変位分布。左右の翼端で変位が大きい。',
                'Whole-airframe displacement, largest near the wing tips.',
              )}
            />
            <figcaption>
              <span>
                M 0.85 · {t('一次', '1st')} · {t('変位', 'Disp.')} ×25
              </span>
              <span>0</span>
              <i aria-hidden />
              <span>{crmReference.crm85.maxDispMm.toFixed(2)} mm</span>
            </figcaption>
          </figure>
          <div>
            <small>NASA CRM · DPW6 / SU2 → FEM</small>
            <h2 id="ex-crm-title">
              {t(
                'マッハ数を変えると、翼はどれだけたわむ？',
                'How does wing deflection change with Mach?',
              )}
            </h2>
            <p>
              {t(
                'マッハ0.35と0.85で、ナセルを通る流れと主翼まわりの圧力を見比べます。次に動圧をそろえ、全機の変形をもう一度計算してみてください。',
                'Compare the flow through the nacelles and the pressure around the wing at Mach 0.35 and 0.85. Then match dynamic pressure and solve for deformation again.',
              )}
            </p>
            <div className="ex-crm-links">
              <a
                data-example-crm="crm"
                href={'../?creative=bwb&show=volume&case=crm&plot=pressure&lang=' + lang}
              >
                M 0.35 · {t('圧力', 'Pressure')}
                <ArrowRight />
              </a>
              <a
                data-example-crm="crm85"
                href={'../?creative=bwb&show=volume&case=crm85&plot=movement&lang=' + lang}
              >
                M 0.85 · {t('変位', 'Displacement')}
                <ArrowRight />
              </a>
              <a
                data-example-crm="mach"
                href={'../?creative=bwb&show=volume&case=crm85&plot=mach&lang=' + lang}
              >
                {t('流れの断面', 'Flow slice')}
                <ArrowRight />
              </a>
              <a
                data-example-crm="muscl"
                href={'../?creative=bwb&show=volume&case=crm85m&plot=mach&lang=' + lang}
              >
                MUSCL · M 0.85
                <ArrowRight />
              </a>
              <a href="./volume/crm-airframe.zip" download>
                <Download /> ZIP
              </a>
            </div>
            <p className="ex-crm-note">
              {t(
                'NASAの研究用外形に基づく独自試算。垂直尾翼を含まず、推力なし。計算済みの非粘性流れから、均質な中実体の非線形FEMに圧力を渡します。',
                'Independent study of the public reference geometry, without a vertical tail or thrust. Precomputed inviscid pressure loads a homogeneous solid in a nonlinear FEM solve.',
              )}{' '}
              <a
                href={'https://github.com/muratataturo/' + app + '/tree/master/examples/volume/crm'}
              >
                {t('形状・条件・検証', 'Geometry, setup and checks')} ↗
              </a>
            </p>
          </div>
        </section>
        <ResearchExamples t={t} lang={lang} app={app} />
      </main>
      <footer className="ex-wrap ex-foot">
        <p>
          {t(
            '形状は模式図、性能は教育用の概算です。実機の製造・運航には使用できません。',
            'Illustrative geometry and educational estimates only. Unsuitable for construction or flight operations.',
          )}
        </p>
        <a
          href={'https://github.com/muratataturo/' + app + '/tree/master/examples'}
          target="_blank"
          rel="noreferrer"
        >
          GitHub · examples <ArrowUpRight />
        </a>
        <a href={'../?creative=bwb&show=volume-data&lang=' + lang}>
          <Table2 />
          {t('全機3Dの結果を検索', 'Browse 3D results')}
        </a>
        <a
          href={'../?creative=bwb&show=volume&case=stl&plot=pressure&lang=' + lang}
          data-example-stl
        >
          <Boxes />
          {t('全翼機のSTLを試す', 'Try a lifting-body STL')}
        </a>
        <a href={'../?creative=bwb&show=volume&case=su2&plot=stress&lang=' + lang} data-example-su2>
          <Boxes />
          {t('SU2の圧力と四面体FEM', 'SU2 and fitted FEM')}
        </a>
        <a href="./volume/volume-examples.zip" download>
          <Download />
          {t('全機3Dの10例', '3D lab · 10 studies')} · ZIP
        </a>
        <a href="./engineering/engineering-examples.zip" download>
          <Download />
          {t('5機の工学解析結果', 'Engineering results')} · ZIP
        </a>
        <a href="./creative-examples.zip" download>
          <Download />
          {t('全5機・GLB・CSV', 'All 5 designs · GLB · CSV')}
        </a>
      </footer>
    </>
  )
}
createRoot(root).render(<Gallery />)
