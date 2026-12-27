import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'

test.setTimeout(105000)
const path = './examples/?lang=ja&study=placement&run=x57-24'
const root = (page: Page) => page.locator('[data-research=placement]')
const open = async (page: Page, url = path) => {
  await page.goto(url)
  const card = root(page)
  await expect(card.locator('[data-place-loaded]')).toBeVisible({ timeout: 45000 })
  return card
}
const download = async (page: Page, l: Locator) => {
  const [a] = await Promise.all([page.waitForEvent('download'), l.click()])
  return readFile(await a.path(), 'utf8')
}
async function check(page: Page, card: Locator, name: string) {
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(diff).toBeLessThanOrEqual(1)
  expect(await card.evaluate((c) => c.scrollWidth - c.clientWidth)).toBeLessThanOrEqual(1)
  if (process.env.SAVE_PANELS)
    await card.screenshot({ path: test.info().outputPath(name + '.png') })
  const findings = await new AxeBuilder({ page })
    .include('[data-research=placement]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(findings.violations.map((v) => [v.id, v.nodes.map((r) => r.target)])).toEqual([])
}
async function rendered(card: Locator, kind: string) {
  const canvas = card.locator('[data-position-scene=' + kind + ']')
  await expect(canvas).toBeVisible({ timeout: 30000 })
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const ctx = el.getContext('2d')!
        return new Set(new Uint32Array(ctx.getImageData(0, 0, el.width, el.height).data.buffer))
          .size
      }),
    )
    .toBeGreaterThan(32)
}
test('battery station, two residuals, field views, heat history and files agree', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const c = await open(page)
  await expect(c.locator('[data-place-state]')).toHaveAttribute('data-place-state', 'matched')
  await expect(c.locator('[data-place-answer]')).toHaveText('57.707%')
  await expect(c.locator('[data-place-cell]')).toHaveText('30.70°C')
  await expect(c.locator('[data-place-force]')).toContainText('0.567')
  await expect(c.locator('.pl-card').first()).toContainText('20.18%')
  await expect(c.locator('[data-place-candidate]')).toHaveAttribute('data-place-candidate', 'true')
  await rendered(c, 'temperature')
  await check(page, c, 'placement')
  for (const kind of ['movement', 'stress', 'membrane', 'pressure', 'mass']) {
    await c.locator('[data-place-field=' + kind + ']').click()
    await rendered(c, kind)
  }
  const before = await c.locator('[data-place-readings]').innerText()
  await c.locator('[data-place-peak]').click()
  await expect(c.locator('[data-place-readings]')).toContainText('30.70')
  await c.locator('[data-place-end]').click()
  await expect(c.locator('[data-place-readings]')).toHaveText(before.replaceAll('\n', ''), {
    useInnerText: false,
  })
  await c.locator('[data-place-trial="0"]').click()
  await expect(c.locator('[data-place-view]')).toHaveAttribute('data-place-view', '0')
  await expect(c.locator('[data-place-candidate]')).toHaveAttribute('data-place-candidate', 'false')
  await c.locator('[data-place-gain]').selectOption('100')
  await c.locator('[data-place-cut]').uncheck()
  await page.reload()
  await rendered(c, 'mass')
  await expect(c.locator('[data-place-trial="0"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-place-gain]')).toHaveValue('100')
  await expect(c.locator('[data-place-cut]')).not.toBeChecked()
  const solid = await download(page, c.locator('[data-place-vtk=solid]'))
  expect(solid).toContain('POINT_DATA 1871')
  expect(solid).toContain('CELL_DATA 5526')
  expect(solid).toContain('SCALARS nodal_temperature_C')
  const mass = solid
    .split('SCALARS payload_mass_kg double 1\nLOOKUP_TABLE default\n')[1]
    .split('CELL_DATA')[0]
  expect(
    mass
      .trim()
      .split('\n')
      .reduce((a, b) => a + Number(b), 0),
  ).toBeCloseTo(172.2, 4)
  const skin = await download(page, c.locator('[data-place-vtk=skin]'))
  expect(skin).toContain('CELL_DATA 3040')
  expect(skin).toContain('membrane_von_Mises_MPa')
  const heat = await download(page, c.locator('[data-place-heat]'))
  expect(heat).toContain('contact_C')
  expect(heat.trim().split('\n')).toHaveLength(390)
  expect(JSON.parse(await download(page, c.locator('[data-place-json]'))).positions).toHaveLength(5)
  await expect(c.locator('[data-place-archive]')).toHaveAttribute(
    'href',
    /v1\.14\.0\/placement-x57-24\.zip$/,
  )
  expect(errors).toEqual([])
})
test('unbracketed trials stay unselected when switching grids on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  const c = await open(page, path + '&field=pressure')
  await c.locator('[data-place-grid="32"]').click()
  await expect(c.locator('[data-place-state]')).toHaveAttribute('data-place-state', 'unbracketed')
  await expect(c.locator('[data-place-no-bracket]')).toBeVisible()
  await expect(c.locator('[data-place-answer]')).toHaveText('候補なし')
  await expect(c.locator('[data-place-trial]')).toHaveCount(2)
  await c.locator('[data-place-trial="0"]').click()
  await rendered(c, 'pressure')
  await check(page, c, 'placement-small')
  await c.locator('[data-place-grid="48"]').click()
  await expect(c.locator('[data-place-state]')).toHaveAttribute('data-place-state', 'unbracketed')
  await expect(c.locator('[data-place-answer]')).toHaveText('候補なし')
  await rendered(c, 'pressure')
  expect(await c.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
})

test('new input, invalid bounds, stop, JSON re-import and a mission with no cooling load', async ({
  page,
}) => {
  const c = await open(page, path + '&mode=live')
  const run = c.locator('[data-place-start]')
  const input = (k: string) => c.locator('[data-place-input=' + k + ']')
  let meshing = 0
  page.on('request', (req) => {
    if (/\/paired\.worker[^/]*\.js/.test(req.url())) meshing++
  })
  const result = c.locator('[data-place-state]')
  await expect(run).toBeEnabled()
  await expect(c.locator('[data-place-sized]')).toContainText('172.2 kg')
  await input('front').fill('76')
  await expect(run).toBeDisabled()
  await expect(c.locator('[data-place-validation]')).toBeVisible()
  await input('front').fill('21')
  await input('speed').fill('45')
  await expect(run).toBeDisabled()
  await expect(c.locator('[data-place-validation]')).toContainText('マッハ')
  await input('speed').fill('77.1666667')
  await input('km').fill('150')
  await expect(c.locator('[data-place-sized]')).toContainText('254.98 kg')
  await c.locator('.pl-lab summary').click()
  await input('alpha_micro').fill('0')
  await check(page, c, 'lab')
  const source = await download(page, c.locator('[data-place-input-json]'))
  const a = JSON.parse(source)
  expect(a.schema).toBe('aero-design/1')
  expect(a.design.km).toBe(150)
  expect(a.placement.controls.front).toBe(21)
  expect(a.placement.controls.alpha_micro).toBe(0)
  await c.locator('[data-place-reset]').click()
  await expect(input('km')).toHaveValue('100')
  async function read(raw: string) {
    await c
      .locator('[data-place-file]')
      .setInputFiles({
        name: 'placement-input.json',
        mimeType: 'application/json',
        buffer: Buffer.from(raw),
      })
  }
  await read(JSON.stringify({ ...a, placement: { ...a.placement, controls: { grid: 24 } } }))
  await expect(c.locator('[data-place-message]')).toBeVisible()
  await expect(input('km')).toHaveValue('100')
  await read(source)
  await expect(input('km')).toHaveValue('150')
  await expect(input('front')).toHaveValue('21')
  await expect(input('alpha_micro')).toHaveValue('0')
  await run.click()
  await expect(c.locator('[data-place-progress]')).toHaveAttribute(
    'data-place-progress',
    /heat|lift/,
    { timeout: 30000 },
  )
  await expect(input('km')).toBeDisabled()
  await c.locator('[data-place-stop]').click()
  await expect(result).toHaveAttribute('data-place-state', 'stopped')
  await expect(run).toBeEnabled()
  await expect(c.locator('[data-place-progress]')).toHaveCount(0)
  expect(meshing).toBe(1)
  await expect(c.locator('[data-place-answer]')).toHaveText('候補なし')
  await expect(c.locator('[data-position-scene]')).toHaveCount(0)
  await page.setViewportSize({ width: 375, height: 740 })
  await input('km').fill('130')
  await expect(result).toHaveCount(0)
  await check(page, c, 'lab-small')
})

test('recompute all heat histories, lift matches and structural fields at five stations', async ({
  page,
}) => {
  test.setTimeout(1100000)
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(String(e)))
  const ref = await page.request.get('./examples/placement/placements.json')
  expect(ref.ok()).toBeTruthy()
  const study = await ref.json()
  const answer = study.cases.find((c: { key: string }) => c.key === 'x57-24')
  const c = await open(page, path + '&mode=live')
  await c.locator('[data-place-start]').click()
  await expect(c.locator('[data-place-progress]')).toBeVisible()
  await expect(c.locator('[data-place-start]')).toBeVisible({ timeout: 1020000 })
  await expect(c.locator('[data-place-message]')).toHaveCount(0)
  await expect(c.locator('[data-place-state]')).toHaveAttribute('data-place-state', 'matched')
  await expect(c.locator('[data-place-cell]')).toHaveText('30.70°C')
  await rendered(c, 'temperature')
  const result = JSON.parse(await download(page, c.locator('[data-place-json]')))
  expect(result.selected).toBe(4)
  expect(result.target.mesh.tetraSHA256).toBe(answer.target.mesh.tetraSHA256)
  expect(result.target.mesh.gridSHA256).toBe(answer.target.mesh.gridSHA256)
  expect(result.positions).toHaveLength(5)
  for (const [i, ref] of answer.positions.entries()) {
    const res = result.positions[i]
    for (const key of Object.keys(ref)) {
      if (typeof ref[key] === 'number')
        expect(Math.abs(res[key] - ref[key]), key).toBeLessThan(
          Math.max(1, Math.abs(ref[key])) * 1e-5,
        )
    }
    const a = answer.records[i],
      b = result.records[i]
    expect(b.lift.points).toHaveLength(a.lift.points.length)
    expect(b.lift.target.initialAngle).toBe(a.lift.target.initialAngle)
    expect(b.lift.target.temperature.fieldSHA256).toBe(res.fieldSHA256)
    for (const [j, p] of a.lift.points.entries()) {
      expect(b.lift.points[j].angle).toBeCloseTo(p.angle, 6)
      expect(b.lift.points[j].liftN).toBeCloseTo(p.liftN, 4)
      expect(b.lift.points[j].pitchCgNm).toBeCloseTo(p.pitchCgNm, 4)
    }
    expect(b.heat.length).toBe(a.heat.length)
    const maxError = Math.max(
      ...a.heat.map((row: number[], j: number) =>
        Math.max(...row.map((x, k) => Math.abs(b.heat[j][k] - x))),
      ),
    )
    expect(maxError).toBeLessThan(1e-6)
  }
  await c.locator('[data-place-field=stress]').click()
  await rendered(c, 'stress')
  await c.locator('[data-place-trial="2"]').click()
  const solid = await download(page, c.locator('[data-place-vtk=solid]'))
  const peak = Math.max(
    ...solid
      .split('SCALARS peak_von_Mises_MPa double 1\nLOOKUP_TABLE default\n')[1]
      .trim()
      .split('\n')
      .map(Number),
  )
  expect(peak).toBeCloseTo(answer.positions[2].maxMisesMPa, 5)
  expect(failures).toEqual([])
})

test('identical temperature frames isolate expansion and changed fields fail closed', async ({
  page,
}) => {
  const url = './examples/?study=placement&lang=en&run=x57-24&pos=0&field=stress'
  const c = await open(page, url)
  await c.locator('[data-place-compare] summary').click()
  await expect(c.locator('[data-place-compare]')).toContainText('5.64×')
  await c.locator('[data-place-control="cold-24"]').click()
  await rendered(c, 'stress')
  await expect(c.locator('[data-place-loaded]')).toHaveAttribute('data-place-loaded', 'cold-24')
  const cold = JSON.parse(await download(page, c.locator('[data-place-json]')))
  await c.locator('[data-place-control="x57-24"]').click()
  await rendered(c, 'stress')
  const real = JSON.parse(await download(page, c.locator('[data-place-json]')))
  expect(cold.positions[0].fieldSHA256).toBe(real.positions[0].fieldSHA256)
  expect(cold.positions[0].maxMisesMPa).toBeLessThan(real.positions[0].maxMisesMPa / 5)
  await c.locator('[data-place-anchor="1"]').click()
  await expect(c.locator('[data-place-view]')).toHaveAttribute('data-place-view', '1')
  await expect(c.locator('[data-place-candidate]')).toHaveAttribute('data-place-candidate', 'false')
  await c.locator('.pl-audit summary').click()
  await expect(c.locator('.pl-audit')).toContainText('Pressure reintegration')
  await check(page, c, 'control')
  await page.route(
    '**/placement/x57-24-00.bin*',
    async (route) => {
      const res = await route.fetch()
      const data = await res.body()
      data[140] ^= 1
      await route.fulfill({ response: res, body: data })
    },
    { times: 1 },
  )
  await c.locator('[data-place-anchor="0"]').click()
  await expect(c.locator('[data-place-retry]')).toBeVisible()
  await expect(c.locator('[data-position-scene]')).toHaveCount(0)
  await expect(c.locator('[data-place-vtk]')).toHaveCount(0)
  await c.locator('[data-place-retry]').click()
  await rendered(c, 'stress')
})
test('range and grid actually change the solved placement', async ({ page }) => {
  const c = await open(page, path)
  await c.locator('[data-place-mission]').selectOption('long')
  const answer = c.locator('[data-place-answer]')
  await expect(answer).toHaveText('53.982%')
  await c.locator('[data-place-grid="32"]').click()
  await expect(answer).toHaveText('70.115%')
  await c.locator('[data-place-grid="48"]').click()
  await expect(answer).toHaveText('66.447%')
  await c.locator('[data-place-mission]').selectOption('evlift')
  await expect(answer).toHaveText('51.700%')
  await expect(c).toContainText('75 m/s')
  await rendered(c, 'temperature')
  await c.locator('[data-place-editor]').click()
  await expect(page).toHaveURL(/creative=evlift/)
  await expect(page).toHaveURL(/show=engineering/)
})
