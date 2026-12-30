import { spawn, spawnSync } from 'node:child_process'
import { createServer, createConnection } from 'node:net'
import { closeSync, openSync } from 'node:fs'
import { chmod, mkdir, readFile, unlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { checkPackage, installUpdate, selectPackage } from './updates.mjs'

const bundled = fileURLToPath(new URL('../', import.meta.url))
const state = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'Cursado')
const socket = path.join(state, 'control.sock')
const origin = 'http://127.0.0.1:47831'
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
function notify(message) { spawnSync('notify-send', ['Cursado', message], { timeout: 3000 }) }
function browser() {
  for (const name of ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    if (spawnSync('sh', ['-c', 'command -v "$1"', 'sh', name], { stdio: 'ignore' }).status === 0) return name
  }
  throw new Error('Instalá Google Chrome o Chromium para abrir Cursado y elegir la carpeta de estudio.')
}
function openApp() {
  const child = spawn(browser(), [`--app=${origin}`], { detached: true, stdio: 'ignore' })
  child.on('error', error => console.error(error.message)); child.unref()
}
async function command(action) {
  return new Promise((resolve, reject) => {
    const client = createConnection(socket)
    let text = ''
    client.setTimeout(65000, () => client.destroy(new Error('Cursado no responde')))
    client.on('connect', () => client.write(action + '\n'))
    client.on('data', data => { text += data })
    client.on('error', reject)
    client.on('end', () => resolve(text.trim()))
  })
}
async function ready() {
  try {
    const response = await fetch(origin, { signal: AbortSignal.timeout(1500), redirect: 'manual' })
    await response.body?.cancel()
    return response.ok && response.headers.get('x-cursado-desktop') === '1'
  } catch { return false }
}
async function serve(directory) {
  let server, timer, checking = false, started = false, stopping = false
  const current = JSON.parse(await readFile(path.join(directory, 'release.json'), 'utf8'))
  async function update(manual = false) {
    if (checking) return
    checking = true
    try {
      const release = await installUpdate(state, current)
      if (release) notify('Actualización lista. Guardá tus cambios, elegí Salir de Cursado y volvé a abrirlo.')
      else if (manual) notify('Ya tenés la última versión disponible o preparada.')
    } catch (error) { console.error('Actualizaciones:', error.message); if (manual) notify('No se pudo actualizar. Podés seguir usando Cursado sin conexión.') }
    finally { checking = false }
  }
  const control = createServer(client => {
    client.setTimeout(5000, () => client.destroy())
    client.once('data', data => {
      const action = data.toString().trim()
      if (action === 'status') client.end(started ? 'ready' : 'starting')
      else if (action === 'stop') { client.end('stopping'); stop() }
      else if (action === 'update') { client.end('checking'); void update(true) }
      else client.end('unknown')
    })
  })
  async function stop() {
    if (stopping) return
    stopping = true
    clearInterval(timer)
    server?.kill('SIGTERM')
    control.close()
    await unlink(socket).catch(() => {})
    setTimeout(() => { server?.kill('SIGKILL'); process.exit(0) }, 1500)
  }
  await new Promise((resolve, reject) => { control.once('error', reject); control.listen(socket, resolve) })
  await chmod(socket, 0o600)
  process.on('SIGTERM', stop); process.on('SIGINT', stop)
  try {
    // Never attach to an unrelated service or change the stable browser origin.
    await new Promise((resolve, reject) => {
      const probe = createServer()
      probe.once('error', reject)
      probe.listen(47831, '127.0.0.1', () => probe.close(resolve))
    })
    await checkPackage(directory)
    server = spawn(path.join(directory, 'runtime/node'), [path.join(directory, 'app/server.js')], {
      cwd: path.join(directory, 'app'), stdio: ['ignore', 'inherit', 'inherit'],
      env: { PATH: process.env.PATH, HOME: os.homedir(), NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: '47831', NEXT_TELEMETRY_DISABLED: '1' },
    })
    server.on('error', error => { console.error(error); server.failed = true })
    server.on('exit', () => { if (started && !stopping) void stop() })
    for (let attempt = 0; attempt < 240; attempt++) {
      if (server.failed || server.exitCode !== null) throw new Error('El servidor no pudo iniciarse')
      if (await ready()) { started = true; break }
      await delay(250)
    }
    if (!started) throw new Error('Se agotó el tiempo de inicio')
    timer = setInterval(() => void update(), 6 * 60 * 60 * 1000)
    void update()
  } catch (error) {
    console.error(error)
    server?.kill('SIGKILL')
    await new Promise(resolve => control.close(resolve))
    await unlink(socket).catch(() => {})
    throw error
  }
}
async function main() {
  const action = process.argv[2]
  if (action === '--check') { await checkPackage(bundled); return }
  await mkdir(state, { recursive: true, mode: 0o700 })
  if (action === '--serve') {
    const selected = await selectPackage(state, bundled)
    try { await serve(selected) }
    catch (error) { if (selected === bundled) throw error; console.error('Recuperando versión incluida:', error.message); await serve(bundled) }
    return
  }
  if (action === '--quit') {
    const result = spawnSync('zenity', ['--question', '--title=Cursado', '--text=Guardá tus cambios y cerrá las ventanas. ¿Salir de Cursado?'])
    if (result.error) throw new Error('Instalá zenity para confirmar la salida desde el menú, o guardá los cambios y ejecutá cursado --stop en una terminal.')
    if (result.status !== 0) return
    console.log(await command('stop')); return
  }
  if (action === '--stop') { console.log(await command('stop')); return }
  if (action === '--check-updates') { console.log(await command('update')); return }
  if (action && action !== '--no-browser') throw new Error('Opción desconocida')
  if (action !== '--no-browser') browser()
  let status
  try { status = await command('status') }
  catch (error) {
    if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error
    if (error.code === 'ECONNREFUSED') await unlink(socket).catch(() => {})
    const log = openSync(path.join(state, 'desktop.log'), 'a', 0o600)
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], { detached: true, stdio: ['ignore', log, log] })
    child.on('error', error => console.error(error.message)); child.unref(); closeSync(log)
  }
  for (let attempt = 0; status !== 'ready' && attempt < 240; attempt++) {
    await delay(250)
    status = await command('status').catch(() => '')
  }
  if (status !== 'ready') throw new Error(`No se pudo iniciar Cursado. Registro: ${path.join(state, 'desktop.log')}`)
  if (action !== '--no-browser') openApp()
}
main().catch(error => { console.error(error.message); notify(error.message); process.exitCode = 1 })
