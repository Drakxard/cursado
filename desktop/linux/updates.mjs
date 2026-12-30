import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const channel = 'https://github.com/Drakxard/cursado/releases/download/desktop-linux-latest/desktop-linux-update.json'
export function validateRelease(value) {
  if (value?.protocol !== 1 || value.platform !== 'linux-x64' || !/^desktop-linux-[a-zA-Z0-9._-]{1,100}$/.test(value.version)
    || !Number.isSafeInteger(value.sequence) || value.sequence <= 0 || !/^[a-f0-9]{64}$/.test(value.sha256)
    || !Number.isSafeInteger(value.size) || value.size <= 0 || value.size > 2 * 1024 ** 3
    || value.url !== `https://github.com/Drakxard/cursado/releases/download/${value.version}/Cursado-linux-x64.tar.gz`) throw new Error('Manifiesto Linux inválido')
  return value
}
export async function checkPackage(directory) {
  for (const name of ['runtime/node', 'launcher/main.mjs', 'launcher/updates.mjs', 'app/server.js', 'app/.next-desktop/BUILD_ID', 'app/public/pizarra/index.html', 'app/public/study-board/index.html']) await access(path.join(directory, name))
  execFileSync(path.join(directory, 'runtime/node'), ['--check', path.join(directory, 'app/server.js')], { timeout: 30000 })
}
export async function selectPackage(state, bundled) {
  try {
    const release = validateRelease(JSON.parse(await readFile(path.join(state, 'latest.json'), 'utf8')))
    const base = JSON.parse(await readFile(path.join(bundled, 'release.json'), 'utf8'))
    const directory = path.join(state, 'versions', release.sha256)
    if (release.sequence <= base.sequence || await readFile(path.join(directory, '.complete'), 'utf8') !== release.sha256) return bundled
    await checkPackage(directory)
    return directory
  } catch { return bundled }
}
export function validateArchive(names, types) {
  for (const name of names.replaceAll('\r\n', '\n').trim().split('\n')) {
    const parts = name.replace(/^\.\//, '').split('/')
    if (name.startsWith('/') || name.includes('\\') || parts.includes('..') || /[\x00-\x1f]/.test(name)) throw new Error('Ruta inválida en actualización')
  }
  // Only directories and ordinary files. Reject links, devices and FIFOs.
  if (types.replaceAll('\r\n', '\n').trim().split('\n').some(line => !['d', '-'].includes(line[0]))) throw new Error('Tipo de archivo inválido en actualización')
}
export async function installUpdate(state, current, { fetcher = fetch, verify = checkPackage } = {}) {
  const response = await fetcher(channel, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`Canal de actualizaciones: ${response.status}`)
  const text = await response.text()
  if (text.length > 16384) throw new Error('Manifiesto demasiado grande')
  const release = validateRelease(JSON.parse(text))
  let sequence = current.sequence
  try { sequence = Math.max(sequence, validateRelease(JSON.parse(await readFile(path.join(state, 'latest.json'), 'utf8'))).sequence) } catch { /* No previous update. */ }
  if (release.sequence <= sequence) return null
  await mkdir(path.join(state, 'versions'), { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(path.join(state, 'versions/.update-'))
  try {
    const payload = await fetcher(release.url, { signal: AbortSignal.timeout(10 * 60 * 1000) })
    if (!payload.ok) throw new Error(`Descarga: ${payload.status}`)
    const archive = path.join(staging, 'payload.tar.gz')
    const { open } = await import('node:fs/promises')
    const file = await open(archive, 'wx', 0o600)
    const hash = createHash('sha256')
    let size = 0
    try {
      for await (const chunk of payload.body) {
        size += chunk.length
        if (size > release.size) throw new Error('Tamaño de actualización inválido')
        hash.update(chunk)
        await file.writeFile(chunk)
      }
    } finally { await file.close() }
    if (size !== release.size || hash.digest('hex') !== release.sha256) throw new Error('SHA-256 o tamaño de actualización inválido')
    const list = args => execFileSync('tar', [...args, archive], { encoding: 'utf8', maxBuffer: 32 * 1024 ** 2, timeout: 60000 })
    validateArchive(list(['-tzf']), list(['-tvzf']))
    const directory = path.join(staging, 'package')
    await mkdir(directory)
    execFileSync('tar', ['-xzf', archive, '-C', directory, '--no-same-owner', '--no-same-permissions'], { timeout: 120000 })
    await verify(directory)
    await writeFile(path.join(directory, 'release.json'), JSON.stringify(release))
    await writeFile(path.join(directory, '.complete'), release.sha256)
    const destination = path.join(state, 'versions', release.sha256)
    try { await rename(directory, destination) }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code) || await readFile(path.join(destination, '.complete'), 'utf8') !== release.sha256) throw error
      await verify(destination)
    }
    await writeFile(path.join(state, 'latest.json.tmp'), JSON.stringify(release))
    await rename(path.join(state, 'latest.json.tmp'), path.join(state, 'latest.json'))
    return release
  } finally { await rm(staging, { recursive: true, force: true }) }
}
