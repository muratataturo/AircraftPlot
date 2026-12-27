import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import type { Locale, Translator } from '../common'
import study from '../generated/placement.json'
import { encode } from './catalog'
import { fmt } from './engineering/format'
import { initialModes, type ModeOptions } from './volume/modes'
import { modeParams, SolveShape } from './volume/ModeStudy'
import { viscousCases } from './volume/viscous'
import './placement.css'

const sites = ['center', 'aft', 'pair', 'uniform'] as const
const grids = [24, 32, 48] as const
type Site = (typeof sites)[number]
type Grid = (typeof grids)[number]
type Props = { t: Translator; lang: Locale; app: string }
const q = new URLSearchParams(location.search)
const active = q.get('study') === 'modes'
const initialSite = sites.find((k) => active && k === q.get('site')) ?? 'center'
const initialGrid = grids.find((n) => active && n === Number(q.get('modeN'))) ?? 32
const initialNumber = [1, 2, 3, 4].find((i) => active && i === Number(q.get('mode'))) ?? 1

export function PlacementExample({ t, lang, app }: Props) {
  const [site, select] = useState<Site>(initialSite)
  const [grid, mesh] = useState<Grid>(initialGrid)
  const [mode, pick] = useState(initialNumber - 1)
  const [live, begin] = useState(active)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (live) return
    const watch = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) begin(true)
    })
    watch.observe(panel.current!)
    return () => watch.disconnect()
  }, [live])
  const base = viscousCases['sa-electric32'].draft!
  const label = {
    center: t('中央', 'Center'),
    aft: t('後方', 'Aft'),
    pair: t('左右分割', 'Split'),
    uniform: t('均等密度', 'Uniform'),
  }
  const values = study.hz[site][grid]
  const scores = study.mac[site][grid].map((v) => v[mode])
  const best = scores.indexOf(Math.max(...scores))
  const opts: ModeOptions = {
    ...initialModes,
    resolution: grid,
    payloadKg: site === 'uniform' ? 0 : study.kg,
    center: [site === 'aft' ? 0.65 : 0.42, site === 'pair' ? 0.38 : 0, 0.5],
    symmetric: site === 'pair',
  }
  const url = (section: string) =>
    new URLSearchParams({
      lang,
      creative: base.id,
      draft: encode(base),
      show: 'engineering',
      module: section,
    })
  const edit = url('structure')
  modeParams(opts, mode).forEach((v, k) => edit.set(k, v))
  const thermal = url('battery')
  thermal.set('flightheat', '1')
  thermal.set('stack', '85x57')
  thermal.set('sample', '3')
  if (site === 'pair') thermal.set('cool', 'paired')
  if (site === 'aft') thermal.set('cool', 'aft')
  const update = (s: Site, n: Grid, i: number) => {
    select(s)
    mesh(n)
    pick(i)
    begin(true)
    const params = new URLSearchParams({
      lang,
      study: 'modes',
      site: s,
      modeN: String(n),
      mode: String(i + 1),
    })
    history.replaceState(null, '', '?' + params + location.hash)
  }
  const file = './volume/prisms/electric/'
  const gh = 'https://github.com/muratataturo/' + app
  const physical = site === 'uniform' ? undefined : study.thermal[site]
  return (
    <section
      className="ex-crm ex-placement"
      ref={panel}
      data-research="modes"
      aria-labelledby="mv-example-title"
    >
      <div className="ex-placement-text">
        <small>
          {t('電動の翼胴一体型', 'Electric blended wing')} · {base.d.mass} kg · TET4
        </small>
        <h2 id="mv-example-title">
          {t(
            '電池を動かすと、どこが振動する？',
            'Where does the wing vibrate when the battery moves?',
          )}
        </h2>
        <p>
          {t(
            '電池の配置と格子を選んでください。各セルは選択中の次数の固有振動数です。総質量と形状、剛性は一定です。',
            'Pick a pack location and a grid. Each cell shows the selected natural frequency at fixed mass, shape and material stiffness.',
          )}
        </p>
        <table className="ex-placement-table" data-modes-grid>
          <caption>
            {t(mode + 1 + '次の固有振動数', 'Mode ' + (mode + 1) + ' frequency')} · Hz
          </caption>
          <thead>
            <tr>
              <th>{t('配置', 'Site')}</th>
              {grids.map((n) => (
                <th scope="col" key={n}>
                  N {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s}>
                <th scope="row">{label[s]}</th>
                {grids.map((n) => (
                  <td key={n}>
                    <button
                      type="button"
                      data-placement={s + '-' + n}
                      aria-pressed={site === s && grid === n}
                      aria-label={fmt(study.hz[s][n][mode], 2) + ' Hz · ' + label[s] + ' N ' + n}
                      onClick={() => update(s, n, mode)}
                    >
                      {fmt(study.hz[s][n][mode], 2)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ex-crm-note">
          {t(
            '電池423.94 kgを前後方向42%の中央、65%の後方、または42%で半幅の±38%に分割。均等密度では全質量を体積で配分します。',
            'The 423.94 kg pack sits at 42% length, at 65%, or at 42% split across ±38% of half-width. Uniform assigns all mass by volume.',
          )}
        </p>
        <table className="ex-placement-table" data-placement-response>
          <caption>
            {t(
              '巡航終了時の変形と応力、飛行中と冷却中の最高温度',
              'Cruise-end response and peak temperatures through cooldown',
            )}{' '}
            · N 32
          </caption>
          <thead>
            <tr>
              <th>{t('配置', 'Site')}</th>
              <th>mm</th>
              <th>MPa</th>
              <th>{t('電池', 'Cell')} °C</th>
              <th>{t('機体', 'Body')} °C</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(study.thermal) as (keyof typeof study.thermal)[]).map((k) => {
              const row = study.thermal[k]
              return (
                <tr key={k} data-current={site === k}>
                  <th scope="row">{label[k]}</th>
                  {[row.mm, row.mpa, row.cellC, row.solidC].map((n, i) => (
                    <td key={i}>{n.toFixed(i ? 2 : 3)}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
        <p data-placement-peak>
          {physical
            ? t(
                label[site] + 'の配置で過渡熱12条件の電池最高温度は',
                'Across 12 thermal samples the ' + label[site].toLowerCase() + ' pack reached ',
              ) +
              fmt(physical.highC, 3) +
              ' °C.'
            : t(
                '均等密度は振動解析の比較用です。電池の位置を仮定する熱解析の対象外です。',
                'Uniform density is a modal control. Thermal studies require a pack location.',
              )}
        </p>
        <div className="ex-crm-links">
          <a href={'../?' + edit} data-placement-edit>
            {t('固有振動を編集', 'Edit modes')} <ArrowRight />
          </a>
          {physical && (
            <a href={'../?' + thermal} data-placement-heat>
              {t('N 32 で熱と応力を再計算', 'Rerun N 32 heat and stress')} <ArrowRight />
            </a>
          )}
          <a href={file + 'modes.csv'} download>
            {t('振動', 'Modes')} CSV <Download />
          </a>
          <a href={file + 'placement.csv'} download>
            {t('過渡熱', 'Heat')} CSV <Download />
          </a>
          <a href={gh + '/releases/download/v1.8.0/modes.zip'}>
            {t('全ケース', 'All cases')} ZIP <Download />
          </a>
        </div>
        <p className="ex-crm-note">
          {t(
            '中実体の微小振動で、内部骨組み、減衰、空力、初期応力を省いています。格子による差が大きく、周波数は未収束です。変形と応力は別の非線形静解析で求めています。',
            'These small vibrations of a filled solid omit internal framing, damping, aerodynamic forces and prestress. Frequencies remain grid-sensitive. A separate nonlinear static solve gives deflection and stress.',
          )}{' '}
          <a href={gh + '/tree/master/examples/volume/prisms#modes'}>{t('計算条件', 'Method')} ↗</a>
        </p>
      </div>
      <div className="ex-placement-viz">
        <strong>
          {label[site]} · N {grid} · {fmt(values[mode], 3)} Hz
        </strong>
        {live && (
          <SolveShape
            key={site + '-' + grid}
            d={base.d}
            settings={opts}
            first={mode}
            t={t}
            auto
            onMode={(i) => update(site, grid, i)}
            reference={{ hash: study.grids[grid], values }}
          />
        )}
        {site !== 'uniform' && (
          <div className="ex-placement-mac" data-placement-mac>
            <strong>
              {t(
                '均等密度の各モードとの形状の一致度',
                'Shape match with each uniform-density mode',
              )}{' '}
              · MAC
            </strong>
            <div>
              {scores.map((v, i) => (
                <button
                  key={i}
                  type="button"
                  data-mac-index={i + 1}
                  data-best={i === best}
                  onClick={() => update('uniform', grid, i)}
                  aria-describedby="ex-mac-instruction"
                >
                  <span>{t(i + 1 + '次', 'Mode ' + (i + 1))}</span>
                  <b>{v.toFixed(3)}</b>
                  <i style={{ width: Math.min(100, v * 100) + '%' }} />
                </button>
              ))}
            </div>
            <p className="ex-crm-note" id="ex-mac-instruction">
              {t(
                '1に近いほど、同じ格子で変形の形が似ています。比較したい次数を押すと均等密度の振動に切り替わります。',
                'A value near 1 indicates similar shapes on this grid. Choose a reference mode to see the uniform-density motion.',
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
