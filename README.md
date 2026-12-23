# setup-corpus

Install [Corpus](https://runcorpus.com), add `corpus` to PATH, and start the daemon
for subsequent steps in a GitHub Actions job.

```yaml
- uses: runcorpus/setup-corpus@main
- run: corpus --version
```

The default is the latest stable release. Set `corpus-version` to pin a release:

```yaml
- uses: runcorpus/setup-corpus@main
  with:
    corpus-version: '1.0.0-beta.6'
```

Supports x64 and ARM64 runners on Linux and macOS. On Linux ARM64
(`ubuntu-24.04-arm`), use a release with a Linux ARM64 archive, such as
`0.12.0` or `1.0.0-beta.6`. Version `0.5.3` has no Linux ARM64 archive.

The action downloads the matching archive and its SHA-256 checksum directly from
[GitHub Releases](https://github.com/runcorpus/corpus/releases), verifies the
checksum and binary version, and installs the CLI in `$HOME/.corpus/bin`.

## Cache a V1 store

Caching is off by default. Enable it for jobs that repeatedly search public
corpus. Give unrelated workloads different namespaces.

```yaml
- uses: runcorpus/setup-corpus@main
  with:
    corpus-version: '1.0.0-beta.6'
    cache: true
    cache-key: needle-legal
```

The action restores `$CORPUS_HOME/store/v1` (default `~/.corpus/store/v1`) before
starting the daemon. Keep resolving published tags with `corpus add` in your job.
Restoring the store also restores local tags, which may be out of date.

- `cache-key` defaults to `default`. Use letters, digits, dots, underscores or
  hyphens. Keys include the store version, runner OS, architecture and UTC date,
  for example `corpus-store-v1-Linux-X64-needle-legal:2026-12-23`. Compatible
  V1 CLI releases share entries.
- On a miss the action tries the latest entry in the same namespace. After a
  successful job it stops the daemon before saving a new daily entry. An exact
  hit sets the `cache-hit` output to `true` and skips trimming and uploading.
  The `cache-matched-key` output identifies any restored entry, including a
  previous day's match.
- With beta.6 or later, the action runs `corpus store trim --size 1GiB`
  before shutdown. Set `cache-size: 512MiB` to choose a different target.
  This affects resident chunk bytes only. Protected data, metadata and pack
  overhead can make the store larger. The runtime budget stays unchanged.
- Older V1 releases such as beta.4 save without trimming and log a warning.
  If you explicitly set `cache-size` on an unsupported release, the action
  skips saving. A failed trim or shutdown also prevents upload.

Use a fresh store. The action skips caching for V0 and when the store already
exists. Set a custom `CORPUS_HOME` at job level so later CLI calls use it too.

**Only enable caching for data safe to share with repository readers.**
Credentials, configuration and traces live outside the cached directory,
but the store can include private content and unpublished work. Pull requests
from forks can [read base-branch caches](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching).
