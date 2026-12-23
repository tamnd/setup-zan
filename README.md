# setup-zan

Use [zan](https://github.com/tamnd/zan) in GitHub Actions. The action:

- installs zan and puts `zan`, `lean` and `lake` on `PATH`,
- installs the Lean toolchain of your project,
- gets the Mathlib cache when your project depends on Mathlib,
- keeps the build of your project in the GitHub Actions cache, so the next run builds only what changed.

It works on Linux, macOS and Windows runners.

## Use

```yaml
name: CI
on: [push, pull_request]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: tamnd/setup-zan@v1
      - run: lake build
```

After the action, run your usual commands: `lake build`, `lake test`, `lake exe ...`.

On a GitHub-hosted runner, also in a `container:` job, the action sets `ZAN_NO_SYNC=1` for zan 0.0.7 and later, unless you set it yourself. Then a toolchain install does not wait until its data is on the disk, because GitHub throws the machine away after the job. On a self-hosted runner, zan still waits for the disk. To keep the syncs on a GitHub-hosted runner too, set `ZAN_NO_SYNC: 0` in the `env` of the job; an empty value and `false` also keep them.

The cache holds only what you cannot download again: the build of your project and of the packages that have no remote cache. Mathlib comes from the Mathlib cache, and the toolchain from its release, so the cache stays small. The action saves the cache at the end of a job that passed, and only when the cache of this commit was not there yet.

The cache keys start with `setup-zan-v2`. The mode (`all` or `needed`) and the `cache-key-suffix` have their own parts of the key, so a job never restores the cache of a job with another mode or suffix. Versions up to v1.0.1 used `setup-zan-v1` keys. The first run after an update from them has no cache.

## Inputs

| Input | Default | What it does |
|---|---|---|
| `version` | the zan release of this version of the action | The zan version, for example `0.0.9`, or `latest`. |
| `working-directory` | `.` | The directory of your Lean project. |
| `toolchain` | from `lean-toolchain` | A toolchain for this job, for example `leanprover/lean4:v4.37.1`. |
| `mathlib-cache` | `auto` | Get the Mathlib cache. `auto` gets it when the project depends on Mathlib. `needed` gets only the Mathlib modules that the project imports (see below). `true` or `false` turns it on or off. |
| `cache` | `true` | `false` turns the cache off. `read-only` restores it and does not save it. Pull requests from forks always use `read-only`. |
| `cache-key-suffix` | empty | Text to add to the cache key, for example to keep the caches of matrix jobs apart. |
| `github-token` | the token of the job | Used only to find the latest zan release. |

### Only the Mathlib modules that the project imports

With `mathlib-cache: needed`, the action runs `zan cache get --needed`. zan reads the imports of the `.lean` files of your project and of its packages that the Mathlib cache does not build, and gets only those Mathlib modules and their imports. For a project that imports `Mathlib.Data.Real.Basic`, that is 835 of 9,211 modules. This needs zan 0.0.9 or later.

If a file imports a Mathlib module in a way that zan cannot see, `lake build` builds that part of Mathlib from source. A needed get has its own cache keys, with a digest of the modules that zan got.

## Outputs

| Output | Value |
|---|---|
| `zan-version` | The zan version that the action installed. |
| `toolchain` | The toolchain of the project. |
| `mathlib` | `true` if the action got the Mathlib cache. |
| `cache-hit` | `exact` for the cache of this commit, `partial` for the cache of an earlier commit, `none` for no cache. |

## Speed

On 2026-12-23 we built a small Mathlib project 5 times for each kind of run on `ubuntu-latest`, with setup-zan and with lean-action v1.8.0, both with their default settings. The table gives the median job time in seconds, with the range.

| Run | setup-zan | lean-action v1.8.0 |
|---|---|---|
| Cold: no cache | 70 (52-74) | 131 (112-138) |
| Warm: the same commit again | 67 (56-85) | 67 (55-98) |
| New commit: the cache of the commit before | 71 (51-79) | 110 (92-124) |

The warm runs are a tie. The setup-zan cache holds 7.4 MiB. The lean-action cache holds about 2.1 GiB, because it holds all of `.lake`. With `mathlib-cache: needed`, setup-zan got 2,131 of 9,211 Mathlib modules for this project, and the median jobs took 37 s cold, 31 s warm and 32 s on a new commit. Times on hosted runners change from run to run.

[All runs and the method](docs/speed.md)

## Security

The action downloads zan from its GitHub release and checks the SHA-256 of the archive against the checksum file of the release.

## License

Apache-2.0
