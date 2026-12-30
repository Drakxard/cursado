import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { desktopBuildDirectory } from '../scripts/desktop-output.mjs'
import { validateRelease } from '../desktop/linux/updates.mjs'

test('Linux .run extracts offline, Debian package has a launcher, and the server starts and stops from the stable entry point', { skip: process.platform !== 'linux', timeout: 180000 }, async t => {
  const directory = await desktopBuildDirectory(path.resolve('desktop-dist/linux'))
  const release = validateRelease(JSON.parse(await readFile(path.join(directory, 'desktop-linux-update.json'), 'utf8')))
  const archive = await readFile(path.join(directory, 'Cursado-linux-x64.tar.gz'))
  assert.equal(createHash('sha256').update(archive).digest('hex'), release.sha256)
  assert.equal(archive.length, release.size)
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'cursado-install-'))
  t.after(() => rm(temporary, { recursive: true, force: true }))
  const env = { ...process.env, XDG_DATA_HOME: temporary }
  const launcher = path.join(directory, 'Cursado-linux-x64.run')
  execFileSync('sh', [launcher, '--check'], { env, timeout: 90000 })
  const extracted = path.join(temporary, 'Cursado/versions', release.sha256)
  assert.equal(await readFile(path.join(extracted, '.complete'), 'utf8'), release.sha256)
  const entries = execFileSync('dpkg-deb', ['-c', path.join(directory, 'Cursado-linux-amd64.deb')], { encoding: 'utf8' })
  assert.match(entries, /usr\/share\/applications\/cursado.desktop/)
  assert.match(entries, /opt\/cursado\/Cursado.run/)
  assert.match(entries, /usr\/bin\/cursado/)
  const offlineEnv = { ...env, NODE_OPTIONS: `--require=${path.resolve('tests/desktop-deny-network.cjs')}` }
  t.after(() => { try { execFileSync('sh', [launcher, '--stop'], { env, timeout: 10000 }) } catch { /* Already stopped. */ } })
  execFileSync('sh', [launcher, '--no-browser'], { env: offlineEnv, timeout: 90000 })
  const response = await fetch('http://127.0.0.1:47831')
  assert.equal(response.headers.get('x-cursado-desktop'), '1')
  assert.ok(response.ok)
  await response.body.cancel()
  // Opening the same launcher reuses the running server and its stable origin.
  execFileSync('sh', [launcher, '--no-browser'], { env: offlineEnv, timeout: 10000 })
  execFileSync('sh', [launcher, '--stop'], { env, timeout: 10000 })
})
