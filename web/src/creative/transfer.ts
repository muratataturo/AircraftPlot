import type { Design } from './types'

// Legacy pages defer loading the full creative catalog until navigation.
export function transfer(
  lang: string,
  template: 'jet' | 'multi',
  example: Partial<Design>,
  pin?: Partial<Design>,
  paint = 'blue',
) {
  const params = new URLSearchParams({
    lang,
    creative: 'new-' + template,
    inputs: JSON.stringify(example),
    paint,
  })
  if (pin) params.set('baseline', JSON.stringify(pin))
  return './?' + params
}
