import { test, expect, type Page, type Locator } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'

const base = './examples/?study=quadratic&eta=0.502&side=right&lang=ja'
async function open(page: Page, url = base) {
  await page.goto(url)
  const c = page.locator('[data-research=quadratic]')
  await expect(c.locator('[data-q-air][data-drawn=true]')).toBeVisible({ timeout: 50000 })
  return c
}
async function save(page: Page, c: Locator, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    c.locator('[data-q-' + name + ']').click(),
  ])
  return readFile(await file.path())
}
test('in-browser TET10 solve, full section report and physical nodes', async ({ page }) => {
  test.setTimeout(360000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const c = await open(page)
  await c.locator('[data-q-run]').click({ timeout: 20000 })
  await expect(c.locator('[data-q-step]')).toBeVisible({ timeout: 65000 })
  await expect(c.locator('[data-q-young]')).toBeDisabled()
  await expect(c.locator('[data-q-result],[data-q-status]')).toContainText(['収束', '48.84240'], {
    timeout: 240000,
  })
  const raw = (await save(page, c, 'csv')).toString('utf8').trim().split(/\r?\n/)
  expect(raw).toHaveLength(19)
  const names = raw[0].split(',')
  const csv = (await save(page, c, 'table')).toString('utf8').trim().split(/\r?\n/)
  expect(csv).toHaveLength(55)
  const cols = csv[0].split(',')
  for (let i = 0; i < 18; i++) {
    const row = raw[1 + i].split(',').map(Number)
    const reference = csv[2 + 3 * i].split(',')
    expect(reference[0]).toBe('tet10')
    expect(row[0]).toBe(+reference[cols.indexOf('eta')])
    for (const k of ['FxN', 'FyN', 'FzN', 'MxNm', 'MyNm', 'MzNm']) {
      const delta =
        row[names.indexOf('plane_' + k)] - Number(reference[cols.indexOf('fromPlane_' + k)])
      expect(Math.abs(delta)).toBeLessThan(0.0001)
      const applied =
        row[names.indexOf('external_' + k)] - Number(reference[cols.indexOf('external_' + k)])
      expect(Math.abs(applied)).toBeLessThan(0.00001)
    }
  }
  const file = await save(page, c, 'vtk')
  expect(file.byteLength).toBeGreaterThan(15000000)
  expect(file.includes(Buffer.from('POINTS 129268 double'))).toBe(true)
  expect(file.includes(Buffer.from('CELLS 67971 747681'))).toBe(true)
  expect(file.includes(Buffer.from('VECTORS reaction_N double'))).toBe(true)
  const log = JSON.parse((await save(page, c, 'log')).toString('utf8'))
  expect(log.history.at(-1).relative).toBeLessThan(2e-8)
  expect(log.peakMm).toBeCloseTo(48.8423967, 5)
  expect(errors).toEqual([])
})

async function check(page: Page, c: Locator, name: string) {
  if (process.env.SAVE_PANELS) await c.screenshot({ path: test.info().outputPath(name + '.png') })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
  expect(await c.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  expect(
    await c.locator('.q-matrix').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
  const a = await new AxeBuilder({ page })
    .include('[data-research=quadratic]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(a.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])).toEqual(
    [],
  )
}
test('full-span bending and load components track station and element order', async ({ page }) => {
  test.setTimeout(130000)
  const c = await open(page)
  await expect(c.locator('[data-q-peak]')).toContainText('48.84')
  await expect(c.locator('[data-q-score]')).toContainText('45.696%')
  await expect(c.locator('[data-q-score]')).toContainText('0.099%')
  await expect(c.locator('[data-q-row="MxNm"]')).toContainText('447.510')
  await expect(c.locator('[data-q-row="MxNm"]')).toContainText('447.505')
  await check(page, c, 'desktop')
  await c.locator('[data-q-four]').click()
  await expect(c.locator('[data-q-row="MxNm"]')).toContainText('136.086')
  await c.locator('[data-q-left]').click()
  await c.locator('[data-q-station]').selectOption('12')
  await c.locator('[data-q-scale]').selectOption('1')
  await expect(c.locator('[data-q-position]')).toContainText('-21.354')
  await expect(page).toHaveURL(/eta=0.727&side=left&order=4/)
  await expect(c.locator('[data-q-pressure]')).toHaveAttribute('href', /eta=0.727/)
  await c.locator('[data-q-component]').selectOption('FzN')
  await expect(c.locator('[data-q-score]')).toContainText('15.49%')
  await expect(c.locator('[data-q-stress] polygon')).toHaveCount(142)
  await c.locator('details summary').click()
  if (process.env.SAVE_PANELS) await c.screenshot({ path: test.info().outputPath('left.png') })
})
test('mobile in English, cancel and restart without using a partial solution', async ({ page }) => {
  test.setTimeout(120000)
  await page.setViewportSize({ width: 360, height: 824 })
  const c = await open(page, base.replace('lang=ja', 'lang=en'))
  await check(page, c, 'phone')
  await c.locator('[data-q-factor]').selectOption('1.5')
  await c.locator('[data-q-young]').selectOption('110')
  await c.locator('[data-q-run]').click({ timeout: 20000 })
  await c.locator('[data-q-stop]').click({ timeout: 25000 })
  await expect(c.locator('[data-q-status]')).toContainText('Stopped')
  await expect(c.locator('[data-q-result]')).toHaveCount(0)
  await c.locator('[data-q-reset]').click()
  await expect(c.locator('[data-q-factor]')).toHaveValue('1')
  await expect(c.locator('[data-q-young]')).toHaveValue('70')
  await c.locator('[data-q-run]').click({ timeout: 20000 })
  await expect(c.locator('[data-q-step]')).toBeVisible({ timeout: 65000 })
  await c.locator('[data-q-stop]').click()
  await expect(c.locator('[data-q-status]')).toContainText('Stopped')
  await expect(c.locator('[data-q-latest]')).toHaveCount(0)
})
test('corrupt input is rejected and the baseline remains readable', async ({ page }) => {
  test.setTimeout(80000)
  await page.route('**/quadratic/model-gz.bin*', (r) => r.fulfill({ body: 'damaged' }))
  const c = await open(page)
  await c.locator('[data-q-run]').click({ timeout: 20000 })
  await expect(c.locator('[data-q-status]')).toContainText('読み込めません', { timeout: 20000 })
  await expect(c.locator('[data-q-result]')).toHaveCount(0)
  await expect(c.locator('[data-q-row="MxNm"]')).toContainText('447.510')
  await expect(c.locator('[data-q-run]')).toBeEnabled()
})

test('a shared configuration restores the section and inputs without starting a solve', async ({
  page,
}) => {
  test.setTimeout(90000)
  let fetched = false
  page.on('request', (r) => {
    if (r.url().includes('/model-gz.bin')) fetched = true
  })
  const c = await open(page, base + '&order=10&load=1.5&young=110&rule=14')
  await expect(c.locator('[data-q-factor]')).toHaveValue('1.5')
  await expect(c.locator('[data-q-young]')).toHaveValue('110')
  await expect(c.locator('[data-q-rule]')).toHaveValue('14')
  await c.locator('[data-q-left]').click()
  await c.locator('[data-q-share]').click()
  const url = new URL(await c.locator('[data-q-url]').inputValue())
  expect(url.searchParams.get('young')).toBe('110')
  expect(url.searchParams.get('side')).toBe('left')
  await c.locator('[data-q-reset]').click()
  await expect(c.locator('[data-q-url]')).toHaveValue(/load=1&young=70&rule=4/)
  expect(fetched).toBe(false)
})
