import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import crmReference from '../src/generated/volume-crm-reference.json' with { type: 'json' }
import fields from '../src/generated/volume-fields.json' with { type: 'json' }
import comparisons from '../src/generated/volume-comparisons.json' with { type: 'json' }
import { paintTetSlice } from '../src/creative/volume/tetSlice'
import AxeBuilder from '@axe-core/playwright'
import fittedReference from '../src/generated/volume-fitted-reference.json' with { type: 'json' }
import stlReference from '../src/generated/volume-stl-reference.json' with { type: 'json' }
import reference from '../src/generated/volume-reference.json' with { type: 'json' }
import meta from '../src/generated/volume.json' with { type: 'json' }

const dialog = '.vl-window[open]'
const ready = '[data-volume-ready]'
const field = (page: Page, k: string) => page.locator('[data-volume-field=' + k + '] input')
const choose = (page: Page, k: string, v: string) =>
  page.locator('[data-volume-choice=' + k + ']').selectOption(v)
async function done(page: Page, serial = 1, timeout = 60000) {
  await expect(page.locator(ready)).toHaveAttribute('data-volume-ready', String(serial), {
    timeout,
  })
  await expect(page.locator('[data-volume-error]')).toHaveCount(0)
}
async function open(page: Page, k: string, lang = 'ja', plot = '') {
  const id = k === 'plastic' ? 'box' : k === 'heat' ? 'evlift' : k
  await page.goto(
    './?creative=' + id + '&lang=' + lang + '&show=volume&case=' + k + '&plot=' + plot,
  )
  await done(page)
}
async function download(page: Page, selector: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  expect(await file.failure()).toBeNull()
  return readFile(await file.path())
}
async function snapshot(page: Page) {
  return JSON.parse((await download(page, '[data-volume-json]')).toString('utf8'))
}
async function scan(page: Page) {
  const report = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
}
function agreement(a: Record<string, unknown>, b: Record<string, unknown>, where: string) {
  expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort())
  for (const [key, value] of Object.entries(b)) {
    const got = a[key]
    if (typeof value === 'number') {
      if (typeof got !== 'number' || Math.abs(got - value) > 2e-6 * Math.max(1, Math.abs(value))) {
        throw Error(where + '.' + key + ' got ' + got + ' expected ' + value)
      }
    } else expect(got).toBe(value)
  }
}

for (const key of Object.keys(reference) as (keyof typeof reference)[]) {
  test('3D worked example agrees with Python · ' + key, async ({ page }) => {
    test.slow()
    await open(page, key, 'ja', key === 'bwb' ? 'pressure' : '')
    const cfg = { ...meta.defaults, ...meta.examples[key] }
    const data = await snapshot(page)
    expect(data.id).toBe(key === 'plastic' ? 'box' : key === 'heat' ? 'evlift' : key)
    expect(data.volume.schema).toBe(meta.schema)
    expect(data.volume.settings).toEqual(cfg)
    const { history, stats } = data.volumeResult
    agreement(stats, reference[key], key)
    const python = JSON.parse(
      await readFile(
        new URL('../public/examples/volume/' + key + '.json', import.meta.url),
        'utf8',
      ),
    )
    const strips = data.volumeResult.sections
    expect(strips.length).toBe(python.volumeResult.sections.length)
    for (const [i, strip] of strips.entries())
      agreement(strip, python.volumeResult.sections[i], key + '.strip' + i)
    for (const kind of ['flow', 'heat', 'solid']) {
      const expected = python.volumeResult.history[kind]
      expect(history[kind]).toHaveLength(expected.length)
      for (const [i, row] of history[kind].entries())
        agreement(row, expected[i], key + '.' + kind + '[' + i + ']')
    }
    const display =
      key === 'heat'
        ? 'temperature'
        : key === 'bwb'
          ? 'pressure'
          : key === 'plastic'
            ? 'plastic'
            : cfg.mode === 'flow'
              ? 'speed'
              : 'stress'
    await expect(page.locator('.vl-view canvas')).toHaveAttribute('data-drawn', display)
    if (key === 'plastic' || key === 'bwb') await scan(page)
  })
}
test('full fields, streamlines, cut planes and VTK use computed data', async ({ page }) => {
  test.slow()
  await open(page, 'bwb', 'en', 'pressure')
  await expect(page.locator('.vl-mark')).toHaveText(/[1-9]\d* lines/)
  await page.locator('[data-streams]').click()
  await expect(page.locator('.vl-mark')).not.toContainText('lines')
  await page.locator('[data-display-grid]').click()
  await page.getByRole('button', { name: 'Half cut' }).click()
  const canvas = page.locator('.vl-view canvas')
  const pixels = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL().slice(-7500))
  const old = await pixels()
  await canvas.press('ArrowRight')
  await expect.poll(pixels).not.toBe(old)
  await page.locator('[data-plot-tab=speed]').click()
  await expect(canvas).toHaveAttribute('data-drawn', 'speed')
  await page.locator('.vl-draw-tools select').selectOption('2')
  await canvas.press('ArrowDown')
  await expect(page.locator('.vl-draw-tools input')).toHaveValue('49')
  await page.locator('[data-plot-tab=section]').click()
  await expect(canvas).toHaveAttribute('data-drawn', 'section')
  const png = await download(page, '.vl-fig-tools button:last-child')
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  const trace = (await download(page, '[data-volume-trace]')).toString()
  expect(trace).toContain('flowResidual')
  expect(trace).toContain('"solid"')
  expect(trace).toContain('"flow"')
  await page.locator('[data-span-select]').selectOption('2')
  const span = (await download(page, '[data-volume-span]')).toString()
  expect(span.trim().split(/\r?\n/)).toHaveLength(33)
  expect(span).toContain('pressureDCY')
  await expect(page.locator('[data-volume-moments]')).toBeVisible()
  const skin = await download(page, '[data-vtk=skin]')
  expect(skin.includes(Buffer.from('SCALARS mean_Cp double'))).toBeTruthy()
  expect(skin.includes(Buffer.from('VECTORS reference_pressure_load_N'))).toBeTruthy()
  const volume = await download(page, '[data-vtk=solid]')
  const n = reference.bwb.nodes
  const first =
    volume.indexOf(Buffer.from('POINTS ' + n + ' double\n')) + ('POINTS ' + n + ' double\n').length
  expect(first).toBeGreaterThan(50)
  expect(volume.subarray(first + n * 24 + 1, first + n * 24 + 10).toString()).toBe('CELLS 588')
  expect(volume.includes(Buffer.from('TENSORS cauchy_MPa double'))).toBeTruthy()
  const start = volume.indexOf(Buffer.from('VECTORS displacement_m double\n')) + 30
  const lengths = Array.from({ length: n }, (_, i) =>
    Math.hypot(...[0, 1, 2].map((k) => volume.readDoubleBE(start + 24 * i + 8 * k))),
  )
  expect(Math.max(...lengths) * 1000).toBeCloseTo(reference.bwb.maxDispMm, 8)
  const flow = await download(page, '[data-vtk=flow]')
  expect(flow.includes(Buffer.from('DATASET STRUCTURED_POINTS\nDIMENSIONS 54 56 28'))).toBeTruthy()
  expect(flow.includes(Buffer.from('SCALARS pressure_coefficient float 1'))).toBeTruthy()
  expect(flow.length).toBeGreaterThan(reference.bwb.gridCells * 17)
})

test('editing, failure, comparison and cancellation keep old inputs separate', async ({ page }) => {
  test.slow()
  await open(page, 'box', 'en')
  await field(page, 'resolution').fill('18.5')
  await expect(field(page, 'resolution')).toHaveAttribute('aria-invalid', 'true')
  await field(page, 'resolution').fill('24')
  await field(page, 'gLoad').fill('0')
  await expect(page.locator('[data-stale]')).toBeVisible()
  const edited = await snapshot(page)
  expect(edited.volume.settings.gLoad).toBe(0)
  expect(edited.volumeResult).toBeUndefined()
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-volume-error="6"]')).toBeVisible()
  await field(page, 'gLoad').fill('2')
  await page.locator('[data-volume-run]').click()
  await done(page, 2)
  await page.locator('[data-law-compare]').click()
  await done(page, 3)
  expect((await snapshot(page)).volume.settings.law).toBe('linear')
  await page.locator('[data-refine]').click()
  await done(page, 4)
  await expect(field(page, 'resolution')).toHaveValue('32')
  await expect(page.locator('.vl-compare tbody tr')).toHaveCount(4)
  const csv = (await download(page, '[data-volume-compare]')).toString()
  expect(csv.trim().split(/\r?\n/)).toHaveLength(5)
  await page.locator('[data-volume-mode=flow]').click()
  await field(page, 'resolution').fill('56')
  await field(page, 'lengths').fill('6')
  await page.locator('[data-volume-run]').click()
  await page.locator('[data-stop-solve]').click()
  await expect(page.locator('.vl-message[role=status]')).toContainText('discarded')
  await expect(page.locator('[data-stale]')).toBeVisible()
  await expect(page.locator(ready)).toHaveAttribute('data-volume-ready', '4')
})

test('edited design enters 3D plasticity from Examples and round trips through both labs', async ({
  page,
}) => {
  test.slow()
  await page.goto('./examples/?lang=en')
  await page.locator('[data-case=box]').click()
  await page.locator('.ex-try').click()
  await page.locator('.ex-plastic').click()
  await done(page)
  await expect(page.locator('[data-plastic-curve]')).toBeVisible()
  const data = await snapshot(page)
  expect(data.volume.settings.cycle).toBe('unload')
  expect(data.volumeResult.stats.loadFactor).toBe(0)
  const raw = await download(page, '[data-vtk=solid]')
  expect(raw.includes(Buffer.from('peak_equivalent_plastic_strain_pct'))).toBeTruthy()
  const url = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(url.searchParams.get('show')).toBe('volume')
  expect(JSON.parse(url.searchParams.get('draft')!).at(-1)).toEqual(data.volume)
  await page.goto('./' + url.search)
  await done(page)
  await expect(field(page, 'yieldMpa')).toHaveValue('0.28')
  await page.locator('.vl-actions button').first().click()
  await page.locator('[data-open-volume]').click()
  await done(page)
  await page.locator('.vl-close').click()
  const upload = () =>
    page.locator('input[type=file]').setInputFiles({
      name: '3d.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  data.volumeResult.stats.maxDispMm = -900
  data.volume.settings.yieldMpa = 10
  await upload()
  await done(page)
  expect((await snapshot(page)).volumeResult.stats.maxPlasticPct).toBe(0)
  await page.keyboard.press('Escape')
  data.volume.settings.resolution = 18.1
  await upload()
  await expect(page.locator('.cr-toast')).toContainText('Could not read')
  await expect(page.locator(dialog)).toHaveCount(0)
})

test('small phone edits and runs CFD, returns to FEM and shows loads', async ({ page }) => {
  test.slow()
  await page.setViewportSize({ width: 320, height: 670 })
  await page.goto('./?creative=oa-a320&lang=en')
  await page.locator('[data-volume]').click()
  await done(page)
  await page.locator('[data-volume-mode=coupled]').click()
  await field(page, 'resolution').fill('16')
  await field(page, 'lengths').fill('.5')
  await field(page, 'pressurePa').fill('715')
  await choose(page, 'law', 'linear')
  await page.locator('[data-volume-run]').click()
  await done(page, 2)
  await expect(page.locator('[data-flow-state=snapshot]')).toBeVisible()
  await page.locator('[data-plot-tab=pressure]').click()
  await expect(page.locator('.vl-view canvas')).toHaveAttribute('data-drawn', 'pressure')
  await expect(page.locator('.vl-transfer')).toContainText('715')
  for (const sel of ['.vl-layout', '.vl-results', '.vl-figure', '.vl-modes', '.vl-head']) {
    expect(
      await page.locator(sel).evaluate((el) => el.scrollWidth - el.clientWidth),
      sel,
    ).toBeLessThan(2)
  }
  await page.locator('.vl-mobile').click()
  await expect(field(page, 'pressurePa')).toHaveValue('715')
  await scan(page)
})

test('motor heat, mechanical transfer, missing source and heat-only export', async ({ page }) => {
  test.slow()
  await open(page, 'heat', 'en')
  await expect(page.locator('[data-heat-balance]')).toContainText('6,000 / 6,000 W')
  await page.locator('[data-plot-tab=stress]').click()
  await expect(page.locator('.vl-view canvas')).toHaveAttribute('data-drawn', 'stress')
  await choose(page, 'heatApply', 'temperature')
  await field(page, 'heatKw').fill('3')
  await page.locator('[data-volume-run]').click()
  await done(page, 2)
  const data = await snapshot(page)
  expect(data.volumeResult.stats.maxC).toBeCloseTo(25 + (reference.heat.maxC - 25) / 2, 7)
  expect(data.volumeResult.stats.solidState).toBe('off')
  await expect(page.locator('[data-vtk=solid]')).toHaveCount(0)
  const hot = await download(page, '[data-vtk=heat]')
  expect(hot.includes(Buffer.from('SCALARS source_W double'))).toBeTruthy()
  await scan(page)
  await open(page, 'solar', 'en')
  await page.locator('[data-volume-mode=heat]').click()
  await choose(page, 'source', 'motor')
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-volume-error="14"]')).toBeVisible()
  await choose(page, 'source', 'wing')
  await page.locator('[data-volume-run]').click()
  await done(page, 2)
})

test('precomputed 3D browser filters, time comparison, same-mask groups and exact replay', async ({
  page,
}) => {
  test.slow()
  await page.goto('./?creative=bwb&lang=en&show=volume-data&batch=table6')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '600', {
    timeout: 20000,
  })
  await expect(page.locator('.vb-count')).toContainText('63 grid shapes')
  await expect(page.locator('[data-time-check]')).toContainText('5.4075')
  await page.locator('[data-batch-time]').selectOption('2.5')
  await page.locator('[data-batch-status]').selectOption('0')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '600')
  await page.locator('[data-batch-time]').selectOption('5')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '0')
  await page.locator('[data-batch-status]').selectOption('1')
  await page.locator('[data-same-shape]').click()
  await expect(page.locator('.vb-count')).toContainText('1 grid shape')
  await page.locator('[data-clear-shape]').click()
  await page.locator('[data-batch-order="10"]').click()
  await page.locator('[data-record=box]').nth(4).click()
  const url = new URL((await page.locator('[data-replay=solid]').getAttribute('href'))!)
  const peak = Number(await page.locator('.vb-table tr[data-picked=true] td').nth(7).innerText())
  await page.goto('./' + url.search)
  await done(page)
  const r = await snapshot(page)
  expect(r.volume.settings.resolution).toBe(24)
  expect(r.volumeResult.stats.maxDispMm).toBeCloseTo(peak, 3)
  await page.goto('./?creative=bwb&lang=ja&show=volume-data')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '12288', {
    timeout: 30000,
  })
  await expect(page.locator('[data-batch-time]')).toHaveValue('5')
  await page.locator('[data-batch-status]').selectOption('review')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '679')
  await page.locator('[data-batch-search]').fill('w34245527')
  await expect(page.locator('[data-model-review="open-frame"]')).toContainText('開放骨組み')
  await page.locator('[data-batch-status]').selectOption('screened')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '0')
  await page.locator('[data-batch-status]').selectOption('')
  await page.locator('[data-batch-search]').fill('oa-a320')
  await expect(page.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '1', {
    timeout: 20000,
  })
  const csv = (await download(page, '[data-batch-export]')).toString()
  expect(csv).toContain('oa-a320')
  expect(csv).toContain('meanDrag')
  await scan(page)
  const duration = Number(await page.locator('[data-batch-time]').inputValue())
  const replay = new URL((await page.locator('[data-replay=coupled]').getAttribute('href'))!)
  await page.goto('./' + replay.search)
  await done(page)
  const result = await snapshot(page)
  expect(result.volume.settings.lengths).toBe(duration)
  expect(result.volume.settings.mode).toBe('coupled')
  const words = csv
    .trim()
    .split('\r\n')
    .map((line) => line.slice(1, -1).split('","'))
  expect(result.volumeResult.stats.meanDrag).toBeCloseTo(
    Number(words[1][words[0].indexOf('meanDrag')]),
    5,
  )
})

test('closed STL with recipe, local edits, SHA check and browser-only round trip', async ({
  page,
}) => {
  const activity: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' || r.url().includes('private-design')) activity.push(r.url())
  })
  await page.goto('./examples/?lang=en')
  await page.locator('[data-example-stl]').click()
  await done(page)
  await expect(page.locator('[data-stl-active]')).toContainText('2,952')
  await expect(page.locator('.vl-head h2')).toHaveText('lifting-body.stl')
  await expect(page.locator('.vl-cross, .vl-actions [aria-label="Share link"]')).toHaveCount(0)
  await expect(page.locator('canvas[data-drawn=pressure]')).toBeVisible()
  const reference = await snapshot(page)
  expect(reference.schema).toBe('aero-surface/1')
  expect(reference.geometry).toMatchObject({ unit: 'mm', massKg: 1700, areaM2: 27.237921 })
  agreement(reference.volumeResult.stats, stlReference, 'stl')
  await scan(page)
  const buffer = await readFile('../examples/volume/lifting-body.stl')
  const model = { name: 'private-design.stl', mimeType: 'model/stl', buffer }
  const recipe = {
    name: 'trial.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...reference, volumeResult: null })),
  }
  const file = () => page.locator('[data-stl-file]')
  const wrong = Buffer.from(buffer)
  wrong[0] = 0
  await file().setInputFiles([recipe, { ...model, buffer: wrong }])
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '21')
  await file().setInputFiles([model, recipe])
  await done(page, 2)
  await expect(page.locator('.vl-head h2')).toHaveText('private-design.stl')
  const output = await snapshot(page)
  expect(JSON.stringify(output)).not.toContain('private-design')
  expect(output.geometry).toEqual(reference.geometry)
  agreement(output.volumeResult.stats, stlReference, 'reattach')
  await page.locator('[data-stl-unit]').selectOption('cm')
  await expect(page.locator(ready)).toHaveCount(0)
  expect((await snapshot(page)).volumeResult).toBeUndefined()
  await page.locator('[data-volume-mode=heat]').click()
  await field(page, 'resolution').fill('16')
  await page.locator('[data-volume-run]').click()
  await done(page, 3)
  const hot = await snapshot(page)
  expect(hot.volumeResult.stats.extent).toBeCloseTo(120)
  expect(hot.volumeResult.stats.heatState).toBe('converged')
  expect(hot.volumeResult.stats.solidState).toBe('converged')
  await page.locator('[data-leave-stl]').click()
  await expect(page.locator('.vl-cross')).toBeVisible()
  await expect(page.locator('[data-stl-active]')).toHaveCount(0)
  expect(activity).toEqual([])
})

test('manual STL and JSON validation, typed mass and accessible selectors', async ({ page }) => {
  await open(page, 'box', 'en')
  const file = () => page.locator('[data-stl-file]')
  const model = {
    name: 'manual.stl',
    mimeType: 'model/stl',
    buffer: await readFile('../examples/volume/lifting-body.stl'),
  }
  await file().setInputFiles({ ...model, buffer: Buffer.from('solid invalid') })
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '18')
  const opened = Buffer.from(model.buffer.subarray(0, -50))
  opened.writeUInt32LE(opened.readUInt32LE(80) - 1, 80)
  await file().setInputFiles({ ...model, buffer: opened })
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '19')
  await file().setInputFiles(model)
  await expect(page.locator('[data-stl-unit]')).toHaveValue('m')
  await page.locator('[data-stl-unit]').selectOption('mm')
  await page.locator('[data-volume-mode=solid]').click()
  await page.locator('[data-volume-run]').click()
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '22')
  await page.getByRole('spinbutton', { name: 'Gross mass (kg)' }).fill('1234')
  await field(page, 'resolution').fill('16')
  await page.locator('[data-volume-run]').click()
  await done(page, 2)
  const solid = await snapshot(page)
  expect(solid.geometry.massKg).toEqual(1234)
  expect(solid.volumeResult.stats.extent).toBeCloseTo(12)
  expect(solid.volumeResult.stats.fz).toBeCloseTo(2 * 1234 * 9.80665)
  await expect(page.locator('[data-volume-choice=blades], [data-volume-choice=load]')).toHaveCount(
    0,
  )
})

test('SU2 pressure uses the fitted TET4 volume or the regular HEX8 grid and preserves force', async ({
  page,
}) => {
  test.setTimeout(150000)
  await page.goto('./examples/?lang=ja')
  await page.locator('[data-example-su2]').click()
  await expect(page.locator('[data-volume-ready]')).toHaveAttribute('data-volume-ready', '1', {
    timeout: 100000,
  })
  await expect(page.locator('[data-external-profile]')).toContainText('SU2 Euler')
  await expect(page.locator('[data-volume-grid]')).toContainText('TET4')
  await expect(page.locator('[data-flow-state]')).toHaveAttribute('data-flow-state', 'external')
  await expect(page.locator('[data-vtk=flow],[data-refine],[data-extend-time]')).toHaveCount(0)
  await expect(page.locator('[data-pressure-transfer]')).toBeVisible()
  const data = await snapshot(page)
  expect(data.volume.settings.pressureGrid).toBe('tet4')
  expect(data.volumeResult.history.flow).toEqual([])
  expect(data.tetraSha256.length).toBe(64)
  expect(data.pressure.cp.length).toEqual(data.volumeResult.stats.skinFaces * 3)
  agreement(data.volumeResult.stats, fittedReference, 'SU2 TET4')
  expect(data.volumeResult.stats.transferN).toBeLessThan(1e-5)
  expect(data.volumeResult.stats.transferNm).toBeLessThan(1e-5)
  expect(data.volumeResult.stats.flowState).toBe('external')
  const vtk = (await download(page, '[data-vtk=solid]')).toString('latin1')
  expect(vtk).toContain(
    'CELLS ' + fittedReference.solidCells + ' ' + fittedReference.solidCells * 5,
  )
  expect(vtk).toContain('SCALARS volume_m3 double')
  await page.locator('[data-display-grid]').click()
  await page.getByRole('button', { name: '半断面', exact: true }).click()
  await expect(page.locator('canvas[data-drawn=stress]')).toBeVisible()
  await page.locator('[data-plot-tab=pressure]').click()
  await expect(page.locator('canvas[data-drawn=pressure]')).toBeVisible()
  await expect(page.locator('[data-streams]')).toHaveCount(0)
  await page.locator('[data-plot-tab=section]').click()
  await expect(page.locator('canvas[data-drawn=section]')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.vl-bar')).toContainText('Cp')
  const flow = await download(page, '[data-external-flow]')
  expect(createHash('sha256').update(flow).digest('hex')).toBe(fields.su2.sha256)
  await page.locator('[data-plot-tab=pressure]').click()
  const cp = (await download(page, '[data-vtk=skin]')).toString('latin1')
  expect(cp).toContain('SCALARS external_Cp double')
  expect(cp).toContain('SCALARS gauge_pressure_Pa double')
  await scan(page)
  await page.locator('[data-switch-mesh]').click()
  await done(page, 2)
  const coarse = await snapshot(page)
  expect(coarse.volume.settings.pressureGrid).toBe('hex8')
  expect(coarse.volumeResult.stats.solidCells).toBeLessThan(fittedReference.solidCells)
  for (const key of ['fx', 'fy', 'fz', 'momentX', 'momentY', 'momentZ']) {
    expect(coarse.volumeResult.stats[key]).toBeCloseTo(data.volumeResult.stats[key], 5)
  }
  expect(coarse.volumeResult.stats.maxDispMm).not.toBeCloseTo(data.volumeResult.stats.maxDispMm, 3)
  const stl = {
    name: 'study.stl',
    mimeType: 'model/stl',
    buffer: await readFile('../examples/volume/su2/loads.stl'),
  }
  const json = {
    name: 'study.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  }
  const mesh = {
    name: 'study.tet',
    mimeType: 'application/octet-stream',
    buffer: await readFile('../examples/volume/su2/loads.tet'),
  }
  await page.locator('[data-stl-file]').setInputFiles([stl, json])
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '24')
  const broken = Buffer.from(mesh.buffer)
  broken[117] ^= 1
  await page.locator('[data-stl-file]').setInputFiles([stl, json, { ...mesh, buffer: broken }])
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '24')
  await page
    .locator('[data-stl-file]')
    .setInputFiles([stl, { ...json, buffer: Buffer.from(JSON.stringify(coarse)) }, mesh])
  await done(page, 3)
  expect((await snapshot(page)).volumeResult.stats.maxDispMm).toBe(
    coarse.volumeResult.stats.maxDispMm,
  )
})

test('interpolated tetrahedral cuts reproduce an affine 3D field in any node order', () => {
  const canvas = { width: 120, height: 120 }
  const ctx = {
    canvas,
    createImageData: () => ({ data: new Uint8ClampedArray(4 * 120 * 120) }),
    putImageData: () => {},
    save: () => {},
    restore: () => {},
  } as unknown as CanvasRenderingContext2D
  // z=0 gives a square with 4 intersections, x=0.5 gives a 3-edge cut.
  const points = new Float32Array([1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1])
  const mach = new Float32Array([1.1, 0.9, 1.6, 1.2])
  const spec = { ...fields.su2, lower: [-1, -1, -1], upper: [1, 1, 1], maxMach: 2 }
  const camera = { yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 }
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 4; b++)
      for (let c = 0; c < 4; c++) {
        if (new Set([a, b, c]).size !== 3) continue
        const cells = new Uint32Array([a, b, c, 6 - a - b - c])
        const flow = { spec, cells, points, mach, cp: mach, velocity: new Float32Array(12) }
        for (const [plane, percent] of [
          [1, 50],
          [0, 75],
          [2, 75],
        ]) {
          const pick = paintTetSlice(
            ctx,
            flow,
            true,
            plane,
            percent,
            camera,
            false,
            1,
            false,
            false,
          )
          let n = 0
          for (let j = 0; j < 120; j += 3)
            for (let i = 0; i < 120; i += 3) {
              const result = pick(i, j)
              const u = (i + 0.5 - 60) / 50.4,
                v = (60 - j - 0.5) / 50.4
              const expected =
                plane === 1
                  ? Math.abs(u) <= 0.5 && Math.abs(v) <= 0.5
                  : plane === 0
                    ? v >= 0 && v <= 1 && Math.abs(u) <= (1 - v) / 2
                    : v <= 0 && v >= -1 && Math.abs(u) <= (1 + v) / 2
              if (expected !== !!result) throw Error('Slice coverage ' + [plane, u, v])
              if (!result) continue
              const [x, y, z] = result.position
              if (Math.abs(result.value - (1.2 + 0.1 * x + 0.2 * y + 0.2 * z)) > 2e-6)
                throw Error('Affine field mismatch')
              n++
            }
          expect(n).toBeGreaterThan(100)
        }
      }
})

test('NASA CRM pressure, Mach cuts, integrity check, two load cases and equal q', async ({
  page,
}) => {
  test.setTimeout(420000)
  await page.goto('./examples/?lang=en')
  const card = page.locator('[data-research=crm]')
  await expect(card).toContainText('DPW6')
  await expect(card.locator('img')).toHaveAttribute('src', '../crm.jpg')
  let intercepted = 0
  await page.route('**/crm/flow85.vtk', async (route) => {
    if (intercepted++ === 0) {
      const reply = await route.fetch()
      const data = Buffer.from(await reply.body())
      data[data.length - 100] ^= 1
      await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: data })
    } else await route.continue()
  })
  await card.locator('[data-example-crm=mach]').click()
  await done(page, 1, 120000)
  await expect(page.locator('[data-cfd-slice=error]')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.vl-fig-tools button:last-child')).toBeDisabled()
  await page.locator('.vl-flow-status button').click()
  const canvas = page.locator('.vl-view canvas')
  await expect(canvas).toHaveAttribute('data-drawn', 'speed', { timeout: 30000 })
  await expect(page.locator('.vl-bar')).toContainText('Mach')
  await expect(page.locator('[data-cfd-station]')).toHaveValue('67')
  await page.locator('[data-cfd-station]').selectOption('50')
  await expect(page.locator('.vl-mark')).toContainText('y = 0 m')
  const box = await canvas.boundingBox()
  await page.mouse.move(box!.x + 0.08 * box!.width, box!.y + 0.23 * box!.height)
  await expect(page.locator('.vl-probe')).toContainText('Mach')
  await page.locator('[data-slice-contrast]').click()
  await expect(page.locator('.vl-bar')).toContainText('≥')
  await page.locator('[data-slice-grid]').click()
  await page.locator('[data-plot-tab=section]').click()
  await expect(canvas).toHaveAttribute('data-drawn', 'section')
  await page.locator('.vl-draw-tools select').first().selectOption('2')
  await expect(page.locator('.vl-mark')).toContainText('x =')
  await page.locator('[data-reference-check] summary').click()
  await expect(page.locator('[data-reference-check] tbody tr')).toHaveCount(comparisons.crm.length)
  await expect(page.locator('[data-reference-check] tbody')).toContainText('MUSCL')
  await expect(page.locator('[data-reference-check] tbody')).toContainText('Finer flow 2')
  const tunnel = page.locator('[data-wind-tunnel]')
  await tunnel.locator('summary').click()
  await expect(tunnel.locator('tbody tr')).toHaveCount(12)
  await expect(tunnel.locator('tbody tr').first()).toContainText('0.02434')
  await expect(tunnel.locator('[data-wind-delta]')).toContainText('103.8%')
  await tunnel.locator('select').selectOption('CL')
  await expect(tunnel.locator('tbody tr').first()).toContainText('0.43637')
  await expect(tunnel.locator('tbody tr').first()).toContainText('0.4812')
  await expect(tunnel.locator('[data-wind-delta]')).toContainText('14.2%')
  await scan(page)
  const primary = await snapshot(page)
  agreement(primary.volumeResult.stats, crmReference.crm85, 'M 0.85')
  expect(primary.pressure.mach).toBe(0.85)
  expect(primary.pressure.cells).toBe(fields.crm85.cells)
  await page.locator('[data-equal-pressure]').click()
  await done(page, 2, 120000)
  const equal = await snapshot(page)
  const expected = comparisons.crm.find((r) => r.case === 'equal dynamic pressure')!
  expect(equal.volume.settings.pressurePa).toBeCloseTo(expected.qFEM_Pa, 6)
  expect(equal.volumeResult.stats.maxDispMm).toBeCloseTo(expected.maxDispMm, 5)
  await expect(page.locator('.vl-compare')).toContainText('8,688.6')
  await page.locator('[data-crm-mode=crm]').click()
  await done(page, 3, 120000)
  const slow = await snapshot(page)
  agreement(slow.volumeResult.stats, crmReference.crm, 'M 0.35')
  expect(slow.pressure.mach).toBe(0.35)
  expect(slow.tetraSha256).toBe(primary.tetraSha256)
  await expect(page.locator('.vl-compare')).toHaveCount(0)
  await expect(page.locator('[data-equal-pressure]')).toHaveCount(0)
  await expect(canvas).toHaveAttribute('data-drawn', 'speed', { timeout: 30000 })
  await expect(page.locator('.vl-mark')).toContainText('M 0.35')
  await page.locator('[data-crm-method=crm35m]').click()
  await done(page, 4, 120000)
  const high = await snapshot(page)
  expect(high.pressure.method).toBe('roe-muscl')
  agreement(high.volumeResult.stats, crmReference.crm35m, 'M 0.35 MUSCL')
  await expect(page.locator('[data-sonic-line]')).toHaveCount(0)
  await page.locator('[data-crm-mode=crm85m]').click()
  await done(page, 5, 120000)
  const high85 = await snapshot(page)
  agreement(high85.volumeResult.stats, crmReference.crm85m, 'M 0.85 MUSCL')
  await expect(canvas).toHaveAttribute('data-drawn', 'speed', { timeout: 30000 })
  await expect(page.locator('[data-sonic-line]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-sonic-line]').click()
  await expect(page.locator('[data-sonic-line]')).toHaveAttribute('aria-pressed', 'false')
  const main = await download(page, '[data-external-flow]')
  expect(createHash('sha256').update(main).digest('hex')).toBe(fields.crm85m.sha256)
  await scan(page)
})
