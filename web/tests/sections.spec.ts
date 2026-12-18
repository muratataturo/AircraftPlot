import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import examples from '../src/generated/volume-comparisons.json' with { type: 'json' }
import AxeBuilder from '@axe-core/playwright'

async function file(page: Page, selector: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  expect(await d.failure()).toBeNull()
  return readFile(await d.path())
}

async function ready(page: Page) {
  await expect(page.locator('[data-volume-ready]')).toBeVisible({ timeout: 210000 })
  await expect(page.locator('[data-volume-error]')).toHaveCount(0)
}

async function scan(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(result.violations.map((x) => [x.id, x.nodes.map((y) => y.target)])).toEqual([])
}

function measure(vtk: Buffer, signal: string, bytes = 8) {
  const index = vtk.indexOf(signal)
  expect(index).toBeGreaterThan(0)
  return bytes === 8
    ? vtk.readDoubleBE(index + signal.length)
    : vtk.readInt32BE(index + signal.length)
}

test('load step selection follows only accepted states and preserves the final export', async ({
  page,
}) => {
  test.setTimeout(140000)
  await page.goto('./?creative=box&lang=en&show=volume&case=finite&plot=movement')
  await ready(page)
  const path = page.locator('[data-load-step]')
  await expect(path).toHaveAttribute('data-load-step', '16')
  await expect(page.locator('[data-step-state]')).toContainText('Unloading 0%')
  await page.locator('[data-solid-plane] summary').click()
  await page.locator('[data-cut-metres]').fill('0')
  await expect(page.locator('[data-cut-stats]')).toContainText('94.6392 m²')
  await expect(page.locator('[data-cut-stats]')).toContainText('0.169608 MPa')
  await page.locator('[data-cut-field]').selectOption('syy_MPa')
  await page.locator('[data-cut-index]').press('Home')
  await expect(page.locator('[data-cut-readout]')).toContainText('#68')
  const firstScale = await page.locator('[data-cut-size]').innerText()
  await page.locator('[data-cut-zoom]').selectOption('8')
  expect(parseFloat(await page.locator('[data-cut-size]').innerText())).toBeLessThan(
    parseFloat(firstScale),
  )
  await expect(page.locator('[data-cut-centroid]')).toContainText('y = 0 m')
  const table = (await file(page, '[data-cell-csv]'))
    .toString('utf8')
    .replaceAll('"', '')
    .trim()
    .split(/\r?\n/)
  expect(table).toHaveLength(17)
  expect(table[0]).toContain('step,factor,cell,mises_MPa,plastic_pct')
  expect(table[8].split(',').map(Number).slice(0, 3)).toEqual([8, 1, 68])
  expect(table[16].split(',').map(Number).slice(0, 3)).toEqual([16, 0, 68])
  await page.locator('[data-cell-slider]').press('Home')
  await expect(page.locator('[data-cell-trace]')).toHaveAttribute('data-cell-trace', '68')
  await expect(page.locator('[data-cell-stage]')).toContainText('Step 1/16')
  await expect(path).toHaveAttribute('data-load-step', '1')
  await page.locator('[data-cell-slider]').press('End')
  await expect(path).toHaveAttribute('data-load-step', '16')
  await page.locator('[data-cut-zoom]').selectOption('1')
  const hex = await file(page, '[data-cut-vtk]')
  expect(hex.includes('CELLS 138 690')).toBe(true)
  expect(hex.includes('SCALARS syy_MPa')).toBe(true)
  await page.locator('[data-step-peak]').click()
  await expect(path).toHaveAttribute('data-load-step', '8')
  await expect(page.locator('[data-step-state]')).toContainText('Loading 100%')
  const cut = await file(page, '[data-cut-vtk]')
  expect(cut.includes('SCALARS syy_MPa')).toBe(false)
  expect(measure(cut, 'SCALARS step int 1\nLOOKUP_TABLE default\n', 4)).toBe(8)
  expect(measure(cut, 'SCALARS factor double 1\nLOOKUP_TABLE default\n')).toBe(1)
  await page.locator('[data-cut-field]').selectOption('plastic_pct')
  await page.locator('[data-cut-hot]').click()
  const mid = await file(page, '[data-step-vtk]')
  expect(measure(mid, 'SCALARS load_step int 1\nLOOKUP_TABLE default\n', 4)).toEqual(8)
  expect(measure(mid, 'SCALARS load_factor double 1\nLOOKUP_TABLE default\n')).toEqual(1)
  expect(mid.includes('TENSORS cauchy_MPa')).toBe(false)
  const saved = JSON.parse((await file(page, '[data-volume-json]')).toString('utf8'))
  expect(saved.volumeResult.stats.loadFactor).toBe(0)
  await page.locator('[data-step-picker]').press('Home')
  await expect(path).toHaveAttribute('data-load-step', '1')
  await page.locator('[data-step-final]').click()
  await expect(path).toHaveAttribute('data-load-step', '16')
  await scan(page)
})

test('82 fitted sections agree with independently integrated Python cuts', async ({ page }) => {
  test.setTimeout(200000)
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=rans&plot=movement')
  await ready(page)
  const panel = page.locator('[data-sections]')
  await panel.locator('summary').click()
  await expect(panel.locator('[data-cut-values]')).toContainText('左')
  await panel.locator('[data-cut-metric]').selectOption('twistDeg')
  await panel.locator('[data-cut-station]').press('End')
  await expect(panel.locator('[data-cut-station]')).toHaveAttribute('aria-valuetext', '99%')
  const data = (await file(page, '[data-cut-download]')).toString('utf8').trim().split(/\r?\n/)
  expect(data).toHaveLength(83)
  const point = data.at(-1)!.replaceAll('"', '').split(',')
  expect(point.slice(0, 2)).toEqual(['right', '99'])
  expect(Number(point[2])).toBeCloseTo(29.1655142784, 7)
  expect(Number(point[3])).toBeCloseTo(0.477128521, 7)
  expect(Number(point[4])).toBeCloseTo(15.927909435, 6)
  expect(Number(point[5])).toBeCloseTo(-0.02998575858, 7)
  await page.locator('[data-solid-plane] summary').click()
  await page.locator('[data-cut-metres]').fill('14.5')
  const stats = page.locator('[data-cut-stats]')
  await expect(stats).toContainText('2.69342 m²')
  await expect(stats).toContainText('1.50954 MPa')
  const slice = await file(page, '[data-cut-vtk]')
  expect(slice.includes('POINTS 443 double')).toBe(true)
  expect(slice.includes('CELLS 133 576')).toBe(true)
  expect(measure(slice, 'SCALARS cell int 1\nLOOKUP_TABLE default\n', 4)).toEqual(2056)
  expect(measure(slice, 'SCALARS sxx_MPa double 1\nLOOKUP_TABLE default\n')).toBeCloseTo(
    0.179471113843,
    8,
  )
  expect(measure(slice, 'SCALARS ux_mm double 1\nLOOKUP_TABLE default\n')).toBeCloseTo(
    0.029638732326,
    8,
  )
  const rows = (await file(page, '[data-cut-csv]')).toString('utf8').trim().split(/\r?\n/)
  expect(rows).toHaveLength(134)
  expect(rows[0]).toContain('area_m2')
  await page.locator('[data-cut-axis]').selectOption('2')
  await page.locator('[data-cut-metres]').fill('5.513')
  await page.locator('[data-cut-scale]').selectOption('2')
  await page.locator('[data-cut-field]').selectOption('uz_mm')
  await expect(stats).toContainText('346.891 m²')
  await expect(stats).toContainText('0.492695 mm')
  await scan(page)
})

test('nonlinear full airframe unloading and peak displacement can be viewed independently', async ({
  page,
}) => {
  test.setTimeout(350000)
  await page.goto('./examples/?study=cycle&lang=ja')
  await page.locator('[data-full-cycle-link=plastic]').click()
  await ready(page)
  await expect(page.locator('[data-load-step]')).toHaveAttribute('data-load-step', '8')
  await expect(page.locator('[data-step-state]')).toContainText('209.314')
  await expect(page.locator('.vl-mark')).toContainText('0 Pa')
  await page.locator('[data-sections] summary').click()
  const last = await file(page, '[data-cut-download]')
  await page.locator('[data-step-peak]').click()
  await expect(page.locator('[data-step-state]')).toContainText('619.2583')
  const link = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(link.searchParams.get('increment')).toBe('4')
  expect(JSON.parse(link.searchParams.get('fem')!)).toMatchObject({ law: 'finiteJ2', steps: 4 })
  await expect(page.locator('[data-sections] summary')).toContainText('4')
  expect(last.equals(await file(page, '[data-cut-download]'))).toBe(false)
  await page.locator('[data-plot-tab=pressure]').click()
  await expect(page.locator('[data-load-step]')).toHaveCount(0)
  await page.locator('[data-plot-tab=movement]').click()
  await expect(page.locator('[data-load-step]')).toHaveAttribute('data-load-step', '4')
  await page.locator('[data-step-final]').click()
  expect(last.equals(await file(page, '[data-cut-download]'))).toBe(true)
})

test('airframe example ties each load path to computed stages and fits a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 790 })
  await page.goto('./examples/?lang=en&study=cycle')
  const card = page.locator('[data-research=cycle]')
  await expect(card).toBeInViewport()
  await card.locator('summary').click()
  await expect(card.locator('tbody tr')).toHaveCount(6)
  const slider = card.locator('[data-full-cycle-step]')
  for (const r of examples.cycle) {
    await card.locator('[data-full-cycle-n="' + r.increments + '"]').click()
    await expect(card.locator('[data-full-cycle-summary]')).toContainText(
      r.residualMm.toFixed(2) + ' mm',
    )
    await expect(card.locator('[data-full-cycle-values]')).toContainText(
      r.residualMm.toFixed(3) + ' mm',
    )
    await expect(slider).toHaveValue(String(2 * r.increments))
  }
  await slider.press('Home')
  await slider.press('ArrowRight')
  const link = new URL(
    (await card.locator('[data-full-cycle-link=movement]').getAttribute('href'))!,
    page.url(),
  )
  expect(link.searchParams.get('increment')).toBe('2')
  expect(JSON.parse(link.searchParams.get('fem')!)).toMatchObject({ law: 'finiteJ2', steps: 32 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const csv = await file(page, '[data-research=cycle] a[href$="checks.csv"]')
  expect(csv.toString('utf8').trim().split(/\r?\n/)).toHaveLength(193)
  await scan(page)
  await page.goto(link.href)
  await expect(page.locator('[data-volume-run]')).toBeEnabled({ timeout: 60000 })
  await expect(page.locator('[data-volume-error]')).toHaveCount(0)
})

if (process.env.CHECK_CYCLE === '1')
  test('32 increments each way retain the requested state under the frame budget', async ({
    page,
  }, testInfo) => {
    test.setTimeout(7200000)
    const fem = encodeURIComponent(
      JSON.stringify({
        law: 'finiteJ2',
        cycle: 'unload',
        steps: 32,
        yieldMpa: 20,
        hardeningGpa: 1.5,
      }),
    )
    await page.goto(
      './?creative=bwb&show=volume&case=fin85p&plot=plastic&lang=ja&increment=19&fem=' + fem,
    )
    await expect(page.locator('[data-volume-field=steps] input')).toHaveValue('32', {
      timeout: 50000,
    })
    await expect(page.locator('[data-stl-active]')).toBeVisible()
    await page.locator('[data-volume-run]').click({ timeout: 50000 })
    await expect(page.locator('[data-volume-ready]')).toBeVisible({ timeout: 7100000 })
    const panel = page.locator('[data-load-step]')
    await expect(panel).toHaveAttribute('data-load-step', '19')
    await expect(panel).toContainText('一部の段階')
    await page.locator('[data-step-peak]').click()
    await expect(panel).toHaveAttribute('data-load-step', '32')
    const stats = JSON.parse((await file(page, '[data-volume-json]')).toString('utf8')).volumeResult
      .stats
    const comparison = examples.cycle.find((r) => r.increments === 32)!
    expect(stats.atLoadMm).toBeCloseTo(comparison.atLoadMm, 5)
    expect(stats.maxDispMm).toBeCloseTo(comparison.residualMm, 5)
    expect(stats.maxPlasticPct).toBeCloseTo(comparison.maxPlasticPct, 8)
    expect(stats.dissipatedJ).toBeCloseTo(comparison.dissipatedJ, 3)
    await page.locator('[data-step-final]').click()
    await expect(panel).toHaveAttribute('data-load-step', '64')
    await page.locator('[data-solid-plane] summary').click()
    await page.locator('[data-cut-field]').selectOption('plastic_pct')
    await page.locator('[data-cut-hot]').click()
    await expect(page.locator('[data-cut-stats]')).toContainText('0.22777 %')
    await page.locator('[data-cut-zoom]').selectOption('8')
    const trace = page.locator('[data-cell-trace]')
    await expect(trace).toHaveAttribute('data-cell-trace', '84608')
    const rows = (await file(page, '[data-cell-csv]'))
      .toString('utf8')
      .replaceAll('"', '')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((s) => s.split(',').map(Number))
    expect(rows.length).toBeLessThan(64)
    expect(rows.some((r) => r[0] === 19)).toBe(true)
    expect(rows.some((r) => r[0] === 32)).toBe(true)
    expect(rows.every((r, i) => r[2] === 84608 && (!i || r[4] >= rows[i - 1][4] - 1e-11))).toBe(
      true,
    )
    expect(rows.at(-1)![4]).toBeCloseTo(comparison.maxPlasticPct, 8)
    await page
      .locator('[data-interior]')
      .screenshot({ path: testInfo.outputPath('final-strain.png') })
    await page.screenshot({ path: testInfo.outputPath('cycle-32.png') })
  })
