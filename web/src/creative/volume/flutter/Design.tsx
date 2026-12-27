import type { CSSProperties } from 'react'
import { Download } from 'lucide-react'
import { download, type Translator } from '../../../common'
import { type Inputs, type Onset, standard, lower, upper } from './solve'
import study from '../../../generated/flutter.json'
import { ref, psi } from './data'

export const keys = ['shellA', 'shellB', 'edge', 'zeta']
const percent = (v: number) => Number((100 * v).toFixed(3))

export function Design({
  t,
  inputs,
  change,
  result,
}: {
  t: Translator
  inputs: Inputs
  change: (x: Inputs) => void
  result?: Onset
}) {
  const labels = [
    t('外板・リブなどの板厚', 'Skin and rib gauge'),
    t('桁の板厚', 'Spar gauge'),
    t('前後縁の集中質量', 'Edge masses'),
    t('構造減衰比', 'Structural damping'),
  ]
  const selected = (i: number, v: number) => {
    const next = [...inputs] as Inputs
    next[i] = v / 100
    change(next)
  }
  const save = () => {
    if (!result) return
    const { u, ...summary } = result
    const file = {
      schema: 'crm-v15-design/1',
      source: study.model.source,
      member: study.model.sourceMember,
      sourceSHA256: study.model.sourceSHA256,
      limits:
        'Local linearized crossing of the nominal right wing branch. Fixed symmetric potential flow. No flight clearance.',
      basis: study.files['design.bin'].sha256,
      inputs: Object.fromEntries(keys.map((key, i) => [key, inputs[i]])),
      units:
        'shellA, shellB and edge are multipliers. zeta is a fraction. slope is d(real pole)/dq in 1/(Pa s).',
      mach: study.model.mach,
      velocityMps: study.model.velocityMps,
      result: summary,
      complexCoordinates: Array.from(u),
      url: location.href,
    }
    download(
      new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' }),
      'wing-design.json',
    )
  }
  const difference = result ? 100 * (result.pressurePa / ref.pressurePa - 1) : 0
  return (
    <div className="fl-adjust">
      <div className="fl-buttons">
        <button type="button" data-fl-reset onClick={() => change(standard)}>
          {t('基準設計', 'Reference')}
        </button>
        <button type="button" data-fl-low onClick={() => change([0.9, 0.9, 1.1, 0])}>
          {t('薄い板と重い前後縁', 'Thin panels, heavier edges')}
        </button>
        <button type="button" data-fl-high onClick={() => change([1.1, 1.1, 0.9, 0])}>
          {t('厚い板と軽い前後縁', 'Thick panels, lighter edges')}
        </button>
      </div>
      {labels.map((label, i) => (
        <label key={keys[i]} className="fl-range">
          <span>
            {label}
            <b>{percent(inputs[i])}%</b>
          </span>
          <input
            type="range"
            style={
              {
                '--pct': (100 * (inputs[i] - lower[i])) / (upper[i] - lower[i]) + '%',
              } as CSSProperties
            }
            data-fl-param={keys[i]}
            min={percent(lower[i])}
            max={percent(upper[i])}
            step={i === 3 ? 0.1 : 0.5}
            value={percent(inputs[i])}
            onChange={(e) => selected(i, +e.target.value)}
          />
        </label>
      ))}
      {result ? (
        <div data-fl-design data-fl-pa={result.pressurePa} data-fl-hz={result.frequencyHz}>
          <div className="fl-facts">
            <div>
              <span>{t('境界動圧', 'Onset pressure')}</span>
              <strong>{psi(result.pressurePa).toFixed(3)} psi</strong>
            </div>
            <div>
              <span>{t('振動数', 'Frequency')}</span>
              <strong>{result.frequencyHz.toFixed(3)} Hz</strong>
            </div>
            <div>
              <span>{t('右翼の質量', 'Wing mass')}</span>
              <strong>{Math.round(result.massKg).toLocaleString('en-US')} kg</strong>
            </div>
          </div>
          <div className="fl-out">
            <span>
              {(result.pressurePa / 1000).toFixed(2)} kPa · {t('基準比', 'vs. reference')}{' '}
              {difference > 0 ? '+' : ''}
              {difference.toFixed(2)}%
            </span>
            <button type="button" data-fl-json onClick={save}>
              <Download size={14} /> JSON
            </button>
          </div>
          <p className="ex-crm-note">
            {t('無風時1次', 'First dry mode')} {result.firstHz.toFixed(3)} Hz · MAC{' '}
            {result.mac.toFixed(4)} · {t('相対残差', 'Residual')} {result.residual.toExponential(1)}
          </p>
        </div>
      ) : (
        <p role="alert">
          {t(
            '同じ振動を追跡できません。基準設計に戻して確認してください。',
            'This crossing could not be tracked. Restore the reference design.',
          )}
        </p>
      )}
    </div>
  )
}
