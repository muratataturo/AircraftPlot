import { useState } from 'react'
import {
  ArrowUp,
  BatteryCharging,
  Boxes,
  ChevronDown,
  ChevronRight,
  Layers,
  Activity,
  Wind,
} from 'lucide-react'
import type { Locale, Translator } from '../common'

export function topics(t: Translator) {
  return [
    {
      label: t('空気の流れ', 'Aerodynamics'),
      icon: Wind,
      items: [
        ['euler', t('全機CFDを解く', 'Run CFD')],
        ['crm', t('機体表面の圧力', 'Surface pressure')],
        ['vertical', t('横滑りと尾翼', 'Sideslip and fins')],
        ['rans', t('粘性と抗力', 'Viscous drag')],
        ['levels', t('RANSの格子比較', 'RANS grid comparison')],
        ['lift', t('同じ揚力で風洞と比較', 'Matched lift')],
        ['pressure', t('風洞の圧力と3D分布', '3D pressure vs tunnel')],
      ],
    },
    {
      label: t('構造・材料', 'Structures'),
      icon: Boxes,
      items: [
        ['airframes', t('全機の断面力とメッシュ分割', 'Airframe sections and refinement')],
        ['quadratic', t('全幅の曲げと断面力', 'Wing bending and section loads')],
        ['wingbox', t('翼箱の内部', 'Inside the wingbox')],
        ['skin', t('外板の厚さ', 'Skin thickness')],
        ['material', t('降伏と除荷', 'Yielding and unloading')],
        ['cycle', t('全機の残留変位', 'Permanent set')],
        ['relief', t('慣性リリーフ', 'Inertia relief')],
        ['paired', t('自動格子の比較', 'Mesh sensitivity')],
      ],
    },
    {
      label: t('連成解析', 'Coupled loads'),
      icon: Layers,
      items: [
        ['prisms', t('全幅RANSと変形', 'Full-span RANS + FEM')],
        ['wake', t('ローター後流と機体荷重', 'Rotor wakes and loads')],
        ['balance', t('機体の重さと迎角', 'Lift and weight')],
        ['equilibrium', t('搭載物と双方向連成', 'Two-way coupling')],
        ['elastic', t('静的空力弾性', 'Static aeroelasticity')],
        ['tunnel', t('風洞のねじれ', 'Tunnel twist')],
        ['wallheat', t('発熱と空力荷重', 'Heat and pressure')],
      ],
    },
    {
      label: t('電池・熱', 'Energy and heat'),
      icon: BatteryCharging,
      items: [
        ['power', t('抗力から電池を選ぶ', 'Drag to battery sizing')],
        ['rotor', t('ホバリングと電池', 'Hover and pack sizing')],
        ['sizing', t('温度条件と最軽量案', 'Thermal sizing')],
        ['placement', t('電池位置と飛行姿勢', 'Battery position and pitch')],
        ['flightheat', t('電池と3D過渡熱', 'Battery heat history')],
        ['expansion', t('熱変形と応力の時間変化', 'Thermal stress history')],
        ['x57', t('X-57の電池比較', 'X-57 battery study')],
      ],
    },
    {
      label: t('振動・実験', 'Vibration'),
      icon: Activity,
      items: [
        ['s10', t('Pazy翼の実験と設計', 'Pazy wing experiments')],
        ['flutter', t('主翼のフラッター', 'Wing flutter')],
        ['gvt', t('X-57の地上振動試験', 'X-57 vibration test')],
        ['modes', t('電池配置と固有振動', 'Battery placement')],
        ['pulse', t('荷重と振動の時間変化', 'Dynamic response')],
      ],
    },
  ]
}

type Menu = {
  groups: ReturnType<typeof topics>
  t: Translator
  jump: (k: string) => boolean
}

export function StudyIndex({
  groups,
  t,
  jump,
  lang,
  study,
  hash,
}: Menu & { lang: Locale; study: string | null; hash: string }) {
  const [expanded, expand] = useState<number | null>(null)
  return (
    <nav
      className="ex-index"
      id="ex-studies"
      aria-label={t('分野別の解析例', 'Analysis examples by topic')}
      tabIndex={-1}
    >
      {groups.map(({ label, icon: Icon, items }, i) => (
        <div key={i} className="ex-topic" data-open={expanded === i || undefined}>
          <div className="ex-topic-label">
            <Icon />
            {label}
          </div>
          <button
            className="ex-topic-toggle"
            aria-expanded={expanded === i}
            aria-controls={'ex-topic-' + i}
            onClick={() => expand(expanded === i ? null : i)}
          >
            <Icon />
            {label}
            <ChevronDown />
          </button>
          <div className="ex-topic-list" id={'ex-topic-' + i}>
            {items.map(([k, name]) => (
              <a
                key={k}
                href={'?lang=' + lang + '&study=' + k + hash}
                data-study={k}
                data-picked={k === study || undefined}
                onClick={(e) => {
                  if (e.button !== 0 || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
                  if (jump(k)) e.preventDefault()
                }}
              >
                {name}
                <ChevronRight />
              </a>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )
}

export function StudySwitch({ groups, t, jump }: Menu) {
  const top = () => {
    const target = document.getElementById('ex-studies')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }
  return (
    <nav className="ex-switch" aria-label={t('解析例を切り替える', 'Browse analyses')}>
      <button onClick={top} data-study-back>
        <ArrowUp />
        {t('一覧に戻る', 'All examples')}
      </button>
      <select
        data-study-switch
        value=""
        aria-label={t('別の解析を開く', 'Go to another analysis')}
        onChange={(e) => jump(e.currentTarget.value)}
      >
        <option value="" disabled>
          {t('別の解析を開く', 'Go to another analysis')}
        </option>
        {groups.map(({ label, items }) => (
          <optgroup label={label} key={label}>
            {items.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </nav>
  )
}
