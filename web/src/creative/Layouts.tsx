import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { Dialog } from '../common'
import { templates, fresh } from './catalog'
import { Mini } from './Drawing'
import { type T, type Entry, type Draft, shapeName, isFixed, isRotor, number } from './types'

export default function Layouts({
  draft,
  t,
  open,
  close,
  canPin,
}: {
  draft: Draft
  t: T
  open: (x: Draft) => void
  close: () => void
  canPin: boolean
}) {
  const [size, keep] = useState(true)
  const [chosen, pick] = useState(() => templates.find((r) => r.layout === draft.d.layout)!)
  function model(r: Entry) {
    const next = fresh(r)
    if (!size || !compatible(r)) return next
    const d = draft.d
    const common = { length: d.length, width: d.width, mass: d.mass, alt: d.alt }
    const wing = isFixed(d) ? { span: d.span, area: d.area, speed: d.speed, km: d.km } : {}
    const rotor = isRotor(d) && isRotor(next.d) ? { diameter: d.diameter, minutes: d.minutes } : {}
    const gas = d.layout === 'blimp' ? { volume: d.volume, diameter: d.diameter } : {}
    return {
      ...next,
      name: (next.name + ' · ' + draft.name).slice(0, 88),
      paint: draft.paint,
      inspiration: draft.inspiration,
      d: { ...next.d, ...common, ...wing, ...rotor, ...gas },
    }
  }
  function compatible(r: Entry) {
    return (
      (isFixed(draft.d) && isFixed(r.base)) ||
      (!isFixed(draft.d) && !isFixed(r.base) && isRotor(r.base) && isRotor(draft.d)) ||
      draft.d.layout === r.layout
    )
  }
  const trial = model(chosen),
    shape = trial.d
  return (
    <Dialog t={t} close={close} title={t('基本形状を選ぶ', 'Choose a layout')}>
      <div className="cr-layouts">
        <label className="cr-check">
          <input type="checkbox" checked={size} onChange={(e) => keep(e.target.checked)} />
          {t(
            '同じ種類の機体では主要寸法と質量を引き継ぐ',
            'Carry dimensions and mass to compatible layouts',
          )}
        </label>
        <div className="cr-layout-grid">
          {templates.map((r) => {
            const x = model(r)
            return (
              <button
                key={r.id}
                aria-pressed={chosen === r}
                data-layout={r.layout}
                onClick={() => pick(r)}
              >
                <Mini d={x.d} paint={x.paint} />
                <span>{shapeName(r.layout, t)}</span>
                {chosen === r && <Check />}
              </button>
            )
          })}
        </div>
        <div className="cr-adopt">
          <div>
            <strong>{shapeName(chosen.layout, t)}</strong>
            <small>
              {number(shape.length)} m · {number(shape.mass)} kg
              {isFixed(shape) ? ' · ' + number(shape.area) + ' m²' : ''}
            </small>
          </div>
          <button className="primary" onClick={() => open(trial)}>
            {t('この形に変更', 'Apply layout')}
            <ArrowRight />
          </button>
        </div>
        <p className="cr-hint">
          {size && compatible(chosen)
            ? t(
                '全長・幅・総質量・高度・配色を保持します。固定翼では翼幅・面積・速度・距離も保持し、ローター同士は直径と時間を保持します。その他は新しい形状の仮定値です。',
                'Keeps body dimensions, gross mass, altitude and color. Wings retain span, area, speed and distance. Rotor systems retain diameter and time. Other inputs use the new layout defaults.',
              )
            : t(
                '新しい形状の初期値から始めます。',
                'All dimensions and assumptions start from the new layout.',
              )}{' '}
          {canPin
            ? t('元の案は比較基準に残ります。', 'The original stays pinned.')
            : t(
                '基準は3件までです。元の案は「元に戻す」で確認できます。',
                'All pins are in use. Undo restores the original.',
              )}
        </p>
      </div>
    </Dialog>
  )
}
