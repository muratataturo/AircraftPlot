import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ExampleProps } from '../WeightExample'
import './pressure.css'
const Explorer = lazy(() => import('./Explorer'))
export function PressureStudy(props: ExampleProps) {
  const { t } = props
  const panel = useRef<HTMLElement>(null)
  const [show, activate] = useState(
    () => new URLSearchParams(location.search).get('study') === 'pressure',
  )
  useEffect(() => {
    if (show || !panel.current) return
    const watch = new IntersectionObserver(
      (items) => {
        if (items.some((i) => i.isIntersecting)) activate(true)
      },
      { rootMargin: '220px 0px' },
    )
    watch.observe(panel.current)
    return () => watch.disconnect()
  }, [show])
  const loading = (
    <p role="status">{t('風洞と計算のデータを読み込み中…', 'Loading pressure comparisons…')}</p>
  )
  return (
    <section
      className="ex-crm bal-study cp-study"
      ref={panel}
      data-research="pressure"
      aria-labelledby="cp-title"
    >
      <small>
        NASA CRM &nbsp; / &nbsp; NTF 197 · AMES 216 &nbsp; / &nbsp; M 0.85 &nbsp; · &nbsp;{' '}
        <span>Re 5 × 10⁶</span>
      </small>
      <h2 id="cp-title">
        {t(
          '揚力が同じでも、翼のどこで圧力が違う？',
          'Where does wing pressure differ at the same lift?',
        )}
      </h2>
      <p>
        {t(
          '主翼と胴体の周りの流れを解析し、風洞模型の圧力孔と同じ位置で比べます。丸印を選ぶと、その断面と測点を追えます。',
          'Compare a full-span wing–body RANS solution with pressure measurements on a tunnel model. Select a marker to inspect its section and tap.',
        )}
      </p>
      {show ? (
        <Suspense fallback={loading}>
          <Explorer {...props} />
        </Suspense>
      ) : (
        loading
      )}
    </section>
  )
}
