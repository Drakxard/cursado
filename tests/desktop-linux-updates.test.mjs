import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { channel, installUpdate, selectPackage, validateArchive, validateRelease } from '../desktop/linux/updates.mjs'

async function fixture(t) {
  const state = await mkdtemp(path.join(os.tmpdir(), 'cursado-linux-'))
  t.after(() => rm(state, { recursive: true, force: true }))
  const files = path.join(state, 'files')
  await mkdir(files)
  await writeFile(path.join(files, 'proof.txt'), 'complete Linux update')
  const archive = path.join(state, 'payload.tar.gz')
  execFileSync('tar', ['-czf', archive, '-C', files, '.'])
  const bytes = await readFile(archive)
  const release = { protocol: 1, platform: 'linux-x64', version: 'desktop-linux-test', sequence: 2,
    sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length,
    url: 'https://github.com/Drakxard/cursado/releases/download/desktop-linux-test/Cursado-linux-x64.tar.gz' }
  const fetcher = async url => new Response(url === channel ? JSON.stringify(release) : bytes)
  return { state, release, fetcher, bytes }
}

test('Linux channel rejects Windows packages, redirects in manifest, malformed versions and invalid sizes', () => {
  const release = { protocol: 1, platform: 'linux-x64', version: 'desktop-linux-test', sequence: 1, sha256: 'a'.repeat(64), size: 10,
    url: 'https://github.com/Drakxard/cursado/releases/download/desktop-linux-test/Cursado-linux-x64.tar.gz' }
  assert.equal(validateRelease(release), release)
  for (const changes of [{ platform: 'win32' }, { version: '../escape' }, { sequence: 0 }, { sequence: 1.2 }, { size: 0 }, { size: 3 * 1024 ** 3 }, { sha256: '../escape' }, { url: 'https://example.com/package' }]) {
    assert.throws(() => validateRelease({ ...release, ...changes }), /inválido/)
  }
  for (const name of ['/etc/passwd', './app/../../escape', 'app\\outside', 'app\u0001file']) assert.throws(() => validateArchive(name, '-rw-r--r-- file'), /inválida/)
  assert.throws(() => validateArchive('./link', 'lrwxrwxrwx link -> /etc'), /inválido/)
  validateArchive('./\n./app/\n./app/server.js\n', 'drwxr-xr-x app\n-rwxr-xr-x app/server.js\n')
})

test('Linux updates become visible only after hash, extraction and smoke verification; failed updates preserve the current version', async t => {
  const { state, release, fetcher } = await fixture(t)
  const old = JSON.stringify({ ...release, version: 'desktop-linux-old', sequence: 1,
    url: 'https://github.com/Drakxard/cursado/releases/download/desktop-linux-old/Cursado-linux-x64.tar.gz' })
  await writeFile(path.join(state, 'latest.json'), old)
  await assert.rejects(installUpdate(state, { sequence: 1 }, { fetcher, verify: async () => { throw new Error('broken runtime') } }), /broken runtime/)
  assert.equal(await readFile(path.join(state, 'latest.json'), 'utf8'), old)
  const result = await installUpdate(state, { sequence: 1 }, { fetcher, verify: async directory => {
    assert.equal(await readFile(path.join(directory, 'proof.txt'), 'utf8'), 'complete Linux update')
    assert.equal(await readFile(path.join(state, 'latest.json'), 'utf8'), old)
  } })
  assert.equal(result.sha256, release.sha256)
  assert.equal(await readFile(path.join(state, 'versions', release.sha256, '.complete'), 'utf8'), release.sha256)
  assert.deepEqual(JSON.parse(await readFile(path.join(state, 'latest.json'), 'utf8')), release)
  assert.equal(await installUpdate(state, { sequence: 1 }, { fetcher }), null)
  assert.equal(await installUpdate(state, { sequence: 3 }, { fetcher }), null)
})

test('truncated, oversized, corrupted and offline downloads leave the last version intact', async t => {
  const { state, release, bytes } = await fixture(t)
  for (const payload of [bytes.subarray(0, -1), Buffer.concat([bytes, Buffer.from('extra')]), Buffer.alloc(bytes.length)]) {
    await assert.rejects(installUpdate(state, { sequence: 1 }, {
      fetcher: async url => new Response(url === channel ? JSON.stringify(release) : payload),
    }), /inválido/)
    await assert.rejects(readFile(path.join(state, 'latest.json')), { code: 'ENOENT' })
  }
  await assert.rejects(installUpdate(state, { sequence: 1 }, { fetcher: async () => { throw new Error('offline') } }), /offline/)
})

test('missing or damaged installed updates recover the bundled Linux application', async t => {
  const { state, release } = await fixture(t)
  const bundled = path.join(state, 'bundled')
  await mkdir(bundled)
  await writeFile(path.join(bundled, 'release.json'), JSON.stringify({ sequence: 1 }))
  assert.equal(await selectPackage(state, bundled), bundled)
  await writeFile(path.join(state, 'latest.json'), JSON.stringify(release))
  assert.equal(await selectPackage(state, bundled), bundled)
  await mkdir(path.join(state, 'versions', release.sha256), { recursive: true })
  await writeFile(path.join(state, 'versions', release.sha256, '.complete'), release.sha256)
  assert.equal(await selectPackage(state, bundled), bundled)
})
