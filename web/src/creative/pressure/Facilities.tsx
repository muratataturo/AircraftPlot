import { ArrowRight, Download } from 'lucide-react'
import type { Translator } from '../../common'
import {
  fmt,
  signed,
  slotFor,
  type Database,
  type Paired,
  type Settings,
  type Select,
} from './model'

export function Facilities({
  t,
  db,
  state,
  choose,
  pair,
}: {
  t: Translator
  db: Database
  state: Settings
  choose: Select
  pair: Paired
}) {
  const { shared, peak, selected } = pair
  const count = shared.spread.n
  const station = db.layout[state.station]
  const tap = station.eta
  const target = peak[state.facility]
  const rowNames = { ntf: 'CFD − NTF', ames: 'CFD − Ames', spread: 'Ames − NTF' }
  const side = (s: string) => (s === 'upper' ? t('上面', 'Upper') : t('下面', 'Lower'))
  return (
    <section className="cp-shared" aria-labelledby="cp-common">
      <div className="cp-label">
        <h3 id="cp-common">
          {t('2つの風洞に共通する', 'Both tunnels · ')}
          {count}
          {t('測点', ' shared taps')}
        </h3>
        <a data-cp-shared href="./pressure/shared.csv" download>
          {t('共通点', 'Paired data')} CSV <Download />
        </a>
      </div>
      {selected ? (
        <div className="cp-selection" aria-live="polite" aria-atomic="true">
          <span>
            η {fmt(tap, 3)} · x/c {fmt(selected.ntf.x, 2)} · {side(selected.ntf.side)}
          </span>
          <span>
            CFD <b>{fmt(selected.ntf.cp)}</b>
          </span>
          <span>
            NTF <b data-cp-at-ntf>{fmt(selected.ntf.mean)}</b>
          </span>
          <span>
            Ames <b data-cp-at-ames>{fmt(selected.ames.mean)}</b>
          </span>
          <span>
            Ames − NTF <b data-cp-spread>{signed(selected.gap)}</b>
          </span>
        </div>
      ) : (
        <p data-cp-unpaired role="status">
          {t(
            '選んだ位置は両施設で比較できる測点に含まれません。',
            'This location has no comparable pair across the two tunnels.',
          )}
        </p>
      )}
      <div
        className="cp-scroll"
        role="region"
        tabIndex={0}
        aria-label={t('両施設の共通点での差', 'Gaps at the shared locations')}
      >
        <table>
          <thead>
            <tr>
              <th>{t('圧力係数の差', 'Cp difference')}</th>
              <th>{t('平均', 'Mean')}</th>
              <th>{t('絶対値の平均', 'Mean |Δ|')}</th>
              <th>{t('絶対値の中央値', 'Median |Δ|')}</th>
              <th>RMS</th>
              <th>{t('絶対値の最大', 'Max |Δ|')}</th>
            </tr>
          </thead>
          <tbody>
            {(['ntf', 'ames', 'spread'] as const).map((k) => {
              const s = shared[k]
              return (
                <tr key={k} data-cp-pair={k}>
                  <th scope="row">{rowNames[k]}</th>
                  <td>{signed(s.bias)}</td>
                  <td>{fmt(s.mae)}</td>
                  <td>{fmt(s.medianAbsolute)}</td>
                  <td>{fmt(s.rms)}</td>
                  <td>{fmt(s.max)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <button data-cp-largest-spread onClick={() => choose(slotFor(target))}>
        {t('風洞間の差が最大の点', 'Largest tunnel gap')} · η {fmt(db.layout[target.index].eta, 3)}{' '}
        · x/c {fmt(target.x, 2)} · {side(target.side)} <ArrowRight />
      </button>
      <p>
        {t(
          '両施設で翼幅位置・翼弦位置・面が一致し、計算と照合できる点を等しく重み付けしました。風洞間の差には試験条件や補間の違いも含まれます。この差だけでは計測の不確かさや原因を特定できません。',
          'Each shared interior tap has the same span, chord fraction and side and receives equal weight. Test conditions and interpolation can contribute to the spread. The differences alone cannot identify a cause or quantify instrument uncertainty.',
        )}
      </p>
    </section>
  )
}
