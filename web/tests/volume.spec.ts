import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import extendedReference from '../src/generated/volume-extended-reference.json' with { type: 'json' }
import crmReference from '../src/generated/volume-crm-reference.json' with { type: 'json' }
import fields from '../src/generated/volume-fields.json' with { type: 'json' }
import wing from '../src/generated/volume-wingbox.json' with { type: 'json' }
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
  const id = k === 'plastic' || k === 'finite' ? 'box' : k === 'heat' ? 'evlift' : k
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
    expect(data.id).toBe(
      key === 'plastic' || key === 'finite' ? 'box' : key === 'heat' ? 'evlift' : key,
    )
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
          : key === 'plastic' || key === 'finite'
            ? 'plastic'
            : cfg.mode === 'flow'
              ? 'speed'
              : 'stress'
    await expect(page.locator('.vl-view canvas')).toHaveAttribute('data-drawn', display)
    if (key === 'plastic' || key === 'finite' || key === 'bwb') await scan(page)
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
  await page.route('**/crm/flow85.fields.gz', async (route) => {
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
  expect(intercepted).toBe(1)
  await expect(page.locator('.vl-fig-tools button:last-child')).toBeDisabled()
  await page.locator('.vl-flow-status button').click()
  const canvas = page.locator('.vl-view canvas')
  await expect(canvas).toHaveAttribute('data-drawn', 'speed', { timeout: 30000 })
  await expect(page.locator('.vl-bar')).toContainText('Mach')
  expect(intercepted).toBe(2)
  await expect(page.locator('[data-cfd-station]')).toHaveValue('67')
  await expect(page.locator('[data-cfd-station] option[value="67"]')).toContainText(
    /nacelle|ナセル/i,
  )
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

test('ONERA fin · compare sideslip, stress percentiles and both airframes', async ({ page }) => {
  test.setTimeout(200000)
  await page.goto('./examples/?lang=en')
  const card = page.locator('[data-research=vertical]')
  await expect(card.locator('.ex-chart-values')).toContainText('0.06189')
  await card.locator('[data-example-beta="-3"]').click()
  await card.locator('select').selectOption('maxDispMm')
  await expect(card.locator('.ex-chart-values')).toContainText('414.7 mm')
  await expect(card.locator('[data-example-fin=crm]')).toHaveAttribute('href', /case=ref85n/)
  await card.locator('[data-example-beta="3"]').click()
  await card.locator('[data-example-fin=vertical]').click()
  await done(page)
  await expect(page.locator('canvas[data-drawn=movement]')).toBeVisible()
  await expect(page.locator('[data-fin-check]')).toContainText('WBNPTV')
  await expect(page.locator('[data-fin-check] tbody').first().locator('tr')).toHaveCount(8)
  await expect(page.locator('[data-fin-check]')).toContainText('P99.9')
  const trace = page.locator('[data-external-history]')
  await trace.locator('summary').click()
  await expect(trace.locator('[data-trace-metric] option')).toHaveCount(4)
  await trace.locator('[data-trace-range]').selectOption('last')
  await trace.locator('[data-trace-metric]').selectOption('cd')
  const sample = trace.locator('input[type=range]')
  await sample.press('Home')
  await expect(trace).toContainText('401 / 500')
  await sample.press('End')
  await expect(trace).toContainText('500 / 500')
  await trace.locator('summary').click()
  const full = await snapshot(page)
  agreement(full.volumeResult.stats, extendedReference.fin85p, 'WBNPTV +3°')
  expect(full.volumeResult.stats.misesP99MPa).toBeCloseTo(22.877, 2)
  await expect(page.locator('.vl-cross')).toHaveAttribute('href', /case=fin85p/)
  await page.locator('[data-plot-tab=stress]').click()
  await page.locator('[data-stress-scale]').click()
  await expect(page.locator('.vl-bar')).toContainText('≥')
  await expect(page.locator('[data-stress-scale]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-crm-config]').selectOption('crm')
  await done(page, 2)
  agreement((await snapshot(page)).volumeResult.stats, extendedReference.ref85p, 'WBNPT +3°')
  await page.locator('[data-crm-config]').selectOption('vertical')
  await done(page, 3)
  await expect(page.locator('[data-fin-beta=fin85p]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-fin-beta=fin85n]').click()
  await done(page, 4)
  agreement((await snapshot(page)).volumeResult.stats, extendedReference.fin85n, 'WBNPTV −3°')
  await page.locator('[data-fin-mode=fin35]').click()
  await done(page, 5)
  agreement((await snapshot(page)).volumeResult.stats, extendedReference.fin35, 'WBNPTV M0.35')
  await expect(page.locator('[data-fin-beta]')).toHaveCount(0)
  await scan(page)
})

test('viscous WB · transfer shear, inspect the half-domain, replay pressure only', async ({
  page,
}) => {
  test.setTimeout(210000)
  await page.goto('./examples/?lang=ja')
  const card = page.locator('[data-research=rans]')
  await expect(card.locator('.ex-drag')).toContainText('0.02489')
  await card.locator('[data-example-rans=friction]').click()
  await done(page)
  await expect(page.locator('canvas[data-drawn=friction]')).toBeVisible()
  await expect(page.locator('.vl-bar')).toContainText('|Cf|')
  await expect(page.locator('[data-wall-check]')).toContainText('DPW4')
  await page.locator('[data-external-history] summary').click()
  await page.locator('[data-trace-metric]').selectOption('nu')
  await expect(page.locator('[data-external-history] .vl-readout')).toContainText('SA')
  const history = (await download(page, '[data-trace-save]')).toString('utf8').trim().split(/\r?\n/)
  expect(history[0]).toContain('log10RMS_nu')
  const full = await snapshot(page)
  expect(history.length).toBe(full.pressure.iterations + 1)
  expect(Number(history.at(-1)!.split(',').at(-1)!.replaceAll('"', ''))).toBe(full.pressure.logNu)
  agreement(full.volumeResult.stats, extendedReference.rans, 'RANS wall')
  expect(full.pressure.schema).toBe('aero-traction/1')
  expect(full.volume.settings.wallLoad).toBe('total')
  expect(full.volumeResult.stats.meanDrag).toBeGreaterThan(full.volumeResult.stats.meanCpDrag)
  const skin = (await download(page, '[data-vtk=skin]')).toString('latin1')
  for (const key of [
    'interpolated_Cf_magnitude',
    'interpolated_y_plus',
    'reference_pressure_N',
    'reference_skin_friction_N',
    'applied_N',
  ])
    expect(skin).toContain(key)
  await page.locator('[data-plot-tab=yplus]').click()
  await expect(page.locator('canvas[data-drawn=yplus]')).toBeVisible()
  await expect(page.locator('.vl-bar')).toContainText('y⁺')
  await page.locator('[data-plot-tab=speed]').click()
  await expect(
    page.locator('[data-cfd-slice=ready] canvas,canvas[data-cfd-slice=ready]').first(),
  ).toBeVisible({ timeout: 60000 })
  await expect(page.locator('canvas[data-drawn=speed]')).toBeVisible()
  const stations = page.locator('[data-cfd-station]')
  await expect(stations).not.toContainText('ナセル')
  await expect(stations.locator('option[value="67"]')).toHaveText('右内翼')
  await stations.selectOption('33')
  await expect(page.locator('.vl-mark')).toContainText('y = -')
  await stations.selectOption('67')
  await expect(page.locator('.vl-mark')).toContainText(/y = [1-9]/)
  await stations.selectOption('50')
  await expect(page.locator('.vl-mark')).toContainText('y = 0 m')
  await page.locator('[data-plot-tab=movement]').click()
  await page.locator('[data-switch-load]').click()
  await done(page, 2)
  const data = await snapshot(page)
  agreement(data.volumeResult.stats, extendedReference.pressureOnly, 'RANS pressure only')
  expect(data.volume.settings.wallLoad).toBe('pressure')
  expect(data.volumeResult.stats.meanDrag).toBeCloseTo(data.volumeResult.stats.meanCpDrag, 9)
  const link = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(link.searchParams.get('case')).toBe('rans')
  expect(JSON.parse(link.searchParams.get('fem')!)).toMatchObject({ wallLoad: 'pressure' })
  await page.goto('./' + link.search)
  await done(page)
  agreement(
    (await snapshot(page)).volumeResult.stats,
    extendedReference.pressureOnly,
    'RANS replay',
  )
  await scan(page)
})

test('bonded membrane · thickness sweep, stress scales, VTK and removal', async ({ page }) => {
  test.setTimeout(170000)
  await page.goto('./examples/?lang=en')
  const card = page.locator('[data-research=skin]')
  const slider = card.locator('[data-skin-thickness]')
  await expect(slider).toHaveAttribute('aria-valuetext', '2 mm')
  await expect(card.locator('.ex-chart-values')).toContainText('238.0 mm')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '4 mm')
  await expect(card.locator('.ex-chart-values')).toContainText('24.91 t')
  await slider.press('ArrowLeft')
  await slider.press('ArrowLeft')
  await card.locator('[data-example-skin=stress]').click()
  await done(page)
  const result = await snapshot(page)
  agreement(result.volumeResult.stats, extendedReference.bonded, 'TRI3 + TET4')
  await expect(field(page, 'skinThicknessMm')).toHaveValue('2')
  await expect(field(page, 'youngGpa')).toHaveValue('0.7')
  await expect(page.locator('canvas[data-drawn=membrane]')).toBeVisible()
  await expect(page.locator('[data-membrane-results]')).toContainText('12,455')
  await expect(page.locator('[data-switch-mesh]')).toHaveCount(0)
  await page.locator('[data-stress-scale]').click()
  await expect(page.locator('.vl-bar')).toContainText('≥')
  await page.locator('[data-display-grid]').click()
  await expect(page.locator('canvas[data-drawn=membrane]')).toBeVisible()
  const skin = (await download(page, '[data-vtk=skin]')).toString('latin1')
  for (const key of [
    'bonded_displacement_m',
    'membrane_area_m2',
    'membrane_von_Mises_MPa',
    'membrane_thickness_stretch',
    'membrane_cauchy_MPa',
  ])
    expect(skin).toContain(key)
  await expect(page.locator('.vl-cross')).toHaveAttribute('href', /skinThicknessMm/)
  await page.locator('[data-switch-skin]').click()
  await done(page, 2)
  agreement((await snapshot(page)).volumeResult.stats, extendedReference.bare, 'bare TET4')
  await expect(page.locator('.vl-compare')).toContainText('Skin kg')
  await expect(page.locator('[data-plot-tab=membrane]')).toHaveCount(0)
  await expect(page.locator('[data-switch-mesh]')).toBeVisible()
  await expect(page.locator('[data-membrane-results]')).toHaveCount(0)
})

test('hex cuts mirror the field and resolve the exact symmetry plane', () => {
  const ctx = {
    canvas: { width: 120, height: 120 },
    createImageData: () => ({ data: new Uint8ClampedArray(4 * 120 * 120) }),
    putImageData: () => {},
    save: () => {},
    restore: () => {},
  } as unknown as CanvasRenderingContext2D
  const points = new Float32Array([
    -1, 0, -1, 1, 0, -1, 1, 1, -1, -1, 1, -1, -1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1,
  ])
  const cp = Float32Array.from(
    { length: 8 },
    (_, i) => 0.4 + 0.1 * points[3 * i] - 0.2 * points[3 * i + 1] + 0.03 * points[3 * i + 2],
  )
  const flow = {
    spec: {
      ...fields.rans,
      lower: [-1, -1, -1],
      upper: [1, 1, 1],
      halfDomain: true,
      cellType: 'HEX8',
    },
    points,
    cp,
    mach: cp,
    velocity: new Float32Array(24),
    cells: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7]),
  }
  for (const plane of [0, 1, 2])
    for (const percent of [25, 50, 75]) {
      const pick = paintTetSlice(
        ctx,
        flow,
        false,
        plane,
        percent,
        { yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 },
        false,
        1,
        false,
        false,
      )
      for (let i = 10; i < 110; i += 7)
        for (let j = 10; j < 110; j += 7) {
          const hit = pick(i, j)
          if (!hit) throw Error('Missing mirrored hex ' + [plane, percent, i, j])
          const [x, y, z] = hit.position
          if (Math.abs(hit.value - (0.4 + 0.1 * x - 0.2 * Math.abs(y) + 0.03 * z)) > 2e-6)
            throw Error('Hex affine field mismatch')
          if (plane === 0 && percent === 50 && y !== 0) throw Error('Off-center cut')
        }
    }
})

test('static aeroelasticity · deformed pressure, final section and repeatable baseline', async ({
  page,
}) => {
  test.setTimeout(200000)
  await page.goto('./examples/?lang=en')
  const card = page.locator('[data-research=elastic]')
  await card.locator('select').selectOption('CL')
  await card.locator('[data-example-iteration="0"]').click()
  await expect(card.locator('.ex-chart-values')).toContainText('0.484262')
  await card.locator('[data-example-iteration]').last().click()
  await expect(card.locator('.ex-chart-values')).toContainText(
    comparisons.elastic.at(-1)!.CL.toFixed(6),
  )
  await card.locator('[data-example-elastic=end]').click()
  await done(page)
  await expect(page.locator('canvas[data-drawn=pressure]')).toBeVisible()
  await expect(page.locator('[data-elastic-check] tbody tr')).toHaveCount(
    comparisons.elastic.length,
  )
  await expect(page.locator('[data-elastic-check]')).toContainText('WBNPTV')
  const full = await snapshot(page)
  agreement(full.volumeResult.stats, extendedReference.flex85, 'static FSI')
  expect(full.pressure.schema).toBe('aero-displaced/1')
  expect(full.pressure.motionM.length).toBeGreaterThan(1000)
  expect(full.volumeResult.stats.meanLift).toBeCloseTo(comparisons.elastic.at(-1)!.CL, 6)
  const skin = (await download(page, '[data-vtk=skin]')).toString('latin1')
  expect(skin).toContain('CFD_wall_displacement_m')
  await page.locator('[data-plot-tab=section]').click()
  await expect(
    page.locator('[data-cfd-slice=ready] canvas,canvas[data-cfd-slice=ready]').first(),
  ).toBeVisible({ timeout: 60000 })
  await expect(page.locator('.vl-cross')).toHaveAttribute('href', /case=flex85/)
  await page.locator('[data-elastic-toggle=fin85]').click()
  await done(page, 2)
  agreement((await snapshot(page)).volumeResult.stats, extendedReference.fin85, 'rigid CFD')
  await page.locator('[data-elastic-toggle=flex85]').click()
  await done(page, 3)
  agreement(
    (await snapshot(page)).volumeResult.stats,
    extendedReference.flex85,
    'replay static FSI',
  )
})

test('V15 wingbox · six matched solutions, section cuts, element IDs and downloads', async ({
  page,
}) => {
  test.setTimeout(180000)
  await page.goto('./examples/?lang=en&study=wingbox')
  const card = page.locator('[data-research=wingbox]')
  const pic = card.locator('canvas')
  await expect(card).toBeInViewport()
  await expect(pic).toHaveAttribute('data-drawn', wing.gvw.nonlinear.sha256, { timeout: 60000 })
  const painted = () =>
    pic.evaluate((node: HTMLCanvasElement) => {
      const ctx = node.getContext('2d')!
      const image = ctx.getImageData(0, 0, node.width, node.height)
      let n = 0,
        total = 0
      for (let i = 0; i < image.data.length; i += 4) {
        if (image.data[i + 3] > 0) n++
        total += image.data[i] + image.data[i + 1]
      }
      return n > 3000 ? total : 0
    })
  const first = await painted()
  expect(first).toBeGreaterThan(0)
  await pic.focus()
  await pic.press('ArrowLeft')
  await expect.poll(painted).not.toBe(first)
  await pic.press('Home')
  await expect.poll(painted).toBe(first)
  await card.locator('[data-wb-field]').selectOption('beam')
  await expect(card.locator('.wb-key')).toContainText('P99')
  await expect.poll(painted).not.toBe(first)
  const input = card.locator('input[name=eid]')
  await input.fill('9524')
  await input.press('Enter')
  await expect(card.locator('[data-wb-pick]')).toContainText('Skins · EID 9524')
  await expect(card.locator('[data-wb-field]')).toHaveValue('shell')
  await input.fill('1558172')
  await input.press('Enter')
  await expect(card.locator('[data-wb-pick]')).toContainText('Stringers · EID 1558172')
  await expect(card.locator('[data-wb-field]')).toHaveValue('beam')
  await input.fill('1111111111')
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('')
  await input.press('Enter')
  await card.locator('[data-wb-field]').selectOption('energy')
  await card.locator('[data-wb-scale]').selectOption('0')
  await expect.poll(painted).toBeGreaterThan(0)
  for (const load of ['gvw', 'normal', 'viscous'] as const) {
    await card.locator('[data-wb-load]').selectOption(load)
    for (const law of ['linear', 'nonlinear'] as const) {
      await card.locator('[data-wb-law=' + law + ']').click()
      const info = wing[load][law]
      await expect(pic).toHaveAttribute('data-drawn', info.sha256, { timeout: 50000 })
      await expect(card.locator('[data-wb-max]')).toContainText(
        String(Number((info.maxDispM * 1000).toPrecision(4))),
      )
      expect(await painted()).toBeGreaterThan(0)
    }
  }
  const table = (await download(page, '.wb-info .ex-research-files button'))
    .toString('utf8')
    .trim()
    .split('\n')
  expect(table.length).toBe(35490)
  expect(table[0]).toContain('beam_axial_MPa')
  expect(table.find((row) => row.startsWith('1558172,'))).toMatch(/,stringers,.*,,[-.0-9e+]+$/)
  const raw = await download(page, '.wb-info a[href$=".vtk"]')
  expect(createHash('sha256').update(raw).digest('hex')).toBe(wing.viscous.nonlinear.sha256)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('./examples/?lang=ja&study=wingbox&load=normal&field=component&law=linear')
  await expect(card).toBeInViewport()
  await expect(pic).toHaveAttribute('data-drawn', wing.normal.linear.sha256, { timeout: 50000 })
  await expect(card.locator('.wb-parts')).toContainText('リブ')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.locator('[data-study-back]').click()
  const coupled = page.locator('.ex-index').getByRole('button', { name: '連成解析' })
  await expect(coupled).toHaveAttribute('aria-expanded', 'false')
  await coupled.click()
  await expect(coupled).toHaveAttribute('aria-expanded', 'true')
  await page.locator('[data-study=elastic]').click()
  await expect(page.locator('[data-research=elastic]')).toBeFocused()
  await expect(page.locator('[data-research=elastic]')).toBeInViewport()
})

test('NTF 197 twist · recorded spread, station selection and independent stiffness', async ({
  page,
}) => {
  await page.goto('./examples/?study=tunnel&lang=en')
  const card = page.locator('[data-research=tunnel]')
  await expect(card).toBeInViewport()
  const predicted = card.locator('[data-twist-prediction]')
  const measured = card.locator('[data-twist-measured]')
  await expect(measured).toHaveText('-0.909°')
  await expect(predicted).toHaveText('-1.139°')
  await expect(card.locator('[data-twist-rmse]')).toHaveText('0.140°')
  await card.locator('[data-twist-ei]').fill('80')
  await card.locator('[data-twist-gj]').fill('120')
  const row = comparisons.twist[5]
  const adjusted = row.calculatedDeg + 0.25 * row.bendingDeg + row.torsionDeg * (1 / 1.2 - 1)
  await expect(predicted).toHaveText(adjusted.toFixed(3) + '°')
  await expect(measured).toHaveText('-0.909°')
  await card.locator('.ntf-reset button').click()
  await expect(predicted).toHaveText('-1.139°')
  await card.locator('[data-twist-case]').selectOption('tail-87')
  await expect(card.locator('.ntf-span')).toContainText('single run')
  await card.locator('[data-twist-station]').selectOption('0')
  await expect(measured).toHaveText('0.000°')
  await expect(predicted).toHaveText('0.000°')
  const raw = (await download(page, '[data-research=tunnel] a[download][href$=".csv"]')).toString(
    'utf8',
  )
  expect(raw.trim().split('\n')).toHaveLength(31)
})

test('export current design for local SU2 coupling without trusting filenames', async ({
  page,
}) => {
  await open(page, 'bwb', 'en')
  await page.locator('[data-volume-mode=coupled]').click()
  await field(page, 'youngGpa').fill('0.7')
  await field(page, 'angle').fill('5')
  await field(page, 'sideslip').fill('0')
  const section = page.locator('[data-coupling]')
  await section.locator('summary').click()
  const mach = section.getByRole('combobox', { name: /Mach number/ })
  const solver = section.getByRole('combobox', { name: /Flow solver/ })
  await expect(solver).toHaveValue('su2')
  await mach.selectOption('0.85')
  await expect(section.locator('code')).toHaveText(
    /^python -m (iaea|aircraftplot)\.creative\.volume\.coupling run --read design.json --mach 0.85 --solver SU2_CFD$/,
  )
  await solver.selectOption('local')
  await expect(section.locator('[data-coupling-command]')).toHaveText(
    /^python -m (iaea|aircraftplot)\.creative\.volume\.coupling run --read design.json --mach 0.85 --browser$/,
  )
  await expect(mach).toHaveValue('0.85')
  await mach.selectOption('0.35')
  await solver.selectOption('su2')
  await expect(section.locator('[data-coupling-command]')).toContainText(
    '--mach 0.35 --solver SU2_CFD',
  )
  const saved = JSON.parse((await download(page, '[data-coupling-download]')).toString('utf8'))
  expect(saved).toMatchObject({
    schema: 'aero-design/1',
    id: 'bwb',
    volume: {
      settings: {
        angle: 5,
        sideslip: 0,
        youngGpa: 0.7,
        mode: 'coupled',
      },
    },
  })
  expect(saved.volumeResult).toBeUndefined()
  await expect(section).toBeVisible()
  await page.locator('[data-volume-mode=flow]').click()
  await expect(section).toHaveCount(0)
})

test('BWB from custom static coupling opens checked wall and flow', async ({ page }) => {
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=bwb35&plot=movement')
  await done(page)
  await expect(page.locator('[data-elastic-check]')).toContainText('BWB')
  await expect(page.locator('[data-elastic-check] tbody tr')).toHaveCount(3)
  const data = await snapshot(page)
  agreement(data.volumeResult.stats, extendedReference.bwb35, 'BWB custom FSI')
  expect(data.pressure.mach).toBe(0.35)
  expect(data.volume.settings.youngGpa).toBe(0.7)
  await expect(page.locator('.vl-cross')).toHaveAttribute('href', /case=bwb35/)
  await page.locator('[data-plot-tab=section]').click()
  await expect(
    page.locator('[data-cfd-slice=ready] canvas,canvas[data-cfd-slice=ready]').first(),
  ).toBeVisible({ timeout: 60000 })
})

test('local Euler flow, sections, VTK, wall pressure and nonlinear TET4 run in the browser', async ({
  page,
}) => {
  test.setTimeout(190000)
  await page.goto('./?creative=bwb&lang=en&show=volume&case=euler&body=body')
  await expect(page.locator('canvas[data-euler-plot=body]')).toBeVisible({ timeout: 60000 })
  await expect(page.locator('[data-euler-field=mach]')).toHaveValue('0.35')
  await page.locator('[data-euler-run]').click()
  await expect(page.locator('[data-euler-finished=ok]')).toBeVisible({ timeout: 90000 })
  await page.locator('[data-euler-view=speed]').click()
  await expect(page.locator('canvas[data-euler-plot=speed]')).toBeVisible()
  await page.locator('[data-euler-view=section]').click()
  await expect(page.locator('canvas[data-euler-plot=section]')).toBeVisible()
  const data = JSON.parse((await download(page, '[data-euler-pressure]')).toString())
  expect(data.pressure.solver).toBe('Euler 3D')
  expect(data.pressure.method).toBe('roe-mirror')
  expect(data.pressure.momentumError).toBeLessThan(1e-5)
  expect(data.pressure.pressureGap).toBe(0)
  expect(data.pressure.cp).toHaveLength(10284 * 3)
  const flow = await download(page, '[data-euler-vtk]')
  expect(flow.toString('ascii', 0, 145)).toContain('POINTS 12348 float')
  expect(createHash('sha256').update(flow).digest('hex')).toBe(
    'de23f73119234b8a18efe22b309b53c5822f4c8b58a41c04a6018e71309e1e0b',
  )
  const csv = (await download(page, '[data-euler-csv]')).toString('utf-8').trim().split(/\r?\n/)
  expect(csv.length).toBe(data.pressure.iterations + 1)
  await page.locator('[data-euler-transfer]').click()
  await done(page)
  const s = await snapshot(page)
  expect(s.volume.settings.pressureGrid).toBe('tet4')
  expect(s.volume.settings.law).toBe('neo')
  expect(s.volumeResult.stats.meanLift).toBeCloseTo(0.42795815, 5)
  expect(s.volumeResult.stats.meanDrag).toBeCloseTo(0.22381624, 5)
  expect(s.volumeResult.stats.maxDispMm).toBeCloseTo(3.31221, 4)
  await expect(page.locator('[data-flow-state=external]')).toContainText('Euler 3D')
})

test('interactive Euler checks inputs and discards cancelled flow', async ({ page }) => {
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=euler&body=fin&method=limited')
  await expect(page.locator('canvas[data-euler-plot=body]')).toBeVisible({ timeout: 60000 })
  await expect(page.locator('[data-euler-scheme]')).toHaveValue('limited')
  const run = page.locator('[data-euler-run]')
  const m = page.locator('[data-euler-field=mach]')
  await m.fill('1.3')
  await expect(run).toBeDisabled()
  await m.fill('0.82')
  await run.click()
  await page.locator('[data-euler-stop]').click()
  await expect(page.locator('[data-euler-transfer]')).toHaveCount(0)
  await expect(page.locator('[data-euler-run]')).toBeEnabled()
  await page.locator('[data-euler-files]').setInputFiles({
    name: 'wrong.eg3',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('bad'),
  })
  await expect(page.locator('.el-bad')).toContainText('EG3')
  await expect(run).toBeDisabled()
  await page.locator('[data-euler-grid=body]').click()
  await expect(run).toBeEnabled()
})

test('browser static loop moves fluid tetrahedra and transfers converged nonlinear loads', async ({
  page,
}) => {
  test.setTimeout(260000)
  await page.goto('./?creative=bwb&show=volume&case=euler&body=body&lang=ja')
  await page.locator('[data-euler-run]').click({ timeout: 60000 })
  await page.locator('[data-outer-run]').click({ timeout: 90000 })
  await expect(page.locator('[data-outer=settled],.el-bad').first()).toBeVisible({
    timeout: 170000,
  })
  await expect(page.locator('.el-bad')).toHaveCount(0)
  await expect(page.locator('[data-outer=settled]')).toBeVisible()
  const audit = JSON.parse((await download(page, '[data-outer-audit]')).toString())
  expect(audit.settled).toBe(true)
  const last = audit.steps.at(-1)
  expect(audit.steps).toHaveLength(3)
  expect(last.cl).toBeCloseTo(0.42765253, 6)
  expect(last.maxDispMm).toBeCloseTo(3.30575455, 5)
  expect(last.gapMm).toBeLessThanOrEqual(0.05)
  expect(last.relativeL2).toBeLessThanOrEqual(0.0001)
  expect(last.forceError).toBeLessThanOrEqual(1e-9)
  expect(last.gridSHA256).not.toBe(audit.gridSHA256)
  expect(last.harmonicResidual).toBeLessThanOrEqual(2e-9)
  expect(last.minFluidJ).toBeGreaterThan(0.2)
  expect(last.deltaCL).toBeLessThanOrEqual(1e-5)
  const trace = (await download(page, '[data-outer-csv]')).toString('utf8').trim().split(/\r?\n/)
  expect(trace).toHaveLength(audit.steps.length + 1)
  await page.locator('[data-euler-transfer]').click()
  await done(page)
  const s = await snapshot(page)
  expect(s.pressure.motionM.length).toBeGreaterThan(0)
  expect(s.volumeResult.stats.maxDispMm).toBeCloseTo(last.maxDispMm, 5)
  expect(s.volumeResult.stats.meanLift).toBeCloseTo(last.cl, 5)
})

test('cancelling a coupled run restores only the original settled wall', async ({ page }) => {
  test.setTimeout(150000)
  await page.goto('./?creative=bwb&show=volume&case=euler&body=body&lang=en')
  await page.locator('[data-euler-run]').click({ timeout: 60000 })
  const start = page.locator('[data-outer-run]')
  await expect(start).toBeEnabled({ timeout: 90000 })
  await start.click()
  await expect(page.locator('[data-euler-transfer]')).toHaveCount(0)
  await page.locator('[data-outer-stop]').click()
  await expect(start).toBeEnabled()
  await expect(page.locator('.el-bad')).toContainText('stopped')
  const initial = JSON.parse((await download(page, '[data-euler-pressure]')).toString())
  expect(initial.pressure.motionM).toBeUndefined()
  await page.locator('[data-euler-field=angle]').fill('4')
  await expect(start).toBeDisabled()
  await expect(page.locator('[data-euler-transfer]')).toBeDisabled()
  await expect(page.locator('[data-euler-pressure]')).toBeDisabled()
})

// Opt in on machines with enough time for five full-span Euler and TET4 solves.
if (process.env.FULL_CFD === '1')
  test('full-span WBNPTV browser equilibrium', async ({ page }) => {
    test.setTimeout(1800000)
    await page.goto('./?creative=bwb&show=volume&case=euler&body=fin&lang=ja')
    await page.locator('[data-euler-run]').click({ timeout: 90000 })
    await page.locator('[data-outer-run]').click({ timeout: 360000 })
    await expect(page.locator('[data-outer=settled],.el-bad').first()).toBeVisible({
      timeout: 1400000,
    })
    await expect(page.locator('[data-outer=settled]')).toBeVisible()
    const audit = JSON.parse((await download(page, '[data-outer-audit]')).toString())
    expect(audit.steps).toHaveLength(5)
    const last = audit.steps.at(-1)
    expect(last.cl).toBeCloseTo(0.317396149, 6)
    expect(last.cd).toBeCloseTo(0.162269332, 6)
    expect(last.maxDispMm).toBeCloseTo(160.19027658, 4)
    expect(last.maxMisesMPa).toBeCloseTo(41.754273, 4)
    expect(last.gapMm).toBeLessThan(0.015)
    expect(last.forceError).toBeLessThanOrEqual(1e-9)
    await page.locator('[data-euler-transfer]').click()
    await done(page)
    const s = await snapshot(page)
    expect(s.volumeResult.stats.maxDispMm).toBeCloseTo(last.maxDispMm, 4)
    expect(s.volumeResult.stats.meanLift).toBeCloseTo(last.cl, 5)
  })

test('Euler examples link each airframe, scheme and incidence to the solver', async ({ page }) => {
  await page.goto('./examples/?lang=ja&study=euler')
  const card = page.locator('[data-research=euler]')
  await expect(card).toBeInViewport({ timeout: 60000 })
  const link = card.locator('[data-example-euler]')
  await expect(link).toHaveAttribute('href', /body=fin&method=mirror/)
  await expect(card.locator('[data-euler-compare-result]')).toContainText('175.685')
  await card.locator('[data-euler-metric]').selectOption('cpRms')
  await expect(card.locator('.ex-drag-track')).toHaveCount(3)
  await card.locator('[data-choose-euler=projected]').click()
  await expect(card).toContainText('ΔC')
  await card.locator('[data-compare-euler]').selectOption('6')
  await expect(link).toHaveAttribute('href', /sideslip=-3/)
  const raw = (await download(page, '[data-research=euler] a[href$="su2.csv"]'))
    .toString()
    .trim()
    .split(/\r?\n/)
  expect(raw).toHaveLength(22)
  await link.click()
  await expect(page.locator('[data-euler-field=sideslip]')).toHaveValue('-3')
  await expect(page.locator('[data-euler-scheme]')).toHaveValue('projected')
})

test('custom Euler grid requires the same wall and TET before two-way coupling', async ({
  page,
}) => {
  test.setTimeout(150000)
  await page.goto('./?creative=bwb&show=volume&case=euler&body=body&lang=ja')
  const files = page.locator('[data-euler-files]')
  const input = ['euler/body.eg3', 'su2/loads.stl', 'su2/loads.tet'].map(
    (k) => '../examples/volume/' + k,
  )
  const run = page.locator('[data-euler-run]')
  await files.setInputFiles([input[0], input[1], '../examples/volume/custom/loads.tet'])
  await expect(page.locator('.el-bad')).toBeVisible()
  await expect(run).toBeDisabled()
  await files.setInputFiles(input)
  await expect(run).toBeEnabled({ timeout: 60000 })
  await page.locator('[data-euler-scheme]').selectOption('projected')
  await run.click()
  await expect(page.locator('[data-euler-finished=ok]')).toBeVisible({ timeout: 90000 })
  await expect(page.locator('[data-euler-gap]')).toContainText('0.244')
  await expect(page.locator('[data-outer-run]')).toBeEnabled()
  const model = JSON.parse((await download(page, '[data-euler-pressure]')).toString())
  expect(model.pressure.method).toBe('roe-projected')
  expect(model.pressure.pressureGap).toBeGreaterThan(0.2)
  expect(model.tetraSha256).toBe(
    createHash('sha256')
      .update(await readFile(input[2]))
      .digest('hex'),
  )
})

test('finite-strain material chart opens the selected nonlinear load cycle', async ({ page }) => {
  test.setTimeout(150000)
  await page.goto('./examples/?lang=ja&study=material')
  const block = page.locator('[data-research=material]')
  await expect(block).toBeInViewport({ timeout: 60000 })
  await expect(block.locator('[data-cycle-values]')).toContainText('784.56 mm')
  await block.locator('[data-cycle-step]').fill('8')
  await expect(block.locator('[data-cycle-values]')).toContainText('1246.50 mm')
  await block.locator('[data-cycle-g="3"]').click()
  await expect(block.locator('[data-cycle-values]')).toContainText('658.31 mm')
  await expect(block.locator('[data-example-cycle]')).toHaveAttribute('href', /cycleLoad=3/)
  const raw = await download(page, '[data-research=material] a[href$="cycles.csv"]')
  expect(raw.toString().trim().split(/\r?\n/)).toHaveLength(19)
  await block.locator('[data-example-cycle]').click()
  await done(page)
  const data = await snapshot(page)
  expect(data.volume.settings.law).toBe('finiteJ2')
  expect(data.volume.settings.steps).toBe(8)
  expect(data.volume.settings.gLoad).toBe(3)
  expect(data.volumeResult.stats.atLoadMm).toBeCloseTo(658.305585, 4)
  expect(data.volumeResult.stats.maxDispMm).toBeCloseTo(309.001759, 4)
  await expect(page.locator('.vl-view canvas')).toHaveAttribute('data-drawn', 'plastic')
  await expect(page.locator('[data-plastic-curve]')).toBeVisible()
})

test('free Euler wall carries inertia, paired payload and membrane through each iteration and FEM replay', async ({
  page,
}, info) => {
  test.setTimeout(300000)
  const mode = {
    support: 'inertia',
    inertiaKg: 6000,
    skinThicknessMm: 0.4,
    payloadKg: 100,
    payloadLayout: 'pair',
    payloadYPct: 25,
    payloadRadiusPct: 20,
  }
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
  )
  await page.goto(
    './?creative=bwb&show=volume&case=euler&body=body&lang=ja&angle=6&sideslip=3&couple=' +
      encodeURIComponent(JSON.stringify(mode)),
  )
  await page.locator('[data-euler-run]').click({ timeout: 60000 })
  const start = page.locator('[data-outer-run]')
  await expect(start).toBeEnabled({ timeout: 90000 })
  const input = (k: string) => page.locator('[data-couple-field=' + k + ']')
  await expect(page.locator('[data-couple-support]')).toHaveValue('inertia')
  await expect(page.locator('[data-couple-layout]')).toHaveValue('pair')
  await expect(input('inertiaKg')).toHaveValue('6000')
  const original = JSON.parse((await download(page, '[data-euler-pressure]')).toString())
  expect(original.pressure.motionM).toBeUndefined()
  expect(original.volume.settings).toMatchObject(mode)
  await input('inertiaKg').fill('100')
  await expect(start).toBeDisabled()
  await expect(page.locator('[data-euler-share]')).toBeDisabled()
  await expect(page.locator('[data-euler-transfer]')).toBeDisabled()
  await expect(page.locator('[data-euler-pressure]')).toBeDisabled()
  await input('inertiaKg').fill('120')
  await start.click()
  await expect(page.locator('.el-bad')).toContainText('外板', { timeout: 60000 })
  await expect(page.locator('[data-outer-audit]')).toHaveCount(0)
  await input('inertiaKg').fill('6000')
  await page.locator('[data-euler-share]').click()
  const link = new URL(await page.locator('[data-euler-lab] input[readonly]').inputValue())
  expect(JSON.parse(link.searchParams.get('couple')!)).toMatchObject(mode)
  await start.click()
  await expect(page.locator('[data-outer=settled],.el-bad').first()).toBeVisible({
    timeout: 170000,
  })
  await expect(page.locator('.el-bad')).toHaveCount(0)
  await expect(page.locator('[data-outer-frame]')).toContainText('6000.00')
  await expect(page.locator('[data-outer-skin]')).toContainText('63.00')
  const audit = JSON.parse((await download(page, '[data-outer-audit]')).toString())
  expect(audit.structure).toMatchObject(mode)
  expect(audit).not.toHaveProperty('clampPct')
  expect(audit.steps).toHaveLength(3)
  const end = audit.steps.at(-1)
  expect(end.cl).toBeCloseTo(0.42782184906, 6)
  expect(end.maxDispMm).toBeCloseTo(2.77944829788, 5)
  expect(end.alphaY).toBeCloseTo(-2.364161232, 5)
  expect(end.minFluidJ).toBeGreaterThan(0.99)
  for (const a of audit.steps) {
    expect(a.inertialMassKg).toBeCloseTo(6000, 7)
    expect(a.skinMassKg + a.coreMassKg + a.payloadKg).toBeCloseTo(6000, 6)
    expect(Math.max(a.balanceN, a.balanceNm)).toBeLessThan(1e-5)
    expect(a.forceError).toBeLessThan(1e-9)
  }
  const record = JSON.parse((await download(page, '[data-euler-pressure]')).toString())
  expect(record.volume.settings).toMatchObject(mode)
  if (process.env.SAVE_PANELS === '1') {
    await page.locator('[data-outer-frame]').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('free-wall.png') })
  }
  await page.locator('[data-euler-transfer]').click()
  await done(page)
  const s = await snapshot(page)
  expect(s.volume.settings).toMatchObject(mode)
  expect(s.volumeResult.stats.fixedNodes).toBe(0)
  expect(s.volumeResult.stats.maxDispMm).toBeCloseTo(end.maxDispMm, 5)
  expect(s.volumeResult.stats.skinMisesMPa).toBeCloseTo(end.skinMisesMPa, 5)
})

test('invalid coupled settings warn before solving and never override the wall or material law', async ({
  page,
}) => {
  test.setTimeout(90000)
  const query = './?creative=box&show=volume&case=euler&body=body&lang=en&couple='
  for (const params of [
    { law: 'linear', support: 'inertia' },
    { payloadLayout: 'both' },
    { inertiaKg: 5, payloadKg: 10, support: 'inertia' },
    { youngGpa: -1 },
  ]) {
    await page.goto(query + encodeURIComponent(JSON.stringify(params)))
    await expect(page.locator('[data-coupling-warning]')).toContainText('Invalid structural link')
    await expect(page.locator('[data-euler-run]')).toBeEnabled({ timeout: 45000 })
  }
  await page.locator('[data-euler-grid=bwb]').click()
  await expect(page.locator('[data-coupling-warning]')).toHaveCount(0)
})
