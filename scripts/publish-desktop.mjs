import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { desktopBuildDirectory } from './desktop-output.mjs'

const repository = 'Drakxard/cursado'
if (process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('El canal de escritorio solo se publica desde main del repositorio de Cursado.')
const directory = await desktopBuildDirectory()
const manifest = JSON.parse(await readFile(path.join(directory, 'desktop-update.json'), 'utf8'))
if (manifest.version !== process.env.CURSADO_DESKTOP_RELEASE_TAG || !/^desktop-[a-zA-Z0-9._-]+$/.test(manifest.version)) throw new Error('La versión compilada no coincide con la ejecución de GitHub.')
const notes = path.join(directory, 'release-notes.md')
await writeFile(notes, 'Cursado para Windows. El mismo Cursado.exe busca y prepara las próximas actualizaciones. Guardá tus cambios antes de aplicarlas.\n\nLos datos de estudio permanecen en la carpeta que elegiste.\n')
const gh = args => execFileSync('gh', [...args, '--repo', repository], { stdio: 'inherit', windowsHide: true })
const assets = ['Cursado.exe', 'Cursado-portable.zip', 'SHA256SUMS.txt', 'LEEME.md'].map(name => path.join(directory, name))
gh(['release', 'create', manifest.version, ...assets, '--target', process.env.GITHUB_SHA, '--title', `Cursado Windows ${process.env.GITHUB_SHA.slice(0, 7)}`, '--notes-file', notes, '--latest=false'])
// Every payload has a unique release URL. Publish the small channel manifest LAST:
// clients always see either the previous complete release or this verified one.
try { execFileSync('gh', ['release', 'view', 'desktop-latest', '--repo', repository], { stdio: 'ignore', windowsHide: true }) }
catch { gh(['release', 'create', 'desktop-latest', '--target', process.env.GITHUB_SHA, '--title', 'Cursado para Windows · descargar una vez', '--notes-file', notes]) }
gh(['release', 'upload', 'desktop-latest', path.join(directory, 'Cursado.exe'), '--clobber'])
gh(['release', 'upload', 'desktop-latest', path.join(directory, 'desktop-update.json'), '--clobber'])
gh(['release', 'edit', 'desktop-latest', '--latest', '--notes-file', notes])
