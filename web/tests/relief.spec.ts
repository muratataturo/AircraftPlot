import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import matrix from '../src/generated/relief.json' with { type: 'json' }

async function file(page: Page, selector: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  expect(await d.failure()).toBeNull()
  return readFile(await d.path())
}
async function scan(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(result.violations.map((x) => [x.id, x.nodes.map((n) => n.target)])).toEqual([])
}
test('twelve support and payload choices remain reproducible on a small screen', async ({
  page,
}) => {
  test.setTimeout(150000)
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('./examples/?lang=en&study=relief')
  const card = page.locator('[data-research=relief]')
  await expect(card).toBeInViewport()
  for (const row of matrix) {
    await card.locator('[data-relief-level="' + row.level + '"]').click()
    await card.locator('[data-relief-code="' + row.code + '"]').click()
    await expect(card.locator('[data-relief-values]')).toContainText(
      row.maxDispMm.toFixed(2) + ' mm',
    )
    const url = new URL(
      (await card.locator('[data-relief-link=movement]').getAttribute('href'))!,
      page.url(),
    )
    expect(JSON.parse(url.searchParams.get('fem')!)).toEqual(row.fem)
    expect(url.searchParams.get('case')).toBe('fin85p')
  }
  await card.locator('[data-cut-station]').press('End')
  await expect(card.locator('[data-cut-station]')).toHaveAttribute('aria-valuetext', '99%')
  const csv = await file(page, '[data-research=relief] a[href$="sections.csv"]')
  expect(csv.toString('utf8').trim().split(/\r?\n/)).toHaveLength(985)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await scan(page)
})
test('fitted free airframe balances inertia and reproduces the payload study', async ({
  page,
}, info) => {
  test.setTimeout(480000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?lang=ja&study=relief')
  const card = page.locator('[data-research=relief]')
  await card.locator('[data-relief-code=left]').click()
  const row = matrix.find((r) => r.level === 'scaled' && r.code === 'left')!
  await card.locator('[data-relief-link=movement]').click()
  const panel = page.locator('[data-inertia]')
  await expect(page.locator('[data-volume-ready],[data-volume-error]')).toBeVisible({
    timeout: 290000,
  })
  await expect(page.locator('[data-volume-error]')).toHaveCount(0)
  await expect(panel).toContainText('固定節点なし')
  await expect(page.locator('[data-volume-choice=support]')).toHaveValue('inertia')
  await expect(page.locator('[data-volume-field=clampPct]')).toHaveCount(0)
  const copied = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(JSON.parse(copied.searchParams.get('fem')!)).toMatchObject({
    support: 'inertia',
    payloadKg: 10000,
    payloadYPct: -48,
    inertiaKg: 233000,
  })
  const result = JSON.parse((await file(page, '[data-volume-json]')).toString('utf8'))
  const a = result.volumeResult.stats
  expect(a.fixedNodes).toBe(0)
  expect(a.inertialMassKg).toBeCloseTo(233000, 5)
  expect(a.payloadKg).toBe(10000)
  expect(a.balanceN).toBeLessThan(1e-5)
  expect(a.balanceNm).toBeLessThan(1e-3)
  expect(a.frameShiftM).toBeLessThan(1e-10)
  expect(a.frameTwistRad).toBeLessThan(1e-10)
  expect(a.maxDispMm).toBeCloseTo(row.maxDispMm, 5)
  expect(a.maxMisesMPa).toBeCloseTo(row.maxMisesMPa, 5)
  expect(result.volumeResult.history.solid.at(-1).accelZ).toBeCloseTo(a.accelZ, 9)
  const bands = (await file(page, '[data-inertia-csv]'))
    .toString('utf8')
    .trim()
    .replaceAll('"', '')
    .split(/\r?\n/)
  expect(bands).toHaveLength(42)
  const cols = bands[0].split(',')
  const total = (name: string) =>
    bands.slice(1).reduce((sum, b) => sum + Number(b.split(',')[cols.indexOf(name)]), 0)
  expect(total('massKg')).toBeCloseTo(233000, 6)
  expect(total('payloadKg')).toBeCloseTo(10000, 6)
  expect(total('nodes')).toBe(a.nodes)
  for (const d of ['X', 'Y', 'Z']) expect(Math.abs(total('net' + d + 'N'))).toBeLessThan(1e-5)
  const trace = (await file(page, '[data-volume-trace]')).toString('utf8')
  expect(trace).toContain('"balanceN"')
  const vtk = await file(page, '[data-vtk=solid]')
  for (const k of [
    'VECTORS inertial_N double',
    'SCALARS nodal_mass_kg double',
    'SCALARS payload_mass_kg double',
  ])
    expect(vtk.includes(k)).toBe(true)
  await panel.locator('[data-inertia-plot]').selectOption('mass')
  await panel.locator('[data-inertia-band]').press('Home')
  await expect(panel).toContainText('搭載質量')
  await panel.scrollIntoViewIfNeeded()
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('mass.png') })
  await scan(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(panel).toBeVisible()
  expect(await panel.evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('phone.png') })
  expect(errors).toEqual([])
})
test('inertia relief catches an inadmissible mass budget and an empty region', async ({ page }) => {
  test.setTimeout(120000)
  await page.goto('./?creative=box&show=volume&lang=en&mode=solid')
  const select = page.locator('[data-volume-choice=support]')
  await expect(select).toBeEnabled({ timeout: 45000 })
  await select.selectOption('inertia')
  const field = (k: string) => page.locator('[data-volume-field="' + k + '"] input')
  await field('resolution').fill('24')
  await field('inertiaKg').fill('1000')
  await field('payloadKg').fill('1000')
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '27', {
    timeout: 30000,
  })
  await field('payloadKg').fill('100')
  for (const k of ['payloadXPct', 'payloadYPct', 'payloadZPct']) await field(k).fill('100')
  await field('payloadRadiusPct').fill('1')
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '26', {
    timeout: 30000,
  })
  await field('payloadRadiusPct').fill('100')
  await field('payloadXPct').fill('50')
  await page.locator('[data-volume-choice=payloadLayout]').selectOption('pair')
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-inertia]')).toBeVisible({ timeout: 35000 })
  const a = JSON.parse((await file(page, '[data-volume-json]')).toString('utf8')).volumeResult.stats
  expect(a.inertialMassKg).toBeCloseTo(1000, 8)
  expect(a.fixedNodes).toBe(0)
})
