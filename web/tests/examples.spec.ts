import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import config from '../src/generated/creative.json' with { type: 'json' }

const exercises = [
  ['box', 'span', 22.1, 'ld', '15.28', '13.36'],
  ['bwb', 'speed', 225, 'ld', '15.26', '16.84'],
  ['evlift', 'diameter', 2.8, 'hoverKw', '942', '1,029.47'],
  ['solar', 'sun', 4, 'balanceKwh', '0.309', '-0.151'],
  ['freya', 'cd0', 0.0234, 'ld', '9.35', '14.37'],
] as const

async function scan(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}

test('examples gallery loads only five previews and opens each experiment in both editors', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/models/')) requests.push(req.url())
  })
  await page.goto('./examples/?lang=ja')
  await expect(page.locator('h1')).toHaveText('Examples')
  await expect(page.locator('[data-case]')).toHaveCount(5)
  const app = await page.locator('#root').getAttribute('data-app')
  for (const [id, field, value, metric, before, after] of exercises) {
    await page.locator('[data-case=' + id + ']').click()
    await expect(page.locator('.ex-card')).toHaveAttribute('data-example', id)
    await expect(page.locator('[aria-current]')).toHaveAttribute('data-case', id)
    const readout = page.locator('[data-metric=' + metric + '] strong')
    await expect(readout).toHaveText(before)
    const initial = new URL((await page.locator('.ex-main').getAttribute('href'))!)
    expect(initial.searchParams.get('creative')).toBe(id)
    expect(initial.searchParams.has('draft')).toBeFalsy()
    expect(initial.pathname).toBe(new URL('../', page.url()).pathname)
    await page.locator('.ex-try').click()
    await expect(readout).toHaveText(after)
    expect(new URL(page.url()).hash).toBe('#' + id + '?' + field + '=' + value)
    const url = new URL((await page.locator('.ex-main').getAttribute('href'))!)
    const other = new URL((await page.locator('.ex-other').getAttribute('href'))!)
    expect(other.origin).toBe('https://muratataturo.github.io')
    expect(other.pathname).toBe(app === 'IAEA' ? '/AircraftPlot/' : '/IAEA/')
    expect(other.search).toBe(url.search)
    await expect(page.locator('.ex-brand')).toHaveAttribute('href', url.href)
    const draft = JSON.parse(url.searchParams.get('draft')!)
    const pin = JSON.parse(url.searchParams.get('pin')!)
    const index = 3 + config.fields.indexOf(field)
    expect(draft[0]).toBe(id)
    expect(draft[index]).toBe(value)
    expect(pin[index]).not.toBe(value)
    draft[index] = pin[index]
    expect(draft).toEqual(pin)
    await page.locator('.ex-reset').click()
    await expect(readout).toHaveText(before)
    await expect(page.locator('.ex-main')).toHaveAttribute('href', initial.href)
  }
  await page.locator('.ex-views button').nth(1).click()
  await expect(page.locator('.ex-card').getByRole('img')).toHaveAttribute('aria-label', / · top$/)
  await page.goBack()
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'solar')
  await page.goForward()
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'freya')
  await scan(page)
  expect(requests).toEqual([])
})

test('examples keep edits across language changes, reloads, downloads and Creative Mode', async ({
  page,
}) => {
  await page.goto('./?lang=ja')
  await page.getByRole('link', { name: 'Examples', exact: true }).click()
  await page.locator('[data-case=solar]').click()
  await page.locator('.ex-card').getByRole('slider').fill('4')
  await expect(page.locator('[data-metric=balanceKwh] strong')).toHaveText('-0.151')
  await page.locator('.language').click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveURL(/examples\/\?lang=en#solar\?sun=4$/)
  await page.reload()
  await expect(page.locator('.ex-card').getByRole('slider')).toHaveValue('4')
  await expect(page.locator('.ex-card h2')).toHaveText('Solar endurance aircraft')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.ex-downloads button').click(),
  ])
  expect(download.suggestedFilename()).toBe('solar.json')
  const data = JSON.parse((await readFile(await download.path())).toString())
  expect(data.design.sun).toBe(4)
  expect(data.schema).toBe('aero-design/1')
  expect(data.metrics.balanceKwh).toBeCloseTo(-0.15134, 4)
  await page.locator('.ex-main').click()
  await expect(page.locator('.cr-root')).toHaveAttribute('data-id', 'solar')
  await expect(page.locator('.examples-link')).toHaveAttribute('href', './examples/?lang=en#solar')
  await expect(page.locator('[data-tab=compare] b')).toHaveText('1')
  await page.locator('[data-tab=compare]').click()
  const balance = page.locator('[data-compare=balanceKwh] td')
  await expect(balance).toHaveCount(2)
  await expect(balance.nth(0)).toContainText('-151.34 Wh')
  await expect(balance.nth(1)).toContainText('308.82 Wh')
})

test('examples box wing links open all 600 trials or the 4 matching designs', async ({ page }) => {
  for (const [selector, n] of [
    ['.ex-explore', '600'],
    ['.ex-filtered', '4'],
  ]) {
    await page.goto('./examples/?lang=ja#box')
    await page.locator(selector).click()
    await expect(page.locator('.cr-gen')).toHaveAttribute('data-mode', 'table6')
    await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', n)
  }
})

test('examples are keyboard accessible and responsive on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 })
  await page.goto('./examples/?lang=en#missing')
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'box')
  for (const [id] of exercises) {
    const link = page.locator('[data-case=' + id + ']')
    await expect(link).toBeInViewport()
    await link.press('Enter')
    await expect(page.locator('.ex-card')).toHaveAttribute('data-example', id)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
  const slider = page.locator('.ex-card').getByRole('slider')
  await slider.press('Home')
  await expect(slider).toHaveValue('0.0234')
  await scan(page)
  await page.goto('./examples/?lang=en#freya?cd0=999')
  await expect(slider).toHaveValue('0.0531')
  await page.locator('.language').click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await scan(page)
})

test('examples update throughout a long slider drag without flooding browser history', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('./examples/?lang=ja#solar')
  const slider = page.locator('.ex-card').getByRole('slider')
  await slider.scrollIntoViewIfNeeded()
  await page.evaluate(() => {
    const replace = history.replaceState.bind(history)
    let calls = 0
    history.replaceState = (...args) => {
      document.documentElement.dataset.writes = String(++calls)
      replace(...args)
    }
  })
  const rect = (await slider.boundingBox())!
  const y = rect.y + rect.height / 2
  await page.mouse.move(rect.x + 5, y)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width - 1, y, { steps: 120 })
  await page.mouse.up()
  await expect(slider).toHaveValue('9')
  await expect(page).toHaveURL(/#solar\?sun=9$/)
  const calls = await page.locator('html').getAttribute('data-writes')
  expect(Number(calls)).toBeGreaterThan(0)
  expect(Number(calls)).toBeLessThan(20)
  await page.locator('.ex-try').click()
  await expect(page).toHaveURL(/#solar\?sun=4$/)
  expect(errors).toEqual([])
})

test('examples serve real JSON, GLB, CSV and ZIP downloads at the gallery path', async ({
  request,
}) => {
  await Promise.all(
    exercises.map(async ([id]) => {
      const data = await request.get('./examples/' + id + '.json')
      expect(data.ok()).toBeTruthy()
      const item = await data.json()
      expect(item.id).toBe(id)
      expect(item.design).toEqual(config.demos.find((row) => row.id === id)!.base)
      const glb = await request.get('./examples/' + id + '.glb')
      const buffer = await glb.body()
      expect(buffer.subarray(0, 4).toString()).toBe('glTF')
      expect(buffer.readUInt32LE(8)).toBe(buffer.length)
    }),
  )
  const csv = await request.get('./examples/box-600.csv')
  expect((await csv.text()).trim().split(/\r?\n/)).toHaveLength(601)
  const zip = await request.get('./examples/creative-examples.zip')
  const archive = (await zip.body()).toString('latin1')
  expect(archive.slice(0, 2)).toBe('PK')
  for (const [id] of exercises) {
    expect(archive).toContain(id + '.glb')
    expect(archive).toContain(id + '.json')
  }
  expect(archive).toContain('box-600.csv')
})

test('changing an example updates the editor before the next input and preserves history', async ({
  page,
}) => {
  await page.goto('./examples/?lang=ja#box')
  for (const id of ['evlift', 'freya', 'bwb', 'solar']) {
    const active = await page.locator('[data-case=' + id + ']').evaluate(async (a) => {
      ;(a as HTMLAnchorElement).click()
      await Promise.resolve()
      return document.querySelector<HTMLElement>('.ex-card')?.dataset.example
    })
    expect(active).toBe(id)
    await page.locator('.ex-try').click()
    await expect(page.locator('.ex-reset')).toBeEnabled()
  }
  await expect(page).toHaveURL(/#solar\?sun=4$/)
  await page.goBack()
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'bwb')
  await expect(page.locator('.ex-card').getByRole('slider')).toHaveValue('225')
  await page.goForward()
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'solar')
  await expect(page.locator('.ex-card').getByRole('slider')).toHaveValue('4')
})

test('examples grouped index links every analysis and switches without losing a design', async ({
  page,
}) => {
  await page.goto('./examples/?lang=ja#solar?sun=4')
  const topics = page.locator('.ex-topic')
  await expect(topics).toHaveCount(5)
  const links = page.locator('[data-study]')
  const panels = page.locator('[data-research]')
  const keys = (attr: string) =>
    page
      .locator('[' + attr + ']')
      .evaluateAll((nodes, a) => nodes.map((n) => n.getAttribute(a)).sort(), attr)
  expect(await keys('data-study')).toEqual(await keys('data-research'))
  expect(await links.count()).toBeGreaterThanOrEqual(29)
  await expect(panels.first()).not.toBeInViewport()
  await expect(page.locator('[data-study=s10]')).toBeVisible()
  if (process.env.SAVE_PANELS) await page.screenshot({ path: test.info().outputPath('index.png') })
  await page.locator('[data-study=s10]').press('Enter')
  await expect(page).toHaveURL(/study=s10#solar\?sun=4$/)
  const current = page.locator('[data-research=s10]')
  await expect(current).toBeFocused()
  await expect(current).toBeInViewport()
  await expect(current.locator('[data-s10-loaded]')).toBeVisible()
  await expect(page.locator('[data-study-switch]')).toBeInViewport()
  await page.locator('[data-study-switch]').selectOption('elastic')
  await expect(page.locator('[data-research=elastic]')).toBeInViewport()
  await expect(page).toHaveURL(/study=elastic#solar\?sun=4$/)
  await page.locator('[data-study-back]').click()
  await expect(page.locator('.ex-index')).toBeFocused()
  await expect(page.locator('.ex-card').getByRole('slider')).toHaveValue('4')
  await page.setViewportSize({ width: 360, height: 760 })
  await page.locator('.language').click()
  await page.locator('.ex-index').getByRole('button', { name: 'Vibration' }).click()
  await expect(page.locator('[data-study=s10]')).toBeVisible()
  if (process.env.SAVE_PANELS)
    await page.screenshot({ path: test.info().outputPath('index-small.png') })
  await page.locator('[data-study=s10]').click()
  await expect(current).toBeInViewport()
  await expect(page.locator('[data-study-back]')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
