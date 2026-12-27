import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const base = './?creative=box&lang=ja&show=volume&case=euler&body=design&grid=32'
test('matches free airframe in both solvers', async ({ page }, info) => {
  test.setTimeout(690000)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  const response = await page.request.get('./examples/balance/study.json')
  expect(response.ok()).toBeTruthy()
  const study = await response.json()
  const py = study.cases.find((a: { key: string }) => a.key === 'box-32').search
  expect(py.state).toEqual('matched')
  const url =
    base + '&balance=3,10,0.2,10&couple=' + encodeURIComponent(JSON.stringify(py.target.structure))
  await page.goto(url)
  const loc = (k: string) => page.locator('[' + k + ']')
  const w = loc('data-weight')
  await expect(w).toBeVisible({ timeout: 40000 })
  await expect(loc('data-couple-support')).toHaveValue('inertia')
  await expect(loc('data-couple-field=payloadKg')).toHaveValue('1281')
  await expect(loc('data-wt-target')).toHaveText('0.474045')
  if (process.env.SAVE_PANELS) await w.screenshot({ path: info.outputPath('setup.png') })
  await loc('data-wt-run').click()
  await expect(w).toHaveAttribute('data-weight', 'sample', { timeout: 30000 })
  await expect(w).not.toHaveAttribute('data-weight', 'sample', { timeout: 590000 })
  await expect(w.locator('svg.wt-trace')).toBeVisible()
  expect((await w.locator('svg.wt-trace').boundingBox())!.width).toBeGreaterThan(400)
  if (process.env.SAVE_PANELS) await w.screenshot({ path: info.outputPath('result.png') })
  await expect(w).toHaveAttribute('data-weight', 'matched')
  await expect(loc('data-outer=settled')).toBeVisible()
  await expect(loc('data-euler-transfer')).toBeEnabled()
  const [a] = await Promise.all([page.waitForEvent('download'), loc('data-wt-json').click()])
  const js = JSON.parse(await readFile(await a.path(), 'utf8'))
  expect(js.points).toHaveLength(py.points.length)
  for (const [i, row] of js.points.entries()) {
    const ref = py.points[i]
    expect(Object.keys(row).sort()).toEqual(Object.keys(ref).sort())
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === 'number')
        expect(Math.abs(v - ref[k]) / Math.max(Math.abs(ref[k]), 1), k).toBeLessThan(1e-7)
      else expect(v).toBe(ref[k])
    }
  }
  for (const k of ['gridSHA256', 'tetraSHA256', 'targetCL', 'originM', 'flow'])
    expect(js.target[k]).toEqual(py.target[k])
  await page.setViewportSize({ width: 375, height: 820 })
  if (process.env.SAVE_PANELS) await w.screenshot({ path: info.outputPath('small.png') })
  await expect(loc('data-wt-reset')).toBeEnabled()
  await loc('data-wt-reset').click()
  await expect(loc('data-euler-transfer')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('lift outside the angle range leaves an auditable trace, without an operating point', async ({
  page,
}) => {
  test.setTimeout(200000)
  const structure = {
    support: 'inertia',
    inertiaKg: 6.7,
    skinThicknessMm: 0.02,
    payloadKg: 0.335,
    payloadLayout: 'pair',
    payloadXPct: 50,
    payloadYPct: 27,
    payloadRadiusPct: 25,
  }
  const setup =
    './?creative=solar&show=volume&case=euler&body=design&grid=24&lang=en&mach=0.2&staticPa=10000&balance=-2,0,0.2,4&couple='
  await page.goto(setup + encodeURIComponent(JSON.stringify(structure)))
  const card = page.locator('[data-weight]')
  await expect(card.locator('[data-wt-target]')).toHaveText('0.150423', { timeout: 30000 })
  await page.locator('[data-wt-run]').click()
  await expect(card).toHaveAttribute('data-weight', 'unbracketed', { timeout: 151000 })
  await expect(card.locator('[data-wt-answer]')).toHaveText('–')
  await expect(page.locator('[data-euler-transfer]')).toHaveCount(0)
  await expect(card.locator('[data-wt-choice=true]')).toHaveCount(0)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.locator('[data-wt-json]').click(),
  ])
  const result = JSON.parse(await readFile(await download.path(), 'utf8'))
  expect(result.state).toBe('unbracketed')
  expect(result.selected).toBeNull()
  expect(result.points.map((r: { angle: number }) => r.angle)).toEqual([-2, 0])
  for (const p of result.points) expect(p.relative).toBeLessThan(-0.002)
  await card.locator('[data-wt-field=upper]').fill('6')
  await expect(card).toHaveAttribute('data-weight', 'ready')
  await expect(card.locator('[data-wt-json]')).toHaveCount(0)
})
