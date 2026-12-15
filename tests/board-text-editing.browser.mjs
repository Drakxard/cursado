import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

test('text editing survives switching tabs and starts with compact formatting controls', { timeout: 60000 }, async t => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      import * as Y from './pizarra-sync/packages/client-web/node_modules/yjs';
      import { Awareness } from './pizarra-sync/packages/client-web/node_modules/y-protocols/awareness';
      import { TextLayer } from './pizarra-sync/packages/client-web/src/text-layer';
      const doc = new Y.Doc();
      window.doc = doc;
      window.layer = new TextLayer({ container: document.querySelector('#board'), doc,
        awareness: new Awareness(doc), camera: () => ({ x: 0, y: 0, scale: 1 }) });
      window.start = () => window.layer.editOrCreate({ x: 200, y: 250 });
      window.start();
    ` }, bundle: true, format: 'esm', write: false, loader: { '.css': 'empty' }, define: { 'import.meta.env': '{}' },
  })
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' })
  t.after(() => browser.close())
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('pageerror', error => assert.fail(error.message))
  const css = await readFile('pizarra-sync/packages/client-web/src/styles.css', 'utf8')
  await page.route('http://text.test/**', route => route.fulfill({
    contentType: route.request().url().endsWith('app.js') ? 'text/javascript' : 'text/html',
    body: route.request().url().endsWith('app.js') ? bundle.outputFiles[0].text :
      `<style>${css}</style><div id="board" style="position:relative;width:100vw;height:100vh"></div><button id="outside">Outside</button><script type="module" src="/app.js"></script>`,
  }))
  await page.goto('http://text.test/')
  await page.clock.install()
  await page.clock.pauseAt(new Date())
  const editor = page.locator('[contenteditable="true"]')
  const bar = page.locator('.komu-text-bar')
  await expect(bar).toBeVisible()
  const visibleActions = () => bar.locator(':scope > button:visible').evaluateAll(nodes => nodes.map(node => node.dataset.act))
  assert.deepEqual((await visibleActions()).sort(), ['align', 'color', 'expand', 'size'])
  await expect(bar.locator('[data-swatch]')).toHaveCSS('border-radius', '50%')
  await bar.locator('[data-act="align"]').click()
  await page.locator('[data-align="center"]').click()
  await expect(editor).toHaveCSS('text-align', 'center')
  await bar.locator('[data-act="expand"]').click()
  await expect(bar.locator('[data-act="font"]')).toBeVisible()
  await editor.fill('Texto pendiente')
  await expect(bar).toBeHidden()
  await page.clock.runFor(10000)
  await expect(bar).toBeHidden()
  await editor.press('End')
  await editor.press('!')
  await expect(bar).toBeHidden()
  await expect(editor).toHaveText('Texto pendiente!')
  await editor.press('ArrowLeft')
  const caret = await page.evaluate(() => getSelection().anchorOffset)
  const other = await context.newPage()
  await other.goto('about:blank')
  await other.bringToFront()
  await expect(editor).toHaveCount(1)
  await page.bringToFront()
  await expect(editor).toBeFocused()
  assert.equal(await page.evaluate(() => getSelection().anchorOffset), caret)
  // Embedded boards checkpoint when hidden. The saved editor must resume at
  // the same caret, including repeated hide notifications before returning.
  await page.evaluate(() => { window.resumeEdit = layer.suspendStudyEdit() })
  await expect(editor).toHaveCount(0)
  assert.equal(await page.evaluate(() => [...doc.getMap('objects').values()][0].get('runs').map(run => run.text).join('')), 'Texto pendiente!')
  await page.evaluate(() => { window.resumeEdit ??= layer.suspendStudyEdit() })
  await page.evaluate(() => { const resume = window.resumeEdit; window.resumeEdit = undefined; resume?.() })
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('Texto pendiente!')
  assert.equal(await page.evaluate(() => getSelection().anchorOffset), caret)
  await expect(bar).toBeHidden()
  await page.clock.runFor(5000)
  await expect(bar).toBeHidden()
  await editor.press('!')
  await expect(bar).toBeHidden()
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)
  await page.clock.runFor(5000)
  await expect(bar).toBeHidden()
  assert.equal(await page.evaluate(() => doc.getMap('objects').size), 1)
  // Re-entering existing text is an explicit opportunity to use the toolbar.
  // The same entry point is used by the second click on a selected text box.
  await page.evaluate(() => layer.editOrCreate({ x: 205, y: 255 }))
  await expect(bar).toBeVisible()
  assert.equal(await page.evaluate(() => getSelection().isCollapsed), true)
  assert.equal(await page.evaluate(() => {
    const selection = getSelection(), editable = document.querySelector('[contenteditable=true]')
    const remaining = document.createRange()
    remaining.selectNodeContents(editable)
    remaining.setStart(selection.focusNode, selection.focusOffset)
    return remaining.toString()
  }), '')
  const previousText = await editor.textContent()
  await editor.press('X')
  await expect(editor).toHaveText(previousText + 'X')
  await expect(bar).toBeHidden()
  await editor.press('Control+Enter')
  await page.evaluate(() => start())
  await expect(bar).toBeVisible()
  await expect(bar).toHaveClass(/editing-compact/)
  await expect(bar.locator('[data-act="font"]')).toBeHidden()
  await editor.fill('Confirmar con clic')
  await page.locator('#outside').click({ force: true })
  await expect(editor).toHaveCount(0)
})
