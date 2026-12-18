import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ExampleLink } from './creative/ExampleLink'
import {
  Sparkles,
  ArrowUpRight,
  ChartSpline,
  Check,
  ChevronDown,
  CodeXml,
  Cuboid,
  Drone,
  Eye,
  EyeOff,
  Fan,
  FileBox,
  FileImage,
  FileSpreadsheet,
  Layers,
  Moon,
  Plane,
  RotateCcw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react'
import { transfer } from './creative/transfer'
import { Field, IconButton, Tools, download, useLanguage } from './common'
import { Viewport } from './Viewport'
import { snapshot } from './export'
import {
  analysisLink,
  cases,
  captions,
  fields,
  groups,
  initial,
  link,
  liveries,
  loadParts,
  obj,
  pointsCSV,
  presets,
  read,
  transform,
  visibleGroups,
  type CaseId,
  type Part,
  type Settings,
} from './model'
import './base.css'
import './style.css'

const icons = { a320: Plane, a320_dist: Fan, drone: Drone }

function Studio() {
  const { lang, t, toggle } = useLanguage()
  const [s, set] = useState<Settings>(read)
  const [loaded, load] = useState<{ id: CaseId; parts: Part[] } | null>(null)
  const [failed, fail] = useState(false)
  const [version, retry] = useState(0)
  const [full, focus] = useState(false)
  const [details, show] = useState(true)
  const [notice, notify] = useState('')
  const update = useCallback(
    (changes: Partial<Settings>) => set((current) => ({ ...current, ...changes })),
    [],
  )
  const id = s.preset
  useEffect(() => {
    const cancel = new AbortController()
    fail(false)
    loadParts(id, cancel.signal)
      .then((parts) => {
        if (!cancel.signal.aborted) load({ id, parts })
      })
      .catch(() => {
        if (!cancel.signal.aborted) fail(true)
      })
    return () => cancel.abort()
  }, [id, version])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) focus(false)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => notify(''), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    document.documentElement.dataset.theme = s.dark ? 'dark' : 'light'
  }, [s.dark])

  const parts = useMemo(
    () => (loaded?.id === id ? transform(loaded.parts, id, s.values, s.explode) : []),
    [id, s.values, s.explode, loaded],
  )
  const selected = parts.filter((part) => !s.hidden.includes(part.group))
  const name = 'aircraftplot-' + id + (s.explode ? '-exploded' : '')
  const choose = (next: CaseId) => {
    if (id !== next)
      set({ ...initial(next), dark: s.dark, paint: s.paint, mode: s.mode, grid: s.grid })
  }
  const all = visibleGroups(id)
  function togglePart(key: string) {
    if (s.hidden.includes(key)) update({ hidden: s.hidden.filter((k) => k !== key) })
    else if (s.hidden.length < all.length - 1) update({ hidden: [...s.hidden, key] })
    else
      notify(t('少なくとも1つの部品を表示してください。', 'Keep at least one component visible.'))
  }
  function save(action: () => void) {
    if (!parts.length) {
      notify(t('読み込み後にもう一度お試しください。', 'Retry after the model loads.'))
      return
    }
    action()
  }
  const fieldSpec = fields(id, t)
  const area = ((s.values.root + presets[id].tipChord) * s.values.span) / 2
  const extend =
    id === 'drone'
      ? transfer(
          lang,
          'multi',
          { length: s.values.length, diameter: 2 * s.values.rotor, rotors: 6 },
          undefined,
          s.paint,
        )
      : transfer(
          lang,
          'jet',
          {
            length: s.values.length,
            span: s.values.span,
            sweep: s.values.sweep,
            area,
            taper: presets[id].tipChord / s.values.root,
            dihedral: s.values.dihedral,
          },
          undefined,
          s.paint,
        )
  const team = (
    <nav className="cases" aria-label={t('機体選択', 'Aircraft')}>
      {cases.map((key) => {
        const Icon = icons[key]
        return (
          <button key={key} aria-pressed={id === key} data-preset={key} onClick={() => choose(key)}>
            <Icon />
            {t(captions[key][0], captions[key][1])}
          </button>
        )
      })}
      <a
        href={'./?creative=bwb&lang=' + lang}
        className="creative-link"
        title="Creative Mode"
        aria-label="Creative Mode"
      >
        <Sparkles />
        <span>
          Creative <b>Mode</b>
        </span>
      </a>
      <ExampleLink lang={lang} />
    </nav>
  )
  return (
    <div className={'studio' + (full ? ' full' : '')}>
      <header className="top">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          AircraftPlot
        </div>
        {team}
        <Tools
          t={t}
          toggle={toggle}
          repo="AircraftPlot"
          href={() => link(s, lang)}
          actions={[
            {
              label: t('画像を保存  (.png)', 'Save image  (.png)'),
              icon: <FileImage />,
              run: () => save(() => snapshot(name, s.dark)),
            },
            {
              label: t('カラー3Dモデル  (.glb)', 'Color 3D model  (.glb)'),
              icon: <Cuboid />,
              run: () =>
                save(() => {
                  import('./glb')
                    .then(({ glb }) => glb(selected, s.paint))
                    .then((blob) => download(blob, name + '.glb'))
                    .catch(() => notify(t('GLBの出力に失敗しました。', 'Could not export GLB.')))
                }),
            },
            {
              label: t('3Dモデル  (.obj)', '3D model  (.obj)'),
              icon: <FileBox />,
              run: () => save(() => download(obj(selected), name + '.obj')),
            },
            {
              label: t('点群データ  (.csv)', 'Point cloud  (.csv)'),
              icon: <FileSpreadsheet />,
              run: () => save(() => download(pointsCSV(selected), name + '.csv')),
            },
          ]}
        >
          <IconButton
            title={s.dark ? t('ライトモード', 'Light mode') : t('ダークモード', 'Dark mode')}
            onClick={() => update({ dark: !s.dark })}
          >
            {s.dark ? <Sun /> : <Moon />}
          </IconButton>
        </Tools>
      </header>
      <main className="work">
        <Viewport
          s={s}
          parts={parts}
          t={t}
          update={update}
          fullscreen={full}
          expand={() => focus(!full)}
          failed={failed}
          retry={() => retry((n) => n + 1)}
        />
        <aside className="inspector" aria-label={t('設計と表示', 'Design and visibility')}>
          <section className="geometry">
            <div className="section-title">
              <h2>
                <SlidersHorizontal />
                {t('形状パラメータ', 'Geometry')}
              </h2>
              <button className="reset" onClick={() => set({ ...initial(id), dark: s.dark })}>
                <RotateCcw />
                {t('リセット', 'Reset')}
              </button>
            </div>
            {Object.entries(s.values).map(([key, value]) => (
              <Field
                key={id + key}
                name={key}
                {...fieldSpec[key as keyof typeof fieldSpec]}
                t={t}
                value={value}
                onChange={(n) => update({ values: { ...s.values, [key]: n } })}
              />
            ))}
          </section>
          <div className="paint">
            <span>{t('機体カラー', 'Livery')}</span>
            <div>
              {Object.entries(liveries).map(([key, [color, , ja, en]]) => (
                <button
                  key={key}
                  title={t(ja, en)}
                  aria-label={t(ja, en)}
                  aria-pressed={s.paint === key}
                  onClick={() => update({ paint: key })}
                  style={{ '--paint': color } as React.CSSProperties}
                >
                  {s.paint === key && <Check />}
                </button>
              ))}
            </div>
          </div>
          <section className="components">
            <div className="section-title">
              <h2>
                <button onClick={() => show(!details)} aria-expanded={details}>
                  <Layers />
                  {t('部品表示', 'Components')}
                  <ChevronDown className="expand" />
                </button>
              </h2>
              <button
                className="reset"
                disabled={!s.hidden.length}
                onClick={() => update({ hidden: [] })}
              >
                {t('すべて表示', 'Show all')}
              </button>
            </div>
            {details && (
              <div className="components-list">
                {all.map((key) => {
                  const visible = !s.hidden.includes(key)
                  return (
                    <button key={key} aria-pressed={visible} onClick={() => togglePart(key)}>
                      <span>{t(...groups[key])}</span>
                      {visible ? <Eye /> : <EyeOff />}
                    </button>
                  )
                })}
              </div>
            )}
          </section>
          {id !== 'drone' && (
            <section className="analysis">
              <a target="_blank" rel="noreferrer" href={analysisLink(s, lang)}>
                <ChartSpline />
                {t('IAEAで巡航性能を計算', 'Analyze cruise in IAEA')}
                <ArrowUpRight />
              </a>
              <p>
                {t('翼幅と台形近似の翼面積を引き継ぎます。', 'Transfers span and trapezoid area.')}
                <br />
                {s.values.span.toFixed(1)} m · {area.toFixed(2)} m²
              </p>
            </section>
          )}
          <section className="extended-case">
            <a className="creative-extend" target="_blank" rel="noreferrer" href={extend}>
              <Sparkles />
              {t('この寸法で自由設計', 'Use dimensions in Creative Mode')}
              <ArrowUpRight />
            </a>
            <p>
              {id === 'drone'
                ? t(
                    '全長、ローター数と直径、配色を引き継ぎます。',
                    'Transfers length, rotor count, diameter and livery.',
                  )
                : t(
                    '全長、主翼寸法と配色を引き継ぎます。発動機の配置は基本形状に戻ります。',
                    'Transfers length, wing dimensions and livery. Propulsion follows the new layout.',
                  )}
            </p>
          </section>
          <footer className="info">
            {t('CSVを基にした概念モデルです。', 'Concept geometry derived from CSV.')}{' '}
            <a href="https://github.com/muratataturo/AircraftPlot" target="_blank" rel="noreferrer">
              <CodeXml />
              GitHub
            </a>
          </footer>
        </aside>
      </main>
      {notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
    </div>
  )
}

const Creative = lazy(() => import('./creative/Workbench'))
createRoot(document.getElementById('root')!).render(
  new URLSearchParams(location.search).has('creative') ? (
    <Suspense
      fallback={
        <div className="cr-start" role="status">
          Creative Mode…
        </div>
      }
    >
      <Creative />
    </Suspense>
  ) : (
    <Studio />
  ),
)
