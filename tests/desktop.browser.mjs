import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'
import { chromium, expect } from '@playwright/test'
import { desktopBuildDirectory } from '../scripts/desktop-output.mjs'

test('packaged app starts with networking denied, opens Estudio and both board engines, and restores folder content', { timeout: 120000 }, async t => {
  const linux = process.platform === 'linux'
  const root = path.join(await desktopBuildDirectory(linux ? path.resolve('desktop-dist/linux') : undefined), 'Cursado-portable')
  const origin = 'http://127.0.0.1:47832'
  const server = spawn(path.join(root, linux ? 'runtime/node' : 'runtime/node.exe'), ['--require', path.resolve('tests/desktop-deny-network.cjs'), path.join(root, 'app/server.js')], {
    cwd: path.join(root, 'app'), windowsHide: true,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: '47832', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  server.stdout.on('data', bytes => { log += bytes })
  server.stderr.on('data', bytes => { log += bytes })
  t.after(async () => {
    if (server.exitCode === null) { server.kill(); await once(server, 'exit') }
    if (t.error) console.error(log.slice(-5000))
  })
  let ready = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(log)
    try {
      const response = await fetch(origin)
      if (response.ok && response.headers.get('x-cursado-desktop') === '1') { ready = true; break }
    } catch { /* Process still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  assert.ok(ready, log)
  const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome', headless: true })
  t.after(() => browser.close())
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort('internetdisconnected')
  })
  await context.routeWebSocket('**', socket => socket.close())
  const page = await context.newPage(), errors = [], failedLocalAssets = []
  page.on('pageerror', error => errors.push({ url: page.url(), message: error.message, stack: error.stack }))
  page.on('response', response => { if (response.url().startsWith(origin) && response.status() >= 400 && /\.(?:js|css|woff2?)(?:\?|$)/.test(response.url())) failedLocalAssets.push(response.url()) })
  await page.goto(origin)
  await expect(page.getByRole('navigation', { name: 'Elegir aplicación' })).toBeVisible()
  await page.getByRole('link', { name: 'Abrir organizador de estudio' }).click()
  await expect(page.getByRole('button', { name: /Seleccionar carpeta/i })).toBeVisible({ timeout: 20000 })
  // A genuine serializable FileSystemDirectoryHandle, not a mocked file API.
  // OPFS avoids automating the OS picker; physical external folder permission
  // remains an OS/browser integration and needs a manual selection.
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    async function write(name, value) {
      const parts = name.split('/'); let dir = root
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true })
      const writer = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable()
      await writer.write(JSON.stringify(value)); await writer.close()
    }
    await root.getDirectoryHandle('manifests', { create: true })
    await write('manifests/workspace-state.json', { workspaceTabs: {}, activeWorkspaceTabId: 'main', isMainWorkspaceTabVisible: true, customSubjects: {}, subjectWeekdays: {} })
    await write('offline-proof.json', { text: 'Guardado sin internet' })
    await write('progreso/importantes.json', { version: 1, tasks: [{ id: 'offline-task', text: 'Estudio sin internet', startDate: '2026-12-01', dueDate: '2027-01-01', url: '', topics: ['Prueba local'], topicBoardIds: ['offline-board'] }] })
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('local-workspace', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('workspace', { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('workspace', 'readwrite')
      tx.objectStore('workspace').put({ id: 'root-handle', handle: root })
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('inscreen.config-skipped.v1', '1')
  })
  await page.reload()
  await expect(page.getByRole('button', { name: /Seleccionar carpeta/i })).toHaveCount(0, { timeout: 20000 })
  await page.getByRole('navigation', { name: 'Pestañas de estudio' }).hover()
  await expect(page.getByRole('button', { name: 'Nueva pestaña', exact: true })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Nueva pestaña', exact: true }).click()
  await page.getByRole('dialog').getByPlaceholder('Nombre', { exact: true }).fill('Trabajo sin internet')
  await page.getByRole('dialog').getByRole('button', { name: 'Crear', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const manifests = await root.getDirectoryHandle('manifests')
    return (await (await (await manifests.getFileHandle('workspace-state.json')).getFile()).text()).includes('Trabajo sin internet')
  })).toBe(true)
  await page.reload()
  await page.getByRole('navigation', { name: 'Pestañas de estudio' }).hover()
  await expect(page.getByRole('button', { name: 'Trabajo sin internet', exact: true })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Application error')
  assert.equal(await page.evaluate(async () => JSON.parse(await (await (await (await navigator.storage.getDirectory()).getFileHandle('offline-proof.json')).getFile()).text()).text), 'Guardado sin internet')
  await page.keyboard.press('ArrowRight')
  const topic = page.getByRole('button', { name: 'Tema Prueba local. Abrir pizarra. Mantener presionado para cambiar el nombre', exact: true })
  await topic.click()
  const study = page.frameLocator('iframe[title="Pizarra de Estudio sin internet · Prueba local"]')
  await expect(study.locator('#board')).toBeVisible({ timeout: 25000 })
  await expect(study.locator('#board')).not.toHaveAttribute('inert', '')
  if (await page.getByRole('button', { name: 'Aceptar', exact: true }).isVisible()) await page.getByRole('button', { name: 'Aceptar', exact: true }).click()
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e00000'; ctx.fillRect(0, 0, 32, 32)
    return canvas.toDataURL().split(',')[1]
  })
  await study.locator('input[type=file][accept*="image/png"]').setInputFiles({ name: 'offline.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(study.locator('img[src^="blob:"]')).toHaveCount(1, { timeout: 15000 })
  await expect.poll(() => study.locator('img[src^="blob:"]').evaluate(img => img.complete && img.naturalWidth === 32)).toBe(true)
  await expect.poll(() => page.evaluate(async () => {
    const root = await navigator.storage.getDirectory(), dir = await (await root.getDirectoryHandle('progreso')).getDirectoryHandle('pizarra-sync')
    const record = JSON.parse(await (await (await dir.getFileHandle('offline-board.json')).getFile()).text())
    return Boolean(record.draft)
  })).toBe(true)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await topic.click()
  await expect(study.locator('img[src^="blob:"]')).toHaveCount(1, { timeout: 20000 })
  await expect.poll(() => study.locator('img[src^="blob:"]').evaluate(img => img.complete && img.naturalWidth === 32)).toBe(true)
  await page.getByRole('button', { name: 'Volver a Estudio', exact: true }).click()
  await page.goto(origin + '/study-board/index.html')
  await expect(page.locator('#app')).not.toBeEmpty({ timeout: 20000 })
  await page.evaluate(() => document.fonts.load('20px Caveat'))
  assert.equal(await page.evaluate(() => document.fonts.check('20px Caveat')), true)
  // Returning Home explicitly bypasses the saved study session redirect.
  await page.evaluate(() => sessionStorage.setItem('study-show-home-once', '1'))
  await page.goto(origin)
  await page.evaluate(() => { localStorage.setItem('pizarra-modo-local-preferido', '1') })
  await page.getByRole('link', { name: 'Abrir Pizarra', exact: true }).click()
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 25000 })
  await page.reload()
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 25000 })
  assert.deepEqual(failedLocalAssets, [])
  assert.deepEqual(errors, [])
})
