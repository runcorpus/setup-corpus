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
    corpus-version: '1.0.0-beta.4'
```

Supports x64 and ARM64 runners on Linux and macOS. On Linux ARM64
(`ubuntu-24.04-arm`), use a release with a Linux ARM64 archive, such as
`0.12.0` or `1.0.0-beta.4`. Version `0.5.3` has no Linux ARM64 archive.

The action downloads the matching archive and its SHA-256 checksum directly from
[GitHub Releases](https://github.com/runcorpus/corpus/releases), verifies the
checksum and binary version, and installs the CLI in `$HOME/.corpus/bin`.
