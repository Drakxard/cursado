import { cp, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function desktopBuildDirectory(base = path.resolve('desktop-dist')) {
  let metadata
  try { metadata = JSON.parse(await readFile(path.join(base, 'latest-build.json'), 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return base; throw error }
  if (!/^\d+$/.test(metadata.build || '')) throw new Error('Identificador de compilación de escritorio inválido')
  return path.join(base, 'builds', metadata.build)
}

// A previous portable build may be RUNNING from this directory. Never recursively
// delete or replace it: publish beside it, and only refresh the convenience EXE.
export async function publishDesktopBuild(output, base, sequence) {
  const build = String(sequence)
  if (!/^\d+$/.test(build)) throw new Error('Identificador de compilación inválido')
  await mkdir(path.join(base, 'builds'), { recursive: true })
  const directory = path.join(base, 'builds', build)
  await rename(output, directory)
  const temporary = path.join(base, 'latest-build.json.tmp')
  await writeFile(temporary, JSON.stringify({ build }))
  await rename(temporary, path.join(base, 'latest-build.json'))
  let executable = path.join(base, 'Cursado.exe')
  const nextExecutable = path.join(base, `Cursado-${build}.tmp`)
  try {
    await cp(path.join(directory, 'Cursado.exe'), nextExecutable)
    await rename(nextExecutable, executable)
  }
  catch (error) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
    executable = path.join(directory, 'Cursado.exe')
  } finally { await unlink(nextExecutable).catch(error => { if (error.code !== 'ENOENT') throw error }) }
  return { directory, executable }
}
