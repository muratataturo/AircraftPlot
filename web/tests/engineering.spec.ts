import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { engineering_analysis, engineering_defaults } from '../src/generated/engineering.js'
import { evaluate } from '../src/generated/kernel.js'
import meta from '../src/generated/study.json' with { type: 'json' }
import type { Design } from '../src/creative/types'
import type { Config, Module, Study } from '../src/creative/engineering/types'

const modal = '.en-window[open]'
const switchTo = (page: Page, key: string) => page.locator('[data-module-tab=' + key + ']').click()
const stat = (page: Page, index = 0) => page.locator('.en-stats').first().locator('dd').nth(index)
const field = (page: Page, key: string) => page.locator('[data-setting=' + key + '] input')
const select = (page: Page, key: string, value: string) =>
  page.locator('[data-setting=' + key + '] select').selectOption(value)
async function setNumber(page: Page, key: string, value: number) {
  const el = field(page, key)
  await el.fill(String(value))
  await expect(el).toHaveAttribute('aria-invalid', 'false')
  await el.blur()
}
async function open(page: Page, id: string, key: string, lang = 'ja') {
  await page.goto(
    './?creative=' + id + '&lang=' + lang + '&show=engineering&module=' + key + '&preset=' + id,
  )
  await expect(page.locator(modal)).toHaveAttribute('data-module', key, { timeout: 15000 })
}
async function scan(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}
async function exportFile(page: Page, ext: 'json' | 'csv') {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-study-' + ext + ']').click(),
  ])
  expect(download.suggestedFilename()).toMatch(new RegExp('-engineering\\.' + ext + '$'))
  return readFile(await download.path(), 'utf8')
}

test('generated engineering kernel agrees with Python for every series, status, iteration and bound', async () => {
  const cases: [Design, Study, unknown][] = JSON.parse(
    await readFile(new URL('../src/generated/engineering-parity.json', import.meta.url), 'utf8'),
  )
  let count = 0
  const check = (actual: unknown, expected: unknown, path: string) => {
    if (typeof expected === 'number') {
      if (
        typeof actual !== 'number' ||
        !(Math.abs(actual - expected) <= 1e-7 * Math.max(1, Math.abs(expected)))
      )
        throw Error(path + ' received ' + actual + ' expected ' + expected)
      count++
    } else if (expected && typeof expected === 'object') {
      if (
        !actual ||
        typeof actual !== 'object' ||
        Object.keys(actual).length !== Object.keys(expected).length ||
        Array.isArray(actual) !== Array.isArray(expected)
      )
        throw Error(path + ' shape disagreement')
      for (const [key, x] of Object.entries(expected))
        check((actual as Record<string, unknown>)[key], x, path + '.' + key)
    } else if (actual !== expected)
      throw Error(path + ' received ' + actual + ' expected ' + expected)
  }
  for (const [d, cfg, want] of cases) {
    const o = evaluate(d)
    const settings = { ...engineering_defaults(d, o, meta.base as Config), ...cfg.settings }
    const out = engineering_analysis(d, o, settings, cfg.segments, meta.modules as Module[])
    check({ settings, ...out }, want, d.layout)
  }
  expect(cases.length).toBeGreaterThanOrEqual(15)
  expect(count).toBeGreaterThan(24000)
})

test('Examples open the chosen analysis and pass edited geometry with the original pinned', async ({
  page,
}) => {
  await page.goto('./examples/?lang=ja')
  for (const [id, preset] of Object.entries(meta.exercises)) {
    await page.locator('[data-case=' + id + ']').click()
    await expect(page.locator('.ex-card')).toHaveAttribute('data-example', id)
    const link = new URL((await page.locator('.ex-engineering').getAttribute('href'))!)
    expect(link.searchParams.get('show')).toBe('engineering')
    expect(link.searchParams.get('module')).toBe(preset.module)
    expect(link.searchParams.get('preset')).toBe(id)
  }
  await page.locator('[data-case=bwb]').click()
  await expect(page.locator('.ex-card')).toHaveAttribute('data-example', 'bwb')
  await page.locator('.ex-try').click()
  await page.locator('.ex-engineering').click()
  await expect(page.locator(modal)).toHaveAttribute('data-module', 'structure', { timeout: 15000 })
  await expect(field(page, 'gLoad')).toHaveValue('1.5')
  await expect(stat(page)).toContainText('85.21')
  const data = JSON.parse(await exportFile(page, 'json'))
  expect(data.design.speed).toBe(225)
  expect(data.engineering.settings.distribution).toBe('chord')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-tab=compare] b')).toHaveText('1')
  await page.locator('[data-engineering]').click()
  await expect(field(page, 'gLoad')).toHaveValue('1.5')
  await scan(page)
})

test('thermal model flags overheating, responds to cooling and accepts insulation', async ({
  page,
}) => {
  await open(page, 'solar', 'thermal')
  await expect(stat(page)).toContainText('79.04')
  await expect(page.locator('.en-notice.is-warning')).toContainText('4.04 K')
  await page.locator('.en-sweep button').last().click()
  await expect(page.locator('.en-notice.is-warning')).toHaveCount(0)
  await setNumber(page, 'coolingW', 0)
  await expect(page.locator('.en-sweep button')).toHaveCount(1)
  await expect(page.locator('.en-notice.is-warning')).toHaveCount(1)
  await field(page, 'thermalKg').fill('-1')
  await expect(field(page, 'thermalKg')).toHaveAttribute('aria-invalid', 'true')
  await field(page, 'thermalKg').blur()
  await expect(field(page, 'thermalKg')).toHaveValue('0.02')
  await setNumber(page, 'lossPct', 0)
  await expect(stat(page)).toHaveText('25 °C')
  await page.locator('.en-links button').click()
  await expect(stat(page)).toContainText('79.04')
  await scan(page)
})

test('shared duty cycle supports manual stages, cold soak and zero load without inventing a pack', async ({
  page,
}) => {
  await open(page, 'box', 'mission', 'en')
  await switchTo(page, 'battery')
  await expect(page.locator('[data-reason=fuel]')).toBeVisible()
  await switchTo(page, 'mission')
  await select(page, 'profile', 'manual')
  await setNumber(page, 'leg-0-minutes', 30)
  await setNumber(page, 'leg-0-powerKw', 12)
  await setNumber(page, 'leg-0-ambientC', -5)
  await page.locator('.en-manual .en-add').click()
  await setNumber(page, 'leg-1-minutes', 60)
  await setNumber(page, 'leg-1-powerKw', 2)
  await expect(stat(page)).toHaveText('8 kWh')
  await switchTo(page, 'thermal')
  await expect(page.locator('.en-plot')).toBeVisible()
  const data = JSON.parse(await exportFile(page, 'json'))
  expect(data.analysis.mission.energyKwh).toBe(8)
  expect(data.analysis.mission.legs[0].ambientC).toBe(-5)
  expect(data.analysis.battery.state).toBe('ok')
  await switchTo(page, 'mission')
  await page.getByRole('button', { name: 'Remove stage 2' }).click()
  await setNumber(page, 'leg-0-powerKw', 0)
  await switchTo(page, 'battery')
  await expect(page.locator('[data-reason=empty]')).toBeVisible()
  await switchTo(page, 'mission')
  await page.getByRole('button', { name: 'Remove stage 1' }).click()
  await expect(page.locator('.en-notice.is-warning')).toContainText('Enter a segment')
  await page.locator('.en-reset').click()
  await expect(page.locator('.en-manual')).toHaveCount(0)
  await expect(page.locator('[data-reason]')).toHaveCount(0)
})

test('beam load, section yielding, unload, reversal and strain cutoff stay connected', async ({
  page,
}) => {
  await open(page, 'box', 'plasticity')
  await expect(stat(page, 1)).toContainText('43.2')
  await expect(stat(page, 2)).toContainText('0.000884')
  await page.locator('.en-material-mode button').nth(1).click()
  await expect(page.locator('.en-chart-head')).toContainText('残留応力')
  await page.locator('.en-material-mode button').last().click()
  await select(page, 'reversal', 'reverse')
  await expect(stat(page)).toHaveText('0.4 %')
  await setNumber(page, 'strainPct', 0.1)
  await expect(stat(page, 2)).toHaveText('0 %')
  await page.locator('.en-material-mode button').first().click()
  await setNumber(page, 'hardeningGpa', 0)
  await setNumber(page, 'momentScale', 5)
  await expect(page.locator('.en-notice.is-warning').first()).toContainText('未収束')
  await page.locator('.en-options button').first().click()
  await expect(stat(page, 1)).toHaveText('0 %')
  await switchTo(page, 'structure')
  await expect(stat(page)).toContainText('197.68')
  await setNumber(page, 'gLoad', 2)
  await expect(page.locator('.en-notice.is-warning').first()).toContainText('初期降伏応力')
  await setNumber(page, 'gLoad', 0)
  await expect(stat(page, 1)).toHaveText('0 mm')
  await page.locator('.en-picker button').last().click()
  await expect(page.locator('.en-chart-head')).toContainText('せん断力')
  await switchTo(page, 'plasticity')
  await expect(stat(page, 2)).toHaveText('0 1/m')
})

test('inapplicable and invalid sections keep independent analyses available', async ({ page }) => {
  await open(page, 'new-helo', 'structure')
  await expect(page.locator('[data-reason=noWing]')).toBeVisible()
  await page.locator('.en-options button').first().click()
  await expect(stat(page)).toHaveText('0.4 %')
  await open(page, 'solar', 'structure')
  await setNumber(page, 'wallMm', 50)
  await expect(page.locator('[data-reason=section]')).toBeVisible()
  await switchTo(page, 'thermal')
  await expect(stat(page)).toContainText('79.04')
})

test('cell optimization distinguishes pack limits, objectives and a converged mass loop', async ({
  page,
}) => {
  await open(page, 'evlift', 'battery')
  await expect(stat(page)).toHaveText('141S 81P')
  await expect(stat(page, 1)).toContainText('999.338')
  await expect(page.locator('.en-stats').last()).toContainText('3,609.563')
  await expect(page.locator('.en-battery-meta')).toContainText('2.1854 kWh')
  const before = JSON.parse(await exportFile(page, 'json'))
  expect(before.analysis.resize.trace.length).toBe(9)
  expect(before.analysis.resize.grossKg).toBeCloseTo(2700 + before.analysis.resize.packKg, 7)
  await select(page, 'objective', 'loss')
  const after = JSON.parse(await exportFile(page, 'json'))
  expect(after.analysis.battery.best.lossKwh).toBeLessThan(before.analysis.battery.best.lossKwh)
  expect(after.analysis.resize.state).toBe('mode')
  await select(page, 'coupling', 'off')
  await setNumber(page, 'budgetKg', 1)
  await expect(page.locator('.en-notice.is-warning').first()).toContainText('全条件')
  await expect(page.locator('.en-plot')).toHaveCount(0)
  await setNumber(page, 'lowBusV', 900)
  await setNumber(page, 'highBusV', 600)
  await expect(page.locator('[data-reason=bus]')).toBeVisible()
  await open(page, 'freya', 'battery')
  await expect(page.locator('.en-notice').first()).toContainText('電動化')
  await page.locator('.en-reset').click()
  await expect(page.locator('[data-reason=fuel]')).toBeVisible()
  await page.locator('.en-options button').first().click()
  await expect(stat(page, 1)).toContainText('824.6')
})

test('study links, CSV and JSON retain inputs and never trust edited results', async ({ page }) => {
  await open(page, 'evlift', 'battery', 'en')
  await setNumber(page, 'reservePct', 31)
  const file = JSON.parse(await exportFile(page, 'json'))
  expect(file.engineering.schema).toBe('aero-study/1')
  const csv = await exportFile(page, 'csv')
  for (const group of ['mission', 'thermal', 'structure', 'coupon', 'pack', 'resize', 'candidates'])
    expect(csv).toContain('"' + group + '","0",')
  const url = new URL((await page.locator('.en-cross').getAttribute('href'))!)
  expect(url.origin).toBe('https://muratataturo.github.io')
  expect(url.searchParams.get('module')).toBe('battery')
  expect(JSON.parse(url.searchParams.get('draft')!).at(-1)).toEqual(file.engineering)
  await page.goto('./' + url.search)
  await expect(field(page, 'reservePct')).toHaveValue('31')
  const input = page.locator('input[type=file]')
  const upload = () =>
    input.setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file)),
    })
  await page.locator('.en-close').click()
  file.analysis.battery.best.kg = 12345678
  file.engineering.settings.reservePct = 29
  await upload()
  await expect(field(page, 'reservePct')).toHaveValue('29')
  await expect(stat(page, 1)).toContainText('999.338')
  await page.locator('.en-close').click()
  file.engineering.settings.elements = 21.5
  await upload()
  await expect(page.locator('.cr-toast')).toContainText('Could not read')
  await expect(page.locator(modal)).toHaveCount(0)
})

test('phone tabs, input pane, touch charts and narrow English layouts remain usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await open(page, 'evlift', 'battery', 'en')
  await page.locator('[data-edit-conditions]').click()
  await setNumber(page, 'reservePct', 35)
  await page.locator('[data-edit-conditions]').click()
  await expect(page.locator('.en-scrub input')).toBeVisible()
  await page.locator('.en-scrub input').fill('0')
  await expect(page.locator('.en-chart-legend')).toContainText('100')
  await scan(page)
  for (const key of meta.modules) {
    await switchTo(page, key)
    await expect(page.locator(modal)).toHaveAttribute('data-module', key)
    for (const el of ['.en-window', '.en-head', '.en-modules', '.en-results']) {
      const overflow = await page.locator(el).evaluate((e) => e.scrollWidth - e.clientWidth)
      expect(overflow, el + ' ' + key).toBeLessThanOrEqual(1)
    }
  }
  await page.locator('.en-close').click()
  await expect(page.locator('[data-engineering]')).toBeVisible()
  await expect(
    page.locator('.cr-tool-row').evaluate((e) => e.scrollWidth - e.clientWidth),
  ).resolves.toBeLessThanOrEqual(1)
})

test('thermal restraint responds to free expansion, restraint and material yielding', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await open(page, 'solar', 'restraint')
  await expect(stat(page)).toHaveText('87 MPa')
  await page.locator('[data-restraint="50"]').click()
  await expect(stat(page)).toHaveText('43.5 MPa')
  await page.locator('[data-restraint="0"]').click()
  await expect(stat(page)).toHaveText('0 MPa')
  await page.locator('[data-restraint="100"]').click()
  await setNumber(page, 'yieldMpa', 60)
  await expect(page.locator('.en-notice.is-warning')).toContainText('降伏')
  await page.locator('.en-picker button').nth(1).click()
  await expect(page.locator('.en-chart-legend')).toContainText('塑性ひずみ')
  await select(page, 'thermalNode', 'case')
  await expect(page.locator('.en-notice.is-warning')).toHaveCount(0)
  await switchTo(page, 'structure')
  await expect(field(page, 'yieldMpa')).toHaveValue('60')
  await switchTo(page, 'thermal')
  await setNumber(page, 'lossPct', 0)
  await switchTo(page, 'restraint')
  await expect(stat(page)).toHaveText('0 MPa')
  await scan(page)
})

test('four matched box-wing designs have distinct structural results and shared settings can be compared', async ({
  page,
}) => {
  await page.goto('./examples/?lang=ja#box')
  await page.locator('.ex-beams').click()
  await expect(page.locator(modal)).toHaveAttribute('data-module', 'structure', { timeout: 15000 })
  const stress = page.locator('.en-compare [data-study-compare=stress] td')
  await expect(stress).toHaveText(['146.14', '160.41', '175.74', '192.18'])
  await expect(page.locator('.en-compare [data-study-compare=tipPct] td.is-warning')).toHaveCount(2)
  await setNumber(page, 'gLoad', 2)
  await expect(stress.nth(1)).toHaveText('160.41')
  await expect(page.locator('.en-compare [data-study-difference=gLoad]')).toBeVisible()
  await page.locator('[data-study-common]').check()
  await expect(stress).toHaveText(['292.29', '320.81', '351.47', '384.36'])
  await expect(page.locator('.en-compare [data-study-difference=gLoad]')).toHaveCount(0)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-study-compare-csv]').click(),
  ])
  const rows = (await readFile(await download.path(), 'utf8')).trim().split(/\r?\n/)
  expect(rows).toHaveLength(5)
  expect(rows[0]).toContain('structure_peakMpa')
  expect(rows[0]).toContain('assumed_gLoad')
  expect(rows[4]).toContain('384.36')
  const link = new URL((await page.locator('.en-cross').getAttribute('href'))!)
  expect(link.searchParams.getAll('pin')).toHaveLength(3)
  expect(link.searchParams.get('common')).toBe('1')
  await page.locator('.en-close').click()
  await page.locator('[data-tab=compare]').click()
  await expect(page.locator('.cr-cmp-table [data-study-compare=stress] td')).toHaveText([
    '292.29',
    '160.41',
    '175.74',
    '192.18',
  ])
})

test('pinned studies can vary cooling independently of the aircraft', async ({ page }) => {
  await open(page, 'solar', 'thermal', 'en')
  await page.locator('[data-study-pin]').click()
  await setNumber(page, 'coolingW', 0.1)
  const peaks = page.locator('.en-compare [data-study-compare=peakC] td')
  await expect(peaks).toHaveCount(2)
  await expect(peaks.nth(1)).toHaveText('79.04')
  await expect(peaks.first()).not.toHaveText('79.04')
  await scan(page)
  await page.getByRole('button', { name: 'Unpin 1', exact: true }).click()
  await expect(page.locator('.en-compare')).toHaveCount(0)
})

test('adopting a converged battery solution updates the whole aircraft once and pins the original', async ({
  page,
}) => {
  await open(page, 'evlift', 'battery')
  const previous = JSON.parse(await exportFile(page, 'json'))
  const solved = previous.analysis.resize
  await page.locator('[data-adopt-study]').click()
  await expect(page.locator('.en-compare [data-study-compare=packKg] td')).toHaveText([
    '909.563',
    '999.338',
  ])
  const next = JSON.parse(await exportFile(page, 'json'))
  expect(next.design.mass).toBe(solved.grossKg)
  expect(next.analysis.thermal.peakC).toBeCloseTo(solved.peakCoreC, 6)
  expect(next.analysis.structure.peakMpa).toBeCloseTo(solved.peakMpa, 6)
  expect(next.analysis.battery.best.kg).toBe(solved.packKg)
  expect(next.analysis.resize).toBeUndefined()
  await switchTo(page, 'structure')
  await expect(stat(page)).toHaveText('45.26 MPa')
})

test('rotatable beam and VTK share the same signed stress and unscaled displacement', async ({
  page,
}) => {
  await open(page, 'bwb', 'structure')
  const view = page.locator('.en-beam')
  const downloadGrid = async () => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-study-vtk]').click(),
    ])
    expect(file.suggestedFilename()).toBe('bwb-beam.vtk')
    return readFile(await file.path(), 'utf8')
  }
  await expect(view).toBeVisible()
  const data = await downloadGrid()
  const lines = data.trim().split(/\r?\n/)
  expect(lines).toContain('POINTS 264 double')
  expect(lines).toContain('CELLS 128 1152')
  expect(lines).toContain('CELL_TYPES 128')
  const u = lines.indexOf('VECTORS displacement_m double') + 1
  const stress = lines.indexOf('SCALARS sigma_xx_MPa double 1') + 2
  expect(lines[u].split(' ').map(Number)).toEqual([0, 0, 0])
  expect(Number(lines[u + 263].split(' ')[2])).toBeCloseTo(0.65151815, 6)
  expect(Number(lines[stress])).toBeCloseTo(85.205774, 4)
  expect(Number(lines[stress + 2])).toBeCloseTo(-85.205774, 4)
  const first = view.locator('polygon').first()
  const before = await first.getAttribute('points')
  await page.locator('.en-beam-tools .en-picker button').last().click()
  await expect(view).toHaveAttribute('data-gain', '10')
  await page.locator('.en-angles input').first().fill('20')
  await expect(first).not.toHaveAttribute('points', before!)
  expect(await downloadGrid()).toBe(data)
  await page.locator('.en-beam-tools .en-link').click()
  await expect(view).toHaveAttribute('data-gain', '1')
  await setNumber(page, 'gLoad', -1.5)
  const reversed = (await downloadGrid()).trim().split(/\r?\n/)
  expect(Number(reversed[stress])).toBeCloseTo(-85.205774, 4)
  await scan(page)
})

test('public engineering package supplies editable designs, numeric histories, grids and the full Table 6 run', async ({
  request,
}) => {
  const response = await request.get('./examples/engineering/engineering-examples.zip')
  expect(response.ok()).toBeTruthy()
  const archive = (await response.body()).toString('latin1')
  expect(archive).toContain('ENGINEERING.md')
  expect(archive).toContain('duty.json')
  for (const name of Object.keys(meta.exercises)) {
    for (const ext of ['json', 'csv', 'vtk']) expect(archive).toContain(name + '.' + ext)
    const data = await request.get('./examples/engineering/' + name + '.json')
    const file = await data.json()
    expect(file.id).toBe(name)
    expect(file.engineering.schema).toBe('aero-study/1')
    expect(file.analysis.structure.state).toBe('ok')
    expect(file.analysis.restraint.state).toBe('ok')
  }
  const sweep = await request.get('./examples/engineering/box-600-engineering.csv')
  const rows = (await sweep.text()).trim().split(/\r?\n/)
  expect(rows).toHaveLength(601)
  expect(rows[0]).toContain('structure_peakMpa')
  expect(rows[0]).toContain('thermal_peakC')
})

test('total CD sets electric cruise power once, with no extra induced drag', async ({ page }) => {
  await open(page, 'evlift', 'mission', 'en')
  await select(page, 'profile', 'drag')
  await expect(page.locator('[data-cd-notice]')).toContainText('Gross mass stays fixed')
  await setNumber(page, 'cruiseCd', 0.06125)
  await setNumber(page, 'electricEta', 82)
  await setNumber(page, 'accessoryKw', 0.7)
  await switchTo(page, 'battery')
  await expect(field(page, 'cruiseCd')).toHaveValue('0.06125')
  await expect(page.locator('[data-setting=coupling]')).toHaveCount(0)
  const data = JSON.parse(await exportFile(page, 'json'))
  const d = data.design
  const duty = data.analysis.mission
  const { rho } = evaluate(d)
  const drag = 0.5 * rho * d.speed ** 2 * d.area * 0.06125
  expect(duty.profile).toBe('drag')
  expect(duty.legs[1].powerKw).toBeCloseTo((drag * d.speed) / 820 + 0.7, 9)
  expect(duty.legs[1].kind).toBe('cruise')
  expect(data.analysis.resize).toBeUndefined()
  await select(page, 'profile', 'aircraft')
  await expect(field(page, 'cruiseCd')).toHaveCount(0)
})
