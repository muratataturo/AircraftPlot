import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'

const box = './examples/?study=airframes&airframe=box24&axis=y&station=13&component=FzN&lang=en'

async function view(page: Page, url: string, name: string) {
  await page.goto(url)
  const panel = page.locator('[data-research=airframes]')
  await expect(panel.locator('[data-af-loaded="' + name + '"] [data-drawn]')).toBeVisible({
    timeout: 60000,
  })
  return panel
}

async function save(page: Page, panel: Locator, button: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), panel.locator(button).click()])
  return readFile(await d.path())
}

async function accessible(page: Page, selector: string) {
  const test = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(test.violations.map((x) => [x.id, x.nodes.map((n) => n.target)])).toEqual([])
}

const fine = box + '&mesh=refined'
test('keep the same station, loads and order while changing the structural grid', async ({
  page,
}) => {
  test.setTimeout(170000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const p = await view(page, fine, 'box24')
  const result = p.locator('[data-af-transfer]')
  await expect(result).toContainText('14.37%')
  const canvas = p.locator('[data-q-air]')
  const image = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL().length)
  const before = await image()
  await p.locator('[data-af-difference]').click()
  await expect(canvas).toHaveAttribute('aria-label', /Displacement change/)
  await expect.poll(image).not.toBe(before)
  await expect(p.locator('[data-af-changenote]')).toContainText('refined displacement')
  await expect(result).toContainText('3,875.94')
  await expect(result).toContainText('5,562.66')
  await expect(p.locator('[data-af-result=FzN]')).toContainText('5,561.91')
  await expect(p.locator('[data-af-lab]')).toHaveAttribute('href', /mesh=refined/)
  await expect(p.locator('[data-af-vtu]')).toHaveAttribute('href', /v1.18.0\/refined-tet10.zip/)
  const all = (await save(page, p, '[data-af-ref-csv]')).toString('utf8').trim().split(/\r?\n/)
  expect(all).toHaveLength(33)
  const rows = (await save(page, p, '[data-af-csv]')).toString('utf8').trim().split(/\r?\n/)
  expect(rows).toHaveLength(655)
  await p.locator('[data-af-four]').click()
  await expect(result).toContainText('49.80%')
  await p.locator('[data-af-axis=x]').click()
  await p.locator('[data-af-station]').selectOption('19')
  await p.locator('[data-af-coarse]').click()
  await expect(result).toHaveCount(0)
  await expect(p.locator('[data-af-result=MyNm]')).toContainText('-685.12', { timeout: 30000 })
  await p.locator('[data-af-fine]').click()
  await expect(p.locator('[data-af-four]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 30000,
  })
  await expect(result).toContainText('-343.31')
  await p.locator('[data-af-share]').click()
  const link = await p.locator('[data-af-url]').inputValue()
  expect(link).toContain('mesh=refined')
  expect(link).toContain('view=difference')
  await view(page, link, 'box24')
  await expect(p.locator('[data-af-difference]')).toHaveAttribute('aria-pressed', 'true')
  await expect(result).toContainText('-343.31')
  await accessible(page, '[data-research=airframes]')
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await p.locator('[data-af-select]').selectOption('tube32')
  await expect(p.locator('[data-af-loaded=tube32] [data-af-transfer]')).toBeVisible({
    timeout: 30000,
  })
  await p.locator('[data-af-select]').selectOption('fin')
  await expect(p.locator('[data-af-loaded=fin]')).toBeVisible({ timeout: 30000 })
  await expect(result).toHaveCount(0)
  expect(new URL(page.url()).searchParams.has('mesh')).toBeFalsy()
  expect(errors).toEqual([])
})

test('split a loaded airframe, solve TET4 then TET10 and export the refined fields', async ({
  page,
}) => {
  test.setTimeout(410000)
  const p = await view(page, fine, 'box24')
  await p.locator('[data-af-lab]').click()
  const x = page.locator('[data-tet10-lab]')
  await expect(x.locator('[data-live-mesh]')).toHaveValue('refined', { timeout: 90000 })
  await x.locator('[data-live-run]').click()
  await expect(x.locator('[data-live-stop]')).toBeVisible()
  await x.locator('[data-live-stop]').click()
  await expect(x.locator('[data-live-mesh]')).toBeEnabled()
  await x.locator('[data-live-run]').click()
  const a = x.locator('[data-live-ready]')
  await expect(a).toContainText('16.36478', { timeout: 260000 })
  await expect(a.locator('.q-summary')).toContainText('3.02250')
  await expect(a.locator('[data-live-transfer]')).toContainText('61,392')
  await expect(a.locator('[data-af-result=MxNm]')).toContainText('7,892.28', { timeout: 20000 })
  const file = (await save(page, a, '[data-live-csv]')).toString('utf8').trim().split(/\r?\n/)
  const j = file[0].split(',').indexOf('fromPlane_FzN')
  expect(+file[1].split(',')[j]).toBeCloseTo(2585.56803, 2)
  expect(+file[2].split(',')[j]).toBeCloseTo(5562.65626, 2)
  const vtk = await save(page, a, '[data-live-vtk]')
  for (const s of ['POINTS 99651 double', 'CELL_TYPES 61392', 'TENSORS mean_cauchy_MPa double'])
    expect(vtk.includes(s)).toBeTruthy()
  await x.locator('[data-live-clear]').click()
  await x.locator('[data-live-mesh]').selectOption('original')
  await expect(x.locator('[data-live-case]')).not.toHaveAttribute('href', /mesh=refined/)
  await expect(page.locator('[data-volume-ready]')).toBeVisible()
})
