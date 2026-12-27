import { evaluate } from '../generated/kernel'
import { type Metric, formatted, metricTitle } from './metrics'
import { useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  CircleHelp,
  FileText,
  RefreshCcw,
  SlidersHorizontal,
  Wind,
} from 'lucide-react'
import { extra as Extra } from '../creativeHost'
import {
  type Design,
  type Controls,
  type Entry,
  type Facts,
  type T,
  type Field,
  type View,
  type Energy,
  canLine,
  facts,
  freeGlide,
  isFixed,
  isRotor,
  number,
  originName,
  paints,
  shapeName,
} from './types'
import { fields, fieldName, Slider } from './fields'
import { gradeName } from './Library'
import { encode } from './catalog'
import { compatible } from './wake/model'

export function Benchmarks({ r, t, d }: { r: Entry; t: T; d: Design }) {
  if (!r.check) return null
  const base = evaluate(r.base),
    o = evaluate(d)
  const calibrated = ['bwb', 'strut', 'ttbw'].includes(r.id)
  return (
    <div className="cr-bench">
      <h3>{t('報告値との照合', 'Study comparison')}</h3>
      <table>
        <thead>
          <tr>
            <th>{t('指標', 'Metric')}</th>
            <th>{t('報告', 'Reported')}</th>
            <th>{t('初期案', 'Baseline')}</th>
            <th>{t('編集中', 'Current')}</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(r.check) as Metric[]).map((k) => {
            const f = formatted(k, r.check![k], true)
            return (
              <tr key={k} data-reference={k}>
                <th>
                  {metricTitle(k, t, d)} <small>{f.unit}</small>
                </th>
                <td>{f.value}</td>
                <td>{formatted(k, base[k], true).value}</td>
                <td>{formatted(k, o[k], true).value}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="cr-hint">
        {calibrated
          ? t(
              '初期案は報告値に合わせた設定です。独立した検証には使えません。',
              'Baseline inputs are matched to the reported values. This comparison is not independent validation.',
            )
          : t(
              '初期案と編集中の値は簡易モデルの試算です。原資料と計算条件が異なる場合があります。',
              'Both baseline and current are simplified estimates. Assumptions may differ from the original study.',
            )}
      </p>
    </div>
  )
}
function Omissions({ codes, t }: { codes: string; t: T }) {
  const reasons: Record<string, string> = {
    range: t('収録範囲外', 'outside import range'),
    integer: t('整数でない', 'expected an integer'),
    above_max: t('最大速度より大きい', 'above maximum speed'),
    stall: t('速度と不整合', 'inconsistent speeds'),
    below_empty: t('空虚質量より小さい', 'below empty mass'),
    above_mtow: t('最大離陸質量を超過', 'above maximum takeoff mass'),
    aspect: t(
      '翼幅と面積から求めた縦横比が収録基準外',
      'span and area imply an atypical aspect ratio',
    ),
    tilt: t('双発傾転機のローター数が不明確', 'ambiguous disk count for a twin-engine tilt design'),
  }
  return (
    <div className="cr-omissions">
      <strong>{t('原資料から除外した項目', 'Excluded source fields')}</strong>
      <ul>
        {codes.split('|').map((item) => {
          const [key, reason] = item.split('/')
          const name =
            key === 'year'
              ? t('年', 'Year')
              : key in fields
                ? fieldName(key as keyof Facts, t)
                : key
          return (
            <li key={item}>
              {name} · {reasons[reason]}
            </li>
          )
        })}
      </ul>
      {t(
        '原資料の該当箇所をご確認ください。補完値は仮定です。',
        'Check the original record. Any fallback inputs are assumptions.',
      )}
    </div>
  )
}
const rotorLink = (id: string, t: T) =>
  './examples/?study=rotor&design=' + encodeURIComponent(id) + '&lang=' + t('ja', 'en')

function RotorNotice({ record, d, t }: { record: Entry; d: Design; t: T }) {
  const current = record.propSource && d.layout === 'multi'
  if (!current && !record.snapshot) return null
  const power = (evaluate(d).hoverKw ?? 0) * 1000
  return (
    <div className="cr-rotor" data-rotor-ref={record.id}>
      {current && power > 0 && record.energyWh ? (
        <>
          <b>
            {t('静止ホバリング', 'Stationary hover')} · {number(power, 1)} W
          </b>
          <span>
            {number(record.energyWh, 2)} Wh ÷ {t('入力電力', 'input power')} →{' '}
            {number((60 * record.energyWh) / power, 1)} {t('分', 'min')}
          </span>
          <span>
            {t(
              '定格容量を全て使う仮定です。機体は概略形状です。',
              'Assumes all nameplate energy is available. Geometry is schematic.',
            )}
          </span>
          {record.upperMass && (
            <span>
              {t('計算には質量上限の249 gを使用。', 'The reference uses the 249 g upper bound.')}
            </span>
          )}
        </>
      ) : (
        <b>{t('旧版の仮想形状 · 数値手順の確認用', 'Archived assumptions · numerical exercise')}</b>
      )}
      <a href={rotorLink(record.id, t)} data-rotor-comparison>
        {t('公表値と電池候補を比較', 'Reference times and battery options')} ↗
      </a>
    </div>
  )
}

export function Citation({
  r,
  t,
  d,
  inspiration,
}: {
  r: Entry
  t: T
  d: Design
  inspiration?: string
}) {
  const f = facts(r)
  const locator =
    r.origin === 'fast'
      ? (r.sheet === 'J' ? 'Jet' : 'Propeller') + ' · ' + t('列', 'col ') + r.col
      : r.row
        ? t('行', 'row ') + r.row
        : r.col
          ? t('列', 'col ') + r.col
          : r.rev
            ? 'rev. ' + r.rev
            : r.where
  return (
    <div className="cr-cite">
      <h3>{r.name}</h3>
      {r.ja && <p>{r.ja}</p>}
      {r.variant && <p>{r.variant}</p>}
      <div className="cr-tags">
        <span>{gradeName(r.grade, t)}</span>
        {r.year && <span>{r.year}</span>}
        {r.code && <span>{r.code}</span>}
      </div>
      {inspiration && (
        <>
          <a
            className="cr-ref"
            href={'https://doi.org/' + inspiration}
            target="_blank"
            rel="noreferrer"
          >
            DOI · {inspiration}
            <ArrowUpRight />
          </a>
          <p>
            {t(
              'この基本形状は題名から推定したテーマの一例です。原著の設計値は転記していません。',
              'This layout is suggested by the title. Its dimensions and inputs are illustrative, independent of the publication.',
            )}
          </p>
        </>
      )}
      {r.link && (
        <a className="cr-ref" target="_blank" rel="noreferrer" href={r.link}>
          {originName(r)}
          <ArrowUpRight />
        </a>
      )}
      {locator && !r.propSource && <small>{locator}</small>}
      {r.propSource && (
        <>
          <a className="cr-ref" target="_blank" rel="noreferrer" href={r.propSource}>
            {t('プロペラの仕様', 'Propeller specifications')} <ArrowUpRight />
          </a>
          <p>
            {number(r.energyWh, 2)} Wh · {t('ホバリング公表値', 'Published hover time')}{' '}
            {r.hoverMin ? number(r.hoverMin, 1) + ' min' : t('掲載なし', 'unavailable')}
          </p>
          <p>
            {t(
              '投影面積は4軸分。同軸の上下2基で1円板です。脚、ガード、ブレード形状は簡略化しています。',
              'Four projected areas. A coaxial pair shares one disk. Gear, guards and blades are schematic.',
            )}
          </p>
          <a
            className="cr-ref"
            href={'https://en.wikipedia.org/w/index.php?oldid=' + r.rev}
            target="_blank"
            rel="noreferrer"
          >
            Wikipedia · rev. {r.rev} <ArrowUpRight />
          </a>
        </>
      )}
      {r.plant && <p>{r.plant}</p>}
      {r.omitted && <Omissions codes={r.omitted} t={t} />}
      {r.origin === 'openap' && (
        <>
          <p>
            {t(
              'OpenAPのクリーン形態のモデル係数を使用。資料の翼幅と面積で k を等価な e に変換し、寸法を変えても e を保ちます。飛行試験値ではありません。',
              'Clean polar from OpenAP. We convert k to effective e at the original span and area and hold e fixed when resizing. These are model coefficients, not flight test values.',
            )}
          </p>
          {r.polar === 'clean' && (
            <a
              className="cr-ref"
              target="_blank"
              rel="noreferrer"
              href={r.link.replace('/aircraft/', '/dragpolar/')}
            >
              {t('機種別の抗力極線', 'Type-specific polar')}
              <ArrowUpRight />
            </a>
          )}
          <a
            className="cr-ref"
            target="_blank"
            rel="noreferrer"
            href="https://openap.dev/drag_thrust.html"
          >
            {t('抗力モデルの解説', 'Drag model')}
            <ArrowUpRight />
          </a>
        </>
      )}
      {r.note && (
        <>
          <p>{t(r.note[0], r.note[1])}</p>
          <p>{t(r.try![0], r.try![1])}</p>
        </>
      )}
      <Benchmarks r={r} d={d} t={t} />
      {r.origin !== 'new' && (
        <dl>
          {(Object.keys(fields) as (keyof Facts)[]).map(
            (k) =>
              f[k] != null && (
                <div key={k}>
                  <dt>
                    {fieldName(k, t, k === 'diameter' || k === 'rotors' ? r.layout : undefined)}
                  </dt>
                  <dd>
                    {r.upperMass && k === 'gross' ? '< ' : ''}
                    {k === 'cert'
                      ? f[k]
                      : number(
                          f[k],
                          r.propSource && (k === 'gross' || k === 'diameter') ? 4 : fields[k][3],
                        )}{' '}
                    {fields[k][2]}
                  </dd>
                </div>
              ),
          )}
        </dl>
      )}
      <p>
        {r.origin === 'new'
          ? t(
              'この基本形状は自由設計用の初期例です。全ての数値は仮定です。',
              'This starting layout is an original example. All inputs are assumptions.',
            )
          : t(
              '表には元資料にある値と単位換算値を表示します。欠測値、機種分類と補完した寸法は測定値として扱いません。',
              'This table lists available source data converted to SI. Missing fields, classifications and fitted geometry are not measurements.',
            )}
      </p>
      {r.origin !== 'new' && (
        <p>
          {t(
            '機体は資料を元にした概念形状です。翼型、胴体断面、取付位置、尾翼などは模式的です。',
            'The geometry is schematic. Profiles, cross sections, attachment points and tails are illustrative.',
          )}
        </p>
      )}
      <a className="cr-ref" href="./licenses/SOURCES.md" target="_blank" rel="noreferrer">
        {t('データの出典と利用条件', 'Data credits & terms')}
        <ArrowUpRight />
      </a>
    </div>
  )
}

export function Assumptions({ t }: { t: T }) {
  return (
    <div className="cr-terms">
      <p>
        <strong>
          {t(
            '教育・比較用の概念設計です。飛行計画、運航、製造や安全性の判断には使用できません。',
            'Concept studies for education only. Do not use for flight planning, operations, manufacturing or safety assessment.',
          )}
        </strong>
      </p>
      <h3>{t('入力と出典', 'Inputs and provenance')}</h3>
      <p>
        {t(
          '元の諸元、型式、版は「資料」で確認できます。設計はデータごとに作成します。一般資料では総質量、次に最大離陸質量の85%と空虚・最大の中間値の大きい方、次に空虚質量×1.25を採用。それ以外は機体クラスから仮定します。',
          'See Source for the original record and version. Ordinary records use gross mass, then the larger of 85% MTOM and the empty/maximum midpoint, then 1.25× empty mass. Other masses are illustrative class defaults.',
        )}
      </p>
      <p>
        {t(
          '翼面積がない場合は翼幅²/ARで補い、ARがない場合は基本形状の値を使用。巡航速度がなければ資料のマッハ数、または仮のCLから計算します。分類には誤りがあり得ます。',
          'Missing wing area uses span²/AR with a layout-specific fallback. Missing speed uses reference Mach or a representative lift coefficient. Layout assignments are heuristic.',
        )}
      </p>
      <h3>{t('巡航・滑空', 'Cruise and glide')}</h3>
      <code>
        q = ρV²/2 · AR = b²/S · CL = mg/(qS)
        <br />D = qS (CD₀ + CL²/(π AR e)) · P = DV
      </code>
      <p>
        {t(
          '乾燥標準大気と水平飛行を仮定します。M > 0.9、CL > 2.5、ARが0.35〜85の外では巡航試算を保留します。圧縮性・失速・構造・飛行限界は判定しません。滑空距離は無風、一定の揚抗比を仮定します。',
          'Dry standard atmosphere and level flight. No cruise projection above Mach 0.9, CL 2.5 or outside AR 0.35–85. Compressibility, stall, structure and flight limits are not solved. Glide distance assumes still air and constant L/D.',
        )}
      </p>
      <p>
        {t(
          '揚力線法は左右対称の直線テーパー翼を9項の奇数フーリエ級数で近似。先細りとねじりによる誘導効率に入力eを掛けます。後退角、胴体、推進器、支柱の効果は直接計算しません。',
          'The optional lifting-line model solves nine odd Fourier terms for a symmetric straight trapezoid. Induced efficiency from taper and twist multiplies e. Sweep, bodies, propulsion and struts are not resolved.',
        )}
      </p>
      <h3>{t('垂直飛行・浮力', 'Vertical flight and buoyancy')}</h3>
      <code>A = nπR² · P = (mg)³ᐟ² / (FM √(2ρA))</code>
      <p>
        {t(
          '静止空気中の独立円板を仮定。通常のヘリは1枚の有効円板、タンデムは2枚です。干渉・地面効果は含みません。飛行船の静浮力相当質量は空気とヘリウムの密度差×容積です。',
          'Hover assumes independent disks in still air. Conventional helicopters use one effective disk, tandem craft two. Interaction and ground effect are omitted. Airship lift uses the air–helium density difference times volume.',
        )}
      </p>
      <h3>{t('エネルギーと構造', 'Energy and structures')}</h3>
      <p>
        {t(
          '有効仕事を総合変換効率で割り、ホバーは軸動力を同じ効率で換算。電池はWh/kg、水素は120、液体燃料は43 MJ/kgで計算します。上昇・予備・移行・重量変化やタンクは含みません。太陽電池の日量は被覆面積×変換効率×換算日照時間です。',
          'Useful work and hover shaft energy are divided by the chosen efficiency. Storage uses pack Wh/kg, hydrogen 120 or fuel 43 MJ/kg. Climb, reserves, transition, changing mass and tanks are excluded. Daily PV uses covered area × cell efficiency × peak sun hours.',
        )}
      </p>
      <p>
        {t(
          'ボックス翼の構造重量のみ、Xuらの式11を使用。翼幅20.15〜27.95 m、合計面積55〜67 m²、荷重360〜440 kg/m²、先細り比0.45〜0.60に限定。論文と異なる取付角・材質・荷重条件は反映しません。',
          'For box wings only, Xu et al. Eq. 11 is restricted to span 20.15–27.95 m, total area 55–67 m², loading 360–440 kg/m² and taper 0.45–0.60. Changes to installation angles, materials or load cases are not modeled.',
        )}
      </p>
      <h3>{t('一括ダウンロード', 'Full downloads')}</h3>
      <p>
        {t(
          '展開後、index.html でオフライン検索できます。',
          'Extract a ZIP, then open index.html to search offline.',
        )}
      </p>
      <p>
        <a
          className="cr-ref"
          href="https://github.com/muratataturo/IAEA/releases/download/v1.1.0/aircraft-atlas-1.1.0.zip"
        >
          {t('全件の設計・試算・文献', 'Designs, estimates and bibliography')} · JSON + CSV
          <ArrowUpRight />
        </a>
      </p>
      <p>
        <a
          className="cr-ref"
          href="https://github.com/muratataturo/AircraftPlot/releases/download/v1.1.0/aircraft-models-1.1.0.zip"
        >
          {t('全件の3D概念モデル', 'All 3D concept models')} · GLB
          <ArrowUpRight />
        </a>
      </p>
      <a href="./licenses/SOURCES.md" target="_blank" rel="noreferrer" className="cr-ref">
        {t('参考資料とライセンス', 'Sources and licenses')}
        <ArrowUpRight />
      </a>
    </div>
  )
}
export type Panel = 'shape' | 'flight' | 'source'
export function Inspector(
  props: Controls & {
    view: View
    setView: (x: Partial<View>) => void
    setPaint: (color: string) => void
    tab: Panel
    select: (k: Panel) => void
    guide: () => void
    reset: () => void
    choose: () => void
  },
) {
  const { t, draft, record, view, setView, setPaint, tab, select, guide, patch, choose, reset } =
    props
  const d = draft.d,
    k = d.layout
  const wing = isFixed(d),
    rotor = isRotor(d),
    gas = k === 'blimp'
  const [part, expand] = useState(false)
  const slide = (key: Field) => <Slider {...props} key={key} k={key} />
  const labels: Record<string, [string, string]> = {
    blue: ['コバルト', 'Cobalt'],
    teal: ['ティール', 'Teal'],
    orange: ['オレンジ', 'Orange'],
    rose: ['ローズ', 'Rose'],
    slate: ['スレート', 'Slate'],
  }
  const energyNames: Record<Energy, string> = {
    fuel: t('液体燃料', 'Liquid fuel'),
    battery: t('バッテリー', 'Battery'),
    hydrogen: t('水素', 'Hydrogen'),
    glide: t('無動力・滑空', 'Glide'),
  }
  return (
    <>
      <div className="cr-panel-nav">
        {(
          [
            ['shape', SlidersHorizontal, t('形状', 'Design')],
            ['flight', Wind, t('飛行条件', 'Flight')],
            ['source', FileText, t('資料', 'Source')],
          ] as const
        ).map(([key, I, label]) => (
          <button key={key} aria-pressed={key === tab} onClick={() => select(key)} data-panel={key}>
            <I />
            {label}
          </button>
        ))}
      </div>
      <div className="cr-panel-body" key={tab + record.id}>
        {tab !== 'source' && (
          <>
            <div className="cr-inspect-title">
              <button onClick={choose} title={t('基本形状を選ぶ', 'Browse layouts')}>
                {shapeName(k, t)}
                <ChevronDown />
              </button>
              <button className="cr-reset" onClick={reset}>
                <RefreshCcw />
                {t('戻す', 'Reset')}
              </button>
            </div>
            <div className="cr-legend">
              <span>
                <i />
                {t('資料値', 'Source')}
              </span>
              <span>
                <i />
                {t('仮定・換算', 'Assumed')}
              </span>
              <span>
                <i />
                {t('編集済み', 'Edited')}
              </span>
            </div>
          </>
        )}
        {(tab === 'shape' || tab === 'flight') && <RotorNotice record={record} d={d} t={t} />}
        {(tab === 'shape' || tab === 'flight') && !draft.snapshot && compatible(d) && (
          <div className="cr-rotor">
            <a
              data-open-wake
              href={
                './examples/?' +
                new URLSearchParams({
                  study: 'wake',
                  wake: 'live',
                  lang: t('ja', 'en'),
                  design: draft.id,
                  draft: encode({ id: draft.id, name: draft.name, d: draft.d, paint: draft.paint }),
                })
              }
            >
              {t('今の形状で後流・電池・FEMを解く', 'Solve wake, battery and FEM for this shape')} ↗
            </a>
          </div>
        )}
        {tab === 'shape' && (
          <>
            <div className="cr-sliders">
              {slide('length')}
              {wing && slide('span')}
              {wing && slide('area')}
              {gas && slide('volume')}
              {(rotor || gas) && slide('diameter')}
              {['multi', 'lift', 'tilt'].includes(k) && slide('rotors')}
              {k === 'multi' && slide('engines')}
              {wing && slide('sweep')}
              {wing && slide('taper')}
              {wing && slide('dihedral')}
              {k === 'twin' && slide('gap')}
              {['truss', 'brace', 'electric'].includes(k) && slide('attach')}
              {k !== 'bwb' && !gas && slide('width')}
              {wing && slide('twist')}
              {wing && !rotor && d.drive !== 'none' && k !== 'dep' && slide('engines')}
            </div>
            <div className="cr-paint">
              <strong>{t('配色', 'Paint')}</strong>
              {Object.entries(paints).map(([id, c]) => (
                <button
                  aria-pressed={id === draft.paint}
                  key={id}
                  aria-label={t(...labels[id])}
                  onClick={() => setPaint(id)}
                  style={{ '--paint': c } as React.CSSProperties}
                />
              ))}
            </div>
            <p className="cr-hint">
              {gas
                ? t(
                    'ガス容積が静浮力に、寸法は表示に反映されます。',
                    'Gas volume sets lift. Dimensions control the illustration.',
                  )
                : k === 'box'
                  ? t(
                      '翼幅と合計面積は性能と構造質量に、先細り比は構造質量に反映します。ねじりや後退角は描画用です。',
                      'Span and total area affect performance and wing mass. Taper changes wing mass. Twist and sweep are visual.',
                    )
                  : wing && canLine(d)
                    ? t(
                        '翼幅と面積は性能に反映。先細り・ねじりは揚力線法で計算します。後退角や胴体形状は表示用です。',
                        'Span and area affect performance. Taper and twist affect lifting line. Sweep and body shape are visual.',
                      )
                    : wing
                      ? t(
                          '翼幅と面積が巡航性能に反映されます。ねじり・後退角・胴体形状は描画用です。',
                          'Span and area affect cruise. Twist, sweep and body shape are for display.',
                        )
                      : t(
                          'ローターの合計円板面積が計算に反映されます。',
                          'Performance uses total effective disk area.',
                        )}
            </p>
            <div className="cr-extras">
              <button aria-expanded={part} onClick={() => expand(!part)}>
                <span>{t('描画オプション', 'Drawing options')}</span>
                <ChevronDown />
              </button>
              {part && <Extra draft={draft} t={t} view={view} setView={setView} />}
            </div>
          </>
        )}
        {tab === 'flight' && (
          <>
            {wing && canLine(d) && (
              <label className="cr-select">
                {t('空力モデル', 'Aerodynamics')}
                <select
                  value={d.solver}
                  onChange={(e) => patch({ solver: e.target.value as Design['solver'] })}
                >
                  <option value="polar">{t('放物線型の抗力極線', 'Parabolic polar')}</option>
                  <option value="line">{t('揚力線理論＋抗力極線', 'Lifting line + polar')}</option>
                </select>
              </label>
            )}
            {!gas && k !== 'gyro' && (
              <label className="cr-select">
                {t('動力源', 'Energy source')}
                <select
                  value={d.energy}
                  onChange={(e) => {
                    const energy = e.target.value as Energy
                    patch({
                      energy,
                      eta:
                        energy === 'battery'
                          ? 0.8
                          : energy === 'hydrogen'
                            ? 0.36
                            : energy === 'glide'
                              ? 1
                              : 0.32,
                    })
                  }}
                >
                  {(Object.keys(energyNames) as Energy[])
                    .filter((k) => k !== 'glide' || freeGlide(d))
                    .map((k) => (
                      <option key={k} value={k}>
                        {energyNames[k]}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <div className="cr-sliders">
              {slide('mass')}
              {slide('alt')}
              {wing && slide('speed')}
              {wing && d.energy !== 'glide' && slide('km')}
              {rotor && k !== 'gyro' && slide('minutes')}
              {d.energy === 'battery' && slide('pack')}
              {k === 'solar' &&
                d.energy === 'battery' &&
                (['sun', 'coverage', 'solarEff', 'load'] as const).map(slide)}
              {wing && slide('cd0')}
              {wing && slide('e')}
              {rotor && k !== 'gyro' && slide('fm')}
              {!gas && k !== 'gyro' && d.energy !== 'glide' && slide('eta')}
            </div>
            <p className="cr-hint">
              {t(
                '燃料・電池・機体を含む総質量は固定です。エネルギー源や形状を変えても自動的に再計量しません。',
                'Total mass includes the vehicle and stored energy. Geometry and energy edits do not automatically resize mass.',
              )}
            </p>
          </>
        )}
        {tab === 'source' && <Citation r={record} t={t} d={d} inspiration={draft.inspiration} />}
        <button className="cr-help" onClick={guide}>
          {tab === 'source' ? <BookOpen /> : <CircleHelp />}
          {t('計算の仮定と適用範囲', 'Model scope and assumptions')}
        </button>
      </div>
    </>
  )
}
