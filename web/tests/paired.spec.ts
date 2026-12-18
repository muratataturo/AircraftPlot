import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import comparison from '../src/generated/paired-comparisons.json' with { type: 'json' }

const base = './?creative=box&lang=ja&show=volume&case=euler&body=design&grid=32'
const check = (page: Page, n: number) =>
  expect(page.locator('[data-paired-grid]')).toHaveAttribute('data-paired-grid', String(n), {
    timeout: 60000,
  })
const meshFile = (name: string) => '[data-mesh-file="' + name + '"]'
async function download(page: Page, selector: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  expect(await file.failure()).toBeNull()
  return readFile(await file.path())
}
async function report(page: Page) {
  await page.locator('.el-mesh summary').click()
  return JSON.parse((await download(page, meshFile('mesh.json'))).toString())
}
test('auto mesh matches Python for the box wing and reopens as a matched input set', async ({
  page,
}) => {
  test.setTimeout(120000)
  await page.goto(base)
  await check(page, 32)
  const data = await report(page)
  expect(data).toMatchObject({
    schema: 'aero-grid-pair/1',
    fluidCells: 136996,
    skinFaces: 6524,
    solidCells: 12506,
    referenceResolution: 192,
    gridSHA256: 'dc4903a61afde99e1825c0a1ca4ff697b4607f00998dce82848a8244ac1398cc',
    stlSHA256: '7f2255fbf5e95368a71e9c23bf65c7acfc2dbcc6c402fecc4fe3f58e7505d34c',
    tetraSHA256: '72519f9c5e996050aad3b54c140f744490777a1db9082ae03dad7388374d0e18',
  })
  expect(data.volumeError).toBeLessThan(1e-8)
  const files = []
  for (const [name, key] of [
    ['body.eg3', 'gridSHA256'],
    ['loads.stl', 'stlSHA256'],
    ['loads.tet', 'tetraSHA256'],
  ]) {
    const buffer = await download(page, meshFile(name))
    expect(createHash('sha256').update(buffer).digest('hex')).toBe(data[key])
    files.push({ buffer, name, mimeType: 'application/octet-stream' })
  }
  await page.locator('[data-paired-resolution]').selectOption('24')
  await page.locator('[data-paired-scale]').selectOption('4')
  await check(page, 24)
  await expect(page.locator('.el-mesh')).not.toContainText('136,996')
  await page.locator('[data-euler-files]').setInputFiles(files)
  await expect(page.locator('[data-euler-run]')).toBeEnabled({ timeout: 30000 })
  await expect(page.locator('.el-mesh')).toHaveCount(0)
  await expect(page.locator('.el-top')).toContainText('26,791')
})
test('edited span is used for meshing and survives sharing with flight and domain settings', async ({
  page,
}) => {
  test.setTimeout(145000)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await page.goto('./?creative=box&lang=en')
  const span = page.locator('[data-field=span] input[type=number]')
  await span.fill('28')
  await span.blur()
  await page.locator('[data-volume]').first().click()
  await page.locator('[data-open-euler]').click({ timeout: 60000 })
  await check(page, 32)
  const data = await report(page)
  expect(data.gridSHA256).toBe('66ad9e6d43dd9be864f20e581e430dfe82805c1d7f62bdbe894becfd1c095a0e')
  await page.locator('[data-paired-scale]').selectOption('16')
  await page.locator('[data-paired-resolution]').selectOption('24')
  await check(page, 24)
  const edited = await report(page)
  expect(edited.domainScale).toBe(16)
  await page.locator('[data-euler-field=mach]').fill('0.47')
  await page.locator('[data-euler-field=angle]').fill('3')
  await page.getByRole('button', { name: 'Copy conditions' }).click()
  const url = new URL(await page.getByRole('textbox', { name: 'Share link' }).inputValue())
  expect(url.searchParams.has('draft')).toBe(true)
  await page.goto('./' + url.search)
  await check(page, 24)
  await expect(page.locator('[data-euler-field=mach]')).toHaveValue('0.47')
  await expect(page.locator('[data-euler-field=angle]')).toHaveValue('3')
  expect((await report(page)).gridSHA256).toBe(edited.gridSHA256)
})
test('STL mesh uses metres and its reference area without sharing the source', async ({ page }) => {
  test.setTimeout(130000)
  const outgoing: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' || r.url().includes('private.stl')) outgoing.push(r.url())
  })
  await page.goto('./?creative=bwb&lang=en&show=volume&case=stl')
  await expect(page.locator('[data-volume-ready]')).toBeVisible({ timeout: 60000 })
  await page.locator('[data-stl-file]').setInputFiles([
    {
      buffer: await readFile('../examples/volume/lifting-body.stl'),
      name: 'private.stl',
      mimeType: 'model/stl',
    },
    {
      buffer: await readFile('../examples/volume/lifting-body.json'),
      name: 'inputs.json',
      mimeType: 'application/json',
    },
  ])
  await expect(page.locator('.vl-head h2')).toHaveText('private.stl', { timeout: 30000 })
  await page.locator('[data-open-euler]').click({ timeout: 60000 })
  await check(page, 32)
  await expect(page.getByRole('button', { name: 'Copy conditions' })).toHaveCount(0)
  const data = await report(page)
  expect(data.areaM2).toBe(27.237921)
  expect(data.gridSHA256).toBe('0d0546def00ce943e4ddf61e41719e378859857e8e82fbcfbac81bf2f8f815b1')
  expect(JSON.stringify(data)).not.toContain('private.stl')
  expect(outgoing).toEqual([])
})
test('meshing can be cancelled and restarted without stale results', async ({ page }) => {
  test.setTimeout(90000)
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/paired[-.].*wasm/, async (route) => {
    await hold
    await route.continue()
  })
  await page.goto(base)
  await page.locator('[data-cancel-mesh]').click({ timeout: 30000 })
  release()
  await expect(page.locator('[data-euler-run]')).toBeDisabled()
  await expect(page.locator('[data-euler-plot]')).toHaveCount(0)
  await page.locator('[data-euler-grid=design]').click()
  await check(page, 32)
  await expect(page.locator('[data-euler-run]')).toBeEnabled()
})
test('Examples sends the slider position to a fresh mesh and compares three resolutions', async ({
  page,
}) => {
  test.setTimeout(140000)
  await page.goto('./examples/?lang=en&study=paired')
  const section = page.locator('[data-research=paired]')
  await expect(section).toBeInViewport({ timeout: 45000 })
  await expect(section.locator('[data-paired-row]')).toHaveCount(3)
  const bars = section.locator('.ex-drag-track i')
  await expect(bars.nth(0)).toBeVisible()
  expect((await bars.nth(2).boundingBox())!.width).toBeGreaterThan(
    (await bars.nth(0).boundingBox())!.width,
  )
  await section.locator('[data-paired-example]').selectOption('solar')
  await section.locator('[data-paired-metric]').selectOption('volumeDifferencePct')
  const negative = section.locator('[data-paired-row="64"] .ex-drag-track')
  const area = (await negative.boundingBox())!
  const rect = (await negative.locator('i').last().boundingBox())!
  expect(rect.x).toBeLessThan(area.x + area.width / 2)
  expect(rect.x + rect.width).toBeCloseTo(area.x + area.width / 2, 1)
  await section.locator('[data-paired-example]').selectOption('box')
  await section.locator('[data-paired-metric]').selectOption('maxDispMm')
  await expect(section.locator('[data-paired-row="32"]')).toContainText('1.669')
  await expect(section.locator('[data-paired-row="64"]')).toContainText('5.132')
  await section.locator('[data-paired-domains] summary').click()
  await expect(section.locator('[data-paired-domains] tbody tr')).toHaveCount(3)
  await expect(section.locator('[data-domain-case="16"]')).toHaveAttribute(
    'href',
    /grid=32&domain=16/,
  )
  await section.locator('[data-paired-example]').selectOption('oa-a320')
  await expect(section.locator('[data-paired-domains]')).toHaveCount(0)
  await section.locator('[data-paired-choice="48"]').click()
  await section.locator('[data-paired-metric]').selectOption('cpRms')
  await expect(section.locator('[data-paired-result]')).toContainText('SU2')
  await section.locator('[data-example-paired]').click()
  await check(page, 48)
  await expect(page.locator('[data-euler-scheme]')).toHaveValue('projected')
  expect((await report(page)).gridSHA256).toBe(
    comparison.find((x) => x.key === 'oa-a320' && x.resolution === 48)!.gridSHA256,
  )
  await page.goto('./examples/?lang=en#box')
  await page.locator('.ex-try').click()
  await expect(page.locator('[data-example-design-flow]')).toHaveAttribute('href', /draft=/)
  await page.locator('[data-example-design-flow]').click()
  await check(page, 32)
  expect((await report(page)).gridSHA256).not.toBe(comparison[0].gridSHA256)
})
test('the coupling panel carries angle, sideslip, Mach and modulus into a freshly generated mesh', async ({
  page,
}) => {
  test.setTimeout(140000)
  await page.goto('./?creative=bwb&lang=en&show=volume&case=bwb')
  await expect(page.locator('[data-volume-ready]')).toBeVisible({ timeout: 60000 })
  await page.locator('[data-volume-mode=coupled]').click()
  for (const [k, x] of [
    ['angle', '4'],
    ['sideslip', '1'],
    ['youngGpa', '51'],
  ]) {
    await page.locator('[data-volume-field=' + k + '] input').fill(x)
  }
  const section = page.locator('[data-coupling]')
  await section.locator('summary').click()
  await section.locator('[data-coupling-method]').selectOption('direct')
  await section.getByRole('combobox', { name: /Mach number/ }).selectOption('0.5')
  await section.locator('[data-coupling-auto]').click()
  await check(page, 32)
  for (const [name, x] of [
    ['angle', '4'],
    ['sideslip', '1'],
    ['mach', '0.5'],
  ]) {
    await expect(page.locator('[data-euler-field=' + name + ']')).toHaveValue(x)
  }
  await page.locator('[data-euler-run]').click()
  await expect(page.locator('[data-outer-young]')).toHaveValue('51', { timeout: 65000 })
})

if (process.env.CHECK_PAIRED) {
  test('compare all 18 generated browser grids to the offline matrix', async ({ page }) => {
    test.setTimeout(450000)
    for (const r of comparison) {
      await page.goto(
        './?creative=' + r.key + '&lang=en&show=volume&case=euler&body=design&grid=' + r.resolution,
      )
      await check(page, r.resolution)
      const data = await report(page)
      expect(data.fluidCells, r.key + ' ' + r.resolution).toBe(r.fluidCells)
      expect(data.gridSHA256, r.key + ' ' + r.resolution).toBe(r.gridSHA256)
    }
  })
}

test('full two-way nonlinear solve on an automatic design mesh', async ({ page }) => {
  test.setTimeout(270000)
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=euler&body=design')
  await check(page, 32)
  await page.locator('[data-euler-run]').click()
  await page.locator('[data-outer-run]').click({ timeout: 80000 })
  await expect(page.locator('[data-outer=settled], .el-bad').first()).toBeVisible({
    timeout: 170000,
  })
  await expect(page.locator('.el-bad')).toHaveCount(0)
  const data = JSON.parse((await download(page, '[data-outer-audit]')).toString())
  expect(data.settled).toBe(true)
  expect(data.steps).toHaveLength(3)
  const last = data.steps.at(-1)
  expect(last.cl).toBeCloseTo(0.317323966, 6)
  expect(last.maxDispMm).toBeCloseTo(1.45398853, 5)
  expect(last.forceError).toBeLessThan(1e-9)
  await page.locator('[data-euler-transfer]').click()
  await expect(page.locator('[data-volume-ready]')).toBeVisible({ timeout: 60000 })
  const study = JSON.parse((await download(page, '[data-volume-json]')).toString())
  expect(study.volumeResult.stats.maxDispMm).toBeCloseTo(last.maxDispMm, 5)
  expect(study.volumeResult.stats.meanLift).toBeCloseTo(last.cl, 5)
})
