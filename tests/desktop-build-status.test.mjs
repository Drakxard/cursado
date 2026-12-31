import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('Windows update discovery detects GitHub builds without generating a local executable', { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cursado-build-status-'))
  const script = await readFile('tests/helpers/run-desktop-in-memory.ps1', 'utf8')
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, CURSADO_UPDATE_TEST_ROOT: root }, encoding: 'utf8', windowsHide: true, timeout: 25000 })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.equal(run.stdout.match(/^PASS /gm)?.length, 4, run.stdout)
  assert.equal((await readdir(root, { recursive: true })).some(name => /\.exe$/i.test(name)), false)
})
