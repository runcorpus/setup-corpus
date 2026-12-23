const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const toolkit = require('../dist/toolkit.cjs')

function cacheOptions(core) {
  const namespace = core.getInput('cache-key') || 'default'
  const size = core.getInput('cache-size')
  if (!/^[a-zA-Z0-9._-]{1,400}$/.test(namespace)) {
    throw new Error('cache-key must contain 1–400 letters, digits, dots, underscores or hyphens.')
  }
  if (size && !/^\d+(?:\.\d+)?\s*(?:[KMGTPE]i?)?B$/.test(size)) {
    throw new Error('Specify cache-size with a byte unit, for example 1GiB.')
  }

  const home = path.resolve(process.env.CORPUS_HOME ?? path.join(process.env.HOME, '.corpus'))
  const store = path.join(home, 'store', 'v1')
  // The toolkit interprets paths as newline-separated glob patterns.
  if (/[\r\n*?\[\]]/.test(store)) throw new Error('Caching requires a literal CORPUS_HOME path.')
  // A delimiter outside the namespace alphabet keeps "needle" separate from "needle-legal".
  const prefix = `corpus-store-v1-${process.env.RUNNER_OS}-${process.env.RUNNER_ARCH}-${namespace}:`
  return { home, store, size, prefix, key: prefix + new Date().toISOString().slice(0, 10) }
}

async function setup(core = toolkit) {
  const options = core.getBooleanInput('cache') ? cacheOptions(core) : null
  execFileSync('bash', [path.join(__dirname, 'install.sh')], {
    stdio: 'inherit',
    env: { ...process.env, CORPUS_VERSION: core.getInput('corpus-version') }
  })
  // GITHUB_PATH only takes effect in subsequent steps.
  const cli = path.join(process.env.HOME, '.corpus', 'bin', 'corpus')
  const run = (...args) => execFileSync(cli, args, { stdio: 'inherit' })
  if (!options) return run('daemon', 'start')

  const version = execFileSync(cli, ['--version'], { encoding: 'utf8' })
  if (!version.startsWith('corpus 1.')) {
    core.warning('Store caching requires Corpus V1. Skipping cache.')
    return run('daemon', 'start')
  }
  const { store, key, prefix } = options
  if (fs.lstatSync(store, { throwIfNoEntry: false })) {
    core.warning('Store already exists. Skipping restore and save to protect existing data.')
    return run('daemon', 'start')
  }

  let restored
  try {
    restored = await core.restoreCache([store], key, [prefix])
  } catch (error) {
    core.warning(`Could not restore the Corpus store: ${error.message}`)
  }
  core.info(restored ? `Restored ${restored}` : `No cache found for ${key}`)
  core.setOutput('cache-hit', restored === key)
  core.setOutput('cache-matched-key', restored || '')
  run('daemon', 'start')
  core.saveState('cache', JSON.stringify({ home: options.home, size: options.size, store, key, cli, hit: restored === key }))
}

if (require.main === module) setup().catch(error => toolkit.setFailed(error.message))
module.exports = { setup }
