import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, relative, extname } from 'node:path'
import { chromium, expect } from '@playwright/test'

test('the split production board loads and edits text without module initialization errors', async () => {
  const root = resolve('public')
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    const file = resolve(root, '.' + pathname)
    if (relative(root, file).startsWith('..')) { res.writeHead(403).end(); return }
    try { res.setHeader('content-type', mime[extname(file)] ?? 'application/octet-stream'); res.end(await readFile(file)) }
    catch { res.writeHead(404).end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.routeWebSocket('**', socket => socket.close())
    await page.route('**/rooms/resolve?*', route => route.fulfill({ json: { roomId: 'build-smoke' } }))
    await page.addInitScript(() => localStorage.setItem('komuboard-identity-nudged', '1'))
    await page.goto(`http://127.0.0.1:${server.address().port}/study-board/index.html?room=build-smoke`)
    try { await page.waitForFunction(() => !!window.__komuboard?.canvas) }
    catch (error) { throw new Error(`${error.message}; browser errors: ${JSON.stringify(errors)}`) }
    await page.keyboard.press('t')
    await page.mouse.click(300, 300)
    const editor = page.locator('.komu-text-editor[contenteditable=true]')
    await editor.fill('Texto de compilación')
    await editor.press('Control+Enter')
    await expect(page.locator('.komu-text[data-id]')).toContainText('Texto de compilación')
    await page.keyboard.press('Control+f')
    const search = page.getByRole('searchbox', { name: 'Buscar en la pizarra' })
    await expect(search).toBeFocused(); await search.fill('compilacion')
    await expect(page.locator('.board-find-count')).toHaveText('1 de 1')
    await expect(page.locator('.board-find-veil')).toBeVisible()
    await search.press('Escape'); await expect(search).toBeHidden()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await new Promise(resolve => server.close(resolve))
  }
})
