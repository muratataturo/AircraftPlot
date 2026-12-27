import { expect, test, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import expected from '../src/generated/parity.json' with { type: 'json' }
import config from '../src/generated/creative.json' with { type: 'json' }
import { evaluate, variations, mass_balance } from '../src/generated/kernel.js'
import { surfaces } from '../src/generated/loft.js'
import type { Design, Results } from '../src/creative/types'

const total = Object.values(config.files).reduce((n, r) => n + r.count, 0)
const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  errors.set(page, [])
  page.on('pageerror', (e) => errors.get(page)?.push(e.message))
})
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([])
})
const field = (page: Page, name: string) =>
  page.locator('[data-field=' + name + '] input[type=number]')
const tab = (page: Page, name: string) => page.locator('[data-tab=' + name + ']').click()
const panel = (page: Page, name: string) => page.locator('[data-panel=' + name + ']').click()
async function ready(page: Page) {
  await expect(page.locator('.cr-root')).toHaveAttribute('data-count', String(total), {
    timeout: 18000,
  })
  if (await page.locator('.cr-orbit').count())
    await expect(page.locator('.scene')).toHaveAttribute('data-ready', 'true')
}
async function go(page: Page, id = 'box', lang = 'en') {
  await page.goto('./?creative=' + id + '&lang=' + lang)
  await ready(page)
}
async function take(page: Page, button: Locator) {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(download.suggestedFilename()).not.toMatch(/\.csv\.csv$/)
  return readFile(await download.path())
}
async function output(page: Page, kind: RegExp) {
  await page.locator('.export').click()
  return take(page, page.locator('.dropdown button').filter({ hasText: kind }).first())
}
async function audit(page: Page) {
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(scan.violations.map((a) => [a.id, a.nodes.slice(0, 3).map((v) => v.target)])).toEqual([])
}

test('browser kernel, envelopes, designs and meshes match the Python reference', () => {
  expect(total).toBe(12242)
  expect(config.papers.count).toBe(1304)
  const refs = expected as unknown as [Design, Results][]
  for (const [d, o] of refs) {
    const result = evaluate(d)
    expect(Object.keys(result).sort()).toEqual(Object.keys(o).sort())
    for (const k of Object.keys(o) as (keyof Results)[]) {
      const ref = o[k],
        val = result[k]
      if (typeof ref === 'number')
        expect(Math.abs((val as number) - ref)).toBeLessThan(Math.max(1, Math.abs(ref)) * 1e-9)
      else expect(val).toBe(ref)
    }
    const mesh = surfaces(d, true)
    expect(mesh.length).toBeGreaterThan(0)
    if (
      !mesh.every(
        (row) =>
          row[3].every(Number.isFinite) && row[4].every((j) => j >= 0 && j < row[3].length / 3),
      )
    )
      throw Error(d.layout)
  }
  const box = refs[0][0]
  const points = variations(box, 'table6', 1)
  expect(points).toHaveLength(600)
  expect(points.every((p) => evaluate({ ...box, ...p }).wingKg != null)).toBeTruthy()
  expect(variations(box, 'ideas', 1)[0].span).toBeCloseTo(27.528397288, 8)
  const balanced = mass_balance(box, 0.68 * box.mass, 0.8)
  expect(balanced.state === 'ok' && balanced.mass).toBeCloseTo(18959.964577, 5)
})

test('standard mode opens the creative workbench and a pinned design follows the cross-app link', async ({
  page,
}) => {
  await page.goto('./?lang=ja')
  await page.locator('.creative-link').click()
  await ready(page)
  const root = page.locator('.cr-root')
  const app = await root.getAttribute('data-app')
  await expect(root).toHaveAttribute('data-id', app === 'IAEA' ? 'box' : 'bwb')
  await page.locator('[data-design=box]').first().click()
  await expect(page.locator('[data-metric=wingKg] b')).toHaveText('3,585')
  await page.locator('[data-pin]').click()
  await field(page, 'span').fill('24.05')
  await field(page, 'span').blur()
  await expect(page.locator('[data-field=span]')).toHaveAttribute('data-kind', 'edit')
  await page.getByRole('button', { name: '元に戻す', exact: true }).click()
  await expect(field(page, 'span')).toHaveValue('26')
  await page.getByRole('button', { name: 'やり直す', exact: true }).click()
  await expect(field(page, 'span')).toHaveValue('24.05')
  await page.getByRole('button', { name: '名前を変更' }).click()
  await page.getByLabel('設計名').fill('翼幅 24.05')
  await page.getByRole('button', { name: '変更', exact: true }).click()
  await page.locator('.cr-paint button').nth(2).click()
  const url = new URL((await page.locator('.cr-cross').getAttribute('href'))!)
  expect(url.pathname).toBe(app === 'IAEA' ? '/AircraftPlot/' : '/IAEA/')
  expect(url.searchParams.getAll('pin')).toHaveLength(1)
  await page.getByRole('button', { name: 'リンクを共有' }).click()
  const shared = await page.getByRole('textbox', { name: 'URL' }).inputValue()
  expect(new URL(shared).search).toBe(url.search)
  await page.goto(shared)
  await ready(page)
  await expect(page.locator('h1')).toHaveText('翼幅 24.05')
  await expect(field(page, 'span')).toHaveValue('24.05')
  await expect(page.locator('.cr-paint button').nth(2)).toHaveAttribute('aria-pressed', 'true')
  await tab(page, 'compare')
  await expect(page.locator('[data-compare=wingKg] td').nth(1)).toContainText('3,585')
  await page.locator('.cr-check input').check()
  const csv = await take(page, page.getByRole('button', { name: '比較結果のCSV' }))
  expect(csv.toString()).toContain('"scenario_span"')
  await page.getByRole('button', { name: '編集中と入れ替え 1' }).click()
  await expect(field(page, 'span')).toHaveValue('26')
  await page.getByRole('button', { name: '基準を外す 1' }).click()
  await expect(page.locator('[data-compare=ld] td')).toHaveCount(1)
})

test('carry a standard scenario into a new layout without losing its original dimensions', async ({
  page,
}) => {
  await page.goto('./?lang=en')
  const fromCase = page.locator('.creative-extend')
  await expect(fromCase).toHaveAttribute('target', '_blank')
  const url = new URL((await fromCase.getAttribute('href'))!, page.url())
  const values = JSON.parse(url.searchParams.get('inputs')!)
  expect(values.span).toBeGreaterThan(1)
  await page.goto(url.href)
  await ready(page)
  const root = page.locator('.cr-root')
  await expect(root).toHaveAttribute('data-id', 'new-jet')
  await expect(page.locator('.cr-alert')).toHaveCount(0)
  expect(Number(await field(page, 'span').inputValue())).toBeCloseTo(values.span, 2)
  await page.locator('.cr-inspect-title button').first().click()
  await expect(page.locator('.cr-layout-grid button')).toHaveCount(28)
  await page.locator('[data-layout=bwb]').click()
  await page.locator('.cr-adopt .primary').click()
  await expect(root).toHaveAttribute('data-id', 'new-bwb')
  await expect(page.locator('[data-tab=compare] b')).toHaveText(
    url.searchParams.has('baseline') ? '2' : '1',
  )
  expect(Number(await field(page, 'span').inputValue())).toBeCloseTo(values.span, 2)
  const json = JSON.parse((await output(page, /json/)).toString())
  expect(json.design.area).toEqual(values.area)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(root).toHaveAttribute('data-id', 'new-jet')
})

test('direct links show the searchable source table and explain discarded data', async ({
  page,
}) => {
  await page.goto('./?lang=en&creative=box&show=data')
  await ready(page)
  await page.getByRole('searchbox', { name: 'Search all records' }).fill('w44693585')
  await page.locator('.cr-table-scroll tbody button').click()
  await panel(page, 'source')
  await expect(page.locator('.cr-omissions')).toContainText('below empty mass')
  const json = JSON.parse((await output(page, /json/)).toString())
  expect(json.omitted).toContain('mtow/below_empty')
  expect(json.observations.mtow).toBeUndefined()
  expect(json.design.mass).toEqual(475)
})

test('catalog search, provenance and filtered export retain source boundaries', async ({
  page,
}) => {
  await go(page)
  await page.locator('[data-section=library]').click()
  await page.getByRole('searchbox', { name: 'Find design' }).fill('セスナ 172')
  await page.locator('[data-design=w173462]').click()
  await expect(page.locator('.cr-subject h1')).toContainText('Cessna')
  await panel(page, 'source')
  await expect(page.locator('.cr-cite .cr-ref').first()).toHaveAttribute('href', /oldid=\d+/)
  await page.locator('.cr-browse:not(.cr-papers-link)').click()
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('openap')
  await expect(page.locator('.cr-table-sub')).toContainText('37 / 12,242')
  await page.getByRole('searchbox', { name: 'Search all records' }).fill('Airbus A320')
  await page.getByRole('button', { name: 'Span m' }).click()
  await expect(page.locator('.cr-table-scroll tbody tr')).toHaveCount(2)
  const data = (await take(page, page.getByRole('button', { name: 'Filtered CSV' }))).toString()
  expect(data).toContain('"source_k"')
  expect(data).toContain('"oa-a320"')
  expect(data).toContain('"estimate_ld"')
  expect(data.trim().split('\r\n')).toHaveLength(3)
  await page
    .locator('.cr-table-scroll tbody button')
    .filter({ has: page.getByText('Airbus A320', { exact: true }) })
    .click()
  await expect(page.locator('.cr-root')).toHaveAttribute('data-id', 'oa-a320')
  await expect(page.locator('.cr-cite a').first()).toHaveAttribute('href', /aircraft\/a320.yml/)
  const json = JSON.parse((await output(page, /\.json/)).toString())
  expect(json.observations.k).toBe(0.039)
  expect(json.metrics.ld).toBeCloseTo(18.40266, 4)
  expect(json.design.speed).toBeCloseTo(230.22, 1)
})

test('generator offers a full paper grid, remixes and an editable pinned baseline', async ({
  page,
}) => {
  await go(page)
  await page.locator('.cr-generate').click()
  await expect(page.locator('.cr-gen')).toHaveAttribute('data-mode', 'table6')
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '600')
  await page.locator('[data-goal=size]').fill('24.05')
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '360')
  await page.locator('[data-goal=value]').fill('15')
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '4')
  await expect(page.locator('[data-y-tick]')).toHaveCount(1)
  await expect(page.locator('[data-equal]')).toContainText('Only taper differs')
  await page.locator('[data-goal=value]').fill('1000')
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '0')
  await expect(page.locator('.cr-no-trial')).toBeVisible()
  await expect(page.locator('.cr-trial-detail .primary')).toHaveCount(0)
  await page.locator('.cr-goals button').click()
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '600')
  await page.locator('.cr-scatter svg').click({ position: { x: 88, y: 115 } })
  const table = await take(page, page.getByRole('button', { name: 'All trials CSV' }))
  expect(table.toString().trim().split('\r\n')).toHaveLength(601)
  await page.locator('[data-series=grid]').click()
  await expect(page.locator('[data-viable]')).toHaveAttribute('data-viable', '169')
  await page.locator('[data-series=ideas]').click()
  const old = await page.locator('.cr-spec-line').textContent()
  await page.locator('.cr-shuffle').click()
  await expect(page.locator('.cr-spec-line')).not.toHaveText(old!)
  await page.locator('.cr-samples button').last().click()
  await page.getByRole('button', { name: 'Edit this design' }).click()
  await expect(page.locator('.cr-subject h1')).toContainText('S2-')
  await expect(page.locator('.cr-summary-head button')).toContainText('DOXWING')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(field(page, 'span')).toHaveValue('26')
  await expect(page.locator('.cr-summary-head button')).toHaveCount(0)
})

test('source targets, model limits, keyboard analysis and mass iteration', async ({ page }) => {
  await go(page, 'freya')
  await tab(page, 'performance')
  await expect(page.locator('.cr-perf [data-reference=ld] td').first()).toHaveText('11.5')
  await expect(page.locator('.cr-perf [data-reference=ld] td').last()).toHaveText('9.35')
  await panel(page, 'flight')
  const speed = field(page, 'speed')
  await expect(speed).toHaveValue('55')
  await page.locator('.cr-plot').press('ArrowRight')
  expect(Number(await speed.inputValue())).toBeGreaterThan(55)
  await page.locator('.cr-perf .cr-subtle').first().click()
  expect(Number(await speed.inputValue())).toBeCloseTo(48.4, 1)
  await speed.fill('330')
  await speed.blur()
  await expect(page.locator('.cr-summary .cr-disclaimer')).toContainText('M > 0.90')
  await expect(page.locator('.cr-perf [data-reference=ld] td').last()).toHaveText('—')
  await speed.fill('0')
  await expect(page.getByRole('alert')).toBeVisible()
  await speed.blur()
  await expect(speed).toHaveValue('330')
  await page.locator('[data-design=electric]').first().click()
  await tab(page, 'performance')
  await page.locator('.cr-sizing summary').click()
  await expect(page.locator('.cr-balance')).toContainText('99,412')
  await expect(page.locator('.cr-balance')).toContainText('Above the source')
  const log = await take(page, page.getByRole('button', { name: 'Iteration trace CSV' }))
  expect(log.toString().trim().split('\r\n')).toHaveLength(26)
  await page.locator('.cr-size-controls input').last().fill('0')
  await expect(page.locator('[data-balance]')).toHaveAttribute('data-balance', 'input')
  await page.locator('.cr-size-controls input').last().fill('80')
  await page.getByRole('button', { name: 'Apply mass' }).click()
  await expect(field(page, 'mass')).toHaveValue('99412.8')
})

test('library of papers distinguishes exercises from free concepts and retains DOI', async ({
  page,
}) => {
  await go(page, 'box', 'ja')
  await page.locator('.cr-papers-link').click()
  await page.locator('.cr-papers .cr-check input').check()
  await page.getByRole('searchbox', { name: '文献検索' }).fill('HEART')
  await expect(page.locator('dialog article')).toHaveCount(1)
  await page.locator('.cr-go-study').click()
  await expect(page.locator('.cr-root')).toHaveAttribute('data-id', 'heart')
  await expect(page.locator('[data-metric=glideKm] b')).toHaveText('16.91')
  await page.locator('.cr-papers-link').click()
  await page.getByLabel('発表年').selectOption('2026')
  await page.getByRole('searchbox', { name: '文献検索' }).fill('水素')
  await expect(page.locator('.cr-go-theme').first()).toBeVisible()
  const row = page
    .locator('dialog article')
    .filter({ has: page.locator('.cr-go-theme') })
    .first()
  const reference = await row.locator('a').getAttribute('href')
  await row.locator('button').click()
  await expect(page.locator('.cr-note a')).toHaveAttribute('href', reference!)
  const json = JSON.parse((await output(page, /json/)).toString())
  expect(json.origin).toBe('new')
  expect(json.inspiration).toBe(reference!.slice('https://doi.org/'.length))
  expect(json.observations).toEqual({})
  await page.locator('.cr-save').click()
  await page.reload()
  await ready(page)
  await page.locator('[data-section=saved]').click()
  await page.locator('.cr-choice [data-design]').first().click()
  await expect(page.locator('.cr-note a')).toHaveAttribute('href', reference!)
  await page.locator('.cr-choice .icon-button').first().click()
  await page.locator('.cr-confirm .primary').click()
  await expect(page.locator('.cr-choice')).toHaveCount(0)
})

test('online lookup requires an explicit request and keeps the design out of the request URL', async ({
  page,
}) => {
  const calls: string[] = []
  await page.route('https://api.crossref.org/works**', async (route) => {
    const req = route.request(),
      url = req.url()
    expect(req.headers().referer || '').toEqual('')
    calls.push(url)
    if (calls.length === 1)
      return route.fulfill({ status: 429, headers: { 'Access-Control-Allow-Origin': '*' } })
    const row = {
      DOI: '10.3390/aerospace13111060',
      title: ['Box-Wing Regional Aircraft'],
      published: { 'date-parts': [[2026]] },
    }
    return route.fulfill({
      json: { message: row },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  await page.goto('./?creative=bwb&show=papers&lang=en')
  await ready(page)
  const query = page.getByRole('searchbox', { name: 'Find publications' })
  const run = page.getByRole('button', { name: 'Online search' })
  await query.fill('box wing')
  await expect(page.locator('.cr-paper-list article').first()).toBeVisible()
  expect(calls).toHaveLength(0)
  await run.click()
  await expect(page.locator('.cr-online')).toContainText('Request failed')
  expect(new URL(calls[0]).searchParams.get('query.title')).toBe('box wing')
  await query.fill('https://doi.org/10.3390/aerospace13111060')
  await run.click()
  await expect(page.locator('.cr-online')).toContainText('Live Crossref')
  expect(calls[1]).toBe('https://api.crossref.org/works/10.3390%2Faerospace13111060')
  await page.locator('.cr-go-study').click()
  await expect(page.locator('.cr-root')).toHaveAttribute('data-id', 'box')
})

test('import ignores computed values, rejects invalid shapes and exports graphics', async ({
  page,
}) => {
  await go(page, 'evlift')
  const json = JSON.parse((await output(page, /json/)).toString())
  expect(json.schema).toBe('aero-design/1')
  expect(json.metrics.hoverKw).toBeCloseTo(942, 1)
  const file = page.locator('input[type=file]')
  const importAs = (content: unknown) =>
    file.setInputFiles({
      name: 'case.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(content)),
    })
  await importAs({ ...json, design: { ...json.design, rotors: -5 } })
  await expect(page.locator('.cr-toast')).toContainText('Could not read')
  await expect(field(page, 'rotors')).toHaveValue('8')
  await importAs({
    ...json,
    name: 'New study',
    metrics: { ld: 777 },
    design: { ...json.design, rotors: 6 },
  })
  await expect(field(page, 'rotors')).toHaveValue('6')
  const updated = JSON.parse((await output(page, /json/)).toString())
  expect(updated.name).toBe('New study')
  expect(updated.metrics.ld).toBeCloseTo(json.metrics.ld)
  expect(updated.metrics.hoverKw).toBeGreaterThan(json.metrics.hoverKw)
  if (await page.locator('.cr-orbit').count()) {
    await page.getByRole('button', { name: 'Exploded view' }).click()
    await page.getByRole('button', { name: 'Wireframe' }).click()
    await page.locator('.cr-extras>button').click()
    await page.getByRole('button', { name: 'Dark canvas' }).click()
    await expect(page.locator('.cr-orbit')).toHaveAttribute('data-theme', 'dark')
    const glb = await output(page, /glb/)
    expect(glb.subarray(0, 4).toString()).toBe('glTF')
    expect(
      JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))).meshes.length,
    ).toBeGreaterThan(5)
    await page.getByRole('button', { name: 'Focus mode' }).click()
  } else {
    await page.getByRole('button', { name: 'Side', exact: true }).click()
    await expect(page.locator('.cr-plan canvas')).toHaveAttribute('aria-label', /side/)
    await page.getByRole('button', { name: 'Expand', exact: true }).click()
  }
  await expect(page.locator('.cr-root')).toHaveClass(/cr-full/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.cr-root')).not.toHaveClass(/cr-full/)
  const png = await output(page, /png/)
  expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  expect(png.byteLength).toBeGreaterThan(5000)
})

test('a deep-linked aircraft is editable while unrelated catalog blocks are stalled', async ({
  page,
}) => {
  const desired = config.files.world.blocks.find((b) => b.first <= 44693585 && b.last >= 44693585)!
  expect(config.files.world.blocks.length).toBeGreaterThan(1)
  let resume!: () => void
  const barrier = new Promise<void>((resolve) => {
    resume = resolve
  })
  const files: string[] = []
  await page.route('**/models/world-*.json', async (route) => {
    const file = route.request().url().split('/').at(-1)!
    files.push(file)
    if (file !== desired.file) await barrier
    await route.continue()
  })
  try {
    await page.goto('./?creative=w44693585&lang=en')
    const root = page.locator('.cr-root')
    await expect(root).toHaveAttribute('data-id', 'w44693585', { timeout: 14000 })
    await expect(root).toHaveAttribute('data-loaded', 'false')
    await expect(page.locator('progress')).toBeVisible()
    await field(page, 'span').fill('9.23')
    await field(page, 'span').blur()
    expect(files[0]).toBe(desired.file)
  } finally {
    resume()
  }
  await ready(page)
  await expect(field(page, 'span')).toHaveValue('9.23')
  await expect(page.locator('progress')).toHaveCount(0)
})

test('Escape during panel loading keeps the editor available when the module arrives', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/Explorer-*.js', async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('./?creative=box&lang=en')
  await ready(page)
  const response = page.waitForResponse((r) => /\/Explorer-[^/]+\.js$/.test(r.url()))
  try {
    await page.locator('.cr-generate').click()
    const loading = page.getByRole('status').filter({ hasText: 'Generating' })
    await expect(loading).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(loading).toHaveCount(0)
  } finally {
    release()
  }
  expect((await response).ok()).toBe(true)
  await page.locator('.cr-edit-phone').click()
  await page.locator('.cr-return').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.locator('.cr-generate').click()
  await expect(page.getByRole('dialog', { name: 'Generate designs' })).toBeVisible()
})

test('invalid share input, network retry and layouts for touch screens', async ({ page }) => {
  await page.route('**/models/world-*.json', (r) => r.abort(), { times: 1 })
  await page.goto('./?creative=box&draft=not-a-draft&lang=en')
  await page.getByRole('button', { name: 'Retry' }).click()
  await ready(page)
  await expect(page.locator('.cr-alert')).toContainText('could not be restored')
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await audit(page)
  for (const width of [320, 375, 390, 414, 480, 720, 799, 800, 940, 1050, 1051, 1170, 1340]) {
    await page.setViewportSize({ width, height: 820 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      String(width),
    ).toBeLessThanOrEqual(width)
    const rect = await page.locator('.cr-tool-row').evaluate((n) => [n.clientWidth, n.scrollWidth])
    expect(rect[1], String(width)).toBeLessThanOrEqual(rect[0] + 1)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.cr-open').click()
  await page.locator('dialog [data-section=templates]').click()
  await page.locator('dialog [data-design=new-helo]').click()
  await expect(page.locator('.cr-root')).toHaveAttribute('data-id', 'new-helo')
  await expect(page.locator('[data-metric=shaftKw]')).toBeVisible()
  await page.locator('.cr-generate').click()
  const generator = page.getByRole('dialog', { name: 'Generate designs' })
  await expect(generator).toBeVisible()
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(generator).toHaveCount(0)
  await page.locator('.cr-edit-phone').click()
  await expect(page.locator('.cr-return')).toBeInViewport()
  await page.locator('.cr-return').click()
  await expect(page.locator('.cr-ident')).toBeInViewport()
})

test('linked analyses distinguish measured comparisons, inputs and methods', async ({ page }) => {
  await page.goto('./?creative=box&show=papers&analyses=1&lang=ja')
  await ready(page)
  const dialog = page.locator('dialog .cr-papers')
  const links = dialog.locator('[data-analysis]')
  await expect(links).toHaveCount(14)
  await expect(dialog.locator('.cr-go-theme')).toHaveCount(0)
  await expect(dialog.locator('[data-analysis="s10"]')).toContainText('実測と比較')
  await expect(dialog.locator('[data-analysis="x57"]')).toContainText('計算条件の出典')
  await expect(dialog.locator('[data-analysis="v15"]')).toContainText('計算法の参考')
  for (const item of config.analyses) {
    const row = dialog.locator('[data-analysis="' + item.id + '"]')
    await expect(row.locator('a').first()).toHaveAttribute('href', item.url)
    await expect(row.locator('.cr-open-evidence')).toHaveAttribute(
      'href',
      './examples/?' + item.query + '&lang=ja',
    )
  }
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    dialog.locator('.cr-table-sub button').click(),
  ])
  const report = await readFile(await csv.path(), 'utf8')
  expect(report.trim().split(/\r?\n/)).toHaveLength(15)
  expect(report).toContain('"analysis_source_role","analysis_url"')
  expect(report).toContain('/examples/?study=s10&s10=wind')
  expect(report).toContain('/examples/?study=pressure&tunnel=ames&level=131')
  expect(report).toContain('/examples/?study=quadratic&eta=0.502&side=right&order=10')
  await page.setViewportSize({ width: 360, height: 804 })
  await dialog.getByRole('searchbox').fill('TET10')
  await expect(links).toHaveCount(2)
  await expect(dialog.locator('[data-analysis="tet-bending"] .cr-open-evidence')).toHaveAttribute(
    'href',
    /study=quadratic&eta=0.131/,
  )
  await dialog.getByRole('searchbox').fill('X-57 電池')
  await expect(links).toHaveCount(1)
  await expect(links).toHaveAttribute('data-analysis', 'x57')
  await dialog.getByRole('searchbox').fill('フラッター Pazy')
  await expect(links).toHaveCount(1)
  expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThan(2)
  const audit = await new AxeBuilder({ page })
    .include('.cr-papers')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  if (process.env.SAVE_PANELS)
    await page.locator('dialog').screenshot({ path: test.info().outputPath('papers-small.png') })
  await page.goto('./?creative=bwb&show=papers&lang=en&paper=10.2514%2F1.J066240')
  await ready(page)
  await expect(links).toHaveCount(1)
  await expect(links.locator('.cr-open-evidence')).toHaveText('3D tunnel data')
  await expect(links.locator('.cr-open-evidence')).toHaveAttribute('href', /marker=26&lang=en$/)
})
