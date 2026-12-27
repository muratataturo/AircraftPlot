import { lazy, Suspense, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { ExampleProps } from '../WeightExample'

const Explorer = lazy(() => import('./Explorer'))

export function AirframeStudy(props: ExampleProps) {
  const { t } = props
  const [open, show] = useState(
    () => new URLSearchParams(location.search).get('study') === 'airframes',
  )
  return (
    <section
      className="ex-crm bal-study q-study af-study"
      data-research="airframes"
      aria-labelledby="af-heading"
    >
      <small>3D FEM &nbsp; / &nbsp; {t('11条件・302断面', '11 CASES · 302 SECTIONS')}</small>
      <h2 id="af-heading">
        {t('翼、胴体、尾翼にかかる力', 'Loads through the wings, fuselage and tail')}
      </h2>
      <p>
        {t(
          '全幅の粘性流から得た荷重を使い、同じ形状で4節点と10節点の四面体を比較します。軸を選び、機体のどこを切るか決めてください。',
          'Compare four- and ten-node tetrahedra on the same shape under full-span viscous loads. Choose a direction and cut through the airframe.',
        )}
      </p>
      {open ? (
        <Suspense fallback={<p role="status">{t('機体一覧を準備中…', 'Loading airframes…')}</p>}>
          <Explorer {...props} />
        </Suspense>
      ) : (
        <div className="ex-actions">
          <button data-af-open onClick={() => show(true)}>
            {t('11条件から選ぶ', 'Explore 11 cases')} <ArrowRight />
          </button>
          <a
            href={
              '?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=' + props.lang
            }
          >
            {t('箱翼のせん断力', 'Box-wing shear')} <ArrowRight />
          </a>
          <a
            href={
              '?study=airframes&airframe=box24&axis=y&station=13&component=FzN&mesh=refined&lang=' +
              props.lang
            }
          >
            {t('構造メッシュを細かくする', 'Refine the structural mesh')} <ArrowRight />
          </a>
        </div>
      )}
    </section>
  )
}
