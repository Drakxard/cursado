import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfFixture } from './helpers/pdf-fixture.mjs'

test('pin captures the current paragraph within a page after scroll and zoom', async () => {
  const source = await readFile(new URL('../public/pdfjs/web/viewer-custom.js', import.meta.url), 'utf8')
  const implementation = source.slice(source.indexOf('  function createNodePositionButton()'), source.indexOf('  async function restoreBoardReadingPosition('))
  const pdf = await getDocument({ data: new Uint8Array(pdfFixture(12)) }).promise
  try {
    const page = await pdf.getPage(12), intrinsic = page.getViewport({ scale: 1 })
    let click, keydown, scale = 1.5, scrollY = .2
    const messages = []
    const button = { addEventListener(type, handler) { if (type === 'click') click = handler }, setAttribute() {}, click() { click() } }
    const viewer = {
      _location: { pdfOpenParams: '#page=1&zoom=100,0,792' },
      update() {
        // PDF.js converts the visible corner from zoomed pixels to PDF coordinates.
        const display = page.getViewport({ scale })
        const [x, y] = display.convertToPdfPoint(display.width * .1, display.height * scrollY)
        this._location = { pdfOpenParams: `#page=12&zoom=${scale * 100},${x},${y}` }
      },
      getPageView(index) { assert.equal(index, 11); return { pdfPage: page } },
    }
    const state = { query: { boardReader: true }, boardNodeContext: { canPin: true }, boardReadingHash: '#page=1&zoom=100,0,792', app: { pdfViewer: viewer } }
    vm.runInNewContext(`${implementation}\ncreateNodePositionButton()`, {
      state, URLSearchParams,
      document: { createElement: () => button, getElementById: id => id === 'toolbarViewerRight' ? { prepend() {} } : null, addEventListener(type, handler) { if (type === 'keydown') keydown = handler } },
      isEditableTarget: target => target?.editable === true,
      updateNodePositionButton() { button.hidden = false }, postToParent: message => messages.push(message),
    })
    click()
    const first = messages.at(-1)
    assert.equal(first.anchor.page, 12)
    assert.ok(Math.abs(first.anchor.y - .2) < 1e-10)
    assert.ok(first.anchor.y * intrinsic.height > 0)
    assert.match(first.hash, /^#page=12&zoom=150,/)

    scrollY = .6
    click()
    const second = messages.at(-1)
    assert.equal(second.anchor.page, first.anchor.page)
    assert.ok(Math.abs(second.anchor.y - .6) < 1e-10)
    assert.notEqual(second.anchor.y, first.anchor.y)

    for (scale of [1, 2, 2.5]) {
      click()
      const current = messages.at(-1)
      assert.ok(Math.abs(current.anchor.y - second.anchor.y) < 1e-10)
      assert.ok(Math.abs(current.anchor.x - second.anchor.x) < 1e-10)
      assert.notEqual(current.hash, second.hash)
    }
    state.boardNodeContext.canPin = false
    click()
    assert.equal(messages.length, 5)
    state.boardNodeContext.canPin = true; button.disabled = false
    let prevented = false
    const key = { key: 'Enter', target: { closest: () => null }, preventDefault() { prevented = true }, stopImmediatePropagation() {} }
    keydown(key)
    assert.equal(prevented, true); assert.equal(messages.length, 6)
    button.disabled = false
    for (const extra of [{ repeat: true }, { ctrlKey: true }, { isComposing: true }, { target: { editable: true } }, { target: { closest: () => ({}) } }]) keydown({ ...key, ...extra })
    assert.equal(messages.length, 6)
  } finally {
    await pdf.destroy()
  }
})
