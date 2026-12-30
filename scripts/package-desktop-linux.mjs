import { cp, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

export async function packageLinux({ root, output, portable, destination, run }) {
  const sequence = Date.now()
  const version = process.env.CURSADO_DESKTOP_RELEASE_TAG || `desktop-linux-local-${sequence}`
  if (!/^desktop-linux-[a-zA-Z0-9._-]{1,100}$/.test(version)) throw new Error('Etiqueta Linux inválida')
  await cp(path.join(root, 'desktop/linux'), path.join(portable, 'launcher'), { recursive: true })
  await chmod(path.join(portable, 'runtime/node'), 0o755)
  const archive = path.join(output, 'Cursado-linux-x64.tar.gz')
  run('tar', ['-czf', archive, '-C', portable, '.'])
  const bytes = await readFile(archive)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const manifest = { protocol: 1, platform: 'linux-x64', version, sequence, sha256, size: bytes.length,
    url: `https://github.com/Drakxard/cursado/releases/download/${version}/Cursado-linux-x64.tar.gz` }
  await writeFile(path.join(output, 'desktop-linux-update.json'), JSON.stringify(manifest, null, 2))
  const template = await readFile(path.join(root, 'desktop/linux/self-extract.sh'), 'utf8')
  const header = template.replaceAll('@SHA256@', sha256).replaceAll('@SEQUENCE@', String(sequence)).replaceAll('@VERSION@', version)
  const executable = path.join(output, 'Cursado-linux-x64.run')
  await writeFile(executable, Buffer.concat([Buffer.from(header.replace(/\r\n/g, '\n').trimEnd() + '\n'), bytes]))
  await chmod(executable, 0o755)
  // The system package installs only a stable bootstrap. Updates live in the
  // user's private data directory and never require root or touch study data.
  const deb = path.join(output, 'deb')
  await mkdir(path.join(deb, 'DEBIAN'), { recursive: true })
  await mkdir(path.join(deb, 'opt/cursado'), { recursive: true })
  await mkdir(path.join(deb, 'usr/share/applications'), { recursive: true })
  await mkdir(path.join(deb, 'usr/bin'), { recursive: true })
  await cp(executable, path.join(deb, 'opt/cursado/Cursado.run'))
  await chmod(path.join(deb, 'opt/cursado/Cursado.run'), 0o755)
  await writeFile(path.join(deb, 'usr/bin/cursado'), '#!/bin/sh\nexec /opt/cursado/Cursado.run "$@"\n', { mode: 0o755 })
  await cp(path.join(root, 'desktop/linux/cursado.desktop'), path.join(deb, 'usr/share/applications/cursado.desktop'))
  await writeFile(path.join(deb, 'DEBIAN/control'), `Package: cursado\nVersion: 0.1.${sequence}\nArchitecture: amd64\nMaintainer: Cursado <noreply@github.com>\nDepends: libc6 (>= 2.28), libstdc++6, ca-certificates, tar, coreutils\nRecommends: google-chrome-stable | chromium, zenity, libnotify-bin\nSection: education\nPriority: optional\nDescription: Cursado sin conexión con actualizaciones automáticas\n`)
  run('dpkg-deb', ['--root-owner-group', '--build', deb, path.join(output, 'Cursado-linux-amd64.deb')])
  await cp(path.join(root, 'docs/escritorio-sin-conexion.md'), path.join(output, 'LEEME.md'))
  let sums = ''
  for (const name of ['Cursado-linux-x64.run', 'Cursado-linux-x64.tar.gz', 'Cursado-linux-amd64.deb']) {
    sums += `${createHash('sha256').update(await readFile(path.join(output, name))).digest('hex')}  ${name}\n`
  }
  await writeFile(path.join(output, 'SHA256SUMS.txt'), sums)
  await mkdir(path.join(destination, 'builds'), { recursive: true })
  const directory = path.join(destination, 'builds', String(sequence))
  await rename(output, directory)
  for (const name of ['Cursado-linux-x64.run', 'Cursado-linux-amd64.deb']) {
    await cp(path.join(directory, name), path.join(destination, `${name}.tmp`))
    await rename(path.join(destination, `${name}.tmp`), path.join(destination, name))
  }
  await writeFile(path.join(destination, 'latest-build.json.tmp'), JSON.stringify({ build: String(sequence) }))
  await rename(path.join(destination, 'latest-build.json.tmp'), path.join(destination, 'latest-build.json'))
  console.log(`Listo: ${destination}\nPaquete completo: ${directory}`)
}
