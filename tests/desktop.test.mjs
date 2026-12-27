import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { desktopEnvironment } from '../scripts/desktop-environment.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'

test('desktop builds discard dotenv secrets and cloud deployment settings without modifying the parent environment', () => {
  const parent = { PATH: 'tools', GROQ_API_KEY: 'secret', VERCEL: '1', NEXT_PUBLIC_DEPLOYMENT_URL: 'remote', VITE_TOKEN: 'private', APP_AUTH_SECRET: 'private' }
  const env = desktopEnvironment(parent, [{ gpt5mini: 'azure-key', INSCREEN_CONFIG_SEED: 'seed', PIZARRA_BACKEND_URL: 'different' }])
  for (const key of ['GROQ_API_KEY', 'VERCEL', 'NEXT_PUBLIC_DEPLOYMENT_URL', 'VITE_TOKEN', 'APP_AUTH_SECRET', 'gpt5mini', 'INSCREEN_CONFIG_SEED']) assert.equal(env[key], '')
  assert.equal(env.PATH, 'tools')
  assert.equal(env.CURSADO_DESKTOP_BUILD, '1')
  assert.equal(env.VITE_CURSADO_DESKTOP, '1')
  assert.equal(env.PIZARRA_BACKEND_URL, 'https://cursado-realtime.dariorafael2005.workers.dev')
  assert.equal(parent.GROQ_API_KEY, 'secret')
})

test('portable distribution has its runtime, both board engines, local Next assets and no dotenv files', async () => {
  const root = path.resolve('desktop-dist/Cursado-portable')
  for (const name of ['Cursado.exe', 'runtime/node.exe', 'runtime/LICENSE.txt', 'app/server.js', 'app/.next-desktop/BUILD_ID', 'app/public/pizarra/index.html', 'app/public/study-board/index.html']) {
    assert.ok((await readFile(path.join(root, name))).length > 0, name)
  }
  async function check(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      assert.equal(entry.name.startsWith('.env'), false, `Private environment file: ${entry.name}`)
      if (entry.isDirectory()) await check(path.join(dir, entry.name))
    }
  }
  await check(root)
  const bytes = await readFile('desktop-dist/Cursado.exe')
  assert.equal(bytes.subarray(0, 2).toString(), 'MZ')
})

test('single EXE extracts the complete application without downloading a runtime', { timeout: 120000 }, async t => {
  const zip = await readFile('desktop-dist/Cursado-portable.zip')
  const version = createHash('sha256').update(zip).digest('hex')
  const processHandle = spawn(path.resolve('desktop-dist/Cursado.exe'), ['--check'], { windowsHide: true, stdio: 'ignore' })
  t.after(() => { if (processHandle.exitCode === null) processHandle.kill() })
  const [code] = await once(processHandle, 'exit')
  assert.equal(code, 0, code === 0 ? '' : await readFile(path.join(process.env.TEMP, 'cursado-extract-check.log'), 'utf8').catch(() => 'El ejecutable no completó la extracción'))
  const extracted = path.join(process.env.LOCALAPPDATA, 'Cursado/versions', version.slice(0, 16))
  assert.match(await readFile(path.join(extracted, 'check-ok.txt'), 'utf8'), /Paquete completo/)
  assert.equal(await readFile(path.join(extracted, '.complete'), 'utf8'), version)
})
