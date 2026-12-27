import { expect, test, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test.setTimeout(100000)
async function scene(card: Locator, field: string, name: string) {
  const canvas = card.locator('[data-balance-scene=' + field + ']')
  await expect(canvas).toBeVisible()
  await expect
    .poll(() =>
      canvas.evaluate((node: HTMLCanvasElement) => {
        const ctx = node.getContext('2d')!
        const pixels = new Uint32Array(ctx.getImageData(0, 0, node.width, node.height).data.buffer)
        return new Set(pixels).size
      }),
    )
    .toBeGreaterThan(80)
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  const view = card.locator('[data-bal-loaded]')
  if (process.env.SAVE_PANELS)
    await view.screenshot({ path: test.info().outputPath(name + '.png') })
}
async function accessible(page: Page) {
  const checks = await new AxeBuilder({ page })
    .include('[data-research=balance]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(checks.violations.map((v) => [v.id, v.nodes.map((r) => r.target)])).toEqual([])
}
test('gravity selects only a verified point, with grid comparisons and editable inputs', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('./examples/?study=balance&lang=ja&run=box-32')
  const card = page.locator('[data-research=balance]')
  await expect(card.locator('[data-bal-angle]')).toHaveText('6.1952°', { timeout: 30000 })
  await expect(card.locator('[data-bal-spread]')).toHaveText('1.500°')
  await expect(card.locator('[data-wt-choice=true]')).toHaveCount(1)
  await expect(card.locator('.wt-history tbody tr')).toHaveCount(5)
  await scene(card, 'pressure', 'box')
  await card.locator('[data-balance-field=movement]').click()
  await card.locator('[data-balance-gain]').selectOption('100')
  await card.locator('[data-bal-grid=box-48]').click()
  await expect(card.locator('[data-bal-angle]')).toHaveText('6.7562°')
  await expect(card.locator('[data-bal-archive]')).toHaveAttribute('href', /balance-box-48\.zip$/)
  await expect(page).toHaveURL(/run=box-48&field=movement&gain=100/)
  await page.reload()
  await expect(card.locator('[data-balance-gain]')).toHaveValue('100', { timeout: 30000 })
  await scene(card, 'movement', 'movement')
  await card.locator('[data-bal-grid=box-24]').click()
  await expect(card.locator('[data-bal-angle]')).toHaveText('7.6949°')
  await card.locator('[data-balance-field=membrane]').click()
  await page.setViewportSize({ width: 375, height: 820 })
  await scene(card, 'membrane', 'narrow')
  await accessible(page)
  await card.locator('[data-bal-run]').click()
  await expect(page.locator('[data-wt-mode]')).toHaveValue('weight', { timeout: 30000 })
  await expect(page.locator('[data-couple-field=inertiaKg]')).toHaveValue('25620', {
    timeout: 30000,
  })
  await expect(page.locator('[data-couple-field=skinThicknessMm]')).toHaveValue('1.2')
  await expect(page.locator('[data-wt-field=lower]')).toHaveValue('3')
  await expect(page.locator('[data-paired-grid]')).toHaveAttribute('data-paired-grid', '24')
  await expect(page.locator('[data-wt-target]')).toHaveText('0.474045')
  expect(errors).toEqual([])
})

test('pressure files can be retried and the aircraft and field travel in the URL', async ({
  page,
}) => {
  await page.route('**/balance/bwb-24.bin*', (route) => route.fulfill({ body: 'unusable' }), {
    times: 1,
  })
  await page.goto('./examples/?lang=en&study=balance&run=bwb-24&field=membrane')
  const card = page.locator('[data-research=balance]')
  await card.getByRole('button', { name: 'Retry mesh data' }).click()
  await scene(card, 'membrane', 'skin')
  await expect(card.locator('[data-bal-angle]')).toHaveText('4.8943°')
  await card.locator('[data-bal-design]').selectOption('box')
  await expect(card.locator('[data-bal-angle]')).toHaveText('7.6949°')
  await expect(page).toHaveURL(/run=box-24/)
  await accessible(page)
})

test('a cancelled search and invalid mass inputs release no reusable solution', async ({
  page,
}) => {
  await page.goto('./?creative=box&show=volume&case=euler&body=design&grid=24&lang=en')
  const mode = page.locator('[data-wt-mode]')
  await mode.selectOption('weight')
  const field = (k: string) => page.locator('[data-wt-field=' + k + ']')
  const run = page.locator('[data-wt-run]')
  const kg = page.locator('[data-couple-field=inertiaKg]')
  await expect(kg).toHaveValue('25620', { timeout: 30000 })
  await kg.fill('0')
  await expect(run).toBeDisabled()
  await kg.fill('25000')
  await field('upper').fill('-1')
  await expect(run).toBeDisabled()
  await field('upper').fill('8')
  await field('trials').fill('2.2')
  await expect(run).toBeDisabled()
  await field('trials').fill('3')
  await run.click()
  await expect(page.locator('[data-weight=sample]')).toBeVisible()
  await page.locator('[data-wt-stop]').click()
  await expect(page.locator('[data-weight=stopped]')).toBeVisible()
  await expect(page.locator('[data-euler-transfer]')).toHaveCount(0)
  await mode.selectOption('fixed')
  await expect(page.locator('[data-euler-run]')).toBeEnabled()
  await expect(page.locator('[data-weight]')).toHaveCount(0)
})

test('three grids share scale, camera, displacement gain and a permanent comparison link', async ({
  page,
}) => {
  await page.goto('./examples/?study=balance&run=box-32&lang=ja')
  const card = page.locator('[data-research=balance]')
  await card.locator('[data-bal-compare]').click({ timeout: 30000 })
  const set = card.locator('[data-bal-linked=true]')
  const panes = set.locator('canvas')
  await expect(panes).toHaveCount(3)
  await expect(card.locator('.bal-legend')).toHaveCount(1)
  const checksums = () =>
    panes.evaluateAll((nodes) =>
      nodes.map((node) => {
        const canvas = node as HTMLCanvasElement
        const pixels = new Uint32Array(
          // Keep text, the orientation triad and antialiased CG markers outside this sample.
          canvas
            .getContext('2d')!
            .getImageData(
              Math.floor(canvas.width * 0.18),
              Math.floor(canvas.height * 0.15),
              Math.floor(canvas.width * 0.64),
              Math.floor(canvas.height * 0.7),
            ).data.buffer,
        )
        let h = 0
        for (let i = 0; i < pixels.length; i += 13) h = (Math.imul(31, h) + pixels[i]) | 0
        return h
      }),
    )
  await expect.poll(async () => new Set(await checksums()).size).toBe(3)
  await card.getByRole('button', { name: '重心', exact: true }).click()
  const start = await checksums()
  await panes.nth(2).press('ArrowLeft')
  await expect.poll(async () => (await checksums()).filter((v, i) => v !== start[i]).length).toBe(3)
  await panes.nth(0).press('0')
  await expect.poll(checksums).toEqual(start)
  await card.getByRole('button', { name: '重心', exact: true }).click()
  await card.locator('[data-balance-field=membrane]').click()
  await card.locator('[data-balance-gain]').selectOption('20')
  await expect(page).toHaveURL(/field=membrane&gain=20&compare=1/)
  await expect(set.locator('[data-balance-scene=membrane]')).toHaveCount(3)
  await expect(set.locator('[data-active=true]')).toHaveAttribute('data-bal-model', 'box-32.bin')
  if (process.env.SAVE_PANELS)
    await card
      .locator('[data-bal-loaded]')
      .screenshot({ path: test.info().outputPath('compared.png') })
  await page.reload()
  await expect(panes).toHaveCount(3, { timeout: 30000 })
  await expect(card.locator('[data-balance-gain]')).toHaveValue('20')
  await card.locator('[data-bal-grid=box-48]').click()
  await expect(set.locator('[data-active=true]')).toHaveAttribute('data-bal-model', 'box-48.bin')
  await page.setViewportSize({ width: 360, height: 850 })
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await accessible(page)
  await card.locator('[data-bal-compare]').click()
  await expect(card.locator('canvas')).toHaveCount(1)
  await expect(page).not.toHaveURL(/compare=1/)
})

test('the sideslip case reopens with its own surface mesh, pressure and mechanics', async ({
  page,
}) => {
  await page.goto(
    './examples/?lang=en&study=balance&run=fin85p-pair&field=movement&gain=5&compare=1',
  )
  const card = page.locator('[data-research=balance]')
  await expect(card.locator('[data-bal-loaded]')).toHaveAttribute(
    'data-bal-loaded',
    'fin85p-pair',
    { timeout: 30000 },
  )
  await expect(card.locator('[data-bal-compare]')).toHaveCount(0)
  await expect(card.locator('[data-balance-scene=movement]')).toBeVisible({ timeout: 30000 })
  await expect(card.locator('[data-bal-archive]')).toHaveAttribute(
    'href',
    /\/releases\/download\/v1\.13\.0\/balance-fin85p-pair\.zip$/,
  )
  await card.locator('[data-bal-run]').click()
  await expect(page).toHaveURL(/body=fin&/)
  await expect(page.locator('[data-wt-target]')).toHaveText('0.116210', { timeout: 30000 })
  await expect(page.locator('[data-wt-field=lower]')).toHaveValue('-1.5')
  await expect(page.locator('[data-wt-field=upper]')).toHaveValue('2.5')
  await expect(page.locator('[data-euler-field=mach]')).toHaveValue('0.85')
  await expect(page.locator('[data-euler-field=sideslip]')).toHaveValue('3')
  await expect(page.locator('[data-couple-field=inertiaKg]')).toHaveValue('233000')
  await expect(page.locator('[data-couple-field=payloadKg]')).toHaveValue('10000')
  await expect(page.locator('[data-couple-field=payloadXPct]')).toHaveValue('52')
  await expect(page.locator('[data-couple-layout]')).toHaveValue('pair')
  await expect(page.locator('[data-coupling-warning]')).toHaveCount(0)
  await expect(page.locator('[data-wt-run]')).toBeEnabled()
})
test('a malformed search link selects fixed incidence until the user opens a new search', async ({
  page,
}) => {
  await page.goto(
    './?lang=en&creative=box&show=volume&case=euler&body=design&grid=24&balance=3,12,0.2,10&balance=0,1,0.2,2',
  )
  await expect(page.getByText('Invalid lift search link.', { exact: false })).toBeVisible({
    timeout: 30000,
  })
  await expect(page.locator('[data-wt-mode]')).toHaveValue('fixed')
  await page.locator('[data-wt-open]').click()
  await expect(page.locator('[data-wt-mode]')).toHaveValue('weight')
  await expect(page.locator('[data-wt-field=lower]')).toHaveValue('0')
  await expect(page.locator('[data-wt-field=upper]')).toHaveValue('10')
  await expect(page.getByText('Invalid lift search link.', { exact: false })).toHaveCount(0)
})
