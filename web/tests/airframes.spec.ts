import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'

const fin = './examples/?study=airframes&airframe=fin&axis=z&station=29&component=FyN&lang=ja'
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

test('fin sections, all components, order and deep linking', async ({ page }) => {
  test.setTimeout(160000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const panel = await view(page, fin, 'fin')
  await expect(panel.locator('[data-af-position="13"]')).toHaveAttribute('data-af-plane', 'z')
  await expect(panel.locator('[data-af-result=FyN]')).toContainText('44.694')
  await expect(panel.locator('.q-summary')).toContainText('189,653')
  await panel.locator('.af-expand').click()
  await expect(panel.locator('.af-detail tbody tr')).toHaveCount(6)
  await panel.locator('[data-af-four]').click()
  await panel.locator('[data-af-axis=x]').click()
  await panel.locator('[data-af-station]').selectOption('19')
  await panel.locator('[data-af-component=MzNm]').click()
  await expect(panel.locator('[data-af-result=MzNm]')).toBeVisible()
  await panel.locator('[data-af-share]').click()
  const link = await panel.locator('[data-af-url]').inputValue()
  expect(link).toContain('axis=x&station=19&component=MzNm&order=4')
  await page.goto(link)
  await expect(panel.locator('[data-af-four]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 45000,
  })
  await expect(panel.locator('[data-af-station]')).toHaveValue('19')
  await expect(panel.locator('[data-af-result=MzNm]')).toBeVisible()
  const bytes = await save(page, panel, '[data-af-csv]')
  const text = bytes.toString('utf8').trim().split(/\r?\n/)
  expect(text).toHaveLength(907)
  const rows = text.slice(1).map((row) => row.split(','))
  expect(new Set(rows.map((r) => r[0])).size).toBe(11)
  expect(new Set(rows.map((r) => r[6]))).toEqual(new Set(['x', 'y', 'z']))
  expect(rows.every((row) => row.slice(1, 6).every((v) => Number.isFinite(+v)))).toBeTruthy()
  await accessible(page, '[data-research=airframes]')
  expect(errors).toEqual([])
})

test('mobile box-wing discrepancies and isolated patch zoom', async ({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 360, height: 800 })
  const p = await view(page, box, 'box24')
  await p.locator('[data-af-grid]').click()
  await expect(p.locator('[data-af-case]')).toHaveCount(11)
  await expect(p.locator('[data-af-result=FzN]')).toBeVisible()
  await expect(p.locator('.af-audit')).toContainText('135.35%')
  const select = p.locator('[data-af-region]')
  await expect(select.locator('option')).toHaveCount(3)
  const n = await p.locator('[data-q-stress] polygon').count()
  const before = await p.locator('[data-af-result]').innerText()
  await select.selectOption('0')
  expect(await p.locator('[data-q-stress] polygon').count()).toBeLessThan(n)
  await expect(p.locator('[data-af-result]')).toHaveText(before.replace(/\s+/g, ' ').trim(), {
    timeout: 1500,
    useInnerText: true,
  })
  await p.locator('[data-af-case=bwb32]').click()
  await expect(p.locator('[data-af-loaded=bwb32]')).toBeVisible({ timeout: 40000 })
  await expect(p.locator('[data-af-axis=z]')).toHaveCount(0)
  await p.locator('[data-af-select]').selectOption('tube24')
  await expect(p.locator('[data-af-loaded=tube24]')).toBeVisible({ timeout: 40000 })
  await expect(p.locator('[data-af-lab]')).toHaveAttribute('href', /case=sa-tube24/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('rebuild and solve TET10 from the active TET4 field, export, cancel and reuse', async ({
  page,
}) => {
  test.setTimeout(230000)
  const p = await view(page, box, 'box24')
  await p.locator('[data-af-lab]').click()
  const x = page.locator('[data-tet10-lab]')
  await expect(x.locator('[data-live-run]')).toBeVisible({ timeout: 70000 })
  await x.locator('[data-live-run]').click()
  await x.locator('[data-live-stop]').click()
  await expect(x.locator('[data-live-run]')).toBeVisible()
  await x.locator('[data-live-run]').click()
  await expect(x.locator('[data-live-ready]')).toContainText('14.09434', { timeout: 85000 })
  await expect(x.locator('[data-af-result=MxNm]')).toContainText('11,861.95', { timeout: 10000 })
  await x.locator('[data-live-side]').selectOption('2')
  await x.locator('[data-live-x]').fill('20')
  await expect(x.locator('[data-af-position="20"] [data-af-result=MyNm]')).toContainText(
    '-9,200.64',
  )
  const csv = (await save(page, x, '[data-live-csv]')).toString('utf8').trim().split(/\r?\n/)
  expect(csv).toHaveLength(3)
  expect(csv[2]).toContain('x,20,1,10,4,')
  expect(+csv[2].split(',')[csv[0].split(',').indexOf('external_MyNm')]).toBeCloseTo(-9244.42449, 3)
  const vtk = await save(page, x, '[data-live-vtk]')
  for (const s of [
    'BINARY',
    'POINTS 14945 double',
    'CELL_TYPES 7674',
    'VECTORS reaction_N double',
    'TENSORS mean_cauchy_MPa double',
    'SCALARS peak_mises_MPa double',
  ])
    expect(vtk.includes(s)).toBeTruthy()
  await accessible(page, '[data-tet10-lab]')
  await x.locator('[data-live-clear]').click()
  await expect(x.locator('[data-live-ready]')).toHaveCount(0)
  await expect(page.locator('[data-volume-ready]')).toBeVisible()
  await x.locator('[data-live-rule]').selectOption('14')
  await x.locator('[data-live-run]').click()
  await expect(x.locator('[data-live-ready]')).toContainText('14.09433', { timeout: 85000 })
  await x.locator('[data-live-side]').selectOption('4')
  await x.locator('[data-live-x]').fill('2')
  await expect(x.locator('[data-af-plane=z][data-af-position="2"]')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 860 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('an invalid field never survives a switch and can be retried', async ({ page }) => {
  test.setTimeout(100000)
  const p = await view(page, box, 'box24')
  const broken = '**/airframes/bwb24-gz.bin*'
  await page.route(broken, (r) => r.fulfill({ status: 200, body: 'broken' }))
  await p.locator('[data-af-select]').selectOption('bwb24')
  await expect(p.locator('[role=alert]')).toContainText('Could not verify', { timeout: 30000 })
  await expect(p.locator('[data-af-result]')).toHaveCount(0)
  await page.unroute(broken)
  await p.locator('[role=alert] button').click()
  await expect(p.locator('[data-af-loaded=bwb24]')).toBeVisible({ timeout: 30000 })
})
