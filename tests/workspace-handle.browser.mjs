import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'

test('IndexedDB restores a real directory handle after closing the entire Chrome process', async t => {
  const { outputFiles } = await build({
    entryPoints: ['lib/local-workspace-client.ts'], bundle: true, write: false,
    platform: 'browser', format: 'iife', globalName: 'workspace',
  })
  const profiles = path.resolve('test-results/workspace-profiles')
  await mkdir(profiles, { recursive: true })
  const profile = await mkdtemp(path.join(profiles, 'chrome-'))
  let context
  t.after(async () => {
    await context?.close()
    assert.equal(path.dirname(profile), profiles)
    await rm(profile, { recursive: true, force: true })
  })
  const launch = async () => {
    context = await chromium.launchPersistentContext(profile, {
      ...(process.env.CI ? {} : { channel: 'chrome' }), headless: true,
    })
    await context.route('https://workspace.test/**', route => route.fulfill({
      contentType: 'text/html', body: `<script>${outputFiles[0].text}</script>`,
    }))
    const page = context.pages()[0]
    await page.goto('https://workspace.test/')
    return page
  }
  let page = await launch()
  await page.evaluate(async () => {
    // OPFS supplies a genuine, serializable directory handle without automating
    // a native picker. External folder permission prompts are covered separately.
    const root = await navigator.storage.getDirectory()
    const folder = await root.getDirectoryHandle('materiales', { create: true })
    const file = await folder.getFileHandle('apunte.txt', { create: true })
    const writer = await file.createWritable()
    await writer.write('Conservado después del reinicio')
    await writer.close()
    await workspace.persistWorkspaceHandle(folder)
  })
  await context.close()
  context = null
  page = await launch()
  const result = await page.evaluate(async () => {
    const folder = await workspace.loadWorkspaceHandle()
    const file = await folder.getFileHandle('apunte.txt')
    return { name: folder.name, text: await (await file.getFile()).text(), permission: await workspace.queryWorkspacePermission(folder) }
  })
  assert.deepEqual(result, { name: 'materiales', text: 'Conservado después del reinicio', permission: 'granted' })
})
