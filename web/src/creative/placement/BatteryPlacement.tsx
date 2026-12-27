import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ExampleProps } from '../WeightExample'
import './placement.css'

const Explorer = lazy(() => import('./Explorer'))

export function BatteryPlacement(props: ExampleProps) {
  const { t } = props
  const card = useRef<HTMLElement>(null)
  const [visible, show] = useState(
    () => new URLSearchParams(location.search).get('study') === 'placement',
  )
  useEffect(() => {
    if (!card.current || visible) return
    const observer = new IntersectionObserver(
      (rows) => {
        if (rows.some((r) => r.isIntersecting)) show(true)
      },
      { rootMargin: '260px 0px' },
    )
    observer.observe(card.current)
    return () => observer.disconnect()
  }, [visible])
  const pending = (
    <p role="status">{t('位置ごとの解析を読み込み中…', 'Loading placement trials…')}</p>
  )
  return (
    <section
      ref={card}
      data-research="placement"
      className="ex-crm bal-study pl-study"
      aria-labelledby="pl-title"
    >
      <small>
        {t('電動機の設計', 'ELECTRIC AIRCRAFT')} &nbsp; / &nbsp;{' '}
        {t('過渡熱伝導・全機CFD・非線形FEM', 'TRANSIENT HEAT · 3D CFD · NONLINEAR FEM')}
      </small>
      <h2 id="pl-title">
        {t(
          '電池をどこに積むと、機首の上げ下げが釣り合う？',
          'Where does the battery balance the pitching moment?',
        )}
      </h2>
      <p>
        {t(
          '電池を動かすと、機体の重心と熱の伝わり方が変わります。位置ごとに巡航時の温度と変形を計算し、揚力が機体の重さと釣り合う迎角で、重心まわりのモーメントを比べます。',
          'Moving the pack changes both the center of gravity and the heat path. At each station, compare pitching moments after recomputing temperatures, deformation and the angle required for lift to balance weight.',
        )}
      </p>
      {visible ? (
        <Suspense fallback={pending}>
          <Explorer {...props} />
        </Suspense>
      ) : (
        pending
      )}
    </section>
  )
}
