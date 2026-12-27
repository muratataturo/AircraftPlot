import { test, expect, type Page, type Locator } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
const base = './examples/?study=pressure&level=131&point=2&eta=0.603&lang=ja'
const root = (p: Page) => p.locator('[data-research=pressure]')
const open = async (page: Page, url = base) => {
  await page.goto(url)
  const c = root(page)
  await expect(c.locator('[data-cp-loaded]')).toBeVisible({ timeout: 45000 })
  await expect(c.locator('[data-cp-ready]')).toBeVisible({ timeout: 45000 })
  return c
}
async function check(c: Locator, page: Page, name: string) {
  if (process.env.SAVE_PANELS) await c.screenshot({ path: test.info().outputPath(name + '.png') })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
  expect(await c.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  const a = await new AxeBuilder({ page })
    .include('[data-research=pressure]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(a.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])).toEqual(
    [],
  )
}
test('full-span pressure taps retain the station and reconcile solver, CSV and tunnel values', async ({
  page,
}) => {
  test.setTimeout(135000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const c = await open(page)
  const v = async (sel: string) => Number(await c.locator(sel).innerText())
  expect(await v('[data-cp-mae]')).toBeCloseTo(0.06751531, 4)
  expect(await v('[data-cp-rms]')).toBeCloseTo(0.100978, 4)
  expect(await v('[data-cp-diff]')).toBeCloseTo(-0.414766335, 4)
  expect(await v('[data-cp-solver]')).toBeCloseTo(-0.8289, 4)
  await expect(c.locator('[data-cp-runs]')).toContainText('44 · 51 · 53')
  await expect(c.locator('[data-cp-solid]')).toHaveAttribute('href', /study=prisms&run=sa-cl-131/)
  await expect(c.locator('[data-cp-archive]')).toHaveAttribute(
    'href',
    /\/releases\/download\/v1\.15\.0\/crm-pressure\.zip$/,
  )
  await check(c, page, 'trial')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    c.locator('[data-cp-samples]').click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8'))
    .trim()
    .split(/\r?\n/)
    .map((s) => s.split(','))
  const keys = lines.shift()!
  const taps = lines
    .map((row) => Object.fromEntries(row.map((x, i) => [keys[i], x])))
    .filter((a) => a.level === '131' && a.index === '2' && a.matched === 'lift')
  expect(taps).toHaveLength(230)
  expect(taps.filter((a) => a.status === 'missing')).toHaveLength(5)
  expect(taps.filter((a) => a.status === 'edge')).toHaveLength(12)
  const awaitSlot = await c.locator('[data-cp-tap]').inputValue()
  const tab = taps.find((a) => a.slot === String(awaitSlot))!
  expect(Number(tab.error)).toBeCloseTo(await v('[data-cp-diff]'), 4)
  expect(Number(tab.mean)).toBeCloseTo(await v('[data-cp-mean]'), 4)
  expect(Math.abs(Number(tab.bilinear) - Number(tab.computed))).toBeLessThan(0.0001)
  await c.locator('[data-cp-compare="222"]').click()
  await expect(c.locator('[data-cp-tap]')).toHaveValue(tab.slot)
  expect(await v('[data-cp-mae]')).toBeCloseTo(0.0492064, 4)
  await c.locator('[data-cp-match="alpha"]').click()
  expect(await v('[data-cp-mae]')).toBeCloseTo(0.05394989, 4)
  await c.locator('[data-cp-point]').selectOption('0')
  await expect(c.locator('[data-cp-single]')).toBeVisible()
  await expect(c.locator('[data-cp-solid]')).toHaveCount(0)
  await expect(c.locator('[data-cp-runs]')).toHaveText('44')
  await c.locator('[data-cp-audit] summary').click()
  await expect(c.locator('[data-cp-run="44"]')).toContainText('407 → 408')
  await c.locator('[data-cp-match="lift"]').click()
  await expect(c.locator('[data-cp-run]')).toHaveCount(3)
  await c.locator('[data-cp-summary] summary').click()
  await c.locator('[data-cp-trial="131-1"]').click()
  await expect(c.locator('[data-cp-loaded]')).toHaveAttribute('data-cp-loaded', '131-1')
  await expect(c.locator('[data-cp-lift]')).toHaveAttribute('href', /level=131&point=1/)
  expect(errors).toEqual([])
})
test('pressure probe survives small screens, missing observations, underside, camera and shared links', async ({
  page,
}) => {
  test.setTimeout(140000)
  await page.setViewportSize({ width: 360, height: 800 })
  const c = await open(page, base.replace('lang=ja', 'lang=en'))
  await c.locator('[data-cp-station="0.201"]').click()
  const missing = c.locator('[data-cp-tap] option', { hasText: 'missing' }).first()
  await c.locator('[data-cp-tap]').selectOption((await missing.getAttribute('value')) ?? 'invalid')
  await expect(c.locator('[data-cp-diff]')).toHaveText('—')
  await expect(c.locator('[data-cp-repeats]')).toContainText('missing')
  await c.locator('[data-cp-tap]').selectOption({ label: 'Upper · x/c 0.00' })
  await expect(c.locator('[data-cp-repeats]')).toContainText('Edge')
  await c.locator('[data-cp-side=lower]').click()
  await c.locator('[data-cp-area]').click()
  await c.locator('[data-cp-wall]').click()
  await c.locator('[data-cp-tilt]').click()
  await expect(c.locator('[data-cp-ready]')).toBeVisible()
  await c.locator('[data-cp-share]').click()
  const url = await c.locator('[data-cp-url]').inputValue()
  expect(url).toContain('eta=0.201')
  const v = await c.locator('[data-cp-diff]').innerText()
  const id = await c.locator('[data-cp-tap]').inputValue()
  await check(c, page, 'phone')
  await open(page, url)
  await expect(c.locator('[data-cp-diff]')).toHaveText(v)
  await expect(c.locator('[data-cp-tap]')).toHaveValue(id)
  for (const a of ['side=lower', 'area', 'wall', 'tilt'])
    await expect(c.locator('[data-cp-' + a + ']')).toHaveAttribute('aria-pressed', 'true')
  await c.locator('[data-cp-worst]').click()
  await expect(c.locator('[data-cp-station="0.603"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-cp-side=upper]')).toHaveAttribute('aria-pressed', 'true')
})

test('stale pressure content fails closed without keeping an old grid visible', async ({
  page,
}) => {
  test.setTimeout(130000)
  const body = (await page.request.get('./examples/pressure/study.json')).body()
  let bad = true
  await page.route('**/pressure/study.json*', async (r) => {
    if (!bad) return r.continue()
    const data = Buffer.from(await body)
    data[0] ^= 1
    await r.fulfill({ contentType: 'application/json', body: data })
  })
  await page.goto(base)
  const card = root(page)
  await expect(card.locator('[data-cp-reload]')).toBeVisible({ timeout: 35000 })
  await expect(card.locator('[data-cp-loaded]')).toHaveCount(0)
  bad = false
  await card.locator('[data-cp-reload]').click()
  await expect(card.locator('[data-cp-ready]')).toBeVisible()
  let fail = true
  await page.route('**/pressure/wall-222-*.bin*', async (r) => {
    if (!fail) return r.continue()
    await r.fulfill({ contentType: 'application/octet-stream', body: Buffer.alloc(8) })
  })
  await card.locator('[data-cp-level]').selectOption('222')
  await expect(card.locator('[data-cp-retry]')).toBeVisible()
  await expect(card.locator('[data-cp-ready]')).toHaveCount(0)
  fail = false
  await card.locator('[data-cp-retry]').click()
  await expect(card.locator('[data-cp-ready]')).toBeVisible()
})
test('3D solver mesh, pressure cuts, actual bracket weights and map clicks agree', async ({
  page,
}) => {
  test.setTimeout(150000)
  const data = await (await page.request.get('./examples/pressure/study.json')).json()
  const c = await open(page)
  const read = () =>
    c.locator('[data-cp-surface]').evaluate((canvas: HTMLCanvasElement) => {
      const a = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let count = 0,
        s = 0
      const colors = new Set<number>()
      for (let i = 0; i < a.length; i += 16)
        if (a[i + 3]) {
          colors.add(a[i] * 65536 + 256 * a[i + 1] + a[i + 2])
          count++
          s += a[i] * (i % 13)
        }
      return { n: count, colors: colors.size, sum: s }
    })
  const tapView = await read()
  expect(tapView.n).toBeGreaterThan(2000)
  expect(tapView.colors).toBeGreaterThan(40)
  const area = c.locator('[data-cp-overlay]')
  const size = await area.boundingBox()
  const run = data.cases.find(
    (s: { level: string; selected: boolean }) => s.level === '131' && s.selected,
  )
  const section = run.profiles[6]
  const z = Math.min(size!.width / 30.6, size!.height / 24.9)
  // Tap at 40% on the 7th row. The click uses published coordinates, not canvas internals.
  await area.click({
    position: {
      x: size!.width * 0.5 + (data.layout[6].y - 16.3) * z,
      y: size!.height * 0.5 + (section.le + 0.4 * section.chord - 36.5) * z,
    },
  })
  await expect(c.locator('[data-cp-station="0.727"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(c.locator('[data-cp-tap] option:checked')).toContainText('0.40')
  await c.locator('[data-cp-wall]').click()
  await expect.poll(async () => (await read()).sum).not.toBe(tapView.sum)
  expect((await read()).colors).toBeGreaterThan(100)
  await c.locator('[data-cp-area]').click()
  await c.locator('[data-cp-tilt]').click()
  await check(c, page, 'full')
  await c.locator('[data-cp-summary] summary').click()
  for (const trial of data.cases) {
    await c.locator('[data-cp-trial="' + trial.level + '-' + trial.point.index + '"]').click()
    await expect(c.locator('[data-cp-ready]')).toBeVisible()
    for (const field of ['lift', 'alpha']) {
      await c.locator('[data-cp-match="' + field + '"]').click()
      const slot = Number(await c.locator('[data-cp-tap]').inputValue())
      let obs = 0
      for (const w of trial[field].weights) {
        const rec = data.records.find((r: { run: number }) => r.run === w.run)
        const a = rec.points.find((s: { point: number }) => s.point === w.lo)
        const b = rec.points.find((s: { point: number }) => s.point === w.hi)
        const v = field === 'alpha' ? trial.point.angle : trial.point.CL
        const p = w.lo === w.hi ? 0 : (v - a[field]) / (b[field] - a[field])
        expect(p).toBeCloseTo(w.weight, 9)
        obs += (a.cp[slot] * (1 - p) + b.cp[slot] * p) / trial[field].weights.length
      }
      expect(Number(await c.locator('[data-cp-mean]').innerText())).toBeCloseTo(obs, 4)
      expect(Number(await c.locator('[data-cp-diff]').innerText())).toBeCloseTo(
        trial.computed[slot] - obs,
        4,
      )
    }
  }
})

test('two tunnels use 209 aligned taps, with no silent substitution at unpaired locations', async ({
  page,
}) => {
  test.setTimeout(150000)
  const c = await open(page)
  const pressed = (name: string) => c.locator('[data-cp-site=' + name + ']')
  const value = (s: string) => c.locator('[data-cp-' + s + ']')
  const tap = value('tap')
  const num = async (sel: string) => Number(await value(sel).innerText())
  await expect(pressed('ntf')).toHaveAttribute('aria-pressed', 'true')
  await value('largest-spread').click()
  await expect(tap).toHaveValue('127')
  await expect(value('counterpart')).toHaveCount(1)
  expect(await num('spread')).toBeCloseTo(0.72641647, 4)
  expect(await num('at-ntf')).toBeCloseTo(-0.592873495, 4)
  expect(await num('at-ames')).toBeCloseTo(0.133542974, 4)
  await expect(value('pair=spread').locator('td')).toHaveText([
    '-0.0003',
    '0.0185',
    '0.0061',
    '0.0621',
    '0.7264',
  ])
  await expect(value('pair=ames')).toContainText('0.0711')
  await expect(value('pair=ntf')).toContainText('0.0673')
  await pressed('ames').click()
  await expect(tap).toHaveValue('128')
  await expect(value('moved')).toHaveCount(0)
  await expect(value('runs')).toHaveText('126 · 130 · 133')
  expect(await num('mae')).toBeCloseTo(0.0696864572, 4)
  expect(await num('diff')).toBeCloseTo(-0.62851704715, 4)
  await expect(value('samples')).toHaveAttribute('href', './pressure/ames-taps.csv')
  await value('audit').locator('summary').click()
  await expect(value('run="126"')).toContainText('Ames 126')
  await check(c, page, 'cross')
  await value('share').click()
  const url = await value('url').inputValue()
  expect(new URL(url).searchParams.get('tunnel')).toBe('ames')
  await page.goto(url)
  await page.reload()
  await expect(pressed('ames')).toHaveAttribute('aria-pressed', 'true')
  await expect(tap).toHaveValue('128')
  await expect(value('spread')).toHaveText('+0.7264')
  const [file] = await Promise.all([page.waitForEvent('download'), value('shared').click()])
  const content = (await readFile(await file.path(), 'utf8')).trim().split(/\r?\n/)
  expect(content.filter((r) => r.startsWith('131,2,lift,'))).toHaveLength(209)
  const cells = content.find((r) => r.startsWith('131,2,lift,0.502,upper,0.01,'))!.split(',')
  expect(cells.slice(6, 8)).toEqual(['127', '128'])
  expect(Number(cells[13])).toBeCloseTo(await num('spread'), 4)
  await tap.selectOption('133')
  await expect(value('unpaired')).toBeVisible()
  await expect(value('counterpart')).toHaveCount(0)
  await pressed('ntf').click()
  await expect(value('moved')).toContainText('0.30')
  await expect(value('side=lower')).toHaveAttribute('aria-pressed', 'true')
  await tap.selectOption('123')
  await expect(value('unpaired')).toBeVisible()
  await pressed('ames').click()
  await expect(value('moved')).toContainText('0.10 → 0.08')
  await expect(tap).toHaveValue('125')
  await value('match=alpha').click()
  await value('point').selectOption('0')
  await expect(value('single')).toContainText('126')
  await expect(value('runs')).toHaveText('126')
  await expect(value('moved')).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 760 })
  await check(c, page, 'cross-mobile')
})

test('chord integration compares the full CFD cut to shared taps and exports the exact interval', async ({
  page,
}) => {
  test.setTimeout(125000)
  const c = await open(page, base + '&strips=1&x0=0&x1=100')
  const at = (k: string) => c.locator('[data-cp-' + k + ']')
  await expect(at('x0')).toHaveValue('4')
  await expect(at('x1')).toHaveValue('85')
  await at('strip="0.502"').click()
  await expect(at('station="0.502"')).toHaveAttribute('aria-pressed', 'true')
  await expect(at('lost')).toHaveText('+0.04749')
  await expect(at('integral')).toContainText('45%')
  await expect(at('strip="0.397"').locator('..').locator('..')).toContainText('60%')
  const [d] = await Promise.all([page.waitForEvent('download'), at('strip-all').click()])
  const lines = (await readFile(await d.path(), 'utf8')).trim().split(/\r?\n/)
  const current = async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), at('strip-csv').click()])
    const table = (await readFile(await dl.path(), 'utf8'))
      .trim()
      .replaceAll('"', '')
      .split(/\r?\n/)
    expect(table[0]).toBe(lines[0])
    expect(table).toHaveLength(10)
    return table.slice(1).map((r) => r.split(','))
  }
  const rows = await current()
  const ref = lines.filter((l) => l.startsWith('131,2,lift,')).map((l) => l.split(','))
  expect(ref).toHaveLength(9)
  rows.forEach((r, i) =>
    r.forEach((cell, j) => {
      if (j === 2) expect(cell).toBe('lift')
      else expect(Number(cell)).toBeCloseTo(Number(ref[i][j]), 11)
    }),
  )
  await at('x0').focus()
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight')
  await at('x1').focus()
  await at('x1').press('Home')
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight')
  await expect(at('x0')).toHaveValue('16')
  await expect(at('x1')).toHaveValue('32')
  await expect(at('lost')).toHaveText('+0.01388')
  await expect(at('window')).toHaveCount(1)
  const result = (await current())[4].map(Number)
  expect(result[4]).toBe(0.16)
  expect(result[5]).toBe(0.32)
  expect(result[10]).toBeCloseTo(0.10507790849, 10)
  expect(result[11]).toBeCloseTo(0.11895492754, 10)
  expect(result[12]).toBeCloseTo(0.13192439811, 10)
  expect(result[13]).toBeCloseTo(0.12820312568, 10)
  await page.reload()
  await expect(at('lost')).toHaveText('+0.01388')
  expect((await c.locator('.strip-map').boundingBox())!.width).toBeGreaterThan(400)
  await check(c, page, 'interval')
  await at('reset-window').click()
  await expect(at('x0')).toHaveValue('4')
  await expect(at('x1')).toHaveValue('85')
  await page.setViewportSize({ width: 360, height: 800 })
  expect((await c.locator('.strip-map').boundingBox())!.width).toBeGreaterThan(220)
  await check(c, page, 'interval-mobile')
  await at('strips').click()
  await expect(at('window')).toHaveCount(0)
})
