import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { desktopBuildDirectory } from './desktop-output.mjs'

const repository = 'Drakxard/cursado'
if (process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('El canal Linux solo se publica desde main de Cursado.')
const directory = await desktopBuildDirectory(path.resolve('desktop-dist/linux'))
const manifest = JSON.parse(await readFile(path.join(directory, 'desktop-linux-update.json'), 'utf8'))
if (manifest.version !== process.env.CURSADO_DESKTOP_RELEASE_TAG || !/^desktop-linux-[a-zA-Z0-9._-]+$/.test(manifest.version)) throw new Error('Versión Linux incorrecta')
const notes = path.join(directory, 'release-notes.md')
await writeFile(notes, 'Cursado para Debian y Linux Mint (x86_64). Instalá el .deb o ejecutá el .run. Incluye Node.js y descarga actualizaciones en segundo plano; se aplican al salir y volver a abrir. Requiere Google Chrome o Chromium. Los datos permanecen en tu carpeta de estudio.\n')
const gh = args => execFileSync('gh', [...args, '--repo', repository], { stdio: 'inherit' })
const names = ['Cursado-linux-x64.run', 'Cursado-linux-amd64.deb', 'Cursado-linux-x64.tar.gz', 'SHA256SUMS.txt', 'LEEME.md']
gh(['release', 'create', manifest.version, ...names.map(name => path.join(directory, name)), '--target', process.env.GITHUB_SHA, '--title', `Cursado Linux ${process.env.GITHUB_SHA.slice(0, 7)}`, '--notes-file', notes, '--latest=false'])
try { execFileSync('gh', ['release', 'view', 'desktop-linux-latest', '--repo', repository], { stdio: 'ignore' }) }
catch { gh(['release', 'create', 'desktop-linux-latest', '--target', process.env.GITHUB_SHA, '--title', 'Cursado para Linux · descargar una vez', '--notes-file', notes, '--latest=false']) }
for (const name of ['Cursado-linux-x64.run', 'Cursado-linux-amd64.deb']) gh(['release', 'upload', 'desktop-linux-latest', path.join(directory, name), '--clobber'])
// Publish the pointer only after all immutable release assets are available.
gh(['release', 'upload', 'desktop-linux-latest', path.join(directory, 'desktop-linux-update.json'), '--clobber'])
gh(['release', 'edit', 'desktop-linux-latest', '--notes-file', notes])
