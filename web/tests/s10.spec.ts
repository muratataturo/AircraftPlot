import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { createHash } from 'node:crypto'
import manifest from '../src/generated/s10-index.json' with { type: 'json' }
import type { Study } from '../src/creative/s10/data'

test.setTimeout(100000)
const card = (page: Page) => page.locator('[data-research=s10]')
const metric = (c: Locator, k: number) => c.locator('[data-s10-number="' + k + '"]')
const scene = (c: Locator, kind: string) => c.locator('[data-s10-scene="' + kind + '"]')
const tab = (c: Locator, k: string) => c.locator('[data-s10-tab="' + k + '"]').click()
async function launch(page: Page, args = 'lang=ja') {
  await page.goto('./examples/?study=s10&' + args)
  const c = card(page)
  await expect(c.locator('[data-s10-loaded]')).toBeVisible({ timeout: 30000 })
  return c
}

async function capture(c: Locator, name: string) {
  const canvas = c.locator('canvas[data-s10-scene]')
  await expect(canvas).toBeVisible()
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const ctx = el.getContext('2d')!
        if (el.width === 300 && el.height === 150) return false
        const pixels = new Uint32Array(ctx.getImageData(0, 0, el.width, el.height).data.buffer)
        return pixels.filter((v) => v >>> 24 > 0).length > 500
      }),
    )
    .toBe(true)
  expect(await c.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: test.info().outputPath(name + '.png') })
}
async function accessible(page: Page) {
  const axe = await new AxeBuilder({ page })
    .include('[data-research=s10]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(axe.violations.map((a) => [a.id, a.nodes.map((n) => n.target)])).toEqual([])
}

test('S10 wind comparison, panel loads and drawing controls', async ({ page }) => {
  const c = await launch(page)
  await expect(metric(c, 0)).toHaveText('40.74%')
  await expect(metric(c, 1)).toHaveText('41.58%')
  await expect(c.locator('[data-s10-record]')).toContainText('2135.7 Pa')
  await expect(c.locator('[data-s10-speed="70"]')).toHaveCount(0)
  await c.locator('[data-s10-linear]').check()
  await expect(c).toContainText('67.01%')
  await capture(c, 'wind')
  await accessible(page)
  await c.locator('[data-s10-tip-angle]').click()
  await expect(c).toContainText('0.129°')
  await c.locator('[data-s10-angle="7"]').click()
  await c.locator('[data-s10-speed="70"]').click()
  await expect(metric(c, 0)).toHaveText('38.49%')
  await c.locator('[data-s10-field=pressure]').click()
  const canvas = scene(c, 'pressure')
  await expect(canvas).toBeVisible()
  await expect(c.locator('.s10-scale')).toContainText('Pa')
  await canvas.scrollIntoViewIfNeeded()
  await expect.poll(() => canvas.evaluate((a: HTMLCanvasElement) => a.width)).toBeGreaterThan(340)
  const frame = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL().slice(-80000))
  const initial = await frame()
  await canvas.press('ArrowRight')
  await expect.poll(async () => (await frame()) !== initial).toBe(true)
  await canvas.press('Home')
  await expect.poll(async () => (await frame()) === initial).toBe(true)
  await c.getByLabel('格子', { exact: true }).check()
  await capture(c, 'pressure')
  await c.locator('.s10-audit summary').click()
  await expect(c.locator('.s10-audit code')).toContainText(
    '--case a7-v70 --spar-mm 2.25 --response',
  )
  await expect(c.locator('.s10-audit')).toContainText('39,798')
  await expect(c.locator('.s10-files a[href$="s10-t225.zip"]')).toHaveCount(1)
  await page.setViewportSize({ width: 390, height: 850 })
  await capture(c, 'wind-small')
  await page.reload()
  await expect(scene(c, 'pressure')).toBeVisible({ timeout: 25000 })
  await expect(metric(c, 0)).toHaveText('38.49%')
  await c.locator('[data-s10-angle="10"]').click()
  await expect(c.locator('[data-s10-loaded]')).toHaveAttribute('data-s10-loaded', 'a10-v60')
})

test('S10 strain gaps, spectra and missing measured frequencies', async ({ page }) => {
  const c = await launch(page, 'lang=en&s10=strain&sensor=1')
  await expect(scene(c, 'axial')).toBeVisible()
  await expect(c.locator('[data-s10-samples]')).toHaveText('0/24738')
  await expect(c).toContainText('Absent')
  await c.locator('[data-s10-sensor-side="1"]').click()
  await c.locator('[data-s10-sensor]').fill('6')
  await expect(page).toHaveURL(/sensor=21/)
  await expect(c.locator('[data-s10-samples]')).toHaveText('24738/24738')
  await c.getByLabel('Upper face').check()
  await expect(page).toHaveURL(/face=upper/)
  await capture(c, 'strain')
  await accessible(page)
  await c.locator('[data-s10-field=stress]').click()
  await expect(c.locator('.s10-scale')).toContainText('MPa')
  await tab(c, 'vibration')
  await c.locator('[data-s10-angle="7"]').click()
  await c.locator('[data-s10-speed="70"]').click()
  await expect(metric(c, 2)).toHaveText('8.85 Hz')
  await expect(metric(c, 3)).toHaveText('5.55 Hz')
  await expect(c.locator('[data-s10-spectrum]')).toContainText('8.375 Hz')
  await capture(c, 'vibration')
  await accessible(page)
  await c.locator('[data-s10-mode="3"]').click()
  await c.locator('[data-s10-angle="0"]').click()
  await c.locator('[data-s10-speed="20"]').click()
  await expect(metric(c, 3)).toHaveText('—')
  await expect(c).toContainText('32 / 35')
  await expect(c).toContainText('No measured value')
  await page.setViewportSize({ width: 360, height: 790 })
  await capture(c, 'modes-small')
})

test('S10 marker sweep and both instrument installations', async ({ page }) => {
  const c = await launch(page, 'lang=ja&s10=ground&mass=LE')
  await expect(metric(c, 0)).toHaveText('4.31 Hz')
  await expect(metric(c, 1)).toHaveText('4.35 Hz')
  await c.locator('[data-s10-mode="3"]').click()
  await expect(metric(c, 2)).toHaveText('0.732')
  await c.locator('[data-s10-marker]').fill('28')
  await expect(c).toContainText('28 / 32')
  await c.locator('[data-s10-play]').click()
  await expect(c.locator('[data-s10-play]')).toContainText('止める')
  await c.locator('[data-s10-play]').click()
  await capture(c, 'gvt')
  await accessible(page)
  await c.locator('[data-s10-side=TE]').click()
  await c.locator('[data-s10-mode="1"]').click()
  await expect(metric(c, 1)).toHaveText('4.31 Hz')
  await expect(c.locator('.s10-files a[href$="s10-modes.zip"]')).toHaveCount(1)
  await page.setViewportSize({ width: 375, height: 830 })
  await capture(c, 'ground-small')
})

test('S10 verifies checksums and can recover from corrupt JSON and fields', async ({ page }) => {
  const spoil = async (glob: string) => {
    await page.route(
      glob,
      async (route) => {
        const response = await route.fetch()
        const body = await response.body()
        body[13] ^= 1
        await route.fulfill({ response, body })
      },
      { times: 1 },
    )
  }
  await spoil('**/s10/study.json?*')
  await spoil('**/s10/t225-a10-v60.bin?*')
  await page.goto('./examples/?study=s10&lang=en&trial=a10-v70&mode=0&spar=-2&face=top')
  const c = card(page)
  const retry = c.locator('[data-s10-retry]')
  await expect(retry).toHaveText('Retry study data', { timeout: 25000 })
  await retry.click()
  await expect(retry).toHaveText('Retry 3D data', { timeout: 25000 })
  await expect(metric(c, 1)).toHaveText('41.58%')
  await expect(c.locator('canvas')).toHaveCount(0)
  await retry.click()
  await expect(scene(c, 'shape')).toBeVisible({ timeout: 18000 })
  await expect(retry).toHaveCount(0)
  await tab(c, 'ground')
  await expect(metric(c, 1)).toHaveText('4.31 Hz')
  await c.locator('[data-s10-marker]').fill('29')
  await page.reload()
  await expect(c.locator('[data-s10-marker]')).toHaveValue('29', { timeout: 18000 })
})

test('S10 independent screening of the 245 cases, archive and reversible constraints', async ({
  page,
}) => {
  const c = await launch(page, 'lang=en&s10=design&spar=2.1')
  const raw = await (await page.request.get('./examples/s10/study.json')).body()
  expect(createHash('sha256').update(raw).digest('hex')).toBe(manifest.sha256)
  const study = JSON.parse(raw.toString()) as Study
  const csv = await (await page.request.get('./examples/s10/comparison.csv')).text()
  expect(csv.trim().split('\n')).toHaveLength(246)
  const best = (bend: number, hz: number, stress: number) =>
    study.designs
      .filter(
        (d, i) =>
          study.ground.TE.gauges[i].hz[0] >= hz &&
          d.wind.every(
            (r) => Math.abs(r.tipRatio) * 100 <= bend && r.spar.misesMPa.value <= stress,
          ),
      )
      .sort((a, b) => a.kg - b.kg)[0]
  const preferred = best(35, 4, 300)
  expect(preferred).toBeDefined()
  const accept = c.locator('[data-s10-best]')
  await expect(c.locator('[data-s10-mm]')).toHaveCount(7)
  await expect(accept).toContainText(preferred.sparMm.toFixed(2) + ' mm')
  await expect(metric(c, 0)).toHaveText('2.10 mm')
  await c.locator('[data-s10-apply]').click()
  await expect(metric(c, 0)).toHaveText(preferred.sparMm.toFixed(2) + ' mm')
  await capture(c, 'design')
  await accessible(page)
  await c.locator('[data-s10-critical]').click()
  await expect(scene(c, 'stress')).toBeVisible()
  const top = preferred.wind.reduce((a, b) =>
    b.spar.misesMPa.value > a.spar.misesMPa.value ? b : a,
  )
  await expect(c.locator('[data-s10-loaded]')).toHaveAttribute('data-s10-loaded', top.id)
  await expect(c.locator('[data-s10-peak]')).toHaveAttribute(
    'data-s10-peak',
    String(top.spar.misesMPa.element),
  )
  await expect(c.locator('[data-s10-face]')).toHaveCount(0)
  const limit = (key: string, x: string) => c.locator('[data-s10-limit="limit' + key + '"]').fill(x)
  await limit('Hz', '8')
  await expect(accept).toContainText('No gauge')
  await expect(c.locator('[data-s10-apply]')).toHaveCount(0)
  await limit('Tip', '53')
  await limit('Stress', '395')
  await limit('Hz', '4.3')
  await expect(accept).toContainText(best(53, 4.3, 395).sparMm.toFixed(2) + ' mm')
  await c.locator('[data-s10-mm="3"]').click()
  await page.reload()
  await expect(metric(c, 0)).toHaveText('3.00 mm', { timeout: 22000 })
  await expect(c.locator('[data-s10-limit=limitHz]')).toHaveValue('4.3')
  await expect(c.locator('[data-s10-limit=limitTip]')).toHaveValue('53')
  await expect(c.locator('[data-s10-limit=limitStress]')).toHaveValue('395')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    c.locator('[data-s10-rank-csv]').click(),
  ])
  const rows = (await readFile(await download.path(), 'utf-8'))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((r) => r.split(','))
  expect(rows).toHaveLength(7)
  expect(rows.map((r) => r[0])).toEqual(study.designs.map((d) => String(d.sparMm)))
  expect(rows.filter((r) => r[11] === '1').map((r) => Number(r[0]))).toEqual([
    best(53, 4.3, 395).sparMm,
  ])
  expect(rows.every((r) => r.slice(7, 10).join(',') === '53,4.3,395')).toBe(true)
  await c.locator('[data-s10-reset]').click()
  await expect(accept).toContainText(preferred.sparMm.toFixed(2) + ' mm')
  await page.setViewportSize({ width: 360, height: 820 })
  await capture(c, 'design-small')
  await tab(c, 'ground')
  await expect(c.locator('[data-s10-thickness] option')).toHaveCount(7)
  await expect(c.locator('[data-s10-thickness]')).toHaveValue('3')
  await expect(metric(c, 1)).toHaveText('5.89 Hz')
  await c.locator('[data-s10-thickness]').selectOption('1.95')
  await expect(metric(c, 1)).toHaveText('3.74 Hz')
  await c.locator('.s10-audit summary').click()
  await expect(c.locator('.s10-audit code')).toContainText(
    '--ground --configuration TE --spar-mm 1.95 --modes 10',
  )
  await tab(c, 'wind')
  await expect(c.locator('.s10-files a[href$="s10-t225.zip"]')).toHaveCount(1)
})

test('S10 compare the flutter annotations against a signed bracket and sensitivity', async ({
  page,
}) => {
  const c = await launchMotion(page, 'onset', 'ja')
  await expect(c.locator('[data-s10-onset]')).toHaveAttribute('data-s10-onset', '4035')
  await expect(metric(c, 0)).toHaveText('936.8 Pa')
  await expect(metric(c, 1)).toHaveText('842.8 Pa')
  await expect(metric(c, 2)).toHaveText('-10.0%')
  await expect(c.locator('[data-s10-interval]')).toContainText('841.51 – 844.02 Pa')
  await expect(c.locator('[data-s10-windows] tbody tr')).toHaveCount(3)
  await expect(c.locator('[data-s10-sensitivity] tbody tr')).toHaveCount(5)
  const rate = c.locator('[data-s10-trace-growth]')
  await expect(rate).toHaveText(/^\+/)
  const states = c.locator('[data-s10-pressure]')
  await states.selectOption({ index: 0 })
  await expect(rate).toHaveText(/^-/)
  await expect(page).toHaveURL(/station=0/)
  await page.reload()
  await expect(rate).toHaveText(/^-/, { timeout: 18000 })
  const hit = c.locator('.s10-trace .s10-plot svg > g circle[stroke]').last()
  const box = (await hit.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(rate).toHaveText(/^\+/)
  await c.locator('[data-s10-phase]').fill('51')
  await expect(c).toContainText('153°')
  await c.locator('[data-s10-play]').click()
  await expect.poll(() => c.locator('[data-s10-phase]').inputValue()).not.toBe('51')
  await c.locator('[data-s10-play]').click()
  await captureMotion(c, 'onset')
  await accessible(page)
  await c.locator('[data-s10-angle="0"]').click()
  await expect(page).toHaveURL(/flutter=4030/)
  await expect(metric(c, 0)).toHaveText('1944.6 Pa')
  await expect(metric(c, 2)).toHaveText('-0.3%')
  await page.setViewportSize({ width: 360, height: 820 })
  await captureMotion(c, 'onset-small')
  await page.reload()
  await expect(metric(c, 0)).toHaveText('1944.6 Pa', { timeout: 22000 })
})

async function captureMotion(c: Locator, name: string) {
  await expect(c.locator('[data-s10-optics] svg[role=img]')).toBeVisible()
  expect(await c.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: test.info().outputPath(name + '.png') })
}

async function launchMotion(page: Page, view: string, lang: string) {
  await page.goto('./examples/?study=s10&s10=' + view + '&lang=' + lang)
  const c = card(page)
  await expect(c.locator('[data-s10-optics]')).toBeVisible({ timeout: 30000 })
  return c
}

test('S10 follow all marker samples with an explicit missing track and a repeatable frame', async ({
  page,
}) => {
  const c = await launchMotion(page, 'motion', 'en')
  await expect(metric(c, 0)).toHaveText('41.08 m/s')
  await expect(metric(c, 1)).toHaveText('29.475 Hz')
  await expect(c.locator('[data-s10-alpha]')).toHaveText('8.09°')
  await expect(c.locator('[data-s10-correlations] tbody tr').last()).toContainText('0.564')
  await c.locator('[data-s10-match="1"]').click()
  await expect(c.locator('[data-s10-match="1"]')).toHaveAttribute('aria-pressed', 'true')
  await c.locator('[data-s10-match="3"]').click()
  await c.locator('[data-s10-play]').click()
  await expect
    .poll(async () => Number(await c.locator('[data-s10-frame]').inputValue()))
    .toBeGreaterThan(1)
  await c.locator('[data-s10-play]').click()
  await c.locator('[data-s10-frame]').fill('2866')
  await c.locator('[data-s10-point]').fill('3')
  await expect(c.locator('[data-s10-repeat]')).toContainText('Constant')
  await c.locator('[data-s10-point]').fill('17')
  await c.locator('[data-s10-gain="8"]').click()
  await expect(c.locator('[data-s10-repeat]')).toHaveCount(0)
  await c.locator('[aria-label="Next frame"]').click()
  await expect(page).toHaveURL(/frame=2867/)
  await expect(page).toHaveURL(/gain=8/)
  const v = await c.locator('[data-s10-motion-z]').innerText()
  const svg = c.locator('[data-s10-optics] svg[role=img]')
  for (const button of ['ArrowUp', 'ArrowRight', 'Home']) {
    await svg.press(button)
    expect(
      await svg.locator('circle').evaluateAll((nodes) =>
        nodes.every((el) => {
          const x = Number(el.getAttribute('cx')),
            y = Number(el.getAttribute('cy'))
          return x > 12 && x < 528 && y > 12 && y < 270
        }),
      ),
    ).toBe(true)
  }
  await c.locator('[data-s10-gain="1"]').click()
  await expect(c.locator('[data-s10-motion-z]')).toHaveText(v)
  await c.locator('.s10-audit summary').click()
  await expect(c.locator('[data-s10-synced]')).toContainText('Run 4307')
  await expect(c.locator('[data-s10-synced]')).toContainText('39.62')
  await captureMotion(c, 'motion')
  await accessible(page)
  await page.setViewportSize({ width: 375, height: 800 })
  await captureMotion(c, 'motion-small')
  await c.locator('[data-s10-match="2"]').click()
  await page.reload()
  await expect(c.locator('[data-s10-match="2"]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 24000,
  })
  await expect(c.locator('[data-s10-motion-z]')).toHaveText(v, { timeout: 23000 })
  await expect(c.locator('[data-s10-frame]')).toHaveValue('2867')
  const request = await page.request.get('./examples/s10/motion.json')
  const body = await request.body()
  expect(createHash('sha256').update(body).digest('hex')).toBe(manifest.motion.sha256)
  const data = JSON.parse(body.toString())
  const csv = await (await page.request.get('./examples/s10/motion.csv')).body()
  expect(createHash('sha256').update(csv).digest('hex')).toBe(data.clip.csvSHA256)
  const rows = csv.toString().trim().split('\n')
  expect(rows).toHaveLength(2973)
  const frame = rows[2868].split(',').map(Number)
  await expect(c.locator('[data-s10-alpha]')).toHaveText(frame[3].toFixed(2) + '°')
})

test('S10 archived onset set and decay-only design selection', async ({ page }) => {
  const c = await launchMotion(page, 'onset', 'en')
  await expect(c.locator('[data-s10-run]')).toHaveCount(11)
  await c.locator('[data-s10-run="4024"]').click()
  await expect(c).toContainText('column F')
  await c.locator('[data-s10-side=TE]').click()
  await expect(c.locator('[data-s10-angle="10"]')).toHaveCount(0)
  await c.locator('[data-s10-angle="0"]').click()
  await expect(metric(c, 1)).toHaveText('3599.3 Pa')
  const csv = await (await page.request.get('./examples/s10/crossings.csv')).text()
  expect(csv.trim().split('\n')).toHaveLength(12)
  await tab(c, 'vibration')
  await c.locator('[data-s10-growing]').click()
  await expect(c.locator('[data-s10-sigma]')).toContainText('+2.336')
  await expect(c.locator('[data-s10-loaded]')).toHaveAttribute('data-s10-loaded', 'a7-v70')
  await c.locator('[data-s10-thickness]').selectOption('2.4')
  await expect(c.locator('[data-s10-base]')).toBeVisible()
  await c.locator('[data-s10-growing]').click()
  await expect(c.locator('[data-s10-sigma]')).toContainText('-1.773')
  await tab(c, 'design')
  await c.locator('[data-s10-limit=limitTip]').fill('55')
  await c.locator('[data-s10-limit=limitHz]').fill('4.3')
  await c.locator('[data-s10-limit=limitStress]').fill('400')
  await expect(c.locator('[data-s10-best]')).toContainText('2.25 mm')
  await c.locator('[data-s10-decay]').check()
  await expect(c.locator('[data-s10-best]')).toContainText('2.40 mm')
  await page.reload()
  await expect(c.locator('[data-s10-decay]')).toBeChecked({ timeout: 20000 })
  await c.locator('[data-s10-worst-growth]').click()
  await expect(c.locator('[data-s10-sigma]')).toContainText('-1.773')
})

test('S10 reconstruct instrument spectra, inspect clipping and export window power', async ({
  page,
}) => {
  const c = await launchMotion(page, 'onset', 'ja')
  await c.locator('[data-s10-signals]').click()
  const result = c.locator('[data-s10-computed]')
  const expectSignal = async (key: string) =>
    expect(result).toHaveAttribute('data-s10-computed', key, { timeout: 20000 })
  await expectSignal('strain-4035-all-10')
  await expect(metric(c, 1)).toHaveText('30.273 Hz')
  await expect(c.locator('[data-s10-maxima] tbody tr')).toHaveCount(4)
  await c.locator('[data-s10-instrument=gyro]').click()
  await expectSignal('gyro-4035-all-10')
  await expect(metric(c, 1)).toHaveText('29.834 Hz')
  await expect(c.locator('[data-s10-quality]')).toContainText('飽和')
  const draw = c.locator('[data-s10-map] canvas')
  await expect(draw).toBeVisible()
  expect(
    await draw.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!
      return new Set(
        new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer),
      ).size
    }),
  ).toBeGreaterThan(50)
  await c.locator('[data-s10-median]').click()
  await expect(metric(c, 0)).toHaveText('90.00 s')
  await accessible(page)
  if (process.env.SAVE_PANELS)
    await c.screenshot({ path: test.info().outputPath('instrument.png') })
  await c.locator('[data-s10-ramp]').selectOption('4024')
  await c.locator('[data-s10-instrument=strain]').click()
  await expectSignal('strain-4024-all-10')
  await expect(c.locator('[data-s10-channel] option')).toHaveCount(29)
  await expect(c.locator('[data-s10-quality]')).toContainText('LE 01, TE 01')
  await c.locator('[data-s10-instrument=camera]').click()
  await expectSignal('camera-4024-all-10')
  await expect(c.locator('[data-s10-quality]')).toContainText('Z 09, Z 15')
  await c.locator('[data-s10-instrument=accel]').click()
  await c.locator('[data-s10-channel]').selectOption('1')
  await c.locator('[data-s10-window="5"]').click()
  await expectSignal('accel-4024-2-5')
  await c.locator('[data-s10-map-area]').click({ position: { x: 10, y: 10 } })
  expect(Number(await c.locator('[data-s10-time]').inputValue())).toBeLessThan(5)
  await c.locator('[data-s10-time]').fill('22')
  await expect(metric(c, 0)).toHaveText('95.95 s')
  await expect(page).toHaveURL(/period=22/)
  const rate = await metric(c, 1).innerText()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    c.locator('[data-s10-save-power]').click(),
  ])
  expect(download.suggestedFilename()).toBe('s10-accel-4024-2-5.csv')
  const data = (await readFile(await download.path(), 'utf-8'))
    .trim()
    .replaceAll('"', '')
    .split(/\r?\n/)
  expect(data).toHaveLength(72)
  const peak = data[23].split(',').map(Number)
  expect(peak[1]).toBeCloseTo(95.95, 5)
  expect(peak[4].toFixed(3) + ' Hz').toBe(rate)
  await page.setViewportSize({ width: 360, height: 815 })
  await page.reload()
  await expectSignal('accel-4024-2-5')
  await expect(metric(c, 1)).toHaveText(rate)
  await expect(c.locator('[data-s10-time]')).toHaveValue('22')
  expect(await c.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS)
    await c.screenshot({ path: test.info().outputPath('instrument-small.png') })
  await c.locator('[data-s10-back-onset]').click()
  await expect(c.locator('[data-s10-onset]')).toHaveAttribute('data-s10-onset', '4024')
  await tab(c, 'signals')
  await c.locator('[data-s10-ramp]').selectOption('4030')
  await c.locator('[data-s10-window="20"]').click()
  await expectSignal('accel-4030-all-20')
})

test('S10 registered 3D marker changes across speeds and jump exclusions', async ({ page }) => {
  const c = await launch(page)
  await c.locator('[data-s10-full-field]').click()
  const global = c.locator('[data-s10-optical-global]')
  const pair = c.locator('[data-s10-pair-errors]')
  await expect(global).toContainText('798組', { timeout: 18000 })
  await expect(global).toContainText('4.93 mm')
  await expect(global).toContainText('38.20 mm')
  await expect(pair).toContainText('27 / 29')
  await expect(pair).toContainText('7.12 mm')
  await c.locator('[data-s10-max-error]').click()
  await expect(c.locator('[data-s10-optical-marker]')).toHaveValue('25')
  await expect(c.locator('[data-s10-axes] tbody tr').last()).toContainText('179.')
  await capture(c, 'tracks')
  await accessible(page)
  await c.locator('[data-s10-origin]').selectOption('30')
  await c.locator('[data-s10-axis="1"]').click()
  await c.locator('[data-s10-errors]').check()
  await c.locator('[data-s10-linear]').check()
  await c.locator('[data-s10-optical-policy]').selectOption('near')
  await expect(pair).toContainText('24 / 29')
  await expect(pair).toContainText('5.65 mm')
  await expect(global).toContainText('708組')
  await page.setViewportSize({ width: 360, height: 830 })
  await page.reload()
  await expect(global).toContainText('4.63 mm', { timeout: 20000 })
  await expect(c.locator('[data-s10-origin]')).toHaveValue('30')
  await expect(c.locator('[data-s10-errors]')).toBeChecked()
  await expect(c.locator('[data-s10-axis="1"]')).toHaveAttribute('aria-pressed', 'true')
  await capture(c, 'tracks-small')
  await c.locator('[data-s10-optical-policy]').selectOption('all')
  await c.locator('[data-s10-angle="5"]').click()
  await c.locator('[data-s10-origin]').selectOption('20')
  await c.locator('[data-s10-optical-marker]').selectOption('12')
  await expect(c.locator('[data-s10-jump]')).toContainText('89.26 mm')
  await c.locator('[data-s10-optical-policy]').selectOption('guarded')
  await expect(global).toContainText('792組')
  await expect(pair).toContainText('24 / 29')
  await expect(c.locator('[data-s10-optical-marker] option[value="12"]')).toHaveCount(0)
  await c.locator('[data-s10-speed="20"]').click()
  await expect(c.locator('[data-s10-origin]')).toHaveValue('30')
  await c.locator('[data-s10-tip-angle]').click()
  await expect(global).toHaveCount(0)
})

test('S10 pressure ramps choose different endpoints and retain their inspection state', async ({
  page,
}) => {
  const c = await launch(
    page,
    'lang=en&s10=design&spar=2.25&ramp=1&bend=55&hz=4.3&stress=400&target=2900',
  )
  await expect(c.locator('[data-s10-scan]')).toBeChecked()
  const zero = c.locator('[data-s10-interval-for=roots]'),
    damped = c.locator('[data-s10-interval-for=damped]')
  await expect(zero).toContainText('2869.15 – 2872.25 Pa')
  await expect(zero).toContainText('Below target')
  await expect(damped).toContainText('2980.72 – 2982.60 Pa')
  await expect(damped).toContainText('Meets target')
  const cap = c.locator('[data-s10-cap="2.25"]')
  await expect(cap).toHaveText('2869')
  await expect(c.locator('[data-s10-probe-growth=roots]')).toHaveText('+0.0083 /s')
  await expect(c.locator('[data-s10-probe-growth=damped]')).toHaveText('-1.5691 /s')
  await c.locator('[data-s10-damp=damped]').click()
  await expect(cap).toHaveText('2980')
  await expect(c.locator('[data-s10-best]')).toContainText('2.25 mm')
  await expect(c.locator('[data-s10-probe-growth=damped]')).toHaveText('+0.0294 /s')
  const select = c.locator('[data-s10-probe]')
  await select.selectOption('400')
  await expect(c.locator('[data-s10-probe-growth=roots]')).toHaveText('-2.6943 /s')
  await expect(page).toHaveURL(/scanpt=0/)
  await page.reload()
  await expect(select).toHaveValue('400', { timeout: 22000 })
  await expect(damped).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-s10-target]')).toHaveValue('2900')
  await expect(c.locator('[data-s10-decay]')).not.toBeChecked()
  await expect(c.locator('.s10-files a[href$="s10-pressure.zip"]')).toHaveCount(1)
  await accessible(page)
  await zero.click()
  await capture(c, 'ramp')
  await page.setViewportSize({ width: 360, height: 804 })
  await capture(c, 'ramp-small')
  await c.locator('[data-s10-reset]').click()
  await expect(c.locator('[data-s10-scan]')).not.toBeChecked()
  await expect(c.locator('[data-s10-probe]')).toHaveCount(0)
  await expect(page).not.toHaveURL(/ramp=1/)
})

test('S10 complete pressure matrix selects the lightest verified bracket before and after damping', async ({
  page,
}) => {
  const c = await launch(
    page,
    'lang=ja&s10=design&spar=2.25&ramp=1&target=2900&bend=55&hz=4.3&stress=400',
  )
  const raw = (await (await page.request.get('./examples/s10/study.json')).json()) as Study
  const table = await (await page.request.get('./examples/s10/pressure.csv')).body()
  expect(raw.pressure.gauges.map((g) => g.sparMm)).toEqual([1.95, 2.1, 2.25, 2.4, 2.55, 2.7, 3])
  expect(createHash('sha256').update(table).digest('hex')).toBe(raw.pressure.tableSHA256)
  expect(table.toString().trim().split('\n')).toHaveLength(
    1 + 6 * raw.pressure.gauges.reduce((n, g) => n + g.samples.length, 0),
  )
  const best = c.locator('[data-s10-best]')
  await expect(best).toContainText('2.40 mm')
  await expect(c.locator('[data-s10-cap="2.4"]')).toHaveText('3371')
  await c.locator('[data-s10-damp=damped]').click()
  await expect(best).toContainText('2.25 mm')
  await expect(c.locator('[data-s10-cap="2.4"]')).toHaveText('3498')
  await c.locator('[data-s10-target]').fill('3450')
  await expect(best).toContainText('2.40 mm')
  await c.locator('[data-s10-damp=roots]').click()
  await expect(best).not.toContainText('2.40 mm')
  await c.locator('[data-s10-mm="2.4"]').click()
  await expect(c.locator('[data-s10-interval-for=roots]')).toContainText('3371.06 – 3374.23 Pa')
  await c.locator('[data-s10-target]').fill('3200')
  await expect(best).toContainText('2.40 mm')
  await c.locator('[data-s10-decay]').check()
  await expect(best).toContainText('2.40 mm')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    c.locator('[data-s10-rank-csv]').click(),
  ])
  const exported = (await readFile(await file.path(), 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split(','))
  expect(exported[0].slice(-5)).toEqual([
    'require_scan_TE_7deg',
    'target_Pa',
    'scan_damping_ratio',
    'last_verified_decay_Pa',
    'pressure_test_pass',
  ])
  for (const [i, g] of raw.pressure.gauges.entries()) {
    const s = g.search.roots
    expect(exported[i + 1].slice(-5, -2)).toEqual(['1', '3200', '0'])
    if (s.status === 'bracketed') expect(Number(exported[i + 1].at(-2))).toBe(s.loPa)
    if (s.status === 'no_crossing') expect(exported[i + 1].at(-2)).toBe('5000')
  }
  await page.setViewportSize({ width: 360, height: 804 })
  await capture(c, 'pressure-ja')
  await accessible(page)
})
