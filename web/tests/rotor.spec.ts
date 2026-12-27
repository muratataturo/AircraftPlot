import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import manifest from '../src/generated/rotor-packs.json' with { type: 'json' }

async function file(page: Page, control: Locator) {
  const [item] = await Promise.all([page.waitForEvent('download'), control.click()])
  return readFile(await item.path())
}

async function exported(page: Page) {
  await page.locator('.export').click()
  return JSON.parse(
    (
      await file(
        page,
        page
          .locator('.dropdown button')
          .filter({ hasText: /\.json/ })
          .first(),
      )
    ).toString(),
  )
}

test('hover reference follows public measurements, payload and missing data', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  await page.goto('./examples/?study=rotor&lang=ja')
  const card = page.locator('[data-research=rotor]')
  await expect(card.locator('[data-rotor-row]')).toHaveCount(13)
  const result = card.locator('[data-rotor-result]')
  await expect(result).toContainText('25 min')
  await expect(result).toContainText('22 min')
  await expect(result).toContainText('-12.1%')
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('hover.png') })
  await card.locator('[data-rotor-row=w45706322]').click()
  await expect(result).toContainText('—')
  await expect(card).toContainText('前進時')
  await card.locator('[data-rotor-design]').selectOption('w81594769')
  await card.locator('[data-rotor-load="1"]').click()
  await expect(result).toContainText('18 min')
  await expect(result).toContainText('18.9 min')
  await expect(page).toHaveURL(/payload=1/)
  await expect(card.locator('[data-rotor-row=w81594769]')).toContainText('95 kg')
  const cargo = card.locator('[data-rotor-row=w81594769]')
  await expect(cargo).toHaveAccessibleName(/FlyCart 30 · 95 kg\s+\+0\.9/)
  await expect(cargo).toHaveAccessibleDescription(/18 min.*18\.9 min/)
  await page.reload()
  await expect(card.locator('[data-rotor-load="1"]')).toHaveAttribute('aria-pressed', 'true')
  const rows = (await file(page, card.locator('[data-rotor-csv]'))).toString().trim().split('\n')
  expect(rows).toHaveLength(17)
  expect(rows[0]).toContain('fitIDs')
  const zip = await file(page, card.locator('[data-rotor-zip]'))
  expect(zip.readUInt32LE(0)).toBe(0x04034b50)
  expect(zip.readUInt16LE(zip.length - 12)).toBe(31)
  for (const path of [
    'w78723066/compact.json',
    'w80798339/standard.json',
    'candidates.csv',
    'hover.csv',
    'packs.json',
  ])
    expect(zip.includes(path)).toBeTruthy()
  await card.locator('[data-rotor-tab=layout]').click()
  await expect(card.locator('svg.ro-plan')).toContainText('2,200 mm')
  await expect(card.locator('.ro-numbers')).toContainText('8')
  expect(new URL(page.url()).searchParams.has('payload')).toBeFalsy()
  await page.setViewportSize({ width: 375, height: 844 })
  for (const tab of ['times', 'layout', 'battery']) {
    await card.locator('[data-rotor-tab=' + tab + ']').click()
    if (tab === 'battery') await expect(card.locator('[data-rotor-best]')).toBeVisible()
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
    if (process.env.SAVE_PANELS)
      await card.screenshot({ path: info.outputPath(tab + '-mobile.png') })
  }
})

test('multirotor editor keeps the published point separate from the v1.8 survey', async ({
  page,
}) => {
  test.setTimeout(105000)
  await page.goto('./?creative=w78723066&lang=en')
  const b = page.locator('[data-rotor-ref=w78723066]')
  await expect(b).toContainText('197.6 Wh', { timeout: 25000 })
  await expect(page.locator('[data-field=rotors] input[type=number]')).toHaveValue('4')
  await expect(page.locator('[data-field=diameter] input[type=number]')).toHaveValue('0.4064')
  const current = await exported(page)
  expect(current.design).toMatchObject({ mass: 3.995, layout: 'multi', diameter: 0.4064 })
  expect(current.metrics.hover).toBe(true)
  expect(current.metrics.wing).toBe(false)
  expect(current.referenceWh).toBe(197.6)
  expect(current.source).toContain('dji.com/inspire-3')
  await b.locator('[data-rotor-comparison]').click()
  await expect(page.locator('[data-rotor-design]')).toHaveValue('w78723066')
  await page.goto('./?creative=w78723066&lang=en&snapshot=v1.8')
  await expect(b).toContainText('Archived', { timeout: 25000 })
  const old = await exported(page)
  expect(old.design).toMatchObject({ span: 10.2, layout: 'light' })
  expect(old.source).toContain('wikipedia.org')
  expect(old.snapshot).toBe('v1.8')
  expect(old.referenceWh).toBeUndefined()
})

test('compact cell replay opens a 3D hover temperature field and free thermal stress', async ({
  page,
}, info) => {
  test.setTimeout(180000)
  await page.goto('./examples/?study=rotor&design=w80798339&rotor=battery&cell=standard&lang=ja')
  const card = page.locator('[data-research=rotor]')
  await expect(card.locator('[data-rotor-infeasible]')).toContainText('350 g')
  await expect(card.locator('[data-rotor-time]')).toHaveCount(0)
  await card.locator('[data-rotor-cell=compact]').click()
  await expect(card.locator('[data-rotor-best]')).toHaveAttribute('data-rotor-best', '4x1')
  await expect(card.locator('[data-rotor-best]')).toContainText('27.2 °C')
  await expect(card.locator('[data-rotor-stress]')).toContainText('4.65 µm')
  await card.locator('[data-rotor-time]').fill('71')
  await expect(card.locator('[data-rotor-stress]')).toHaveCount(0)
  await expect(card.locator('[data-rotor-replay]')).toHaveAttribute('href', /femAt=71/)
  await card.locator('.ro-frames button').nth(1).click()
  await expect(page).toHaveURL(/step=60/)
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('compact.png') })
  await card.locator('[data-rotor-replay]').click()
  await expect(page.locator('[data-flight-ready]')).toHaveAttribute('data-flight-ready', '180', {
    timeout: 110000,
  })
  const data = JSON.parse((await file(page, page.locator('[data-flight-json]'))).toString())
  expect(data.trace[60].cellC).toBeCloseTo(27.19518789982, 7)
  await expect(page.locator('[data-flight-response]')).toBeVisible()
  const source = await page.request.get(new URL('examples/rotor/packs.json', page.url()).href)
  expect(
    createHash('sha256')
      .update(await source.body())
      .digest('hex'),
  ).toBe(manifest.sha256)
})

test('hover pack archive rejects stale bytes and retries the published digest', async ({
  page,
}) => {
  test.setTimeout(90000)
  await page.route(
    '**/rotor/packs.json*',
    (r) => r.fulfill({ json: { schema: 'aero-rotor-packs/1', cases: [] } }),
    { times: 1 },
  )
  await page.goto('./examples/?study=rotor&rotor=battery&design=w79963777&cell=standard&lang=en')
  const card = page.locator('[data-research=rotor]')
  await expect(card.getByRole('alert')).toContainText('Results unavailable')
  await card.getByRole('button', { name: 'Retry' }).click()
  await expect(card.locator('[data-rotor-best]')).toBeVisible()
  await expect(card).toContainText('First trial')
  await expect(card).toContainText('50.33 °C')
})
