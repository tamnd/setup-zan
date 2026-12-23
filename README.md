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

On 2026-12-23 we ran setup-zan and lean-action v1.8.0 on the same project, the small Mathlib sample in [`test/mathlib`](test/mathlib) (Lean v4.37.1). setup-zan ran the code of v1.1.0 with the older `setup-zan-v1` cache keys. Only the names of the keys are different. Both used their default settings. For setup-zan we set only `cache-key-suffix`, to keep the caches of the two setup-zan kinds below apart. All runs used `ubuntu-latest` (image ubuntu26 20261214.36.1, 4 cores). We ran each kind of run 5 times (n=5), and the order of the tools changed in each round. The table gives the median time of the job in seconds, with the range.

| Run | setup-zan | lean-action v1.8.0 |
|---|---|---|
| Cold: no cache | 70 (52-74) | 131 (112-138) |
| Warm: the same commit again | 67 (56-85) | 67 (55-98) |
| New commit: the cache of the commit before | 71 (51-79) | 110 (92-124) |

The warm runs are a tie. On a cold run, lean-action also builds the tool that gets the Mathlib cache. The setup-zan cache holds 7.4 MiB, the build of the project. The lean-action cache holds all of `.lake`, about 2.1 GiB. On these runners zan does not wait for the disk (`ZAN_NO_SYNC=1`), and elan does not either. The times on hosted runners change from run to run, and the CPU of the runner changed between runs.

With `mathlib-cache: needed`, setup-zan got 2,131 of the 9,211 Mathlib modules for this sample, and the median job took 37 s cold, 31 s warm and 32 s on a new commit.

The runs, with the time of each job:

| Run | Tool | Round 1 | Round 2 | Round 3 | Round 4 | Round 5 |
|---|---|---|---|---|---|---|
| cold | setup-zan | [52 s](https://github.com/tamnd/setup-zan/actions/runs/51255636006) | [70 s](https://github.com/tamnd/setup-zan/actions/runs/51258358353) | [71 s](https://github.com/tamnd/setup-zan/actions/runs/51260879004) | [74 s](https://github.com/tamnd/setup-zan/actions/runs/51263102320) | [60 s](https://github.com/tamnd/setup-zan/actions/runs/51265034321) |
| cold | lean-action v1.8.0 | [132 s](https://github.com/tamnd/setup-zan/actions/runs/51256070384) | [112 s](https://github.com/tamnd/setup-zan/actions/runs/51257995508) | [138 s](https://github.com/tamnd/setup-zan/actions/runs/51260446100) | [114 s](https://github.com/tamnd/setup-zan/actions/runs/51262519540) | [131 s](https://github.com/tamnd/setup-zan/actions/runs/51265272773) |
| cold | setup-zan, `needed` | [33 s](https://github.com/tamnd/setup-zan/actions/runs/51255853303) | [37 s](https://github.com/tamnd/setup-zan/actions/runs/51258630570) | [37 s](https://github.com/tamnd/setup-zan/actions/runs/51260281450) | [34 s](https://github.com/tamnd/setup-zan/actions/runs/51262926665) | [39 s](https://github.com/tamnd/setup-zan/actions/runs/51265736888) |
| warm | setup-zan | [79 s](https://github.com/tamnd/setup-zan/actions/runs/51256485356) | [67 s](https://github.com/tamnd/setup-zan/actions/runs/51259041367) | [56 s](https://github.com/tamnd/setup-zan/actions/runs/51261507184) | [85 s](https://github.com/tamnd/setup-zan/actions/runs/51263777640) | [59 s](https://github.com/tamnd/setup-zan/actions/runs/51265901489) |
| warm | lean-action v1.8.0 | [98 s](https://github.com/tamnd/setup-zan/actions/runs/51256907475) | [67 s](https://github.com/tamnd/setup-zan/actions/runs/51258783726) | [59 s](https://github.com/tamnd/setup-zan/actions/runs/51261282890) | [55 s](https://github.com/tamnd/setup-zan/actions/runs/51263392201) | [76 s](https://github.com/tamnd/setup-zan/actions/runs/51266474409) |
| warm | setup-zan, `needed` | [36 s](https://github.com/tamnd/setup-zan/actions/runs/51256737134) | [28 s](https://github.com/tamnd/setup-zan/actions/runs/51259316205) | [31 s](https://github.com/tamnd/setup-zan/actions/runs/51261137741) | [29 s](https://github.com/tamnd/setup-zan/actions/runs/51263618100) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/51266820906) |
| new | setup-zan | [79 s](https://github.com/tamnd/setup-zan/actions/runs/51257246049) | [71 s](https://github.com/tamnd/setup-zan/actions/runs/51259847800) | [52 s](https://github.com/tamnd/setup-zan/actions/runs/51262291691) | [73 s](https://github.com/tamnd/setup-zan/actions/runs/51264746810) | [51 s](https://github.com/tamnd/setup-zan/actions/runs/51267173306) |
| new | lean-action v1.8.0 | [92 s](https://github.com/tamnd/setup-zan/actions/runs/51257673436) | [110 s](https://github.com/tamnd/setup-zan/actions/runs/51259479812) | [98 s](https://github.com/tamnd/setup-zan/actions/runs/51261957684) | [113 s](https://github.com/tamnd/setup-zan/actions/runs/51264133405) | [124 s](https://github.com/tamnd/setup-zan/actions/runs/51267401506) |
| new | setup-zan, `needed` | [32 s](https://github.com/tamnd/setup-zan/actions/runs/51257514478) | [33 s](https://github.com/tamnd/setup-zan/actions/runs/51260119616) | [31 s](https://github.com/tamnd/setup-zan/actions/runs/51261798215) | [35 s](https://github.com/tamnd/setup-zan/actions/runs/51264586349) | [29 s](https://github.com/tamnd/setup-zan/actions/runs/51267858075) |

## Security

The action downloads zan from its GitHub release and checks the SHA-256 of the archive against the checksum file of the release.

## License

Apache-2.0
