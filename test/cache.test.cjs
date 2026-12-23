const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setup } = require('../scripts/setup.cjs')
const { save } = require('../scripts/save.cjs')

// Exercise the real installer and post-job entry point with an offline release.
function runner(t, inputs = {}, match) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-corpus-'))
  const home = path.join(root, 'data')
  const store = path.join(home, 'store', 'v1')
  const log = path.join(root, 'log')
  // Update the live environment so child processes inherit the fixture paths.
  const env = {
    HOME: root, CORPUS_HOME: home, RUNNER_TEMP: root, RUNNER_ARCH: 'ARM64',
    RUNNER_OS: 'Linux', PATH: root + ':' + process.env.PATH, GITHUB_PATH: path.join(root, 'path'),
    OLD_CLI: '', FAIL: ''
  }
  const original = new Map(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env, env)
  t.after(() => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    fs.rmSync(root, { recursive: true, force: true })
  })
  fs.writeFileSync(path.join(root, 'corpus'), `#!/bin/sh
set -eu
case "$*" in
  --version) echo "corpus ${inputs['corpus-version'] || '1.0.0-beta.6'}"; exit 0 ;;
  'store trim --help') test -z "$OLD_CLI"; exit $? ;;
  'daemon start') mkdir -p "$CORPUS_HOME/store/v1" ;;
esac
echo "$*" >> "$HOME/log"
test "$*" != "$FAIL"
`, { mode: 0o755 })
  const archive = path.join(root, 'archive')
  execFileSync('tar', ['-czf', archive, '-C', root, 'corpus'])
  fs.writeFileSync(archive + '.sha256', createHash('sha256').update(fs.readFileSync(archive)).digest('hex'))
  fs.writeFileSync(path.join(root, 'curl'), `#!/bin/bash
for arg in "$@"; do
  if [[ "$arg" == --output ]]; then output=$2; fi
  shift
done
case "$arg" in
  *.sha256) cp "$HOME/archive.sha256" "$output" ;;
  *) cp "$HOME/archive" "$output" ;;
esac
`, { mode: 0o755 })

  const warnings = []
  const state = {}
  const record = line => fs.appendFileSync(log, line + '\n')
  const core = {
    getBooleanInput: () => inputs.cache ?? true,
    getInput: name => inputs[name] || (name === 'corpus-version' ? '1.0.0-beta.6' : ''),
    info() {},
    warning: message => warnings.push(message),
    setOutput: (name, value) => { state[name] = value },
    saveState: (name, value) => { state[name] = value },
    getState: name => state[name],
    restoreCache(paths, key, [prefix]) {
      record('restore')
      Object.assign(state, { paths, key, prefix })
      return match === 'exact' ? key : match === 'older' ? prefix + '2025-01-01' : undefined
    },
    saveCache(paths, key) {
      assert.deepEqual(paths, [store])
      assert.equal(key, state.key)
      record('save')
    }
  }
  return { core, store, state, warnings, log: () => fs.readFileSync(log, 'utf8').trim().split('\n') }
}

for (const [match, size] of [['miss', ''], ['older', '128MiB'], ['exact', '1GiB']]) {
  test(`daily cache lifecycle with ${match} match`, async t => {
    const { core, state, log, store } = runner(t, { 'cache-key': 'needle-legal', 'cache-size': size }, match)
    await setup(core)
    assert.deepEqual(state.paths, [store])
    assert.equal(state.prefix, 'corpus-store-v1-Linux-ARM64-needle-legal:')
    assert.equal(state.key, state.prefix + new Date().toISOString().slice(0, 10))
    assert.equal(state['cache-hit'], match === 'exact')
    assert.equal(state['cache-matched-key'], { miss: '', exact: state.key, older: state.prefix + '2025-01-01' }[match])
    assert.deepEqual(log(), ['restore', 'daemon start'])
    await save(core)
    assert.deepEqual(log(), match === 'exact'
      ? ['restore', 'daemon start', 'daemon stop']
      : ['restore', 'daemon start', 'store trim --size ' + (size || '1GiB'), 'daemon stop', 'save'])
  })
}

for (const [reason, inputs] of [['disabled', { cache: false }], ['V0', { 'corpus-version': '0.12.0' }], ['existing store', {}]]) {
  test(`no cache or shutdown for ${reason}`, async t => {
    const { core, store, log } = runner(t, inputs)
    if (reason === 'existing store') fs.mkdirSync(store, { recursive: true })
    await setup(core)
    await save(core)
    assert.deepEqual(log(), ['daemon start'])
  })
}

for (const size of ['', '64MiB']) {
  test(`older CLI with ${size || 'no explicit target'}`, async t => {
    const { core, log, warnings } = runner(t, { 'corpus-version': '1.0.0-beta.4', 'cache-size': size })
    process.env.OLD_CLI = '1'
    await setup(core)
    await save(core)
    assert.match(warnings[0], /lacks store trim/)
    assert.deepEqual(log(), ['restore', 'daemon start', 'daemon stop', ...(size ? [] : ['save'])])
  })
}

for (const command of ['store trim --size 1GiB', 'daemon stop']) {
  test(`no upload after failed ${command}`, async t => {
    const { core, log } = runner(t)
    process.env.FAIL = command
    await setup(core)
    if (command === 'daemon stop') await assert.rejects(save(core), /daemon stop/)
    else await save(core)
    assert.deepEqual(log(), ['restore', 'daemon start', 'store trim --size 1GiB', 'daemon stop'])
  })
}

test('invalid inputs cannot add restore prefixes or expand the cache path', async t => {
  const { core } = runner(t)
  const invalid = inputs => setup({ ...core, getInput: name => inputs[name] || '' })
  await assert.rejects(invalid({ 'cache-key': 'legal:another' }), /cache-key/)
  await assert.rejects(invalid({ 'cache-size': '256' }), /cache-size/)
  process.env.CORPUS_HOME += '\n*'
  await assert.rejects(setup(core), /literal CORPUS_HOME/)
})
