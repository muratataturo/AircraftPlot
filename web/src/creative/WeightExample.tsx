import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Locale, Translator } from '../common'
import './weightExample.css'

export type ExampleProps = { t: Translator; lang: Locale; app: string }
const WeightStudy = lazy(() => import('./WeightStudy'))

export function WeightExample(props: ExampleProps) {
  const { t } = props
  const target = useRef<HTMLElement>(null)
  const [visible, ready] = useState(
    () => new URLSearchParams(location.search).get('study') === 'balance',
  )
  useEffect(() => {
    if (visible || !target.current) return
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((r) => r.isIntersecting)) ready(true)
      },
      { rootMargin: '260px 0px' },
    )
    io.observe(target.current)
    return () => io.disconnect()
  }, [visible])
  const waiting = <p role="status">{t('揚力と重量を照合中…', 'Checking lift and weight…')}</p>
  return (
    <section
      className="ex-crm bal-study"
      data-research="balance"
      ref={target}
      aria-labelledby="bal-title"
    >
      <small>
        3D EULER ↔ TET4 &nbsp; / &nbsp; {t('全機の静的空力弾性', 'STATIC AEROELASTICITY')}
      </small>
      <h2 id="bal-title">
        {t('機体の重さを支える迎角は？', 'At what angle does lift support the weight?')}
      </h2>
      <p>
        {t(
          '同じ設計から格子を作り直し、迎角ごとに圧力と変形を解き直しました。格子の違いが必要な迎角と強度の指標にどう影響するか比べられます。',
          'Compare the same design on rebuilt meshes. Each incidence starts from the unloaded shape and updates the air pressure and deformation together.',
        )}
      </p>
      {!visible ? (
        waiting
      ) : (
        <Suspense fallback={waiting}>
          <WeightStudy {...props} />
        </Suspense>
      )}
    </section>
  )
}
