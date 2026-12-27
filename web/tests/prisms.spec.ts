import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

async function save(page: Page) {
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-save-rans]').click(),
  ])
  expect(zip.suggestedFilename()).toEqual('rans.zip')
  const data = await readFile(await zip.path())
  const files: Record<string, Buffer> = {}
  let offset = 0
  while (data.readUInt32LE(offset) === 0x04034b50) {
    const len = data.readUInt32LE(offset + 18)
    const end = offset + 30 + data.readUInt16LE(offset + 26)
    const name = data.toString('ascii', offset + 30, end)
    files[name] = data.subarray(end, end + len)
    offset = end + len
  }
  expect(data.readUInt32LE(offset)).toBe(0x02014b50)
  expect(data.readUInt32LE(data.length - 22)).toBe(0x06054b50)
  expect(Object.keys(files).sort()).toEqual(['body.eg3', 'job.json', 'loads.tet'])
  const job = JSON.parse(files['job.json'].toString())
  expect(job.schema).toBe('aero-prism/1')
  expect(createHash('sha256').update(files['body.eg3']).digest('hex')).toBe(job.gridSHA256)
  expect(createHash('sha256').update(files['loads.tet']).digest('hex')).toBe(job.tetraSHA256)
  expect(files['loads.tet'].subarray(8, 40).toString('hex')).toBe(job.stlSHA256)
  return { job, zip }
}

test('design to a viscous flow job with a checked wall and editable layers', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=euler&body=design&grid=24')
  await page.locator('[data-rans-panel] summary').click()
  await expect(page.locator('[data-rans-preview]')).toContainText('127,094')
  await expect(page.locator('[data-rans-command]')).toContainText(
    '.creative.volume.hybrid couple rans.zip',
  )
  const { job, zip } = await save(page)
  expect(job.gridSHA256).toBe('d4c85aa0a54fad09a14f1639e4f5d215724af9ea55f9c03b3a8714823b6e2c69')
  expect(job.conditions).toMatchObject({
    reynolds: 5000000,
    temperature: 288.15,
    mach: 0.35,
    layers: 16,
    growth: 1.48,
  })
  expect(job.conditions.firstM).toBeCloseTo(0.000077576017939, 12)
  if (process.env.SAVE_PANELS) {
    await zip.saveAs(info.outputPath('bwb24.zip'))
    await page.locator('[data-rans-panel]').screenshot({ path: info.outputPath('panel.png') })
  }
  const goal = page.locator('[data-rans-goal]')
  await goal.selectOption('weight')
  const command = page.locator('[data-rans-command]')
  await expect(page.locator('[data-goal-invalid]')).toContainText('動圧')
  await expect(page.locator('[data-save-rans]')).toBeDisabled()
  await goal.selectOption('cl')
  await expect(command).toContainText('hybrid lift rans.zip')
  await expect(command).toContainText('--updates 6')
  await expect(command).not.toContainText('--mass-kg')
  await page.locator('[data-target-cl]').fill('0.21')
  await page.locator('[data-rans-low]').fill('5')
  await expect(page.locator('[data-goal-invalid]')).toBeVisible()
  await expect(page.locator('[data-save-rans]')).toBeDisabled()
  await page.locator('[data-rans-low]').fill('2')
  await expect(command).toContainText('--target 0.21 --lower 2 --upper 5')
  await page.locator('[data-rans-couple]').uncheck()
  await expect(command).not.toContainText('--updates')
  await goal.selectOption('angle')
  await expect(page.locator('[data-rans-command]')).toContainText('hybrid run rans.zip')
  await page.locator('[data-prism-input=layers]').fill('33')
  await expect(page.locator('[data-save-rans]')).toBeDisabled()
  await page.locator('[data-prism-input=layers]').fill('10')
  await page.locator('[data-prism-input=firstM]').fill('20')
  expect((await save(page)).job.conditions).toMatchObject({ layers: 10, firstM: 0.00002 })
  await page.setViewportSize({ width: 390, height: 820 })
  await expect(page.locator('[data-save-rans]')).toBeVisible()
  expect(
    await page.locator('[data-rans-panel]').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThan(2)
  if (process.env.SAVE_PANELS)
    await page.locator('[data-rans-panel]').screenshot({ path: info.outputPath('mobile.png') })
})
if (process.env.EXPORT_SA_JOBS)
  test('export the public comparison inputs', async ({ page }, info) => {
    test.setTimeout(240000)
    for (const [key, body, level] of [
      ['bwb', 'design', 32],
      ['box', 'design', 24],
      ['box', 'design', 32],
      ['oa-a320', 'design', 24],
      ['oa-a320', 'design', 32],
      ['bwb', 'body', 0],
      ['bwb', 'fin', 0],
      ['bwb', 'bwb', 0],
    ] as const) {
      await page.goto(
        './?creative=' +
          key +
          '&lang=en&show=volume&case=euler&body=' +
          body +
          (level ? '&grid=' + level : ''),
      )
      await page.locator('[data-rans-panel] summary').click()
      const { zip } = await save(page)
      await zip.saveAs(info.outputPath((level ? key + level : body) + '.zip'))
    }
  })

async function downloadFile(page: Page, selector: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  return readFile(await file.path())
}
async function ready(page: Page, serial = 1) {
  const state = page.locator('[data-volume-ready="' + serial + '"],[data-volume-error]').first()
  await expect(state).toBeAttached({ timeout: 100000 })
  await expect(page.locator('[data-volume-error]')).toHaveCount(0)
}
async function slice(page: Page) {
  const canvas = page.locator('[data-cfd-slice]')
  await expect(canvas).toHaveAttribute('data-cfd-slice', 'ready', { timeout: 60000 })
  await expect(canvas.locator('canvas')).toHaveAttribute('data-drawn', 'speed')
  await page.locator('[data-slice-grid]').click()
  await expect(page.locator('[data-slice-grid]')).toHaveAttribute('aria-pressed', 'true')
}

test('explore a RANS wall, recover the mixed VTK and replay all three load models', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const id = 'sa-bwb24-fixed'
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('./examples/?lang=ja&study=prisms&run=' + id)
  const card = page.locator('[data-research=prisms]')
  await expect(card).toBeInViewport({ timeout: 30000 })
  await expect(card.locator('[data-wall-ready="' + id + '"]')).toBeVisible({ timeout: 30000 })
  for (const k of ['pressure', 'friction', 'yplus', 'movement']) {
    await card.locator('[data-sa-view=' + k + ']').click()
    await expect(card.locator('[data-sa-view=' + k + ']')).toHaveAttribute('aria-pressed', 'true')
  }
  await card.locator('canvas').press('ArrowLeft')
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('study.png') })
  await page.setViewportSize({ width: 390, height: 832 })
  await expect(card.locator('[data-sa-study]')).toBeVisible()
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('study-phone.png') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await card.locator('[data-sa-open=mach]').click()
  await ready(page)
  await slice(page)
  await expect(page.locator('[data-cfd-station]')).not.toContainText('ナセル')
  await expect(page.locator('[data-viscous-check]')).toContainText('PRISM6')
  await page.locator('[data-external-history] summary').click()
  await page.locator('[data-trace-metric]').selectOption('nu')
  const history = (await downloadFile(page, '[data-trace-save]')).toString().trim().split(/\r?\n/)
  const meta = JSON.parse(
    (await readFile('../examples/volume/prisms/' + id + '/flow.fields.json')).toString(),
  )
  const file = await downloadFile(page, '[data-external-flow]')
  expect(createHash('sha256').update(file).digest('hex')).toBe(meta.sha256)
  const facts = JSON.parse(
    (await readFile('../examples/volume/prisms/' + id + '/study.json')).toString(),
  )
  const data = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(data.pressure.schema).toBe('aero-viscous/1')
  expect(data.pressure.domain).toBe('full')
  expect(history.length).toBe(data.pressure.iterations + 1)
  expect(data.volumeResult.stats.meanDrag).toBeCloseTo(facts.parts.total.meanDrag, 8)
  expect(data.volumeResult.stats.maxDispMm).toBeCloseTo(facts.parts.total.maxDispMm, 5)
  const skin = (await downloadFile(page, '[data-vtk=skin]')).toString('latin1')
  expect(skin).toContain('reference_normal_viscous_N')
  await page.locator('[data-plot-tab=friction]').click()
  await expect(page.locator('canvas[data-drawn=friction]')).toBeVisible()
  await page.locator('[data-switch-load]').click()
  await ready(page, 2)
  const link = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(link.searchParams.get('case')).toBe(id)
  const pressure = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(pressure.volumeResult.stats.meanDrag).toBeCloseTo(facts.parts.pressure.meanDrag, 8)
  link.searchParams.set('fem', JSON.stringify({ wallLoad: 'shear' }))
  await page.goto('./' + link.search)
  await ready(page)
  const shear = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(shear.volume.settings.wallLoad).toBe('shear')
  expect(shear.volumeResult.stats.meanDrag).toBeCloseTo(facts.parts.shear.meanDrag, 8)
  expect(errors).toEqual([])
})

test('local prism sections require matching loads, solid, manifest and binary', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  await page.goto('./?creative=bwb&lang=en&show=volume&case=bwb')
  await ready(page)
  const folder = '../examples/volume/prisms/sa-bwb24-fixed/'
  const files = ['loads.stl', 'loads.json', 'loads.tet', 'flow.fields.json', 'flow.vtk.gz'].map(
    (name) => folder + name,
  )
  const input = page.locator('[data-stl-file]')
  await input.setInputFiles(files.slice(0, -1))
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '28')
  const damaged = await Promise.all(
    files.map(async (path) => ({
      name: path.split('/').at(-1)!,
      mimeType: 'application/octet-stream',
      buffer: await readFile(path),
    })),
  )
  damaged[4].buffer[360] ^= 1
  await input.setInputFiles(damaged)
  await expect(page.locator('[data-volume-error]')).toHaveAttribute('data-volume-error', '28')
  await input.setInputFiles(files)
  await ready(page, 2)
  await page.locator('[data-plot-tab=speed]').click()
  await slice(page)
  await expect(page.locator('[data-viscous-check]')).toHaveCount(0)
  if (process.env.SAVE_PANELS)
    await page.locator('.vl-figure').screenshot({ path: info.outputPath('local.png') })
})
test('full-span HEX8 crossflow recovers asymmetric lift and full-domain sections', async ({
  page,
}, info) => {
  test.setTimeout(160000)
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=sa-yaw&plot=mach')
  await ready(page)
  await slice(page)
  await expect(page.locator('[data-viscous-check]')).toContainText('HEX8')
  await expect(page.locator('[data-viscous-check]')).toContainText('0.3022791')
  await page.locator('[data-cfd-station]').selectOption('33')
  await expect(page.locator('.vl-mark')).toContainText('y = -')
  await page.locator('[data-cfd-station]').selectOption('67')
  await expect(page.locator('.vl-mark')).toContainText(/y = [1-9]/)
  const data = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(data.volumeResult.stats.maxDispMm).toBeCloseTo(19.743071, 4)
  expect(data.pressure.sideslip).toBe(3)
  if (process.env.SAVE_PANELS)
    await page.locator('[data-viscous-check]').screenshot({ path: info.outputPath('check.png') })
})

test('deformed wall, localized heat, stress and structure replay on a shared TET4 grid', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const id = 'sa-bwb24'
  const files = '../examples/volume/prisms/' + id + '/'
  const q = new URLSearchParams({
    creative: 'bwb',
    lang: 'ja',
    case: id,
    show: 'volume',
    plot: 'temperature',
    fem: JSON.stringify({ steps: 3, thermalLoad: 'station', heatKw: 45 }),
  })
  await page.goto('./?' + q)
  await ready(page)
  await expect(page.locator('canvas[data-drawn=temperature]')).toBeVisible()
  await expect(page.locator('[data-viscous-check]')).toContainText('静的連成')
  await expect(page.locator('[data-heat-balance]')).toContainText('45,000')
  const data = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(data.pressure.schema).toBe('aero-viscous-fsi/1')
  expect(data.pressure.motionM.length).toBe(data.pressure.normalViscous.length)
  const stats = data.volumeResult.stats
  expect(stats.maxC).toBeCloseTo(24.8707632, 5)
  expect(stats.maxDispMm).toBeCloseTo(4.5178724, 5)
  expect(stats.heatBalance).toBeLessThan(1e-7)
  expect(stats.minJ).toBeGreaterThan(0)
  const solid = (await downloadFile(page, '[data-vtk=solid]')).toString('latin1')
  const wall = (await downloadFile(page, '[data-vtk=skin]')).toString('latin1')
  for (const key of [
    'source_W',
    'rejected_W',
    'nodal_temperature_C',
    'steady_temperature_C',
    'cauchy_MPa',
  ])
    expect(solid).toContain(key)
  for (const key of [
    'rejected_W',
    'CFD_wall_displacement_m',
    'steady_temperature_C',
    'reference_normal_viscous_N',
  ])
    expect(wall).toContain(key)
  if (process.env.SAVE_PANELS)
    await page.locator('.vl-figure').screenshot({ path: info.outputPath('heat.png') })
  const cross = new URL((await page.locator('.vl-cross').getAttribute('href'))!)
  expect(JSON.parse(cross.searchParams.get('fem')!)).toMatchObject({
    thermalLoad: 'station',
    heatKw: 45,
  })
  await page.locator('[data-volume-choice=thermalLoad]').selectOption('off')
  await page.locator('[data-volume-run]').click()
  await ready(page, 2)
  const cold = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(cold.volumeResult.stats.maxDispMm).toBeCloseTo(3.8190323, 5)
  await expect(page.locator('[data-heat-balance]')).toHaveCount(0)
  const input = page.locator('[data-stl-file]')
  await input.setInputFiles(
    ['loads.stl', 'loads.json', 'loads.tet', 'flow.fields.json', 'flow.vtk.gz'].map(
      (name) => files + name,
    ),
  )
  await ready(page, 3)
  await page.locator('[data-plot-tab=speed]').click()
  await slice(page)
})

test('battery mission supplies matching flow state, mass and steady heat', async ({
  page,
}, info) => {
  await page.goto(
    './?creative=evlift&lang=ja&show=volume&case=euler&body=design&grid=24&flight=design&viscous=1',
  )
  const p = page.locator('[data-rans-panel]')
  await expect(p.locator('[data-design-cruise]')).toBeChecked()
  await expect(p.locator('[data-prism-input=reynolds]')).toHaveAttribute('readonly', '')
  await expect(p.locator('[data-rans-preview]')).toContainText('1742.19 Pa')
  await expect(p.locator('[data-pack-load]')).toContainText('141S × 81P')
  await expect(p.locator('[data-pack-leg]')).toHaveValue('1')
  const command = p.locator('[data-rans-command]')
  await p.locator('[data-rans-goal]').selectOption('weight')
  await expect(command).toContainText('hybrid lift rans.zip')
  await expect(command).toContainText('--mass-kg 3843')
  await expect(command).toContainText('--updates 6')
  await expect(p.locator('[data-performance-command]')).toContainText(
    'performance aircraft.json study mission --grid 24 --scale 8 --sweep',
  )
  const source = JSON.parse((await downloadFile(page, '[data-performance-design]')).toString())
  expect(source.schema).toBe('aero-design/1')
  expect(source.design.mass).toBe(3843)
  expect(source.id).toBe('evlift')
  await p.locator('[data-use-pack]').click()
  for (const expected of [
    'support=inertia',
    'inertiaKg=3843',
    'payloadKg=999.337',
    'thermalLoad=station',
    'heatKw=2.29353',
    'ambientC=3.11621',
  ]) {
    await expect(command).toContainText('--set ' + expected)
  }
  const { job, zip } = await save(page)
  expect(job.gridSHA256).toBe('09ffc9b272e7ba9ad20205756164097fbdcee5833f7ba17d6468fdf6d032d43f')
  expect(job.conditions.angle).toBe(5)
  expect(job.conditions.mach).toBeCloseTo(0.17506690609212677, 12)
  expect(job.conditions.reynolds).toBeCloseTo(4356170.219412363, 5)
  if (process.env.SAVE_PANELS) {
    await zip.saveAs(info.outputPath('evlift24.zip'))
    await p.screenshot({ path: info.outputPath('pack.png') })
  }
  await p.locator('[data-pack-leg]').selectOption('0')
  await expect(command).not.toContainText('heatKw')
  await p.locator('[data-use-pack]').click()
  await expect(command).toContainText('heatKw')
  await expect(command).not.toContainText('heatKw=2.29353')
  await p.locator('[data-design-cruise]').uncheck()
  await expect(p.locator('[data-prism-input=reynolds]')).toBeEditable()
})

test('compare heat sources and replay the finite plastic load cycle', async ({ page }, info) => {
  test.setTimeout(110000)
  await page.goto('./examples/?lang=ja&study=wallheat&run=pair')
  const card = page.locator('[data-research=wallheat]')
  await expect(card).toBeInViewport({ timeout: 30000 })
  await expect(card.locator('[data-wall-ready=pair]')).toBeVisible()
  await expect(card.locator('[data-heat-study]')).toHaveValue('pair')
  await expect(card.locator('[data-sa-view=temperature]')).toHaveAttribute('aria-pressed', 'true')
  await card.locator('[data-heat-select=center]').click()
  await expect(card.locator('[data-wall-ready=center]')).toBeVisible()
  await expect(card.locator('[data-heat-result=center]')).toContainText('0.54424 MPa')
  await card.locator('canvas').press('ArrowRight')
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('heats.png') })
  await card.locator('[data-heat-study]').selectOption('unload')
  await expect(card.locator('[data-wall-ready=unload]')).toBeVisible()
  await expect(card.locator('[data-heat-result=unload]')).toContainText('0.055499 mm')
  await card.locator('[data-sa-view=movement]').click()
  await expect(card.locator('canvas')).toHaveAttribute('aria-label', /mm/)
  const report = JSON.parse((await downloadFile(page, '[data-wall-heat-report]')).toString())
  expect(report.steps).toHaveLength(8)
  expect(report.steps[7].loadFactor).toBe(0)
  expect(report.verification.directSolveK).toBeLessThan(1e-6)
  await page.setViewportSize({ width: 390, height: 820 })
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('heat-phone.png') })
  await card.locator('[data-heat-open=stress]').click()
  await ready(page)
  await expect(page.locator('canvas[data-drawn=plastic]')).toBeVisible()
  const stats = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString()).volumeResult
    .stats
  for (const name of ['maxDispMm', 'maxMisesMPa', 'maxC', 'dissipatedJ', 'maxPlasticPct'])
    expect(stats[name]).toBeCloseTo(report.values[name], 6)
})

test('transient pack and airframe heat, all four legs, VTK and reporting', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./?creative=evlift&show=engineering&module=battery&lang=ja&flightheat=1')
  const block = page.locator('[data-flight-heat]')
  const wait = async () => {
    await expect(block.locator('[data-flight-ready],[role=alert]').first()).toBeAttached({
      timeout: 45000,
    })
    await expect(block.locator('[role=alert]')).toHaveCount(0)
  }
  await wait()
  await expect(block.locator('[data-flight-ready]')).toHaveAttribute('data-flight-ready', '371')
  await expect(block.locator('[data-flight-peak]')).toContainText('28.155')
  await expect(block.locator('[data-flight-map="6"]')).toBeVisible()
  if (process.env.SAVE_PANELS) await block.screenshot({ path: info.outputPath('cycle.png') })
  await block.locator('[data-flight-leg="1"]').click()
  await expect(block.locator('[data-flight-map="245"]')).toBeVisible()
  const meta = JSON.parse((await downloadFile(page, '[data-flight-json]')).toString())
  expect(meta.trace).toHaveLength(372)
  expect(meta.trace[245].cellC).toBeCloseTo(24.901283, 5)
  expect(meta.trace[245].maxC).toBeCloseTo(20.821075, 5)
  expect(meta.trace[245].seconds).toBeCloseTo(1220.57142857, 4)
  expect(meta.trace.at(-1).cellC).toBeCloseTo(23.848107, 5)
  expect(meta.trace.at(-1).generatedJ / 3.6e6).toBeCloseTo(2.1853537574, 8)
  expect(meta.trace.at(-1).imbalanceJ).toBeLessThan(0.001)
  expect(meta.tetraSHA256).toBe('b8cd49d7e5d7d93440266c6ceeb2a0dcea279446d5438af639acbb5ace5406f0')
  expect(
    (await downloadFile(page, '[data-flight-csv]')).toString().trim().split(/\r?\n/),
  ).toHaveLength(373)
  const file = await downloadFile(page, '[data-flight-vtk]')
  expect(file.toString('latin1')).toContain('SCALARS temperature_C')
  if (process.env.SAVE_PANELS) {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(info.outputPath('leg1.vtk'), file)
  }
  await block.locator('[data-mission-heat-input=film]').fill('0')
  await expect(block.locator('[data-flight-ready]')).toHaveCount(0)
  await block.locator('[data-cycle-location] summary').click()
  await block.locator('[data-flight-layout]').selectOption('pair')
  await block.locator('[data-mission-heat-input=y]').fill('38')
  await block.locator('[data-run-flight]').click()
  await wait()
  const free = JSON.parse((await downloadFile(page, '[data-flight-json]')).toString()).trace.at(-1)
  expect(free.rejectedJ).toBeCloseTo(0, 8)
  expect(free.bodyStoredJ + free.cellStoredJ).toBeCloseTo(free.generatedJ, 2)
  await page.setViewportSize({ width: 390, height: 820 })
  expect(await block.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await block.screenshot({ path: info.outputPath('cycle-phone.png') })
  expect(errors).toEqual([])
})

test('mission comparison replays a selected cooling scenario', async ({ page }, info) => {
  test.setTimeout(90000)
  await page.goto('./examples/?lang=ja&study=flightheat&run=weak')
  const card = page.locator('[data-research=flightheat]')
  await expect(card).toBeInViewport({ timeout: 30000 })
  await expect(card.locator('[data-flight-answer=weak]')).toContainText('30.061')
  await expect(card.locator('[data-flight-answer=weak]')).toContainText('着陸')
  await expect(card.locator('[data-flight-sample]')).toContainText('30.061')
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('mission.png') })
  await card.locator('[data-flight-variant=base]').click()
  await expect(card.locator('[data-flight-sample]')).toContainText('28.155')
  await card.locator('[data-flight-time]').press('End')
  await expect(card.locator('[data-flight-sample]')).toContainText('23.848')
  const archive = await downloadFile(page, '[data-flight-archive]')
  for (const file of [
    'job.zip',
    'power.json',
    'time-steps.csv',
    'solid-004.vtk',
    'history.csv',
    'check.json',
  ])
    expect(archive.toString('latin1')).toContain(file)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await card.locator('[data-flight-case]').selectOption('aft')
  await expect(card.locator('[data-flight-answer=aft]')).toContainText('29.141')
  await card.locator('[data-replay-flight]').click()
  await expect(page.locator('[data-flight-ready]')).toHaveAttribute('data-flight-ready', '371', {
    timeout: 30000,
  })
  await expect(page.locator('[data-flight-peak]')).toContainText('29.141')
  await page.locator('[data-cycle-location] summary').click()
  await expect(page.locator('[data-mission-heat-input=x]')).toHaveValue('65')
})

test('transonic wing, nacelle and tail RANS field drives the fitted solid', async ({
  page,
}, info) => {
  test.setTimeout(220000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('./?creative=bwb&lang=ja&show=volume&case=sa-fin&plot=mach')
  await ready(page)
  await slice(page)
  const s = JSON.parse((await downloadFile(page, '[data-volume-json]')).toString())
  expect(s.pressure.cells).toBe(1219956)
  expect(s.pressure.iterations).toBe(3470)
  expect(s.pressure.logRho).toBeLessThanOrEqual(-9)
  const a = s.volumeResult.stats
  expect(a.solidCells).toBe(98065)
  expect(a.maxDispMm).toBeCloseTo(17.4279303, 4)
  expect(a.meanLift).toBeCloseTo(0.55144484, 6)
  expect(a.relative).toBeLessThan(1e-7)
  await page.locator('[data-plot-tab=friction]').click()
  await expect(page.locator('canvas[data-drawn=friction]')).toBeVisible()
  if (process.env.SAVE_PANELS) await page.screenshot({ path: info.outputPath('fin.png') })
  expect(errors).toEqual([])
})

test('catalog separates grid eligibility from simulated pack temperatures', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  await page.goto('./?creative=evlift&lang=ja&show=volume-data&survey=thermal')
  const count = page.locator('[data-batch-count]'),
    filter = page.locator('[data-batch-audit]')
  await expect(count).toHaveAttribute('data-batch-count', '77', { timeout: 30000 })
  await page.locator('[data-batch-search]').fill('evlift')
  await expect(page.locator('[data-batch-selected=evlift]')).toBeVisible()
  await expect(page.locator('[data-preflight-heat]')).toContainText('28.155')
  await expect(page.locator('[data-grid-job]')).toHaveAttribute('href', /flight=design/)
  await expect(page.locator('[data-grid-battery]')).toHaveAttribute('href', /flightheat=1/)
  await expect(page.locator('[data-grid-bdf]')).toContainText('BDF')
  await expect(page.locator('[data-grid-margin]')).toContainText('141S × 81P')
  await expect(page.locator('[data-cruise-study]')).toHaveAttribute(
    'data-cruise-study',
    'sa-evlift24',
  )
  await expect(page.locator('[data-grid-sweep]')).toContainText('30.061')
  await expect(page.locator('[data-sweep-open]')).toHaveAttribute(
    'href',
    /study=sizing&design=evlift/,
  )
  if (process.env.SAVE_PANELS) await page.screenshot({ path: info.outputPath('survey.png') })
  const list = await downloadFile(page, '[data-batch-export]')
  expect(list.toString()).toContain('survey_peakCellC')
  expect(list.toString()).toContain('margin_worstC')
  const zip = (await downloadFile(page, '[data-grid-archive]')).toString('latin1')
  for (const item of ['time-checks.csv', 'report.json', 'survey.csv']) expect(zip).toContain(item)
  await page.locator('[data-batch-search]').clear()
  for (const [k, n] of [
    ['ready', '4726'],
    ['outside', '7562'],
    ['battery', '104'],
    ['above', '13'],
    ['stopped', '0'],
  ]) {
    await filter.selectOption(k)
    await expect(count).toHaveAttribute('data-batch-count', n)
  }
  await filter.selectOption('outside')
  await page.locator('[data-batch-search]').fill('bwb')
  await expect(page.locator('[data-batch-selected=bwb] [data-grid-survey=outside]')).toContainText(
    'Reの範囲外',
  )
})

test('transfer a temperature snapshot into the cruise FEM, export both fields and reject another grid', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  await page.goto('./?creative=evlift&lang=ja&show=engineering&module=battery&flightheat=1')
  const area = page.locator('[data-flight-response]')
  await expect(area).toBeVisible({ timeout: 40000 })
  const choice = area.locator('[data-flight-wall]')
  await expect(choice).toHaveValue('sa-evlift24')
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 30000 })
  const meta = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  const path = '../examples/volume/prisms/transient/'
  const ref = JSON.parse((await readFile(path + 'response.json')).toString())
  expect(meta.stats.heatState).toBe('prescribed')
  expect(meta.tetraSHA256).toBe(ref.tetraSHA256)
  expect(meta.recipeSHA256).toBe(ref.recipeSHA256)
  for (const key of ['meanC', 'maxC', 'maxDispMm', 'maxMisesMPa', 'minJ', 'payloadKg'])
    expect(meta.stats[key]).toBeCloseTo(ref.stats[key], 6)
  for (const name of ['skin', 'solid']) {
    const bytes = await downloadFile(page, '[data-response-vtk=' + name + ']')
    expect(bytes.equals(await readFile(path + 'response-' + name + '.vtk'))).toBe(true)
    const vtk = bytes.toString('latin1')
    expect(vtk).toContain('temperature_C')
    expect(vtk).not.toContain('steady_temperature_C')
    expect(vtk).not.toContain('source_W')
    if (name === 'solid') expect(vtk).toContain('heat_flux_W_m2')
    if (process.env.SAVE_PANELS) {
      const { writeFile } = await import('node:fs/promises')
      await writeFile(info.outputPath('response-' + name + '.vtk'), bytes)
    }
  }
  await area.locator('[data-solid-plane] summary').click()
  await area.locator('[data-cut-field]').selectOption('temperature_C')
  await expect(area.locator('[data-cut-plane]')).toBeVisible()
  if (process.env.SAVE_PANELS) await area.screenshot({ path: info.outputPath('response.png') })
  await area.locator('[data-response-expansion]').selectOption('0')
  await expect(area.locator('[data-response-ready]')).toHaveCount(0)
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 30000 })
  const cold = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(cold.settings.alphaMicro).toBe(0)
  expect(Math.abs(cold.stats.maxDispMm - meta.stats.maxDispMm)).toBeGreaterThan(1)
  await choice.selectOption('local')
  await area
    .locator('[data-response-file]')
    .setInputFiles('../examples/volume/prisms/sa-bwb24/loads.json')
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[role=alert]')).toBeVisible({ timeout: 15000 })
  await expect(area.locator('[data-response-ready]')).toHaveCount(0)
  await area
    .locator('[data-response-file]')
    .setInputFiles('../examples/volume/prisms/sa-evlift24/loads.json')
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 30000 })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
})

test('replay the 14 segment X-57 load schedule, then change the pack', async ({ page }, info) => {
  test.setTimeout(140000)
  await page.goto('./examples/?lang=ja&study=x57&run=reference')
  const box = page.locator('[data-research=x57]')
  await expect(box.locator('[data-x57-case]')).toHaveValue('reference')
  await expect(box.locator('[data-x57-answer=reference]')).toContainText('31 °C')
  await box.locator('[data-x57-segment]').selectOption('4')
  await expect(box.locator('[data-x57-reading]')).toContainText('131.891')
  const link = await box.locator('[data-x57-replay]').getAttribute('href')
  expect(link).toContain('128x40')
  await box.locator('[data-x57-variant=soc20]').click()
  await expect(box.locator('[data-x57-answer=soc20]')).toContainText('29.48')
  await expect(page).toHaveURL(/run=soc20/)
  await expect(box.locator('[data-x57-replay]')).toHaveAttribute('href', /103x58/)
  const zip = await downloadFile(page, '[data-x57-zip]')
  expect(zip.subarray(0, 2).toString()).toBe('PK')
  if (process.env.SAVE_PANELS) await box.screenshot({ path: info.outputPath('x57.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await box.screenshot({ path: info.outputPath('x57-m.png') })
  await page.goto(new URL(link!, page.url()).href)
  const area = page.locator('[data-flight-heat]')
  await expect(area.locator('[data-active-pack]')).toContainText('128S × 40P', { timeout: 30000 })
  await expect(area.locator('[data-flight-ready="680"]')).toBeVisible({ timeout: 50000 })
  await expect(area.locator('[data-flight-peak]')).toContainText('31.004')
  await area.locator('[data-pack-choice] summary').click()
  await area.locator('[data-pack-series]').selectOption('103')
  const parallel = area.locator('[data-pack-parallel]')
  await parallel.fill('0')
  await expect(area.locator('[data-apply-pack]')).toBeDisabled()
  await parallel.fill('58')
  await area.locator('[data-apply-pack]').click()
  await expect(area.locator('[data-active-pack]')).toContainText('103S × 58P')
  await expect(area.locator('[data-flight-ready]')).toHaveCount(0)
  await area.locator('[data-run-flight]').click()
  await expect(area.locator('[data-flight-ready="680"]')).toBeVisible({ timeout: 50000 })
  await expect(area.locator('[data-flight-peak]')).toContainText(/29\.48/)
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await page.goto('./examples/?lang=en&study=x57&run=soc20')
  await page.locator('[data-x57-replay]').click()
  await expect(area.locator('[data-active-pack]')).toContainText('103S × 58P', { timeout: 30000 })
  await expect(area.locator('[data-flight-peak]')).toContainText(/29\.48/, { timeout: 50000 })
})

test('catalog sizing, the limited search and the first passing 3D battery count', async ({
  page,
}, info) => {
  test.setTimeout(240000)
  await page.goto('./?creative=quad&lang=ja&show=volume-data&survey=above&q=quad')
  const selected = page.locator('[data-batch-selected=quad]')
  await expect(selected.locator('[data-grid-sized="94"]')).toContainText('169S × 38P', {
    timeout: 30000,
  })
  await expect(selected.locator('[data-grid-sized-link]')).toHaveAttribute('href', /169x38/)
  const link = await selected.locator('[data-grid-sized-link]').getAttribute('href')
  const bytes = await downloadFile(page, '[data-grid-archive]')
  for (const entry of ['sizing.csv', 'sizing/quad.csv', 'sizing/new-electric.csv'])
    expect(bytes.toString('latin1')).toContain(entry)
  await page.goto(new URL(link!, page.url()).href)
  const area = page.locator('[data-flight-heat]')
  await expect(area.locator('[data-active-pack]')).toContainText('169S × 38P', { timeout: 30000 })
  await expect(area.locator('[data-flight-peak]')).toContainText('49.939', { timeout: 30000 })
  await page.goto('./?creative=w57163251&lang=en&show=engineering&module=battery')
  const panel = area.locator('[data-thermal-search]')
  await panel.locator('summary').click()
  const limit = panel.locator('[data-sizing-limit]')
  await limit.fill('1')
  await panel.locator('[data-run-sizing]').click()
  await expect(panel.locator('[data-sizing-state=incomplete]')).toContainText('unresolved', {
    timeout: 30000,
  })
  await expect(panel.locator('[data-use-sizing]')).toHaveCount(0)
  await limit.fill('8')
  await panel.locator('[data-run-sizing]').click()
  await expect(panel.locator('[data-sizing-state]')).not.toHaveAttribute(
    'data-sizing-state',
    'running',
    { timeout: 90000 },
  )
  await expect(panel.locator('[data-sizing-state=ok]')).toContainText('85S × 7P', {
    timeout: 5000,
  })
  await expect(panel.locator('[data-sizing-count="7"]')).toBeVisible()
  const raw = (await downloadFile(page, '[data-sizing-csv]'))
    .toString()
    .trim()
    .replaceAll('"', '')
    .split(/\r?\n/)
  const ref = (await readFile('../examples/volume/prisms/survey/sizing/w57163251.csv'))
    .toString()
    .trim()
    .split(/\r?\n/)
  expect(raw.length).toBe(ref.length)
  for (let i = 1; i < ref.length; i++) {
    for (const name of [
      'series',
      'parallel',
      'cells',
      'kg',
      'peakCellC',
      'peakTimeS',
      'sizingPeakC',
      'lossKwh',
      'endSoc',
    ]) {
      const x = Number(raw[i].split(',')[raw[0].split(',').indexOf(name)])
      const y = Number(ref[i].split(',')[ref[0].split(',').indexOf(name)])
      expect(x).toBeCloseTo(y, 7)
    }
  }
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('sizing.png') })
  await panel.locator('[data-use-sizing]').click()
  await expect(area.locator('[data-active-pack]')).toContainText('85S × 7P')
  await expect(area.locator('[data-flight-peak]')).toContainText('49.982', { timeout: 30000 })
  await panel.locator('summary').click()
  await panel.locator('[data-sizing-margin]').fill('2')
  await panel.locator('[data-run-sizing]').click()
  await panel.locator('[data-stop-sizing]').click()
  await expect(panel.locator('[data-sizing-state=stopped]')).toBeVisible()
  await expect(panel.locator('[data-use-sizing]')).toHaveCount(0)
  await expect(area.locator('[data-flight-peak]')).toContainText('49.982')
})

test('compare 12 samples from a common mission and replay reduced thermal contact', async ({
  page,
}, info) => {
  test.setTimeout(130000)
  await page.goto('./examples/?lang=ja&study=sizing&design=quad&sample=10')
  const box = page.locator('[data-research=sizing]')
  await expect(box.locator('[data-sizing-result=margin]')).toContainText('173S × 39P')
  await expect(box.locator('[data-sizing-condition]')).toContainText('UA × 0.5')
  await expect(box.locator('[data-replay-sizing]')).toHaveAttribute('href', /173x39&sample=10/)
  if (process.env.SAVE_PANELS) await box.screenshot({ path: info.outputPath('sweep.png') })
  await box.locator('[data-sizing-pick=sized]').click()
  await expect(box.locator('[data-sizing-result=sized]')).toContainText('169S × 38P')
  await box.locator('[data-sizing-sample]').selectOption('5')
  await expect(box.locator('[data-sizing-condition]')).toContainText('32 · h 30')
  await box.locator('[data-sizing-pick=baseline]').click()
  await expect(box.locator('[data-sizing-result=baseline]')).toContainText('161S × 38P')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await box.screenshot({ path: info.outputPath('sweep-m.png') })
  await box.locator('[data-sizing-pick=margin]').click()
  await box.locator('[data-sizing-sample]').selectOption('10')
  await box.locator('[data-replay-sizing]').click()
  await expect(page.locator('[data-active-pack]')).toContainText('173S × 39P', { timeout: 30000 })
  await expect(page.locator('[data-flight-peak]')).toContainText('48.943', { timeout: 60000 })
})

test('compare independent grids and reopen an exact fixed-wall input', async ({ page }, info) => {
  test.setTimeout(90000)
  await page.goto('./examples/?lang=ja&study=levels&design=box')
  const panel = page.locator('[data-research=levels]')
  await expect(panel).toBeInViewport({ timeout: 30000 })
  await expect(panel.locator('[data-level-summary]')).toContainText('+0.13366')
  await panel.locator('[data-level-field]').selectOption('maxDispMm')
  await expect(panel.locator('[data-level-row="32"]')).toContainText('2.489 mm')
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('levels.png') })
  await page.setViewportSize({ width: 390, height: 826 })
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('levels-phone.png') })
  await panel.locator('[data-level-open="32"]').click()
  const card = page.locator('[data-research=prisms]')
  await expect(card.locator('[data-sa-study]')).toHaveValue('sa-box32')
  await card.locator('[data-sa-design]').click()
  const command = page.locator('[data-rans-command]')
  await expect(command).toContainText('hybrid run rans.zip')
  await expect(command).toContainText('--young-gpa 5')
  const { job } = await save(page)
  const reference = JSON.parse(
    await readFile('../examples/volume/prisms/sa-box32/coupling.json', 'utf8'),
  ).job
  expect(job).toEqual(reference)
})

test('restore a published coupled cruise case including the selected electric load', async ({
  page,
}) => {
  await page.goto('./examples/?lang=en&study=prisms&run=sa-evlift24')
  await page.locator('[data-sa-design]').click()
  const command = page.locator('[data-rans-command]')
  await expect(command).toContainText('hybrid couple rans.zip')
  await expect(command).toContainText('--set heatKw=2.29353')
  await expect(command).toContainText('--set inertiaKg=3843')
  const { job } = await save(page)
  const reference = JSON.parse(
    await readFile('../examples/volume/prisms/sa-evlift24/coupling.json', 'utf8'),
  ).job
  expect(job.gridSHA256).toBe(reference.gridSHA256)
  expect(job.tetraSHA256).toBe(reference.tetraSHA256)
  for (const [k, v] of Object.entries(reference.conditions))
    expect(job.conditions[k]).toBeCloseTo(Number(v), 8)
})

test('thermal margin review keeps an already passing configuration', async ({ page }, info) => {
  await page.goto('./examples/?lang=ja&study=sizing&design=evlift&sample=10')
  const panel = page.locator('[data-research=sizing]')
  await expect(panel.locator('[data-sizing-design]')).toHaveValue('evlift')
  await expect(panel.locator('[data-sizing-result=margin]')).toContainText('141S × 81P')
  await expect(panel.locator('[data-sizing-coverage]')).toContainText('同じ構成')
  await expect(panel.locator('[data-replay-sizing]')).toHaveAttribute('href', /141x81&sample=10/)
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('margin.png') })
  await panel.locator('[data-sizing-design]').selectOption('quad')
  await expect(panel.locator('[data-sizing-result=margin]')).toContainText('173S × 39P')
})

test('find the first feasible count across all 12 thermal samples and replay its warmest boundary', async ({
  page,
}, info) => {
  test.setTimeout(300000)
  await page.goto('./?creative=w57163251&lang=ja&show=engineering&module=battery')
  const area = page.locator('[data-flight-heat]')
  const panel = area.locator('[data-thermal-search]')
  await panel.locator('summary').click()
  await panel.locator('[data-sizing-sweep]').check()
  await expect(panel.locator('[data-sizing-margin]')).toHaveValue('1')
  await panel.locator('[data-sizing-limit]').fill('20')
  await panel.locator('[data-run-sizing]').click()
  await expect(panel.locator('[data-sizing-state=ok]')).toContainText('106S × 6P', {
    timeout: 220000,
  })
  await expect(panel.locator('[data-sizing-count="20"]')).toContainText('48.77365')
  await expect(panel.locator('[data-sweep-worst]')).toContainText('25.44 W/K')
  const raw = (await downloadFile(page, '[data-sizing-csv]'))
    .toString()
    .trim()
    .replaceAll('"', '')
    .split(/\r?\n/)
  const cols = raw.shift()!.split(',')
  const numeric = (k: string) => raw.map((row) => Number(row.split(',')[cols.indexOf(k)]))
  expect(raw.length).toBeGreaterThanOrEqual(31)
  expect(numeric('cells').filter((c) => c === 636)).toHaveLength(12)
  expect(Math.max(...numeric('peakCellC').slice(-12))).toBeCloseTo(48.7736528827, 7)
  expect(numeric('peakCellC').at(-13)).toBeGreaterThan(49)
  expect(new Set(numeric('resolution'))).toEqual(new Set([24, 32, 48]))
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('all12.png') })
  await panel.locator('[data-use-sizing]').click()
  await expect(area.locator('[data-active-pack]')).toContainText('106S × 6P')
  await expect(area.locator('[data-flight-peak]')).toContainText('48.774', { timeout: 30000 })
})

test('a filtered RANS plan keeps the catalog order, spans all pages and excludes ineligible designs', async ({
  page,
}, info) => {
  await page.goto('./?creative=evlift&lang=ja&show=volume-data&survey=ready')
  const batch = page.locator('[data-volume-batch]')
  const fleet = batch.locator('[data-fleet]')
  await expect(batch.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '4726', {
    timeout: 30000,
  })
  await fleet.locator('summary').click()
  await expect(fleet.locator('[data-save-fleet]')).toContainText('4,726')
  const all = JSON.parse((await downloadFile(page, '[data-save-fleet]')).toString())
  expect(all.schema).toEqual('aero-fleet/1')
  expect(all.airframes).toHaveLength(4726)
  expect(new Set(all.airframes.map((v: { id: string }) => v.id)).size).toBe(4726)
  await batch.locator('[data-batch-search]').fill('evlift')
  const only = JSON.parse((await downloadFile(page, '[data-save-fleet]')).toString())
  expect(only.airframes).toHaveLength(1)
  expect(only.airframes[0]).toMatchObject({
    id: 'evlift',
    cells: 146964,
    gridSHA256: '09ffc9b272e7ba9ad20205756164097fbdcee5833f7ba17d6468fdf6d032d43f',
  })
  expect(all.airframes).toContainEqual(only.airframes[0])
  if (process.env.SAVE_PANELS) await page.screenshot({ path: info.outputPath('fleet.png') })
  await batch.locator('[data-batch-search]').clear()
  await batch.locator('[data-batch-audit]').selectOption('outside')
  await expect(fleet.locator('[data-save-fleet]')).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 850 })
  expect(await batch.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3)
})

test('match full-span RANS lift with an evaluated point and retrieve its exact solver history', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  const load = async (level: string) =>
    JSON.parse(await readFile('../examples/volume/prisms/lift/' + level + '/lift.json', 'utf8'))
  const main = await load('131')
  await page.goto('./examples/?lang=en&study=lift&level=131')
  const panel = page.locator('[data-research=lift]')
  await expect(panel).toBeInViewport({ timeout: 30000 })
  const points = panel.locator('[data-lift-point]')
  const grids = panel.locator('[data-lift-level]')
  await expect(grids).toHaveValue('131')
  await expect(points).toHaveValue(String(main.selected))
  const best = main.points[main.selected]
  expect(Math.abs(best.CL - 0.5)).toBeLessThanOrEqual(0.0005)
  await expect(panel).toContainText('CL ' + best.CL.toFixed(6))
  await expect(panel.locator('[data-lift-result] strong')).toContainText(
    ((best.CD - 0.02489) * 10000).toFixed(1) + ' counts',
  )
  await expect(panel.locator('[data-lift-solid]')).toHaveAttribute('href', /run=sa-cl-131/)
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('lift.png') })
  await points.selectOption('1')
  await expect(panel).toContainText('CL ' + main.points[1].CL.toFixed(6))
  await expect(page).toHaveURL(/point=1/)
  const history = await downloadFile(page, '[data-lift-history]')
  expect(createHash('sha256').update(history).digest('hex')).toBe(main.points[1].historySHA256)
  await page.reload()
  await expect(points).toHaveValue('1')
  await grids.selectOption('222')
  const coarse = await load('222')
  await expect(points).toHaveValue(String(coarse.selected))
  await expect(panel.locator('[data-lift-solid]')).toHaveCount(0)
  await expect(panel.locator('[data-lift-archive]')).toHaveAttribute('href', /lift-222\.zip$/)
  await page.setViewportSize({ width: 390, height: 826 })
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('lift-phone.png') })
  await panel.locator('[data-lift-grid="131"]').click()
  await expect(grids).toHaveValue('131')
  await expect(points).toHaveValue(String(main.selected))
  await panel.locator('[data-lift-solid]').click()
  await expect(page.locator('[data-sa-study]')).toHaveValue('sa-cl-131')
})

test('show independent near-limit thermal checks without rounding away a rejected count', async ({
  page,
}, info) => {
  await page.goto('./examples/?lang=ja&study=sizing&design=new-electric&sample=10')
  const panel = page.locator('[data-research=sizing]')
  await expect(panel.locator('[data-sizing-result=margin]')).toContainText('172S × 734P')
  const check = panel.locator('[data-threshold]')
  await check.locator('summary').click()
  const rows = check.locator('tbody tr')
  await expect(rows).toHaveCount(2)
  for (const [i, count] of ['126,246', '126,248'].entries()) {
    const row = rows.nth(i)
    await expect(row).toContainText(count)
    const [primary, independent] = (await row.locator('td').allTextContents()).map(Number)
    expect(primary > 49).toBe(i === 0)
    expect(independent > 49).toBe(i === 0)
    expect(Math.abs(primary - independent)).toBeLessThan(0.0001)
  }
  if (process.env.SAVE_PANELS) await panel.screenshot({ path: info.outputPath('threshold.png') })
  await panel.locator('[data-sizing-design]').selectOption('evlift')
  await expect(check).toHaveCount(0)
})

test('thermal-only response works at hover, landing and cooldown without a pressure file', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(
    './?creative=quad&show=engineering&module=battery&lang=ja&flightheat=1&stack=173x39&sample=10',
  )
  const area = page.locator('[data-flight-response]')
  await expect(area).toBeVisible({ timeout: 40000 })
  await expect(area.locator('[data-flight-wall]')).toHaveValue('thermal')
  const ends = area.locator('[data-response-segment]')
  await expect(ends.locator('option')).toHaveCount(3)
  const refs = [
    [0.2036334769, 11.35679037],
    [0.308875082, 16.209089],
    [0.453946432, 20.36078479],
  ]
  for (const [i, [mm, mpa]] of refs.entries()) {
    await ends.selectOption(String(i))
    await expect(area.locator('[data-response-ready]')).toHaveCount(0)
    await area.locator('[data-run-response]').click()
    await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 25000 })
    const m = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
    expect(m.schema).toBe('aero-thermal-response/1')
    expect(m.leg).toBe(i)
    expect(m.wall).toBeNull()
    expect(m.recipeSHA256).toBeUndefined()
    expect(m.stats.maxDispMm).toBeCloseTo(mm, 6)
    expect(m.stats.maxMisesMPa).toBeCloseTo(mpa, 5)
    expect(m.stats.flowState).toBe('off')
    expect(m.stats.fixedNodes).toBe(0)
    expect(m.stats.relative).toBeLessThan(1e-8)
    await expect(area.locator('[data-response-vtk=skin]')).toHaveCount(0)
  }
  const vtk = await downloadFile(page, '[data-response-vtk=solid]')
  expect(vtk.toString('latin1')).toContain('nodal_temperature_C')
  expect(vtk.toString('latin1')).toContain('cauchy_MPa')
  if (process.env.SAVE_PANELS) await area.screenshot({ path: info.outputPath('free.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await area.screenshot({ path: info.outputPath('free-m.png') })
  await area.locator('[data-response-expansion]').selectOption('0')
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 25000 })
  const cold = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(cold.stats.maxMisesMPa).toBe(0)
  expect(cold.stats.maxDispMm).toBe(0)
  expect(errors).toEqual([])
})

test('replay an interior time level for free expansion, then switch to a measured cruise wall', async ({
  page,
}, info) => {
  test.setTimeout(90000)
  await page.goto(
    './?creative=evlift&lang=en&show=engineering&module=battery&flightheat=1&sample=10&stack=141x81&femAt=225',
  )
  const area = page.locator('[data-flight-response]')
  await expect(area).toBeVisible({ timeout: 40000 })
  await expect(area.locator('[data-response-segment]')).toHaveValue('-1')
  await expect(area.locator('[data-flight-wall] option')).toHaveCount(1)
  await expect(area.locator('[data-response-time]')).toContainText('1,120.94')
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 25000 })
  const m = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(m.schema).toBe('aero-thermal-response/1')
  expect(m.timeStep).toBe(225)
  expect(m.stats.maxMisesMPa).toBeCloseTo(8.83039228987, 6)
  expect(m.stats.misesP99MPa).toBeCloseTo(5.3083201017, 6)
  expect(m.stats.maxDispMm).toBeCloseTo(2.72351626347, 6)
  const cut = area.locator('[data-solid-plane]')
  await cut.locator('summary').click()
  await expect(cut.locator('[data-cut-stats]')).toBeVisible()
  await cut.locator('[data-cut-hot]').click()
  await expect(cut.locator('[data-cut-readout]')).toBeVisible()
  const canvas = cut.locator('canvas')
  await canvas.scrollIntoViewIfNeeded()
  await expect(canvas).toBeVisible()
  if (process.env.SAVE_PANELS) await canvas.screenshot({ path: info.outputPath('free-cut.png') })
  await area.locator('[data-response-time-step]').press('ArrowRight')
  await expect(area.locator('[data-response-ready]')).toHaveCount(0)
  await area.locator('[data-response-segment]').selectOption('1')
  await area.locator('[data-flight-wall]').selectOption('sa-evlift24')
  await expect(area.locator('[data-flight-wall]')).toHaveValue('sa-evlift24')
  await area.locator('[data-response-time-step]').press('ArrowLeft')
  await expect(area.locator('[data-flight-wall]')).toHaveValue('thermal')
})

test('jump between thermal stress and cell temperature peaks and recompute the selected time', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?study=expansion&design=quad&lang=ja')
  const area = page.locator('[data-research=expansion]')
  await expect(area.locator('[data-path-at]')).toContainText('705 s', { timeout: 35000 })
  await expect(area.locator('[data-path-peak]')).toContainText('405 秒後')
  await expect(area.locator('[data-path-solve]')).toHaveAttribute('href', /femAt=141/)
  const raw = await downloadFile(page, '[data-path-csv]')
  expect(raw.toString().trim().split('\n')).toHaveLength(182)
  await area.locator('[data-path-go=cellC]').click()
  await expect(area.locator('[data-path-at]')).toContainText('300 s')
  await expect(page).toHaveURL(/step=60/)
  if (process.env.SAVE_PANELS) await area.screenshot({ path: info.outputPath('expansion.png') })
  await area.locator('[data-path-design]').selectOption('evlift')
  await expect(area.locator('[data-path-at]')).toContainText('1,250.57 s')
  await area.locator('[data-path-go=misesP99MPa]').click()
  await expect(area.locator('[data-path-solve]')).toHaveAttribute('href', /femAt=225/)
  await page.reload()
  await expect(area.locator('[data-path-at]')).toContainText('1,120.94 s')
  await page.setViewportSize({ width: 390, height: 844 })
  await area.locator('[data-path-design]').selectOption('quad')
  await expect(area.locator('[data-path-at]')).toContainText('705 s')
  expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await area.screenshot({ path: info.outputPath('expansion-m.png') })
  await area.locator('[data-path-solve]').click()
  const sub = page.locator('[data-flight-response]')
  await expect(sub.locator('[data-response-time]')).toContainText('705 s', { timeout: 40000 })
  await sub.locator('[data-run-response]').click()
  await expect(sub.locator('[data-response-ready]')).toContainText('20.68079', { timeout: 30000 })
  const data = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(data.timeStep).toBe(141)
  expect(data.stats.maxDispMm).toBeCloseTo(0.42589864715, 7)
  expect(data.stats.maxMisesMPa).toBeCloseTo(20.68079042751, 6)
  expect(errors).toEqual([])
})

test('weight-matched electric wing carries measured drag, stack, heat and load into an editable design', async ({
  page,
}, info) => {
  test.setTimeout(110000)
  const reference = JSON.parse(
    await readFile('../examples/volume/prisms/electric/performance.json', 'utf-8'),
  )
  await page.goto('./examples/?study=power&lang=ja')
  const card = page.locator('[data-research=power]')
  await expect(card.locator('[data-power-point]')).toContainText('3.5000°')
  await expect(card.locator('[data-electric-kw="0"]')).toHaveText('70.03')
  await expect(card.locator('[data-electric-kw="1"]')).toHaveText('304.23')
  await expect(card.locator('[data-power-prior]')).toContainText('55.12')
  await expect(card.locator('[data-power-outcome=base]')).toContainText('423.94')
  await expect(card.locator('[data-power-summary]')).toContainText('11.81')
  const failed = (await downloadFile(page, '[data-power-rejected]')).toString().trim().split('\n')
  expect(failed.length).toBe(80)
  if (process.env.SAVE_PANELS) {
    await card.screenshot({ path: info.outputPath('power.png') })
    await page.setViewportSize({ width: 375, height: 860 })
    await card.screenshot({ path: info.outputPath('power-small.png') })
    expect(await card.evaluate((s) => s.scrollWidth - s.clientWidth)).toBeLessThan(2)
    await page.setViewportSize({ width: 1360, height: 890 })
  }
  await card.locator('[data-power-eta]').fill('95')
  await expect(card.locator('[data-electric-kw="1"]')).toHaveText('256.19')
  await expect(card.locator('[data-power-summary]')).toHaveCount(0)
  await card.locator('[data-power-km]').fill('100')
  await expect(card.locator('[data-power-model="1"]')).toContainText('候補なし')
  await page.reload()
  await expect(card.locator('[data-power-eta]')).toHaveValue('95')
  await expect(card.locator('[data-power-km]')).toHaveValue('100')
  await card.locator('[data-power-reset]').click()
  await card.locator('[data-power-open]').click()
  const area = page.locator('[data-flight-response]')
  await expect(area.locator('[data-flight-wall]')).toHaveValue('sa-electric32', { timeout: 40000 })
  await area.locator('[data-run-response]').click()
  await expect(area.locator('[data-response-ready]')).toBeVisible({ timeout: 30000 })
  const meta = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(meta.recipeSHA256).toBe(reference.wallSHA256)
  expect(meta.tetraSHA256).toBe(reference.job.tetraSHA256)
  for (const k of ['maxDispMm', 'maxMisesMPa', 'maxC', 'payloadKg', 'minJ'])
    expect(meta.stats[k]).toBeCloseTo(reference.response.stats[k], 6)
})

test('free-free modes share the Python TET4 and vector fields and have controllable playback', async ({
  page,
}, info) => {
  test.setTimeout(110000)
  await page.goto('./?creative=bwb&lang=ja&show=engineering&module=structure&vibration=1')
  const study = page.locator('[data-vibration]')
  const out = study.locator('[data-modes-result]')
  await expect(out).toBeVisible({ timeout: 35000 })
  await expect(out.locator('[data-mode-number="1"]')).toContainText('37.123')
  const summary = JSON.parse((await downloadFile(page, '[data-modes-json]')).toString())
  expect(summary.schema).toBe('aero-free-modes/1')
  expect(summary.fixed).toBe(0)
  expect(summary.rigid).toBe(6)
  expect(summary.modes[0].hz).toBeCloseTo(37.12250391, 6)
  expect(summary.modes[0].z).toBeGreaterThan(0.98)
  expect(summary.modes[3].relative).toBeLessThan(1e-6)
  const tet = await downloadFile(page, '[data-modes-mesh]')
  const vtk = await downloadFile(page, '[data-modes-vtk]')
  expect(createHash('sha256').update(tet).digest('hex')).toBe(summary.tetraSHA256)
  expect(createHash('sha256').update(vtk).digest('hex')).toBe(
    '4efcb958809dd3f32005686b8297d225f473433ee25aef6e06034ffed1af3a16',
  )
  const plot = out.locator('[data-mode-canvas]')
  await plot.scrollIntoViewIfNeeded()
  await expect
    .poll(() => plot.evaluate((e: HTMLCanvasElement) => e.toDataURL().length))
    .toBeGreaterThan(5000)
  const initial = await plot.screenshot()
  await out.locator('[data-modes-play]').click()
  const phase = out.locator('[data-modes-phase]')
  await expect.poll(async () => Number(await phase.inputValue())).toBeGreaterThan(14)
  await out.locator('[data-modes-play]').click()
  await phase.fill('180')
  expect(initial.equals(await plot.screenshot())).toBeFalsy()
  await out.locator('[data-mode-number="2"]').click()
  await expect(out).toHaveAttribute('data-modes-result', '2')
  if (process.env.SAVE_PANELS) {
    await plot.screenshot({ path: info.outputPath('mode.png') })
    await out.screenshot({ path: info.outputPath('modal.png') })
    await page.setViewportSize({ width: 375, height: 812 })
    await plot.scrollIntoViewIfNeeded()
    await out.screenshot({ path: info.outputPath('modal-mobile.png') })
    expect(await study.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  }
  await study.locator('[data-mode-grid-select]').selectOption('32')
  await expect(out).toHaveCount(0)
  await study.locator('[data-mode-field=kg]').fill('10000')
  await study.locator('[data-mode-field=y]').fill('38')
  await study.locator('[data-mode-pair]').check()
  await study.locator('[data-run-modes]').click()
  await expect(out).toBeVisible({ timeout: 30000 })
  const updated = JSON.parse((await downloadFile(page, '[data-modes-json]')).toString())
  expect(updated.tetraSHA256).not.toBe(summary.tetraSHA256)
  expect(updated.payloadKg).toBe(10000)
  expect(updated.symmetric).toBe(true)
  expect(updated.center[1]).toBe(0.38)
  expect(updated.grossKg).toBe(summary.grossKg)
  await study.locator('[data-mode-field=kg]').fill('500000')
  await expect(out).toHaveCount(0)
  await expect(study.locator('[role=alert]')).toBeVisible()
})

test('battery placement keeps modal and thermal cases on their own grids and reopens both', async ({
  page,
}, info) => {
  test.setTimeout(130000)
  const url = './examples/?study=modes&lang=ja'
  await page.goto(url)
  const card = page.locator('[data-research=modes]')
  await expect(card.locator('[data-mode-number="1"]')).toContainText('337.981', { timeout: 30000 })
  await expect(card.locator('[data-placement-peak]')).toContainText('48.981')
  await card.locator('[data-mode-number="2"]').click()
  await card.locator('[data-placement=pair-48]').click()
  await expect(card.locator('[data-mode-number="2"]')).toContainText('299.04', { timeout: 30000 })
  await expect(card.locator('[data-placement-peak]')).toContainText('48.933')
  await expect(card.locator('[data-placement-response] [data-current=true]')).toContainText('7.10')
  await expect(card.locator('[data-placement-edit]')).toHaveAttribute('href', /modeN=48/)
  await expect(card.locator('[data-placement-heat]')).toHaveAttribute('href', /sample=3/)
  if (process.env.SAVE_PANELS) {
    await card.screenshot({ path: info.outputPath('placement.png') })
    await page.setViewportSize({ width: 375, height: 844 })
    await card.screenshot({ path: info.outputPath('placement-mobile.png') })
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
    await page.setViewportSize({ width: 1360, height: 890 })
  }
  const link = page.url()
  await card.locator('[data-placement-edit]').click()
  await expect(page.locator('[data-modes-result]')).toHaveAttribute('data-modes-result', '2', {
    timeout: 35000,
  })
  const modes = JSON.parse((await downloadFile(page, '[data-modes-json]')).toString())
  expect(modes.payloadKg).toBeCloseTo(423.9375, 5)
  expect(modes.symmetric).toBe(true)
  expect(modes.modes[1].hz).toBeCloseTo(299.0402, 3)
  await page.goto(link)
  await card.locator('[data-placement-heat]').click()
  const body = page.locator('[data-flight-response]')
  await expect(body.locator('[data-flight-wall]')).toHaveValue('sa-electric32', { timeout: 35000 })
  await body.locator('[data-run-response]').click()
  await expect(body.locator('[data-response-ready]')).toBeVisible({ timeout: 30000 })
  const thermo = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(thermo.settings.payloadLayout).toBe('pair')
  expect(thermo.settings.payloadYPct).toBe(38)
  expect(thermo.stats.maxMisesMPa).toBeCloseTo(7.10176751, 6)
  expect(thermo.stats.maxDispMm).toBeCloseTo(1.51629504, 6)
  expect(thermo.tetraSHA256).not.toEqual(modes.tetraSHA256)
})

test('box wing modal plot sorts all 600 designs and replays their actual mass and stiffness', async ({
  page,
}, info) => {
  test.setTimeout(80000)
  await page.goto('./?creative=box&batch=table6&lang=ja&show=volume-data&plot=frequency')
  const batch = page.locator('[data-volume-batch]')
  await expect(batch.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '600', {
    timeout: 30000,
  })
  await expect(batch.locator('[data-batch-axis="3"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(batch.locator('[data-batch-hz]')).toContainText('112.429')
  await batch.locator('[data-batch-axis="4"]').click()
  await expect(batch.locator('.vb-plot')).toContainText('総質量')
  await batch.locator('[data-batch-order="-1"]').click()
  await expect(batch.locator('[data-batch-hz]')).toContainText('115.991')
  const summary = (await downloadFile(page, '[data-batch-export]')).toString().trim().split('\n')
  expect(summary.length).toBe(601)
  expect(summary[0]).toContain('free_hz4')
  expect(summary[1]).toContain('115.990717')
  await batch.locator('[data-batch-order="-1"]').click()
  await expect(batch.locator('[data-batch-hz]')).toContainText('43.180')
  if (process.env.SAVE_PANELS)
    await batch.locator('.vb-summary').screenshot({ path: info.outputPath('batch-modes.png') })
  const url = new URL((await batch.locator('[data-replay=modes]').getAttribute('href'))!)
  await page.goto('./' + url.search)
  await expect(page.locator('[data-modes-result]')).toBeVisible({ timeout: 30000 })
  const result = JSON.parse((await downloadFile(page, '[data-modes-json]')).toString())
  expect(result.grossKg).toEqual(28160)
  expect(result.modes[0].hz).toBeCloseTo(43.17962264, 5)
})

test('ground vibration test differentiates mode shapes, support conditions and damping', async ({
  page,
}, info) => {
  test.setTimeout(80000)
  await page.goto('./examples/?study=gvt&lang=ja')
  const card = page.locator('[data-research=gvt]')
  const result = card.locator('[data-gvt-details]')
  await expect(result).toContainText('16行')
  await expect(result).toContainText('18.78')
  await expect(result).toContainText('17.26')
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('gvt.png') })
  await card.locator('[data-gvt-row]').selectOption('5')
  await expect(result).toContainText('42.17%')
  await expect(result).toContainText('—')
  await page.reload()
  await expect(card.locator('[data-gvt-row]')).toHaveValue('5')
  const matrix = (await downloadFile(page, '[data-vibration-file=scores]'))
    .toString()
    .trim()
    .split('\n')
  expect(matrix).toHaveLength(22)
  expect(matrix[5].split(',')[5]).toBe('')
  await card.locator('[data-gvt-tab=supports]').click()
  await expect(result).toContainText('20.92 Hz')
  await expect(result).toContainText('-22.86%')
  await expect(result).toContainText('試験番号14')
  await card.locator('[data-gvt-row]').selectOption('13')
  await expect(result).toContainText('報告されていません')
  await page.setViewportSize({ width: 375, height: 844 })
  await card.locator('[data-gvt-tab=damping]').click()
  await expect(result).toContainText('8.44 Hz')
  await expect(result).toContainText('0.57%')
  await expect(result).toContainText(
    (Math.log(2) / (2 * Math.PI * 8.44 * 0.0057)).toFixed(3) + ' s',
  )
  await page.reload()
  await expect(result).toContainText('0.57%')
  for (const tab of ['damping', 'supports', 'pairs']) {
    await card.locator('[data-gvt-tab=' + tab + ']').click()
    expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
    if (process.env.SAVE_PANELS)
      await card.screenshot({ path: info.outputPath('gvt-' + tab + '.png') })
  }
})
test('mode shape tracking switches between split pack mode 4 and uniform mode 3', async ({
  page,
}) => {
  test.setTimeout(80000)
  await page.goto('./examples/?study=modes&site=pair&modeN=32&mode=4&lang=en')
  const card = page.locator('[data-research=modes]')
  await expect(card.locator('[data-mac-index="3"]')).toContainText('0.980')
  await expect(card.locator('[data-mac-index="3"]')).toHaveAttribute('data-best', 'true')
  await card.locator('[data-mac-index="3"]').click()
  await expect(card.locator('[data-placement=uniform-32]')).toHaveAttribute('aria-pressed', 'true')
  await expect(card.locator('[data-mode-number="3"]')).toContainText('776.909', { timeout: 30000 })
  await expect(page).toHaveURL(/mode=3/)
})

test('catalog frequency replay keeps the bucket, reference grid and modal mass', async ({
  page,
}) => {
  test.setTimeout(90000)
  await page.goto(
    './?creative=oa-a320&show=volume-data&plot=frequency&against=mass&q=oa-a320&lang=en',
  )
  const batch = page.locator('[data-volume-batch]')
  await expect(batch.locator('[data-batch-count]')).toHaveAttribute('data-batch-count', '1', {
    timeout: 30000,
  })
  await expect(batch.locator('[data-batch-axis="4"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(batch.locator('[data-batch-hz]')).toContainText('67.140 / 85.365')
  const rows = (await downloadFile(page, '[data-batch-export]')).toString().trim().split('\n')
  expect(rows).toHaveLength(2)
  expect(rows[0]).toContain('free_hz4')
  expect(rows[1]).toContain('67.139894')
  const url = new URL((await batch.locator('[data-replay=modes]').getAttribute('href'))!)
  await page.goto('./' + url.search)
  await expect(page.locator('[data-modes-result]')).toBeVisible({ timeout: 30000 })
  const result = JSON.parse((await downloadFile(page, '[data-modes-json]')).toString())
  expect(result.grossKg).toBe(66300)
  expect(result.tetraSHA256).toBe(
    '5a40534fbb0602db30cf63812fdc209978087a6dc0fd7c4292fa4297334d0cd3',
  )
  for (const [i, mode] of result.modes.entries()) {
    expect(rows[1]).toContain(mode.hz.toFixed(6))
    expect(i).toBeLessThan(4)
  }
  expect(result.modes).toHaveLength(4)
})

test('incomplete geometry is labelled and heat startup refinement resolves a missed stress sample', async ({
  page,
}, info) => {
  test.setTimeout(330000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?study=expansion&design=w78723066&lang=ja')
  const card = page.locator('[data-research=expansion]')
  await expect(card.locator('[data-input-review]')).toContainText('10.2 m')
  const time = card.locator('[data-time-reference]')
  await expect(time).toHaveAttribute('open', '', { timeout: 35000 })
  await expect(time.locator('[data-time-early]')).toContainText('7.1897 MPa')
  await expect(time.locator('[data-time-cold]')).toContainText('3.606')
  await expect(time.locator('[data-refine-open]')).toHaveAttribute('href', /femAt=20/)
  const table = await downloadFile(page, '[data-peak-checks]')
  expect(table.toString().trim().split('\n')).toHaveLength(1107)
  await page.setViewportSize({ width: 375, height: 844 })
  expect(await card.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  if (process.env.SAVE_PANELS) await card.screenshot({ path: info.outputPath('time-warning.png') })
  await time.locator('[data-refine-open]').click()
  await expect(page.locator('[data-flight-startup]')).toHaveValue('100', { timeout: 25000 })
  await expect(page.locator('[data-flight-ready]')).toHaveAttribute('data-flight-ready', '7500', {
    timeout: 250000,
  })
  const meta = JSON.parse((await downloadFile(page, '[data-flight-json]')).toString())
  expect(meta.settings.startup).toBe(100)
  expect(meta.trace[20].seconds).toBeCloseTo(0.9999156833498969, 8)
  expect(meta.trace[100].minC).toBeCloseTo(3.60564858, 6)
  expect(meta.trace[150].minC).toBeCloseTo(3.323364195, 6)
  expect(meta.trace.at(-1).seconds).toBeCloseTo(35557.0522899, 5)
  const sub = page.locator('[data-flight-response]')
  await sub.locator('[data-run-response]').click()
  await expect(sub.locator('[data-response-ready]')).toBeVisible({ timeout: 25000 })
  const resp = JSON.parse((await downloadFile(page, '[data-response-json]')).toString())
  expect(resp.timeStep).toBe(20)
  expect(resp.stats.maxMisesMPa).toBeCloseTo(7.190632763, 5)
  expect(errors).toEqual([])
})

test('dynamic response compares matched peaks, damping, time steps and archived fields', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?study=pulse&lang=ja')
  const p = page.locator('[data-research=pulse]')
  const signal = p.locator('[data-pulse-field]')
  const slider = p.locator('[data-pulse-cursor]')
  await expect(slider).toHaveValue('346', { timeout: 30000 })
  await expect(p.locator('[data-pulse-error]')).toContainText('0.95%')
  await expect(p.locator('[data-pulse-readings]')).toContainText('4.491 µm')
  if (process.env.SAVE_PANELS) await p.screenshot({ path: info.outputPath('history.png') })
  await signal.selectOption('maxVonMisesPa')
  await expect(slider).toHaveValue('328')
  await expect(p.locator('[data-pulse-readings]')).toContainText('14.932 kPa')
  await p.locator('[data-pulse-retain]').selectOption('1')
  await expect(p.locator('[data-pulse-error]')).toContainText('8.55%')
  await p.locator('[data-pulse-site=aft]').click()
  await expect(p.locator('[data-pulse-readings]')).toContainText('20.556 kPa')
  await p.locator('[data-pulse-site=pair]').click()
  await expect(p.locator('[data-pulse-readings]')).toContainText('13.995 kPa')
  await signal.selectOption('probeZM')
  await slider.press('End')
  await expect(slider).toHaveValue('1920')
  await page.reload()
  await expect(slider).toHaveValue('1920', { timeout: 30000 })
  await expect(signal).toHaveValue('probeZM')
  await expect(p.locator('[data-pulse-retain]')).toHaveValue('1')
  await p.locator('[data-pulse-peak]').click()
  await expect(slider).not.toHaveValue('1920')
  const data = await downloadFile(page, '[data-pulse-csv]')
  expect(data.toString().trim().split('\n')).toHaveLength(1922)
  await p.locator('summary').click()
  await expect(p.locator('details tbody tr')).toHaveCount(5)
  await page.setViewportSize({ width: 320, height: 720 })
  expect(await p.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  if (process.env.SAVE_PANELS) await p.screenshot({ path: info.outputPath('history-mobile.png') })
  await expect(p.locator('[data-edit-pulse]')).toHaveAttribute('href', /pulse=wall/)
  expect(errors).toEqual([])
})

test('pulse editor reconstructs a real wall, changes to a patch and preserves the time field', async ({
  page,
}, info) => {
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?study=pulse&site=center&lang=ja')
  await page.locator('[data-edit-pulse]').click()
  const panel = page.locator('[data-pulse-panel]')
  const ready = panel.locator('[data-pulse-ready]')
  await expect(ready).toHaveAttribute('data-pulse-ready', '340', { timeout: 60000 })
  const data = JSON.parse((await downloadFile(page, '[data-pulse-file]')).toString())
  expect(data.input.component).toBe('total')
  expect(data.generalizedN[0]).toBeCloseTo(4650.8478953, 5)
  expect(data.maxRms.rmsM).toBeCloseTo(5.047106704225851e-7, 14)
  expect(data.modes.payloadKg).toBe(423.9375)
  expect(data.retained).toBe(8)
  expect(data.direct).toBeNull()
  const trace = (await downloadFile(page, '[data-pulse-table]')).toString().trim().split('\n')
  expect(trace).toHaveLength(1922)
  expect(Number(trace[241].split(',')[2])).toBeCloseTo(0.25, 12)
  const payload = await downloadFile(page, '[data-pulse-vtk]')
  expect(payload.includes(Buffer.from('VECTORS velocity_m_per_s double'))).toBeTruthy()
  expect(payload.includes(Buffer.from('VECTORS applied_N double'))).toBeTruthy()
  const slider = panel.locator('[data-pulse-cursor]')
  await slider.press('Home')
  await expect(ready).toHaveAttribute('data-pulse-ready', '0')
  await panel.locator('[data-pulse-play]').click()
  await expect(ready).not.toHaveAttribute('data-pulse-ready', '0')
  await panel.locator('[data-pulse-play]').click()
  await slider.press('End')
  await expect(ready).toHaveAttribute('data-pulse-ready', '1920')
  if (process.env.SAVE_PANELS) {
    await ready.locator('.mv-stage').evaluate((n) => n.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: info.outputPath('pulse-panel.png') })
  }
  const go = panel.locator('[data-run-pulse]')
  await panel.locator('[data-pressure-only]').check()
  await expect(ready).toHaveCount(0)
  await go.click()
  await expect(ready).toBeVisible({ timeout: 30000 })
  const alt = JSON.parse((await downloadFile(page, '[data-pulse-file]')).toString())
  expect(alt.input.component).toBe('pressure')
  expect(alt.generalizedN[0]).not.toBeCloseTo(data.generalizedN[0], 4)
  await panel.locator('[data-pulse-source]').selectOption('file')
  await panel
    .locator('[data-pulse-local]')
    .setInputFiles('../examples/volume/prisms/sa-box24/loads.json')
  await go.click()
  await expect(panel.locator('[data-pulse-alert]')).toContainText('同じ四面体')
  await panel.locator('[data-pulse-source]').selectOption('patch')
  await panel.locator('[data-drive=width]').fill('0')
  await go.click()
  await expect(panel.locator('[data-pulse-alert]')).toContainText('数値')
  await panel.locator('[data-drive-resonant]').click()
  await panel.locator('[data-drive=damping]').fill('0')
  await panel.locator('[data-drive=newtons]').fill('-1200')
  await panel.locator('[data-active-modes]').selectOption('4')
  await go.click()
  await expect(ready).toBeVisible()
  const patch = JSON.parse((await downloadFile(page, '[data-pulse-file]')).toString())
  expect(patch.input.patch.newtons).toBe(-1200)
  expect(patch.retained).toBe(4)
  expect(patch.maxRms.rmsM).toBeGreaterThan(0)
  await page.setViewportSize({ width: 320, height: 720 })
  await expect(panel.locator('[data-pulse-shape]')).toBeVisible()
  expect(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBeTruthy()
  if (process.env.SAVE_PANELS) {
    await ready.locator('.mv-stage').evaluate((n) => n.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: info.outputPath('pulse-phone.png') })
  }
  expect(errors).toEqual([])
})

test('flutter design solves with new inertia, animated complex modes and pressure data', async ({
  page,
}, info) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('./examples/?study=flutter&lang=ja')
  const el = page.locator('[data-research=flutter]')
  const reading = el.locator('[data-fl-design]')
  const canvas = el.locator('canvas')
  const check = async () => {
    await canvas.scrollIntoViewIfNeeded()
    await expect
      .poll(() =>
        canvas.evaluate((c: HTMLCanvasElement) => {
          const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
          let pixels = 0
          for (let i = 3; i < d.length; i += 4) if (d[i]) pixels++
          return pixels / (c.width * c.height)
        }),
      )
      .toBeGreaterThan(0.02)
  }
  await expect(reading).toContainText('7.960 psi', { timeout: 30000 })
  await check()
  if (process.env.SAVE_PANELS) await el.screenshot({ path: info.outputPath('flutter.png') })
  await el.locator('[data-fl-low]').click()
  await expect(reading).toContainText('6.708 psi')
  const zeta = el.locator('[data-fl-param=zeta]')
  await zeta.press('End')
  await expect(reading).toContainText('6.844 psi')
  await el.locator('[data-fl-high]').click()
  await zeta.press('End')
  const file = JSON.parse((await downloadFile(page, '[data-fl-json]')).toString())
  expect(file.inputs).toEqual({ shellA: 1.1, shellB: 1.1, edge: 0.9, zeta: 0.02 })
  expect(file.result.pressurePa / 6894.75729).toBeCloseTo(9.78993, 4)
  expect(file.result.residual).toBeLessThan(1e-9)
  expect(file.result.mac).toBeGreaterThan(0.95)
  expect(file.complexCoordinates).toHaveLength(40)
  await page.reload()
  await expect(reading).toContainText('9.790 psi', { timeout: 30000 })
  await el.locator('[data-fl-tab=sweep]').click()
  await expect(el.locator('[data-fl-branch]')).toHaveValue('2')
  const step = el.locator('[data-fl-step]')
  await expect(step).toHaveValue('134')
  const rate = el.locator('[data-fl-pole] [data-rising]')
  await expect(rate).toHaveAttribute('data-rising', 'true')
  await step.press('ArrowLeft')
  await expect(rate).toHaveAttribute('data-rising', 'false')
  await check()
  if (process.env.SAVE_PANELS) await el.screenshot({ path: info.outputPath('branches.png') })
  await el.locator('[data-fl-metric]').selectOption('hz')
  await step.press('End')
  await el.locator('[data-fl-branch]').selectOption('4')
  await expect(step).toHaveValue('145')
  await expect(el.locator('[data-fl-gap]')).toBeVisible()
  await page.reload()
  await expect(step).toHaveValue('145', { timeout: 30000 })
  await expect(el.locator('[data-fl-metric]')).toHaveValue('hz')
  await el.locator('[data-fl-tab=pressure]').click()
  await check()
  const play = el.locator('[data-wing-play]')
  await play.click()
  const phase = el.locator('[data-wing-field] input')
  await expect(phase).not.toHaveValue('0')
  await play.click()
  await phase.press('Home')
  await canvas.press('ArrowRight')
  await expect(el.locator('[data-wing-field=pressure]')).toBeVisible()
  await expect(el.locator('.fl-res')).toContainText('8.022')
  if (process.env.SAVE_PANELS) await el.screenshot({ path: info.outputPath('pressure.png') })
  const rows = (await downloadFile(page, '[data-fl-csv]')).toString().trim().split('\n')
  expect(rows).toHaveLength(4916)
  await expect(el.locator('[data-fl-zip]')).toHaveAttribute('href', /v1\.9\.0\/flutter\.zip/)
  await el.locator('summary').click()
  await expect(el.locator('details tbody tr')).toHaveCount(10)
  await el.locator('[data-fl-check=modes]').click()
  await expect(el.locator('details tbody tr')).toHaveCount(13)
  await expect(el.locator('details')).toContainText('8.012')
  await page.setViewportSize({ width: 320, height: 720 })
  for (const view of ['pressure', 'sweep', 'design']) {
    await el.locator('[data-fl-tab=' + view + ']').click()
    await expect
      .poll(() => el.evaluate((n) => n.scrollWidth - n.clientWidth))
      .toBeLessThanOrEqual(1)
  }
  if (process.env.SAVE_PANELS) await el.screenshot({ path: info.outputPath('flutter-phone.png') })
  expect(errors).toEqual([])
})
