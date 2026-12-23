const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const toolkit = require('../dist/toolkit.cjs')

async function save(core = toolkit) {
  const state = core.getState('cache')
  if (!state) return
  const { cli, home, store, key, hit, size } = JSON.parse(state)
  const env = { ...process.env, CORPUS_HOME: home }
  const run = (...args) => execFileSync(cli, args, { env, stdio: 'inherit' })

  try {
    // GitHub cache entries are immutable. Only trim when we can save a new one.
    if (hit) return
    if (spawnSync(cli, ['store', 'trim', '--help'], { env, stdio: 'ignore' }).status === 0) {
      run('store', 'trim', '--size', size || '1GiB')
    } else if (size) {
      core.warning('This Corpus version lacks store trim. Skipping save because cache-size was requested.')
      return
    } else {
      core.warning('This Corpus version lacks store trim. Saving the untrimmed V1 store.')
    }
  } catch (error) {
    core.warning(`Could not trim the Corpus store. Skipping save: ${error.message}`)
    return
  } finally {
    // Never upload an open store, even if the trim command failed.
    run('daemon', 'stop')
  }

  if (!fs.lstatSync(store, { throwIfNoEntry: false })?.isDirectory()) {
    core.warning('V1 store directory unavailable. Skipping save.')
    return
  }
  await core.saveCache([store], key)
}

if (require.main === module) save().catch(error => toolkit.warning(error.message))
module.exports = { save }
