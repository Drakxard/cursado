import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Some build providers inject pnpm's cache-dir setting into npm's environment.
// npm supports `cache`, so don't propagate the unsupported setting to any child.
export function npmBuildEnvironment(source = process.env) {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !/^npm_config_cache[-_]dir$/i.test(key)))
}

export function runVercelCommand(mode) {
  if (mode !== 'install' && mode !== 'build') throw new Error('Expected install or build')
  const root = fileURLToPath(new URL('../', import.meta.url))
  const env = npmBuildEnvironment()
  const commands = mode === 'install'
    ? [['ci', '--no-audit', '--no-fund'], ['--prefix', 'pizarraproyecto-main', 'ci', '--no-audit', '--no-fund']]
    : [['run', 'build']]
  for (const args of commands) {
    const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args,
      { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' })
    if (result.error) throw result.error
    if (result.status !== 0) return result.status ?? 1
  }
  if (mode === 'build') {
    const result = spawnSync(process.execPath, ['scripts/prepare-vercel-output.mjs'], { cwd: root, env, stdio: 'inherit' })
    if (result.error) throw result.error
    return result.status ?? 1
  }
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runVercelCommand(process.argv[2])
}
