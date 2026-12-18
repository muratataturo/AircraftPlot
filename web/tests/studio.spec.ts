import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import catalog from '../src/generated/catalog.json' with { type: 'json' }

async function ready(page: Page) {
  await expect(page.locator('.scene')).toHaveAttribute('data-ready', 'true', { timeout: 15000 })
}
async function imageSignature(page: Page) {
  return page.locator('canvas[data-renderer]').evaluate((el: HTMLCanvasElement) => {
    const temp = document.createElement('canvas')
    temp.width = 180
    temp.height = 140
    const ctx = temp.getContext('2d')!
    ctx.drawImage(el, 0, 0, 180, 140)
    const pixels = ctx.getImageData(0, 0, 180, 140).data
    let area = 0,
      signature = 0
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i + 3]) {
        area++
        signature += pixels[i] * (i + 1) + pixels[i + 2]
      }
    return { area, signature }
  })
}
async function exported(page: Page, suffix: string) {
  await page.locator('.export').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .locator('.dropdown button')
      .filter({ hasText: '.' + suffix })
      .click(),
  ])
  expect(download.suggestedFilename()).toMatch(new RegExp('[.]' + suffix + '$'))
  return readFile(await download.path())
}

test('all presets load non-empty geometry, change render modes and camera', async ({ page }) => {
  const failures: string[] = []
  page.on('pageerror', (e) => failures.push(e.message))
  await page.goto('./?lang=ja')
  await ready(page)
  for (const [id, meta] of Object.entries(catalog.cases)) {
    await page.locator('[data-preset=' + id + ']').click()
    await ready(page)
    const n = meta.parts.reduce((sum, p) => sum + p.triangles, 0)
    await expect(page.locator('.scene-status')).toContainText(n.toLocaleString('en-US'))
    expect((await imageSignature(page)).area).toBeGreaterThan(300)
  }
  const picture = await imageSignature(page)
  await page.locator('.scene').press('ArrowRight')
  expect((await imageSignature(page)).signature).not.toBe(picture.signature)
  await page.getByRole('button', { name: '上面', exact: true }).click()
  const top = await imageSignature(page)
  await page.getByRole('button', { name: 'ワイヤー' }).click()
  expect((await imageSignature(page)).signature).not.toBe(top.signature)
  await page.getByRole('button', { name: '点群' }).click()
  expect((await imageSignature(page)).area).toBeGreaterThan(10)
  await page.getByRole('button', { name: '表示を広げる' }).click()
  await expect(page.locator('.inspector')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(page.locator('.inspector')).toBeVisible()
  expect(failures).toEqual([])
})

test('edit, recolor, hide a component, export and restore from shared URL', async ({ page }) => {
  await page.goto('./?lang=en')
  await ready(page)
  const before = await imageSignature(page)
  const span = page.locator('[data-field=span] input[type=number]')
  await span.fill('34.1')
  await span.blur()
  await page.getByRole('button', { name: 'Orange' }).click()
  await page.getByRole('button', { name: 'Engines', exact: true }).click()
  await page.getByRole('button', { name: 'Dimensions' }).click()
  const after = await imageSignature(page)
  expect(after.signature).not.toEqual(before.signature)
  const obj = (await exported(page, 'obj')).toString()
  expect(obj).toContain('g main_wing_')
  expect(obj).not.toContain('g engine_')
  expect(obj).not.toMatch(/NaN|Infinity/)
  const count = catalog.cases.a320.parts
    .filter((p) => p.group !== 'engine')
    .reduce((n, p) => n + p.vertices, 0)
  expect(obj.match(/^v /gm)).toHaveLength(count)
  const csv = (await exported(page, 'csv')).toString()
  expect(csv.split('\n')[0]).toBe('component,material,x_m,y_m,z_m')
  expect(csv.trimEnd().split('\n')).toHaveLength(count + 1)
  expect(csv).not.toContain('engine,')
  const glb = await exported(page, 'glb')
  expect(glb.subarray(0, 4).toString()).toBe('glTF')
  expect(glb.readUInt32LE(4)).toBe(2)
  expect(glb.readUInt32LE(8)).toBe(glb.length)
  const document = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
  const names = document.nodes.map((node: { name: string }) => node.name)
  expect(names).toContain('main_wing')
  expect(names).not.toContain('engine')
  const paint = document.materials.find((mat: { name: string }) => mat.name === 'accent')
    .pbrMetallicRoughness.baseColorFactor
  expect(paint[0]).toBeGreaterThan(paint[2])
  const png = await exported(page, 'png')
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(png.byteLength).toBeGreaterThan(20000)
  await page.getByRole('button', { name: 'Share link' }).click()
  const shared = await page.getByRole('textbox', { name: 'URL' }).inputValue()
  await page.goto(shared)
  await ready(page)
  await expect(span).toHaveValue('34.1')
  await expect(page.getByRole('button', { name: 'Engines', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(page.getByRole('button', { name: 'Orange' })).toHaveAttribute('aria-pressed', 'true')
  const url = new URL((await page.locator('.analysis a').getAttribute('href'))!)
  expect(url.pathname).toBe('/IAEA/')
  expect(url.searchParams.get('span_m')).toBe('34.1')
  expect(url.searchParams.get('area_m2')).toBe('102.30')
  await page.locator('.geometry .reset').click()
  await expect(span).toHaveValue('40.0')
})

test('software rendering, language, focus, explosion and small screens', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (type: string, ...args: unknown[]) {
        return type === 'webgl2' ? null : Reflect.apply(original, this, [type, ...args])
      },
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./?model=drone&lang=ja&dark=1')
  await ready(page)
  await expect(page.locator('canvas[data-renderer]')).toHaveAttribute('data-renderer', 'cpu')
  expect((await imageSignature(page)).area).toBeGreaterThan(300)
  await page.locator('.language').click()
  await page.getByRole('button', { name: 'Exploded view' }).click()
  await page.getByRole('button', { name: 'Dimensions' }).click()
  await expect(page.getByRole('button', { name: 'Exploded view' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  for (const width of [320, 390, 768, 820, 1050, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(scan.violations).toEqual([])
})

test('failed geometry request offers a working retry', async ({ page }) => {
  await page.route('**/models/*.bin', (r) => r.abort(), { times: 1 })
  await page.goto('./?lang=en')
  await page.getByRole('button', { name: 'Retry' }).click()
  await ready(page)
  await expect(page.locator('.model-name')).toContainText('A320')
})
