import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import coupled from '../src/generated/equilibrium.json' with { type: 'json' }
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

test('coupled example keeps matched flow, skin and payload inputs on a phone', async ({
  page,
}, info) => {
  test.setTimeout(160000)
  await page.goto('./examples/?study=equilibrium&lang=ja&run=fin85p-pair')
  const card = page.locator('[data-research=equilibrium]')
  await expect(card).toBeInViewport()
  const shot = async (s: string) => {
    if (process.env.SAVE_PANELS === '1')
      await card.screenshot({ path: info.outputPath(s + '.png') })
  }
  await shot('coupled')
  await page.setViewportSize({ width: 320, height: 740 })
  await expect(card.locator('[data-equilibrium-case]')).toHaveValue('fin85p-pair')
  await expect(card.locator('[data-equilibrium-endpoints]')).toContainText('142.800 mm')
  await card.locator('[data-equilibrium-step]').press('Home')
  await expect(card.locator('[data-equilibrium-value]')).toContainText('155.292 mm')
  await card.locator('[data-equilibrium-metric]').selectOption('cl')
  await expect(card.locator('[data-equilibrium-value]')).toContainText('0.327841')
  await card.locator('[data-equilibrium-step]').press('End')
  await expect(card.locator('[data-equilibrium-value]')).toContainText('0.319711')
  const compare = card.locator('[data-equilibrium-comparison]')
  await expect(compare.locator('tbody tr')).toHaveCount(6)
  await compare.locator('[data-equilibrium-compare=fin85p-left]').click()
  await expect(card.locator('[data-equilibrium-case]')).toHaveValue('fin85p-left')
  await expect(compare.locator('tr[data-selected=true]')).toContainText('138.89')
  await expect(card.locator('[data-equilibrium-record]')).toContainText('127.269 / 131.791 mm')
  await expect(compare.locator('tr').filter({ hasText: '右側に10 t' })).toContainText('152.84')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  if (process.env.SAVE_PANELS === '1')
    await compare.screenshot({ path: info.outputPath('tips.png') })
  await scan(page)
  for (const r of coupled) {
    await card.locator('[data-equilibrium-case]').selectOption(r.case)
    const url = new URL(
      (await card.locator('[data-equilibrium-run]').getAttribute('href'))!,
      page.url(),
    )
    expect(url.searchParams.get('body')).toBe(r.body)
    expect(url.searchParams.get('creative')).toBe(r.creative)
    expect(JSON.parse(url.searchParams.get('couple')!)).toEqual(r.structure)
    expect(Number(url.searchParams.get('staticPa'))).toBe(r.flow.static_pa)
    await expect(card.locator('[data-equilibrium-value]')).toContainText(
      r.history.at(-1)!.cl.toFixed(6),
    )
  }
  await card.locator('[data-equilibrium-preset=auto-box]').click()
  await card.locator('[data-equilibrium-metric]').selectOption('gapMm')
  await expect(compare).toHaveCount(0)
  await shot('coupled-320')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await scan(page)
  await card.locator('[data-equilibrium-permalink]').click()
  await expect(card.locator('[data-equilibrium-case]')).toHaveValue('auto-box')
  await card.locator('[data-equilibrium-run]').click()
  await expect(page.locator('[data-euler-grid=design]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-euler-run]')).toBeEnabled({ timeout: 60000 })
})
test('mass editable on auto grid and density selection survives a copied link', async ({
  page,
}, info) => {
  test.setTimeout(270000)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await page.goto('./examples/?study=equilibrium&lang=en&run=auto-box')
  await page.locator('[data-equilibrium-run]').click()
  const run = page.locator('[data-euler-run]')
  await run.click({ timeout: 60000 })
  const start = page.locator('[data-outer-run]')
  await expect(start).toBeEnabled({ timeout: 110000 })
  const input = page.locator('[data-couple-field=inertiaKg]')
  await expect(input).toHaveValue('25620')
  await expect(page.locator('[data-couple-field=payloadKg]')).toHaveValue('1281')
  await expect(page.locator('[data-couple-layout]')).toHaveValue('pair')
  await page.setViewportSize({ width: 375, height: 812 })
  await input.fill('0')
  await page.locator('[data-couple-field=solidDensity]').fill('812')
  await page.locator('[data-euler-share]').click()
  const url = new URL(await page.getByRole('textbox', { name: 'Share link' }).inputValue())
  expect(JSON.parse(url.searchParams.get('couple')!)).toMatchObject({
    inertiaKg: 0,
    solidDensity: 812,
    payloadKg: 1281,
  })
  await input.fill('25620')
  if (process.env.SAVE_PANELS === '1')
    await page.locator('[data-outer=idle]').screenshot({ path: info.outputPath('setup-375.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await start.click()
  await expect(page.locator('[data-outer=settled],.el-bad').first()).toBeVisible({
    timeout: 145000,
  })
  await expect(page.locator('.el-bad')).toHaveCount(0)
  const data = JSON.parse((await file(page, '[data-outer-audit]')).toString())
  expect(data.steps.at(-1).maxDispMm).toBeCloseTo(1.5283515214, 5)
  await page.goto('./' + url.search)
  await run.click({ timeout: 60000 })
  await expect(input).toHaveValue('0', { timeout: 110000 })
  await expect(page.locator('[data-couple-field=solidDensity]')).toHaveValue('812')
})

if (process.env.CHECK_EQUILIBRIUM === '1')
  test('WBNPTV and redistributed mass settle on a deformed wall', async ({ page }, info) => {
    test.setTimeout(1800000)
    await page.goto('./examples/?study=equilibrium&lang=ja&run=fin85p-pair')
    await page.locator('[data-equilibrium-run]').click()
    await page.locator('[data-euler-run]').click({ timeout: 90000 })
    await page.locator('[data-outer-run]').click({ timeout: 360000 })
    await expect(page.locator('[data-outer=settled],.el-bad').first()).toBeVisible({
      timeout: 1350000,
    })
    await expect(page.locator('.el-bad')).toHaveCount(0)
    const data = JSON.parse((await file(page, '[data-outer-audit]')).toString())
    const row = coupled.find((r) => r.case === 'fin85p-pair')!
    expect(data.structure).toMatchObject(row.structure)
    expect(data.steps).toHaveLength(row.history.length)
    for (const [i, v] of row.history.entries()) {
      const got = data.steps[i]
      expect(got.maxDispMm).toBeCloseTo(v.maxDispMm, 4)
      expect(got.cl).toBeCloseTo(v.cl, 6)
      expect(got.balanceN).toBeLessThan(1e-4)
      expect(got.forceError).toBeLessThan(1e-9)
    }
    await page
      .locator('[data-outer=settled]')
      .screenshot({ path: info.outputPath('fin-coupled.png') })
    await page.locator('[data-euler-transfer]').click()
    await expect(page.locator('[data-volume-ready],[data-volume-error]')).toBeVisible({
      timeout: 290000,
    })
    await expect(page.locator('[data-volume-error]')).toHaveCount(0)
    const stats = JSON.parse((await file(page, '[data-volume-json]')).toString()).volumeResult.stats
    expect(stats.fixedNodes).toBe(0)
    expect(stats.maxDispMm).toBeCloseTo(row.history.at(-1)!.maxDispMm, 4)
  })
