import { LayoutGrid } from 'lucide-react'
import type { Locale } from '../common'
import { guides } from './guides'
import './example-link.css'

export function ExampleLink({ lang, current }: { lang: Locale; current?: string }) {
  const selected = guides.some((g) => g.id === current) ? '#' + current : ''
  return (
    <a
      className="examples-link"
      aria-label="Examples"
      title={
        lang === 'ja'
          ? 'Creative Modeの5つの設計と分野別の解析例'
          : 'Five designs and analysis examples by topic'
      }
      href={'./examples/?lang=' + lang + selected}
      target={current ? '_blank' : undefined}
      rel={current ? 'noreferrer' : undefined}
    >
      <LayoutGrid />
      <span>Examples</span>
    </a>
  )
}
