import { test, expect, type Locator, type Page } from '@playwright/test'
import { trace } from '../src/creative/wake/streamline'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import manifest from '../src/generated/wake-index.json' with { type: 'json' }

const card = (page: Page) => page.locator('[data-research=wake]')
const sample = (c: Locator, tag: string) => c.locator('[data-wake-metric=' + tag + ']')
const result = (c: Locator) => c.locator('[data-wake-ready]')

async function file(page: Page, button: Locator) {
  const [f] = await Promise.all([page.waitForEvent('download'), button.click()])
  return readFile(await f.path())
}

async function accessible(page: Page) {
  const report = await new AxeBuilder({ page })
    .include('[data-research=wake]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(report.violations.map((x) => [x.id, x.nodes.map((n) => n.target)])).toEqual([])
}

async function fits(c: Locator) {
  expect(await c.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
}

test('wake views interpolate the reflected lab volume and the full airframe', async ({
  page,
}, info) => {
  test.setTimeout(160000)
  await page.goto('./examples/?study=wake&lang=ja&station=3&x=0&y=0')
  const c = card(page)
  await expect(sample(c, 'speed')).toContainText('7.653', { timeout: 35000 })
  await expect(sample(c, 'down')).toContainText('7.653')
  const svg = c.locator('[data-wake-map=speed] svg')
  await expect(svg).toBeVisible()
  await c.locator('[data-wake-hub]').click()
  await expect(page).toHaveURL(/station=0.5/)
  const first = await sample(c, 'speed').innerText()
  expect(first).not.toContain('7.653')
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('flow.png') })
  await accessible(page)
  await c.locator('[data-wake-coordinate=x]').fill('-0.35')
  await c.locator('[data-wake-coordinate=y]').fill('-0.35')
  await expect(sample(c, 'speed')).toHaveText(first)
  await c.locator('[data-wake-top]').click()
  await c.locator('[data-wake-quantity]').selectOption('pressure')
  await expect(c.locator('[data-wake-map=pressure]')).toBeVisible()
  await c.locator('[data-wake-map=pressure] svg').click({ position: { x: 100, y: 100 } })
  await expect(c.locator('[data-wake-coordinate=y]')).not.toHaveValue('-0.35')
  await c.locator('[data-wake-frame]').click()
  await expect(c.locator('[data-wake-aircraft] option')).toHaveCount(13)
  await c.locator('[data-wake-aircraft]').selectOption('w81594769')
  await expect(c.locator('[data-map-value]')).toContainText('Pa', { timeout: 20000 })
  const val = await sample(c, 'pressure').innerText()
  await page.reload()
  await expect(sample(c, 'pressure')).toHaveText(val, { timeout: 20000 })
  await expect(c.locator('[data-wake-aircraft]')).toHaveValue('w81594769')
  await page.setViewportSize({ width: 360, height: 820 })
  await fits(c)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('top-mobile.png') })
})

test('wake measurements match Fig 7, common stations and grid studies', async ({ page }, info) => {
  test.setTimeout(135000)
  await page.goto('./examples/?study=wake&lang=en&wake=profiles')
  const c = card(page)
  await expect(sample(c, 'observed')).toContainText('6.593', { timeout: 25000 })
  await expect(sample(c, 'cfd')).toContainText('7.653')
  await expect(sample(c, 'cfd-mae')).toContainText('0.345')
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('profiles.png') })
  await c.locator('[data-wake-normal]').click()
  await expect(sample(c, 'observed')).toContainText('1.23')
  await c.locator('[data-wake-sensor]').fill('2')
  await expect(sample(c, 'observed')).toContainText('1.108')
  await c.locator('[data-wake-aircraft]').selectOption('offboard2')
  await expect(sample(c, 'observed')).toContainText('1.157')
  await c.locator('[data-wake-aircraft]').selectOption('kolibri')
  await c.locator('[data-wake-kind]').selectOption('center')
  await c.locator('[data-wake-sensor]').fill('8')
  await expect(sample(c, 'cfd')).toContainText('—')
  await c.locator('[data-wake-far]').click()
  await expect(sample(c, 'cfd')).not.toContainText('—')
  await expect(c).toContainText('7 points')
  await c.locator('[data-wake-kind]').selectOption('offset')
  await expect(sample(c, 'jet')).toHaveCount(0)
  await c.locator('[data-wake-tab=grids]').click()
  await c.locator('[data-wake-aircraft]').selectOption('matrice300')
  await expect(c.locator('[data-wake-grid]')).toHaveCount(11)
  await expect(c.locator('[data-wake-grid=n8]')).toContainText('7.436')
  await expect(c.locator('[data-wake-grid=n16]')).toContainText('7.653')
  await expect(c.locator('[data-wake-grid=n20]')).toContainText('7.6889')
  await expect(c.locator('[data-wake-sensitivity] tbody tr')).toHaveCount(7)
  await accessible(page)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('grids.png') })
  await page.setViewportSize({ width: 360, height: 780 })
  await fits(c)
  await c.locator('[data-wake-tab=profiles]').click()
  await fits(c)
  const csv = (await file(page, c.locator('[data-wake-airframes]'))).toString().trim().split('\n')
  expect(csv).toHaveLength(27)
  expect(csv[0]).toContain('adjustedW')
  const probes = (await file(page, c.locator('[data-wake-probes]'))).toString()
  expect(probes).toContain('n16,matrice300,profile,3.0,0.0,1.23')
  const zip = await file(page, c.locator('[data-wake-zip]'))
  expect(zip.readUInt32LE(0)).toBe(0x04034b50)
  expect(zip.readUInt16LE(zip.length - 12)).toBe(29)
  expect(zip.includes('w79963777/standard.json')).toBeTruthy()
  const resp = await page.request.get('./examples/wake/wake.json')
  expect(
    createHash('sha256')
      .update(await resp.body())
      .digest('hex'),
  ).toBe(manifest.sha256)
})

test('wake FEM uses the same tetrahedra for forces, inertia and thermal strains', async ({
  page,
}, info) => {
  test.setTimeout(285000)
  await page.goto('./examples/?study=wake&wake=structure&design=w79963777&lang=ja&cell=standard')
  const c = card(page)
  await expect(c.locator('[data-wake-pack]')).toContainText('9S × 1P', { timeout: 35000 })
  await expect(sample(c, 'thrust')).toContainText('75.56')
  await expect(c.locator('[data-wake-temperature]')).toContainText('48.97')
  await c.locator('[data-wake-time]').fill('180')
  await expect(c.locator('[data-wake-temperature]')).toContainText('33.16')
  await c.locator('[data-wake-time]').fill('60')
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('selection.png') })
  for (const [key, move, stress] of [
    ['combined', 0.07874276872, 1.60656898256],
    ['mechanical', 0.00899224478, 0.8952580262],
    ['thermal', 0.07804870758, 1.6015157262],
  ] as const) {
    if (key !== 'combined') {
      await c.locator('[data-wake-load]').selectOption(key)
      await expect(result(c)).toHaveCount(0)
    }
    await c.locator('[data-wake-run]').click()
    await expect(result(c).or(c.getByRole('alert'))).toBeVisible({ timeout: 84000 })
    await expect(c.getByRole('alert')).toHaveCount(0)
    const audit = JSON.parse((await file(page, c.locator('[data-wake-json]'))).toString())
    expect(audit.stats.maxMisesMPa).toBeCloseTo(stress, 5)
    expect(audit.stats.maxDispMm).toBeCloseTo(move, 7)
    expect(audit.peakCellC).toBeCloseTo(48.9684039876, 6)
    expect(audit.stats.minJ).toBeGreaterThan(0.999)
    expect(audit.stats.relative).toBeLessThanOrEqual(1e-7)
    expect(audit.stats.fixedNodes).toBe(0)
    expect(audit.stats.heatState).toBe(key === 'mechanical' ? 'off' : 'prescribed')
    expect(audit.tetraSHA256).toHaveLength(64)
    if (key === 'thermal') expect(audit.nodalLoadSHA256).toBeUndefined()
    else expect(audit.nodalLoadSHA256).toHaveLength(64)
    if (key !== 'combined') continue
    await expect(c.locator('.vl-figure')).toHaveAttribute('data-plot', 'stress')
    await c.locator('[data-solid-plane] summary').click()
    await expect(c.locator('.vl-interior')).toBeVisible()
    const vtk = await file(page, c.locator('[data-wake-vtk]'))
    expect(vtk.includes('UNSTRUCTURED_GRID')).toBeTruthy()
    expect(vtk.includes('peak_von_Mises_MPa')).toBeTruthy()
    if (process.env.SAVE_PANELS) await result(c).screenshot({ path: info.outputPath('fem.png') })
    await accessible(page)
    await page.setViewportSize({ width: 375, height: 844 })
    await fits(c)
    if (process.env.SAVE_PANELS)
      await result(c).screenshot({ path: info.outputPath('fem-mobile.png') })
  }
  await c.locator('[data-wake-aircraft]').selectOption('w80798339')
  await expect(result(c)).toHaveCount(0)
  await expect(c.locator('[data-wake-infeasible]')).toBeVisible()
  await expect(c.locator('[data-wake-run]')).toHaveCount(0)
  await c.locator('[data-wake-cell=compact]').click()
  await expect(c.locator('[data-wake-run]')).toBeVisible()
  await fits(c)
})

test('wake material sensitivity supports finite J2, stops and rejects a damaged load', async ({
  page,
}) => {
  test.setTimeout(240000)
  const c = card(page)
  await page.route('**/wake/wake.json*', (r) => r.fulfill({ json: {} }), { times: 1 })
  await page.goto('./examples/?study=wake&wake=structure&cell=standard&lang=en')
  await c.locator('[data-wake-retry]').click({ timeout: 20000 })
  await expect(c.locator('[data-wake-run]')).toBeVisible({ timeout: 25000 })
  await c.locator('[data-wake-run]').click()
  await c.locator('[data-wake-cancel]').click()
  await expect(c.locator('[data-wake-run]')).toBeVisible()
  await page.route('**/wake/*-loads.bin*', (r) => r.fulfill({ body: Buffer.alloc(48) }), {
    times: 1,
  })
  await c.locator('[data-wake-run]').click()
  await expect(c.getByRole('alert')).toBeVisible({ timeout: 85000 })
  await expect(result(c)).toHaveCount(0)
  await c.locator('[data-wake-law]').selectOption('1')
  await expect(page).toHaveURL(/plastic=1/)
  await c.locator('[data-wake-run]').click()
  await expect(result(c)).toBeVisible({ timeout: 105000 })
  const audit = JSON.parse((await file(page, c.locator('[data-wake-json]'))).toString())
  expect(audit.settings.law).toBe('finiteJ2')
  expect(audit.stats.maxPlasticPct).toBeGreaterThan(0)
  await c.locator('[data-wake-young]').selectOption('35')
  await expect(result(c)).toHaveCount(0)
  await page.reload()
  await expect(c.locator('[data-wake-young]')).toHaveValue('35', { timeout: 35000 })
  await expect(c.locator('[data-wake-law]')).toHaveValue('1')
})

test('wake battery design opens the adjusted mission in Creative Mode', async ({ page }) => {
  test.setTimeout(140000)
  await page.goto('./examples/?study=rotor&rotor=battery&design=w79963777&cell=standard&lang=ja')
  await page.locator('[data-rotor-wake]').click()
  const c = card(page)
  await expect(c.locator('[data-wake-edit]')).toHaveAttribute('href', /stack=9x1/, {
    timeout: 30000,
  })
  await c.locator('[data-wake-edit]').click()
  await expect(page.locator('[data-flight-ready]')).toHaveAttribute('data-flight-ready', '180', {
    timeout: 95000,
  })
  const record = JSON.parse((await file(page, page.locator('[data-flight-json]'))).toString())
  expect(record.trace[60].cellC).toBeCloseTo(48.9684039876, 6)
})

test('live full-domain CFD selects a battery, transfers nodal forces and exports the solved field', async ({
  page,
}, info) => {
  test.setTimeout(320000)
  await page.goto('./examples/?study=wake&wake=live&design=w79963777&cell=standard&lang=ja&n=8')
  const c = card(page)
  await expect(c.locator('[data-live-run]')).toBeEnabled({ timeout: 30000 })
  await expect(c.locator('[data-live-param=mass]')).toHaveValue('6.3')
  await expect(c.locator('[data-live-resolution]')).toHaveValue('8')
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('new.png') })
  await c.locator('[data-live-run]').click()
  await expect(c.locator('[data-live-stop]')).toBeVisible()
  await expect(
    result(c).or(c.getByRole('alert')).or(c.locator('[data-live-selection=infeasible]')),
  ).toBeVisible({ timeout: 245000 })
  await expect(c.getByRole('alert')).toHaveCount(0)
  await expect(c.locator('[data-live-selection=ok]')).toBeVisible()
  await expect(sample(c, 'live-temp')).toContainText('48.281')
  const summary = JSON.parse((await file(page, c.locator('[data-live-save]'))).toString())
  const f = summary.wake
  expect(f.steps).toBe(2610)
  expect(f.power.adjustedW).toBeCloseTo(706.0665524634, 5)
  expect(f.balance.requiredN).toBeCloseTo(77.4240421785, 6)
  expect(f.selected.peakCellC).toBeCloseTo(48.28143906, 5)
  expect(f.tetraSHA256).toMatch(/^c7b9ca7cc7372a20c5/)
  expect(f.impulseError).toBeLessThan(1e-9)
  expect(f.meanDivergence).toBeLessThan(1e-9)
  expect(f.temperatures).toHaveLength(181)
  const solid = JSON.parse((await file(page, c.locator('[data-wake-json]'))).toString())
  expect(solid.nodalLoadSHA256).toBe(f.nodalLoadSHA256)
  expect(solid.tetraSHA256).toBe(f.tetraSHA256)
  expect(solid.stats.relative).toBeLessThanOrEqual(1e-7)
  const field = await file(page, c.locator('[data-live-vtk]'))
  expect(field.includes('DIMENSIONS 28 28 48')).toBeTruthy()
  expect(field.includes('velocity_m_s')).toBeTruthy()
  expect(field.includes('gauge_Pa')).toBeTruthy()
  await expect(c.locator('[data-live-return]')).toHaveAttribute('href', /stack=9x1/)
  if (process.env.SAVE_PANELS)
    await c.locator('[data-live-solved]').screenshot({ path: info.outputPath('solved.png') })
  await accessible(page)
  await c.locator('[data-wake-three]').click()
  await expect(c.locator('[data-wake-orbit]')).toBeVisible()
  await expect(result(c)).toBeVisible()
  await c.locator('[data-live-cell=compact]').click()
  await expect(result(c)).toHaveCount(0)
  await expect(c.locator('[data-live-solved]')).toBeVisible()
  await expect(c.locator('[data-live-selection]')).toHaveCount(0)
  await c.locator('[data-live-param=mass]').fill('6.8')
  await c.locator('[data-live-param=mass]').press('Enter')
  await expect(c.locator('[data-live-solved]')).toHaveCount(0)
  await expect(page).toHaveURL(/draft=/)
  await page.reload()
  await expect(c.locator('[data-live-param=mass]')).toHaveValue('6.8', { timeout: 25000 })
  await expect(c.locator('[data-live-solved]')).toHaveCount(0)
})

test('wake opens an edited Creative Mode design, can stop CFD and will not substitute a broken input', async ({
  page,
}, info) => {
  test.setTimeout(125000)
  await page.goto('./?creative=w79963777&lang=en')
  const dia = page.locator('[data-field=diameter] input[type=number]')
  await expect(dia).toHaveValue('0.5334', { timeout: 30000 })
  await dia.fill('0.51')
  await dia.press('Enter')
  await page.locator('[data-open-wake]').click()
  const c = card(page)
  await expect(c.locator('[data-live-param=diameter]')).toHaveValue('0.51', { timeout: 30000 })
  await c.locator('[data-live-auto]').uncheck()
  await c.locator('[data-live-resolution]').selectOption('12')
  await c.locator('[data-live-run]').click()
  await c.locator('[data-live-stop]').click()
  await expect(c.locator('[data-live-run]')).toBeEnabled()
  await expect(c.locator('[data-live-solved]')).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 820 })
  await fits(c)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('live-mobile.png') })
  await page.goto('./examples/?study=wake&wake=live&lang=en&draft=bad')
  await expect(c.getByRole('alert')).toContainText('could not be read', { timeout: 20000 })
  await expect(c.locator('[data-live-run]')).toHaveCount(0)
})

test('3D streamline integration recovers a helix in both directions and stops in still air', () => {
  const seed = 0.46
  const path = trace(
    (x, y, s) => ({ u: -y, v: x, down: 1, speed: Math.hypot(x, y, 1), pressure: -s }),
    [seed, 0, 1.5],
    1,
  )
  expect(path[0].pos[2]).toBeLessThan(-0.47)
  expect(path.at(-1)!.pos[2]).toBeGreaterThan(3.97)
  let error = 0
  for (const {
    pos: [x, y, s],
    pressure,
  } of path) {
    error = Math.max(error, Math.hypot(x - seed * Math.cos(s - 1.5), y - seed * Math.sin(s - 1.5)))
    expect(pressure).toBe(-s)
  }
  expect(error).toBeLessThan(1e-8)
  const calm = () => ({ u: 0, v: 0, down: 0, speed: 0, pressure: 0 })
  expect(trace(calm, [0, 0, 0], 1)).toHaveLength(1)
  expect(trace(calm, [0, 0, -2], 1)).toHaveLength(0)
})

test('3D wake orbit follows the probe, rotates and preserves the selected geometry', async ({
  page,
}, info) => {
  test.setTimeout(145000)
  await page.goto('./examples/?study=wake&slice=three&station=3&x=0&y=0&lang=ja')
  const c = card(page),
    canvas = c.locator('[data-wake-orbit="52"]')
  await expect(canvas).toBeVisible({ timeout: 30000 })
  await expect(sample(c, 'speed')).toContainText('7.653')
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('orbit.png') })
  const pixels = () => canvas.evaluate((e: HTMLCanvasElement) => e.toDataURL())
  const a = await pixels()
  await canvas.press('ArrowUp')
  await expect.poll(async () => (await pixels()) !== a).toBeTruthy()
  await canvas.press('Home')
  await expect.poll(async () => (await pixels()) === a).toBeTruthy()
  const b = await canvas.boundingBox()
  await canvas.click({ position: { x: b!.width * 0.55, y: b!.height * 0.56 } })
  await expect(c.locator('[data-wake-coordinate=station]')).not.toHaveValue('3')
  await c.locator('[data-wake-frame]').click()
  await expect(canvas).toBeVisible()
  await c.locator('[data-orbit-near]').click()
  await c.locator('[data-wake-hub]').click()
  await expect(page).toHaveURL(/slice=three/)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('airframe.png') })
  await accessible(page)
  await page.reload()
  await expect(canvas).toBeVisible({ timeout: 25000 })
  await expect(c.locator('[data-wake-aircraft]')).toHaveValue('w79963777')
  await page.setViewportSize({ width: 360, height: 820 })
  await fits(c)
  if (process.env.SAVE_PANELS) await c.screenshot({ path: info.outputPath('orbit-mobile.png') })
  await c.locator('[data-wake-vertical]').click()
  await expect(canvas).toHaveCount(0)
  await expect(c.locator('[data-wake-map=speed]')).toBeVisible()
  await expect(page).not.toHaveURL(/slice=three/)
})

// Optional comparison with the expanded hover-frame.zip, including every VTK sample.
// WAKE_AUDIT points at its w79963777-n12 directory.
if (process.env.WAKE_AUDIT) {
  test('replays the release aircraft on a device and compares the complete exported field', async ({
    page,
  }, info) => {
    test.setTimeout(600000)
    const folder = process.env.WAKE_AUDIT!
    const expected = JSON.parse(await readFile(folder + '/airframe.json', 'utf8'))
    await page.goto(
      './examples/?study=wake&wake=live&design=w79963777&cell=standard&lang=en&n=12&slice=three',
    )
    const c = card(page)
    await c.locator('[data-live-run]').click({ timeout: 35000 })
    await expect(result(c).or(c.getByRole('alert'))).toBeVisible({ timeout: 530000 })
    await expect(c.getByRole('alert')).toHaveCount(0)
    const json = await file(page, c.locator('[data-live-save]'))
    const f = JSON.parse(json.toString()).wake
    const b = expected.packs.standard
    expect(f.steps).toBe(expected.flow.steps)
    expect(f.tetraSHA256).toBe(expected.tetraSHA256)
    expect(f.balance.requiredN).toBeCloseTo(expected.balance.requiredN, 6)
    expect(f.power.adjustedW).toBeCloseTo(expected.power.adjustedW, 5)
    expect(f.selected.peakCellC).toBeCloseTo(b.selected.peakCellC, 6)
    const stats = JSON.parse((await file(page, c.locator('[data-wake-json]'))).toString()).stats
    expect(stats.maxMisesMPa).toBeCloseTo(b.response.combined.maxMisesMPa, 6)
    expect(stats.maxDispMm).toBeCloseTo(b.response.combined.maxDispMm, 7)
    const actual = await file(page, c.locator('[data-live-vtk]'))
    const vtk = await readFile(folder + '/air.vtk')
    for (const [tag, count] of [
      ['VECTORS velocity_m_s float\n', 3],
      ['SCALARS gauge_Pa float 1\nLOOKUP_TABLE default\n', 1],
    ] as const) {
      expect(actual.includes(tag) && vtk.includes(tag)).toBeTruthy()
      const a = actual.indexOf(tag) + tag.length,
        b = vtk.indexOf(tag) + tag.length
      let delta = 0
      for (let i = 0; i < expected.flow.pressureCells * count * 4; i += 4) {
        delta = Math.max(delta, Math.abs(actual.readFloatBE(a + i) - vtk.readFloatBE(b + i)))
      }
      console.log(
        tag.trim().split('\n')[0],
        count * expected.flow.pressureCells,
        'max difference',
        delta,
      )
      expect(delta).toBeLessThan(2e-5)
    }
    await info.attach('wake.json', { body: json, contentType: 'application/json' })
    if (process.env.SAVE_PANELS)
      await c.locator('[data-live-solved]').screenshot({ path: info.outputPath('verified.png') })
  })
}

test('portable inputs restore the wake, cell and material settings and ignore stored predictions', async ({
  page,
}) => {
  test.setTimeout(120000)
  await page.goto('./examples/?study=wake&wake=live&lang=en&n=8&cell=standard')
  const c = card(page)
  const design = c.locator('[data-live-design]')
  await expect(design).toBeVisible({ timeout: 30000 })
  const field = c.locator('[data-live-file]')
  await c.locator('[data-live-drag]').selectOption('120')
  await c.locator('[data-live-mix]').selectOption('0.0075')
  await c.locator('[data-wake-law]').selectOption('1')
  await c.locator('[data-wake-yield]').selectOption('3')
  await c.locator('[data-wake-young]').selectOption('35')
  const saved = JSON.parse((await file(page, c.locator('[data-live-inputs]'))).toString())
  expect(saved.wake.solid.law).toBe('finiteJ2')
  expect(saved.wake.solid.youngGpa).toBe(35)
  expect(saved.wake.cell).toBe('standard')
  saved.wake.power = { adjustedW: -10000 }
  await page.goto('./examples/?study=wake&wake=live&lang=en&design=w81594769')
  await expect(c.locator('[data-live-param=mass]')).toHaveValue('65', { timeout: 25000 })
  const input = (data: unknown) =>
    field.setInputFiles({
      name: 'open.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  await input(saved)
  await expect(c.locator('[data-live-param=mass]')).toHaveValue('6.3')
  await expect(design).toHaveValue('custom')
  await expect(c.locator('[data-live-drag]')).toHaveValue('120')
  await expect(c.locator('[data-live-mix]')).toHaveValue('0.0075')
  await expect(c.locator('[data-live-resolution]')).toHaveValue('8')
  await expect(c.locator('[data-wake-young]')).toHaveValue('35')
  await expect(c.locator('[data-wake-yield]')).toHaveValue('3')
  await expect(c.locator('[data-live-cell=standard]')).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-live-solved]')).toHaveCount(0)
  await expect(page).toHaveURL(/draft=/)
  await page.reload()
  await expect(c.locator('[data-wake-yield]')).toHaveValue('3', { timeout: 25000 })
  await input({ ...saved, wake: { ...saved.wake, settings: { resolution: 123 } } })
  await expect(c.getByRole('alert')).toContainText('Design unchanged')
  await expect(c.locator('[data-live-resolution]')).toHaveValue('8')
  await field.setInputFiles('../examples/wake/inputs/w80798339/compact.json')
  await expect(c.getByRole('alert')).toHaveCount(0)
  await expect(c.locator('[data-live-cell=compact]')).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-live-param=mass]')).toHaveValue('0.135')
  await accessible(page)
})
