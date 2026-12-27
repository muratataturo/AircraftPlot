import { type Panel, type Change, show, signed, pct } from './data'
import { dominant } from './motionData'
import { type Criterion, type Scan, type Search, threshold } from './pressure'
import { Plot, bounds, evenly } from './Plots'
import type { T } from '../types'

const keys: Criterion[] = ['roots', 'damped']
const rate = (key: Criterion) => (key === 'roots' ? '0%' : '1%')
const jump = (set: Change, key: Criterion) => set({ damped: key === 'damped', scanPoint: -1 })
const endpoint = (s: Search) => s.hiPa ?? s.pressures[s.pressures.length - 1]

export function PressureInputs({ c, set, t }: Panel) {
  return (
    <>
      <label className="s10-check">
        <input
          type="checkbox"
          data-s10-scan
          checked={c.requireQ}
          onChange={(e) => set({ requireQ: e.target.checked })}
        />
        {t('迎角7°で動圧を上げた場合も調べる', 'Also screen a pressure ramp at 7°')}
      </label>
      {c.requireQ && (
        <div className="s10-ramp-input">
          <label className="s10-slider">
            <span>{t('目標動圧', 'Target pressure')}</span>
            <input
              type="range"
              min={800}
              max={5000}
              step={50}
              data-s10-target
              value={c.targetQ}
              aria-label={t('目標動圧', 'Target pressure')}
              onChange={(e) => set({ targetQ: Number(e.target.value) })}
            />
            <b>{c.targetQ} Pa</b>
          </label>
          <div className="s10-knob">
            <span>{t('探索時の構造減衰比', 'Dry damping in ramp')}</span>
            <div className="s10-choice">
              {keys.map((key) => (
                <button
                  key={key}
                  data-s10-damp={key}
                  aria-pressed={c.damped === (key === 'damped')}
                  onClick={() => jump(set, key)}
                >
                  {rate(key)}
                </button>
              ))}
            </div>
          </div>
          <p className="s10-note">
            {t(
              '7°の探索だけに減衰比を適用します。表のσは従来の35条件での最大値です。下段のqは7°で3モードが減衰した動圧です。開始区間の下端か、交差しなかった場合は最後の計算点を整数で切り捨てて表示します。',
              'Damping applies only to this extra scan. σ still uses the original 35 cases. The second line gives the lower end of the 7° bracket, or the last decaying sample if no crossing was found. This value must reach the target. Only the displayed pressure is rounded down.',
            )}
          </p>
        </div>
      )}
    </>
  )
}

function interval(s: Search, t: T) {
  if (s.status === 'bracketed') return show(s.loPa, 2) + ' – ' + show(s.hiPa, 2) + ' Pa'
  if (s.status === 'no_crossing') return t('5,000 Paまで交差なし', 'No crossing through 5,000 Pa')
  if (s.status === 'positive_at_start') return t('開始点で減衰せず', 'No decay at start')
  return t('判定保留', 'Unresolved')
}

export function PressureDetail({ scan, c, set, t }: Panel & { scan: Scan }) {
  const selectedKey = c.damped ? 'damped' : 'roots'
  const search = scan.search[selectedKey]
  const at = scan.samples[c.scanPoint]?.qPa ?? endpoint(search)
  const pick = (q: number) => set({ scanPoint: scan.samples.findIndex((s) => s.qPa === q) })
  const current = scan.samples.find((s) => s.qPa === at)!
  const rows = keys.map((key, i) => ({
    label: t('減衰 ', 'Damping ') + rate(key),
    values: scan.samples.map((s) => ({
      x: s.qPa,
      y: dominant(s[key])?.growth ?? null,
      id: String(s.qPa),
    })),
    color: i ? '#a7510c' : '#006d73',
    dash: !!i,
  }))
  const end = 500 * Math.ceil(Math.max(c.targetQ, ...scan.samples.map((s) => s.qPa)) / 500)
  const x = evenly(0, end, 4)
  const y = bounds([0, ...rows.flatMap((r) => r.values.flatMap((p) => (p.y == null ? [] : [p.y])))])
  return (
    <section
      className="s10-ramp-panel"
      aria-label={t('桁厚と開始動圧', 'Spar gauge and onset pressure')}
    >
      <h3>
        {t('増幅が始まる動圧', 'Onset pressure')} · {show(scan.sparMm)} mm · 7°
      </h3>
      <div className="s10-ramp-pair">
        {keys.map((k) => {
          const s = scan.search[k],
            lo = threshold(scan, k)
          return (
            <button
              key={k}
              aria-pressed={k === selectedKey}
              data-s10-interval-for={k}
              onClick={() => jump(set, k)}
            >
              <span>
                {t('減衰 ', 'Damping ')}
                {rate(k)}
              </span>
              <b>{interval(s, t)}</b>
              <span>
                {lo == null
                  ? t('判定保留', 'Unresolved')
                  : lo >= c.targetQ
                    ? t('目標に到達', 'Meets target')
                    : t('目標未達', 'Below target')}
              </span>
            </button>
          )
        })}
      </div>
      <p className="s10-note">
        {t(
          '両方の探索で求めた各動圧で、3モードの最大成長率を比較します。縦の破線は目標動圧です。',
          'Both scans are evaluated at the same set of sampled pressures. Each line follows the largest growth rate among the three modes. The vertical dashed line marks the target.',
        )}
      </p>
      <h4>{t('最大成長率', 'Maximum growth rate')} σ (1/s)</h4>
      <Plot
        rows={rows}
        x={x}
        y={y}
        id={String(at)}
        choose={(s) => pick(Number(s))}
        label={t('動圧', 'Dynamic pressure') + ' (Pa)'}
        desc={t('構造減衰比0%と1%の場合', 'Growth at 0% and 1% dry damping')}
        guides={[{ value: c.targetQ, color: '#526379', dashed: true }]}
      />
      <label className="s10-knob">
        <span>{t('計算点を選択', 'Inspect a sample')}</span>
        <select data-s10-probe value={at} onChange={(e) => pick(Number(e.target.value))}>
          {scan.samples.map((r) => (
            <option key={r.qPa} value={r.qPa}>
              {show(r.qPa, 2)} Pa{' '}
              {search.hiPa === r.qPa
                ? t('· 上端', '· Upper')
                : search.loPa === r.qPa
                  ? t('· 下端', '· Lower')
                  : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="s10-reading">
        {keys.map((k) => {
          const pole = dominant(current[k])
          return (
            <span key={k}>
              {rate(k)} · σ
              <b data-s10-probe-growth={k}>{pole ? signed(pole.growth, 4) + ' /s' : '—'}</b>
              {pole && (
                <small>
                  {t('モード', 'Mode ')}
                  {current[k].indexOf(pole) + 1} · {show(pole.hz, 3)} Hz
                </small>
              )}
            </span>
          )
        })}
        <span>
          {t('たわみ比', 'Tip / span')}
          <b>{pct(current.tipRatio)}</b>
          {show(current.speedMps)} m/s
        </span>
      </div>
      <p className="s10-note">
        {t(
          '後縁重り、密度1.225 kg/m³、400 Paからの数値探索です。計算点の間の増幅、他のモードや実機での安全余裕は分かりません。',
          'Numerical scans start at 400 Pa with TE instrumentation and density 1.225 kg/m³. Instability between samples or in other modes can be missed. No flight margin is implied.',
        )}
      </p>
    </section>
  )
}
