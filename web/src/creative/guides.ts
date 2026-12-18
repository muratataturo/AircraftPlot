import type { Field } from './types'
import type { Metric } from './metrics'

type Guide = {
  id: string
  title: [string, string]
  short: [string, string]
  prompt: [string, string]
  note: [string, string]
  field: Field
  min: number
  max: number
  step: number
  trial: number
  metrics: Metric[]
}

// Only one variable changes in these exercises. In particular, changing
// rotor diameter here does not also apply the paper's alternative mass.
export const guides: Guide[] = [
  {
    id: 'box',
    title: ['ボックス翼の旅客機', 'Box-wing airliner'],
    short: ['ボックス翼', 'Box wing'],
    field: 'span',
    min: 20.15,
    max: 27.95,
    step: 0.05,
    trial: 22.1,
    metrics: ['ld', 'wingKg', 'drag'],
    prompt: [
      '翼幅を短くすると、翼の構造質量と必要推力はどう変わる？',
      'How does a shorter span affect wing mass and thrust?',
    ],
    note: [
      'ここでは総質量を固定。600案の探索では、表6に沿って翼面積、翼幅、翼面荷重、先細り比を変えます。',
      'This slider keeps total mass fixed. The 600-case sweep varies area, span, loading and taper using Table 6.',
    ],
  },
  {
    id: 'bwb',
    title: ['翼胴一体型の次世代旅客機', 'Blended wing body'],
    short: ['翼胴一体', 'BWB'],
    field: 'speed',
    min: 195,
    max: 265,
    step: 0.01,
    trial: 225,
    metrics: ['ld', 'drag', 'mach'],
    prompt: [
      '高度を保ったまま減速すると、揚抗比はどう変わる？',
      'What happens to lift-to-drag ratio when you slow down at a fixed altitude?',
    ],
    note: [
      '初期案の揚抗比を文献値15.26に合わせた簡易モデルです。衝撃波による抗力増加は含みません。',
      'A simple polar is fitted to the published baseline L/D of 15.26. Wave drag is omitted.',
    ],
  },
  {
    id: 'evlift',
    title: ['電動垂直離着陸機・eVTOL', 'Lift + cruise eVTOL'],
    short: ['eVTOL', 'eVTOL'],
    field: 'diameter',
    min: 2.4,
    max: 3.2,
    step: 0.01,
    trial: 2.8,
    metrics: ['hoverKw', 'diskLoad', 'hoverKwh'],
    prompt: [
      'ローター8基を小さくすると、ホバーに必要な動力は？',
      'How much power does hovering take with eight smaller rotors?',
    ],
    note: [
      '総質量と効率を固定し、8基を独立した円板として計算。ローター間の干渉や巡航への遷移は含みません。',
      'Eight independent disks, fixed mass and efficiency. Rotor interference and the transition to cruise are omitted.',
    ],
  },
  {
    id: 'solar',
    title: ['太陽電池による長時間飛行機', 'Solar endurance aircraft'],
    short: ['太陽電池', 'Solar'],
    field: 'sun',
    min: 0,
    max: 9,
    step: 0.01,
    trial: 4,
    metrics: ['balanceKwh', 'pvKwh', 'dailyKwh'],
    prompt: [
      '1日の発電量が消費量を上回るのは、日照が何時間のとき？',
      'How many peak sun hours cover a full day of energy use?',
    ],
    note: [
      '一定の動力で24時間飛ぶ想定です。夜間の蓄電容量や天候の変化は別途検討が必要です。',
      'Power demand is constant over 24 hours. Overnight storage and weather need separate checks.',
    ],
  },
  {
    id: 'freya',
    title: ['水素航空機 FREYA', 'FREYA hydrogen aircraft'],
    short: ['水素機', 'Hydrogen'],
    field: 'cd0',
    min: 0.0234,
    max: 0.0531,
    step: 0.0001,
    trial: 0.0234,
    metrics: ['ld', 'drag', 'storeKg'],
    prompt: [
      '空気取入口の抗力を減らすと、必要な水素の質量は？',
      'How does reducing inlet drag affect the mass of hydrogen needed?',
    ],
    note: [
      '下限は取入口の抗力増分0.0297を除いた仮想案です。表の係数で求めた初期の揚抗比は、報告値の約11.5と異なります。',
      'The lower bound removes the 0.0297 inlet drag increment in a hypothetical case. The tabulated coefficients give a different baseline L/D from the reported 11.5.',
    ],
  },
]

export type { Guide }
