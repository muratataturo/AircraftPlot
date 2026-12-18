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
      title={lang === 'ja' ? 'Creative Mode で試す5つの設計' : 'Five Creative Mode examples'}
      href={'./examples/?lang=' + lang + selected}
      target={current ? '_blank' : undefined}
      rel={current ? 'noreferrer' : undefined}
    >
      <LayoutGrid />
      <span>Examples</span>
    </a>
  )
}
