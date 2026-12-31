import { spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { createHash } from 'node:crypto'
import { desktopEnvironment } from './desktop-environment.mjs'
import { publishDesktopBuild } from './desktop-output.mjs'
import { packageLinux } from './package-desktop-linux.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const linux = process.platform === 'linux'
const destination = path.join(root, linux ? 'desktop-dist/linux' : 'desktop-dist')
const output = path.join(root, linux ? '.cache/desktop-package-linux' : '.cache/desktop-package')
const portable = path.join(output, 'Cursado-portable')
const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
if (!['win32', 'linux'].includes(process.platform)) throw new Error('Compilar en Windows o Linux con Node.js 22.12+.')
if (linux && process.arch !== 'x64') throw new Error('El paquete Linux requiere un sistema x86_64.')

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${path.basename(command)} terminó con código ${result.status}`)
}

// Never ship the developer's provider credentials. Empty variables take
// precedence over Next's automatic .env loading, including at build time.
const envFiles = []
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  const text = await readFile(path.join(root, name), 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return '' })
  envFiles.push(parseEnv(text))
}
const env = desktopEnvironment(process.env, envFiles)
if (!process.argv.includes('--package-only')) {
  for (const script of ['build-study-board.mjs', 'build-pizarra.mjs', 'build-pdf-explanation-ui.mjs']) run(process.execPath, [path.join(root, 'scripts', script)], env)
  run(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'build'], env)
}

// Only these known generated directories can be replaced. Selected study
// folders are never read or modified by the packager.
if (path.dirname(output) !== path.join(root, '.cache') || !['desktop-package', 'desktop-package-linux'].includes(path.basename(output))) throw new Error('Directorio de salida inesperado')
await rm(output, { recursive: true, force: true })
await mkdir(path.join(portable, 'runtime'), { recursive: true })
await cp(path.join(root, '.next-desktop/standalone'), path.join(portable, 'app'), {
  recursive: true, dereference: true,
  filter: source => !path.basename(source).startsWith('.env'),
})
await cp(path.join(root, '.next-desktop/static'), path.join(portable, 'app/.next-desktop/static'), { recursive: true })
await cp(path.join(root, 'public'), path.join(portable, 'app/public'), {
  recursive: true, filter: source => !['native-web', 'library-reader'].includes(path.relative(path.join(root, 'public'), source).split(path.sep)[0]),
})
// The study board currently loads Caveat from Google Fonts. Vendor it into the
// desktop package so handwriting has the same appearance with no network.
const fontDirectory = path.join(portable, 'app/public/fonts/caveat')
await mkdir(fontDirectory, { recursive: true })
for (const [name, url] of Object.entries({
  'regular.ttf': 'https://fonts.gstatic.com/s/caveat/v23/WnznHAc5bAfYB2QRah7pcpNvOx-pjfJ9SII.ttf',
  'bold.ttf': 'https://fonts.gstatic.com/s/caveat/v23/WnznHAc5bAfYB2QRah7pcpNvOx-pjRV6SII.ttf',
  'OFL.txt': 'https://raw.githubusercontent.com/google/fonts/main/ofl/caveat/OFL.txt',
})) {
  const cached = path.join(root, '.cache/desktop-vendor/caveat', name)
  let bytes = await readFile(cached).catch(error => { if (error.code !== 'ENOENT') throw error; return null })
  if (!bytes?.length) {
    let failure
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
        if (!response.ok) throw new Error(`No se pudo incluir Caveat (${name}): ${response.status}`)
        bytes = Buffer.from(await response.arrayBuffer()); break
      } catch (error) { failure = error }
    }
    if (!bytes?.length) throw failure
    await mkdir(path.dirname(cached), { recursive: true })
    await writeFile(cached, bytes)
  }
  await writeFile(path.join(fontDirectory, name), bytes)
}
await writeFile(path.join(fontDirectory, 'caveat.css'), [400, 700].map(weight => `@font-face{font-family:'Caveat';font-style:normal;font-weight:${weight};font-display:block;src:url('/fonts/caveat/${weight === 400 ? 'regular' : 'bold'}.ttf') format('truetype')}`).join('\n'))
const boardHtml = path.join(portable, 'app/public/study-board/index.html')
await writeFile(boardHtml, (await readFile(boardHtml, 'utf8')).replace(/<link\b[^>]*href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '').replace('</head>', '<link rel="stylesheet" href="/fonts/caveat/caveat.css"></head>'))
await cp(process.execPath, path.join(portable, linux ? 'runtime/node' : 'runtime/node.exe'))
await cp(path.join(root, 'LICENSE'), path.join(portable, 'LICENSE.txt'))
await cp(path.join(root, 'docs/escritorio-sin-conexion.md'), path.join(portable, 'LEEME.md'))
// Include the runtime's third-party notices and each traced package's license.
const nodeLicense = path.join(path.dirname(process.execPath), 'LICENSE')
await cp(nodeLicense, path.join(portable, 'runtime/LICENSE.txt')).catch(async () => {
  const response = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`)
  if (!response.ok) throw new Error('No se pudo incluir la licencia de Node.js')
  await writeFile(path.join(portable, 'runtime/LICENSE.txt'), await response.text())
})

// Next's tracing copies runtime code but does not necessarily include licenses.
// Preserve notices from the original installed packages alongside the bundle.
const notices = new Set()
async function copyNotices(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) { await copyNotices(file); continue }
    if (entry.name !== 'package.json') continue
    let pkg
    try { pkg = JSON.parse(await readFile(file, 'utf8')) } catch { continue }
    if (!pkg.name || !/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(pkg.name)) continue
    const label = `${pkg.name}@${pkg.version || 'unknown'}`
    if (notices.has(label)) continue
    const candidates = [path.join(root, path.relative(path.join(portable, 'app'), dir)), path.join(root, 'node_modules', pkg.name)]
    for (const candidate of candidates) {
      const entries = await readdir(candidate, { withFileTypes: true }).catch(() => [])
      const licenses = entries.filter(entry => entry.isFile() && /^(?:licen[cs]e|copying|notice)(?:\.|$)/i.test(entry.name))
      if (!licenses.length) continue
      const destination = path.join(portable, 'THIRD_PARTY_LICENSES', encodeURIComponent(label))
      await mkdir(destination, { recursive: true })
      for (const license of licenses) await cp(path.join(candidate, license.name), path.join(destination, license.name))
      notices.add(label)
      break
    }
  }
}
await copyNotices(path.join(portable, 'app'))

// Defense against accidental inclusion of .env or embedded build-time secrets.
const secrets = envFiles.flatMap(file => Object.entries(file)).filter(([key, value]) => /key|token|secret|password|seed|storage_azure|cloudflareapi|gatewayia|gpt5mini|datalab/i.test(key) && value.length >= 12)
async function audit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.name.startsWith('.env')) throw new Error(`Configuración privada en paquete: ${path.relative(portable, file)}`)
    if (entry.isDirectory()) await audit(file)
    else if (/\.(?:js|cjs|mjs|json|html|txt|css)$/.test(entry.name)) {
      const bytes = await readFile(file, 'utf8')
      for (const [key, value] of secrets) if (bytes.includes(value)) throw new Error(`Se detectó ${key} en ${path.relative(portable, file)}; paquete cancelado.`)
    }
  }
}
await audit(portable)
if (linux) {
  await packageLinux({ root, output, portable, destination, run })
} else {
const references = ['/codepage:65001', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll']
const updater = path.join(root, 'desktop/Updates.cs')
run(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', ...references, `/out:${path.join(portable, 'Cursado.exe')}`, path.join(root, 'desktop/Cursado.cs'), path.join(root, 'desktop/UpdateDialog.cs'), updater])

const zip = path.join(output, 'Cursado-portable.zip')
// .NET ZipFile includes hidden .next-desktop files, unlike Compress-Archive.
const quotePS = value => "'" + value.replaceAll("'", "''") + "'"
run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory(${quotePS(portable)}, ${quotePS(zip)}, [System.IO.Compression.CompressionLevel]::Optimal, $false)`])
const digest = createHash('sha256').update(await readFile(zip)).digest('hex')
await writeFile(path.join(output, 'release-id.txt'), digest)
const sequence = Date.now()
const version = process.env.CURSADO_DESKTOP_RELEASE_TAG || `desktop-local-${sequence}`
if (!/^desktop-[a-zA-Z0-9._-]{1,100}$/.test(version)) throw new Error('Etiqueta de escritorio inválida')
const manifest = { protocol: 1, version, sequence, sha256: digest, size: (await readFile(zip)).length, url: `https://github.com/Drakxard/cursado/releases/download/${version}/Cursado-portable.zip` }
const manifestFile = path.join(output, 'desktop-update.json')
await writeFile(manifestFile, JSON.stringify(manifest, null, 2))
run(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', ...references, `/resource:${zip},cursado.zip`, `/resource:${manifestFile},release-manifest`, `/out:${path.join(output, 'Cursado.exe')}`, path.join(root, 'desktop/Extract.cs'), updater])
await cp(path.join(root, 'docs/escritorio-sin-conexion.md'), path.join(output, 'LEEME.md'))
await writeFile(path.join(output, 'SHA256SUMS.txt'), `${createHash('sha256').update(await readFile(path.join(output, 'Cursado.exe'))).digest('hex')}  Cursado.exe\n${digest}  Cursado-portable.zip\n`)
if (path.dirname(destination) !== path.resolve(root) || path.basename(destination) !== 'desktop-dist') throw new Error('Directorio de publicación inesperado')
const published = await publishDesktopBuild(output, destination, sequence)
console.log(`Listo: ${published.executable}\nPaquete completo: ${published.directory}`)
}
