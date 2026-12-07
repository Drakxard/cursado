import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { pdfFixture } from './helpers/pdf-fixture.mjs'

async function setup(t, bytes = pdfFixture(1), nodeContext = null) {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  await page.route('https://pdf-shortcuts.test/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
      <style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style>
      <iframe src="/pdfjs/web/viewer.html?file=%2Fsample.pdf&amp;boardReader=1&amp;viewerMode=inline"></iframe>
      <script>window.closes=0;window.positions=[];window.restores=[];window.nodeContext=${JSON.stringify(nodeContext)};
      addEventListener('message',event=>{
        if(event.data?.type==='viewerRequestClose')window.closes++;
        if(event.data?.type==='board-reader:ready'&&window.nodeContext)event.source.postMessage({type:'board-reader:node-context',...window.nodeContext},location.origin);
        if(event.data?.type==='viewerToggleNodePosition'){window.positions.push(event.data.hash);window.nodeContext.positionPinned=!window.nodeContext.positionPinned;event.source.postMessage({type:'board-reader:node-context',...window.nodeContext},location.origin)};
        if(event.data?.type==='viewerReadingPositionRestored')window.restores.push(event.data);
      });</script>` })
    if (url.pathname === '/sample.pdf') return route.fulfill({ body: Buffer.from(bytes), contentType: 'application/pdf' })
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} })
    try {
      return route.fulfill({ body: await readFile(`public${decodeURIComponent(url.pathname)}`), contentType:
        /\.(mjs|js)$/.test(url.pathname) ? 'text/javascript' : url.pathname.endsWith('.css') ? 'text/css' : url.pathname.endsWith('.html') ? 'text/html' : 'application/octet-stream' })
    } catch { return route.fulfill({ status: 404 }) }
  })
  await page.goto('https://pdf-shortcuts.test/')
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('#editorFreeTextButton')).toHaveClass(/pdfjs-custom-editor-tool-button/)
  const pdf = page.frames().find(frame => frame.url().includes('viewer.html'))
  await pdf.waitForFunction(() => window.PDFViewerApplication?.pdfDocument?.numPages > 0 &&
    window.PDFViewerApplication.pdfViewer.getPageView(0)?.renderingState === 3)
  await frame.locator('#viewerContainer').click({ position: { x: 10, y: 100 } })
  return { page, frame, pdf }
}

const mode = pdf => pdf.evaluate(() => window.PDFViewerApplication.pdfViewer.annotationEditorMode)

test('reader toolbar shows the node pin and keeps printing only in the tools menu', async t => {
  const { frame } = await setup(t)
  const pin = frame.locator('#boardNodePositionButton')
  await expect(pin).toBeVisible()
  await expect(pin).toBeDisabled()
  await expect(pin).toHaveAttribute('title',/Seleccioná un nodo/)
  for (const id of ['pdfjs-custom-tag-button','pagesZipButton','editorStampButton','printButton'])
    await expect(frame.locator('#'+id)).toBeHidden()
  await frame.locator('#secondaryToolbarToggleButton').click()
  await expect(frame.locator('#secondaryPrint')).toBeVisible()
  await expect(frame.locator('#secondaryPagesZipButton')).toBeHidden()
})

test('T arms text placement; Escape commits text and exits the tool before a later Escape returns to the board', async t => {
  const { page, frame, pdf } = await setup(t)
  await page.keyboard.press('t')
  await expect.poll(() => mode(pdf)).toBe(3)
  await expect(frame.locator('.freeTextEditor')).toHaveCount(0)
  await frame.locator('.page[data-page-number="1"]').click({ position: { x: 240, y: 240 } })
  const editor = frame.locator('.freeTextEditor [contenteditable=true]')
  await expect(editor).toBeFocused()
  await page.keyboard.type('Texto nuevo con m y t')
  await expect.poll(() => mode(pdf)).toBe(3)
  await page.keyboard.press('Escape')
  await expect.poll(() => mode(pdf)).toBe(0)
  await expect(frame.locator('.freeTextEditor')).toContainText('Texto nuevo con m y t')
  assert.equal(await page.evaluate(() => window.closes), 0)
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => window.closes)).toBe(1)
})

test('the highlight button marks text selected before activating the tool', async t => {
  const { page, frame, pdf } = await setup(t)
  const text = frame.locator('.textLayer span').filter({ hasText: 'PAGE 1' }).first()
  const box = await text.boundingBox()
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  const selected = await pdf.evaluate(() => document.getSelection().toString())
  assert.ok(selected.includes('PAGE'))
  await expect.poll(() => mode(pdf)).toBe(0)
  await frame.locator('#editorHighlightButton').click()
  await expect(frame.locator('.highlightEditor')).toHaveCount(1)
  await expect.poll(() => pdf.evaluate(() => window.PDFViewerApplication.pdfDocument.annotationStorage.size)).toBe(1)
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()
  await page.keyboard.press('Escape')
  await frame.locator('#editorHighlightButton').click()
  await expect.poll(() => mode(pdf)).toBe(9)
  await expect(frame.locator('.highlightEditor')).toHaveCount(1)
})

test('Escape leaves the highlight tool selected by its button without closing the PDF', async t => {
  const { page, frame, pdf } = await setup(t)
  await frame.locator('#editorHighlightButton').click()
  await expect.poll(() => mode(pdf)).toBe(9)
  await page.keyboard.press('Escape')
  await expect.poll(() => mode(pdf)).toBe(0)
  assert.equal(await page.evaluate(() => window.closes), 0)
  await page.keyboard.press('t')
  await expect.poll(() => mode(pdf)).toBe(3)
  await expect(frame.locator('.freeTextEditor')).toHaveCount(0)
})

test('M highlights quietly; clicking an existing mark opens its menu and holding the tool opens only its settings', async t => {
  const { page, frame, pdf } = await setup(t)
  await page.keyboard.press('m')
  await expect.poll(() => mode(pdf)).toBe(9)
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()
  const text = frame.locator('.textLayer span').filter({ hasText: 'PAGE 1' }).first()
  const box = await text.boundingBox()
  await page.mouse.move(box.x + 1, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  const mark = frame.locator('.highlightEditor').first()
  await expect(mark).toBeAttached()
  await expect(mark.locator('.editToolbar')).toBeHidden()
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect.poll(() => mode(pdf)).toBe(0)
  assert.equal(await page.evaluate(() => window.closes), 0)
  await mark.locator('.internal').click()
  await expect(mark.locator('.editToolbar')).toBeVisible()
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()

  const button = frame.locator('#editorHighlightButton'), tool = await button.boundingBox()
  await page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2)
  await page.mouse.down()
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeVisible()
  await page.mouse.up()
  await expect(mark.locator('.editToolbar')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()
  assert.equal(await page.evaluate(() => window.closes), 0)
})

test('search fields and modified shortcuts retain their normal keyboard behavior', async t => {
  const { page, frame, pdf } = await setup(t)
  await page.keyboard.press('Control+f')
  const input = frame.locator('#findInput')
  await expect(input).toBeFocused()
  await input.fill('mt')
  await expect.poll(() => mode(pdf)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(frame.locator('#findbar')).toHaveClass(/hidden/)
  assert.equal(await page.evaluate(() => window.closes), 0)
})

test('a saved highlight opens its edit menu with one click after reopening the PDF', async t => {
  const first = await setup(t)
  await first.page.keyboard.press('m')
  await expect.poll(() => mode(first.pdf)).toBe(9)
  const box = await first.frame.locator('.textLayer span').filter({ hasText: 'PAGE 1' }).first().boundingBox()
  await first.page.mouse.move(box.x + 1, box.y + box.height / 2)
  await first.page.mouse.down()
  await first.page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 10 })
  await first.page.mouse.up()
  await expect(first.frame.locator('.highlightEditor')).toHaveCount(1)
  await first.page.keyboard.press('Escape')
  await expect.poll(() => mode(first.pdf)).toBe(0)
  const bytes = await first.pdf.evaluate(async () => Array.from(await window.PDFViewerApplication.pdfDocument.saveDocument()))
  const { page, frame } = await setup(t, bytes)
  await expect(frame.locator('.highlightAnnotation')).toHaveCount(1)
  await frame.locator('.textLayer span[aria-owns]').filter({ hasText: 'PAGE 1' }).click()
  await expect(frame.locator('.highlightEditor .editToolbar')).toBeVisible()
  await expect(frame.locator('#editorHighlightParamsToolbar')).toBeHidden()
  assert.equal(await page.evaluate(() => window.closes), 0)
})

test('node position button toggles independently and restoration acknowledges only a rendered target page', async t => {
  const { page, frame, pdf } = await setup(t, pdfFixture(4), {nodeId:'topic-a',pdfId:'source',canPin:true,positionPinned:false})
  const button = frame.locator('#boardNodePositionButton')
  await expect(button).toBeVisible()
  await expect(button).toHaveAttribute('aria-pressed','false')
  await expect(button.locator('.pin-head')).toHaveCSS('fill','none')
  await pdf.evaluate(() => window.PDFViewerApplication.pdfLinkService.setHash('page=3&zoom=125,0,120'))
  await expect.poll(() => pdf.evaluate(() => window.PDFViewerApplication.pdfViewer._location?.pageNumber)).toBe(3)
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed','true')
  await expect(button.locator('.pin-head')).toHaveCSS('fill','rgb(234, 179, 8)')
  const pinned = await page.evaluate(() => window.positions[0])
  assert.match(pinned,/page=3&zoom=/)
  await button.click();await expect(button).toHaveAttribute('aria-pressed','false')
  await expect(button.locator('.pin-head')).toHaveCSS('fill','none')
  await page.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({type:'board-reader:node-context',nodeId:'topic-b',pdfId:'source',canPin:true,positionPinned:false},location.origin))
  await expect(button).toHaveAttribute('aria-pressed','false')
  await pdf.evaluate(() => window.PDFViewerApplication.pdfLinkService.setHash('page=1&zoom=100,0,0'))
  await page.evaluate(hash => document.querySelector('iframe').contentWindow.postMessage({type:'restoreViewerReadingPosition',hash,requestId:'topic-a'},location.origin), pinned)
  await expect.poll(() => page.evaluate(() => window.restores.length)).toBe(1)
  assert.equal(await page.evaluate(() => window.restores[0].error),undefined)
  assert.equal(await pdf.evaluate(() => window.PDFViewerApplication.pdfViewer._location.pdfOpenParams),pinned)
  assert.equal(await pdf.evaluate(() => window.PDFViewerApplication.pdfViewer.getPageView(2).renderingState),3)
})
