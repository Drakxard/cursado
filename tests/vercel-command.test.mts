import { test } from 'node:test'
import assert from 'node:assert/strict'
import { npmBuildEnvironment } from '../scripts/vercel-command.mjs'

test('Vercel children omit unsupported cache-dir aliases while preserving npm cache and build environment', () => {
  const source = { npm_config_cache_dir: '/pnpm-cache', NPM_CONFIG_CACHE_DIR: '/other-cache',
    'npm_config_cache-dir': '/legacy-cache', npm_config_cache: '/npm-cache', NODE_ENV: 'production', PATH: '/bin' }
  assert.deepEqual(npmBuildEnvironment(source), { npm_config_cache: '/npm-cache', NODE_ENV: 'production', PATH: '/bin' })
  assert.equal(source.npm_config_cache_dir, '/pnpm-cache')
})
