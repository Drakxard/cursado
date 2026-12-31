import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('real Windows updater preserves the installed version through failures and selects prepared updates', { skip: process.platform !== 'win32', timeout: 60000 }, async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'cursado-updates-'))
  const executable = path.join(temporary, 'updates-test.exe')
  const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  const compile = spawnSync(csc, ['/nologo', '/target:exe', '/codepage:65001', '/r:System.Web.Extensions.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', `/out:${executable}`, path.resolve('desktop/Updates.cs'), path.resolve('tests/helpers/desktop-update-harness.cs')], { encoding: 'utf8', windowsHide: true })
  assert.equal(compile.status, 0, compile.stdout + compile.stderr)
  const run = spawnSync(executable, [path.join(temporary, 'state')], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.equal(run.stdout.match(/^PASS /gm)?.length, 4, run.stdout)
})

test('Windows update dialog offers immediate restart, background download and postponement', { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'cursado-update-dialog-'))
  const executable = path.join(temporary, 'dialog-test.exe')
  const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  const compile = spawnSync(csc, ['/nologo', '/target:exe', '/codepage:65001', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', `/out:${executable}`, path.resolve('desktop/UpdateDialog.cs'), path.resolve('tests/helpers/desktop-update-dialog-harness.cs')], { encoding: 'utf8', windowsHide: true })
  assert.equal(compile.status, 0, compile.stdout + compile.stderr)
  const run = spawnSync(executable, [], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, /PASS update now, background, later and close choices/)
})
