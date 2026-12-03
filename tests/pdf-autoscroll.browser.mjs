import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { pdfFixture } from './helpers/pdf-fixture.mjs'

let browser
const script = await readFile('public/pdfjs/web/viewer-autoscroll.js', 'utf8')
const css = await readFile('public/pdfjs/web/viewer-autoscroll.css', 'utf8')
before(async () => {
  browser = await chromium.launch({ ...(process.env.CI ? {} : { channel: 'chrome' }),
    args: ['--disable-blink-features=MiddleClickAutoscroll'] })
})
after(async () => { await browser?.close() })

async function setup(t) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
  t.after(() => context.close())
  const page = await context.newPage()
  await page.setContent(`<style>body{margin:0}#viewerContainer{position:absolute;left:40px;top:40px;width:600px;height:400px;overflow:auto;scroll-behavior:smooth}.page{width:1800px;height:6000px;background:linear-gradient(#eee,#888)}button,a,input{position:absolute;top:20px}button{left:20px}a{left:130px}input{left:260px}</style>
    <div id="viewerContainer" tabindex="0"><div class="page"><button>Acción</button><a href="#reference">Referencia</a><input aria-label="Nota"><p style="position:absolute;top:100px;left:30px">Texto seleccionable del documento</p></div></div>`)
  await page.addStyleTag({ content: css })
  await page.addScriptTag({ content: script })
  await page.evaluate(() => {
    window.strokes = 0; window.clicks = 0; window.escapes = 0
    document.querySelector('.page').addEventListener('pointerdown', () => window.strokes++)
    document.querySelector('button').addEventListener('click', () => window.clicks++)
    document.addEventListener('keydown', event => { if (event.key === 'Escape') window.escapes++ })
  })
  const now = new Date()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now.getTime() + 1000))
  return page
}

const position = page => page.locator('#viewerContainer').evaluate(node => ({ x: node.scrollLeft, y: node.scrollTop }))
const marker = page => page.locator('.pdfjs-autoscroll-anchor')

test('middle click latches; the dead zone pauses and pointer distance controls both scroll axes', async t => {
  const page = await setup(t)
  await page.mouse.click(330, 250, { button: 'middle' })
  await expect(marker(page)).toHaveCount(1)
  await page.clock.runFor(300)
  assert.deepEqual(await position(page), { x: 0, y: 0 })
  await page.mouse.move(430, 370)
  await page.clock.runFor(300)
  const fast = await position(page)
  assert.ok(fast.x > 50 && fast.y > 80, JSON.stringify(fast))
  await page.locator('#viewerContainer').evaluate(node => { node.scrollTop = 0; node.scrollLeft = 0 })
  await page.mouse.move(330, 275)
  await page.clock.runFor(300)
  const slow = await position(page)
  assert.ok(slow.y > 0 && slow.y < fast.y / 4, JSON.stringify({ fast, slow }))
  assert.equal(slow.x, 0)
  assert.equal(await page.evaluate(() => window.strokes), 0, 'middle scrolling must not start an annotation')
})

test('Escape stops before the viewer close shortcut; scrolling stays stopped and styles are restored', async t => {
  const page = await setup(t)
  await page.mouse.click(330, 250, { button: 'middle' })
  await page.mouse.move(330, 370)
  await page.clock.runFor(200)
  await page.keyboard.press('Escape')
  await expect(marker(page)).toHaveCount(0)
  const stopped = await position(page)
  await page.clock.runFor(500)
  assert.deepEqual(await position(page), stopped)
  assert.equal(await page.evaluate(() => window.escapes), 0)
  assert.equal(await page.locator('#viewerContainer').evaluate(node => node.classList.contains('pdfjs-autoscroll-container')), false)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => window.escapes), 1)
})

test('holding the wheel scrolls while held and stops on release; another middle click can latch again', async t => {
  const page = await setup(t)
  await page.mouse.move(330, 250)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(330, 370)
  await page.clock.runFor(250)
  assert.ok((await position(page)).y > 30)
  await page.mouse.up({ button: 'middle' })
  await expect(marker(page)).toHaveCount(0)
  await page.mouse.click(330, 250, { button: 'middle' })
  await expect(marker(page)).toHaveCount(1)
  await page.mouse.click(330, 250, { button: 'middle' })
  await expect(marker(page)).toHaveCount(0)
})

test('the stop click cannot activate a button or annotation; subsequent clicks, fields and middle-clicked links work', async t => {
  const page = await setup(t)
  await page.mouse.click(330, 250, { button: 'middle' })
  await page.getByRole('button', { name: 'Acción' }).click()
  await expect(marker(page)).toHaveCount(0)
  assert.equal(await page.evaluate(() => window.clicks), 0)
  assert.equal(await page.evaluate(() => window.strokes), 0)
  await page.getByRole('button', { name: 'Acción' }).click()
  assert.equal(await page.evaluate(() => window.clicks), 1)
  await page.getByRole('textbox', { name: 'Nota' }).fill('Apunte')
  await page.getByRole('textbox', { name: 'Nota' }).click({ button: 'middle' })
  await expect(marker(page)).toHaveCount(0)
  assert.equal(await page.getByRole('textbox', { name: 'Nota' }).inputValue(), 'Apunte')
  const untouched = await page.getByRole('link', { name: 'Referencia' }).evaluate(link => link.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true })))
  assert.equal(untouched, true)
  await expect(marker(page)).toHaveCount(0)
})

test('blur, wheel input and leaving the viewer stop the animation', async t => {
  const page = await setup(t)
  await page.mouse.click(330, 250, { button: 'middle' })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(marker(page)).toHaveCount(0)
  await page.mouse.click(330, 250, { button: 'middle' })
  await page.mouse.wheel(0, 30)
  await expect(marker(page)).toHaveCount(0)
  await page.mouse.click(330, 250, { button: 'middle' })
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseout', { relatedTarget: null })))
  await expect(marker(page)).toHaveCount(0)
})

test('the real PDF.js iframe scrolls its PDF with native autoscroll disabled and stops when the board hides it', async t => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 } })
  t.after(() => context.close())
  const page = await context.newPage()
  const publicRoot = resolve('public')
  await page.route('https://autoscroll.test/**', async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname)
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<iframe style="position:fixed;inset:0;width:100%;height:100%;border:0" src="/pdfjs/web/viewer.html?file=/fixture.pdf#zoom=page-width"></iframe>' })
    if (pathname === '/fixture.pdf') return route.fulfill({ contentType: 'application/pdf', body: pdfFixture(8) })
    const file = resolve(publicRoot, '.' + pathname)
    assert.ok(file.startsWith(publicRoot + sep))
    try { return route.fulfill({ body: await readFile(file), contentType: ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' })[extname(file)] || 'application/octet-stream' }) }
    catch { return route.fulfill({ status: 404, body: '{}' }) }
  })
  await page.goto('https://autoscroll.test/')
  const iframe = page.frames().find(frame => frame.url().includes('viewer.html'))
  assert.ok(iframe)
  await iframe.waitForFunction(() => window.PDFViewerApplication?.pdfDocument?.numPages === 8 && document.querySelector('#viewerContainer')?.scrollHeight > innerHeight)
  await iframe.locator('.page canvas').first().waitFor()
  const container = iframe.locator('#viewerContainer'), bounds = await container.boundingBox()
  const x = bounds.x + bounds.width / 2, y = bounds.y + 200
  await page.mouse.click(x, y, { button: 'middle' })
  await expect(iframe.locator('.pdfjs-autoscroll-anchor')).toHaveCount(1)
  await page.mouse.move(x, y + 130)
  await expect.poll(() => container.evaluate(node => node.scrollTop)).toBeGreaterThan(100)
  await page.keyboard.press('Escape')
  await expect(iframe.locator('.pdfjs-autoscroll-anchor')).toHaveCount(0)
  assert.equal(await iframe.evaluate(() => PDFViewerApplication.pdfDocument.numPages), 8)
  await page.mouse.click(x, y, { button: 'middle' })
  await expect(iframe.locator('.pdfjs-autoscroll-anchor')).toHaveCount(1)
  await page.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({ type: 'board-reader:visibility', visible: false }, location.origin))
  await expect(iframe.locator('.pdfjs-autoscroll-anchor')).toHaveCount(0)
})
