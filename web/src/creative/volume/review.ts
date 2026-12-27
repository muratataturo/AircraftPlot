import reviews from '../../generated/volume-review.json'
import type { T } from '../types'

const reasons: ReadonlyMap<string, string> = new Map(Object.entries(reviews))
export const review = (id: string) => reasons.get(id)
export const caution = (id: string, t: T) => {
  switch (review(id)) {
    case 'historical-rotor':
      return t(
        '旧版の仮想形状です。ローター径や機体構成の仮定が公表仕様と異なります。',
        'This archived model uses earlier assumptions about the rotor diameter or layout that differ from published specifications.',
      )
    case 'open-frame':
      return t(
        '開放骨組みの広告機です。全長を通常の中実胴体に置き換えたため、空力・強度の比較には不向きです。',
        'The open advertising frame is modeled as a filled fuselage. Exclude it from aerodynamic and structural comparisons.',
      )
    case 'excluded-dimension':
      return t(
        '出典の一部寸法を除外し、推定値を使用しました。形状を確認してください。',
        'Some source dimensions were excluded and replaced with estimates. Check the geometry.',
      )
    case 'partial':
      return t(
        '主要な寸法が不足しています。仮定した形状と参照面積を確認してください。',
        'Key dimensions are missing. Check the assumed shape and reference area.',
      )
    default:
      return ''
  }
}
