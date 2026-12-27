import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ExampleProps } from '../WeightExample'
import './study.css'
const Explorer = lazy(() => import('./Explorer'))
export function QuadraticStudy(props: ExampleProps) {
  const { t } = props
  const card = useRef<HTMLElement>(null)
  const [show, reveal] = useState(
    () => new URLSearchParams(location.search).get('study') === 'quadratic',
  )
  useEffect(() => {
    if (show || !card.current) return
    const io = new IntersectionObserver(
      (rows) => {
        if (rows.some((r) => r.isIntersecting)) reveal(true)
      },
      { rootMargin: '180px 0px' },
    )
    io.observe(card.current)
    return () => io.disconnect()
  }, [show])
  const wait = (
    <p role="status">
      {t('全幅の変位と断面力を照合中…', 'Checking displacements and section loads…')}
    </p>
  )
  return (
    <section
      ref={card}
      data-research="quadratic"
      className="ex-crm bal-study q-study"
      aria-labelledby="q-title"
    >
      <small>
        NASA CRM &nbsp; / &nbsp; RANS → TET4 · TET10 &nbsp; / &nbsp;{' '}
        {t('全幅の3次元非線形FEM', 'FULL-SPAN NONLINEAR FEM')}
      </small>
      <h2 id="q-title">
        {t('同じ荷重で、翼の曲がり方はどう変わる？', 'How far does the same load bend the wing?')}
      </h2>
      <p>
        {t(
          '主翼と胴体の形、荷重、固定位置は共通です。四面体の辺の中点にも節点を加え、曲げ変形と断面を伝わる力を比べます。',
          'Keep the wing–body geometry, loads and restraints fixed. Add a node at each edge midpoint and compare bending and the loads carried through each section.',
        )}
      </p>
      {show ? (
        <Suspense fallback={wait}>
          <Explorer {...props} />
        </Suspense>
      ) : (
        wait
      )}
    </section>
  )
}
