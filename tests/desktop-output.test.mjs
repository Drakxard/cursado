import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { desktopBuildDirectory, publishDesktopBuild } from '../scripts/desktop-output.mjs'

test('publishing a desktop build preserves the previous portable app and all older versions', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cursado-output-'))
  const base = path.join(root, 'desktop-dist'), portable = path.join(base, 'Cursado-portable')
  await mkdir(portable, { recursive: true }); await writeFile(path.join(portable, 'server.js'), 'running application')
  for (const sequence of [1, 2]) {
    const staging = path.join(root, `staging-${sequence}`)
    await mkdir(staging); await writeFile(path.join(staging, 'Cursado.exe'), `new exe ${sequence}`)
    const result = await publishDesktopBuild(staging, base, sequence)
    assert.equal(await desktopBuildDirectory(base), result.directory)
    assert.equal(await readFile(result.executable, 'utf8'), `new exe ${sequence}`)
    assert.equal(await readFile(path.join(portable, 'server.js'), 'utf8'), 'running application')
  }
  assert.equal(await readFile(path.join(base, 'builds/1/Cursado.exe'), 'utf8'), 'new exe 1')
  await writeFile(path.join(base, 'latest-build.json'), '{"build":"../../outside"}')
  await assert.rejects(desktopBuildDirectory(base), /inválido/)
  await assert.rejects(publishDesktopBuild('unused', base, '../outside'), /inválido/)
})
