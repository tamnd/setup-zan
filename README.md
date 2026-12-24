# setup-zan

Use [zan](https://github.com/tamnd/zan) in GitHub Actions. The action:

- installs zan and puts `zan`, `lean` and `lake` on `PATH`,
- installs the Lean toolchain of your project,
- gets the Mathlib modules that your project imports when it depends on Mathlib,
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

The action installs the toolchain and gets the packages of your project at the same time. On Linux, with zan 0.0.11 or later, it also gets the Mathlib cache during the toolchain install. If one of these parts fails, the action stops the other one, fails with the error of the first one, and saves no cache.

## The cache

The action stores the build that Lake made on the runner, and nothing that you can download again:

- the build of your project (`.lake/build`),
- the build of each package that the Mathlib cache does not have, also of packages with a `path` in the workspace.

It never stores the files of Mathlib. They come from the Mathlib cache in each job, and the toolchain comes from its release. The action also does not store a package at the commit that Mathlib uses, because the Mathlib cache has it. So the cache stays small. With `mathlib-cache: false`, the action has no other source for Mathlib, so it does store the modules of Mathlib that Lake built.

If your project has another commit of a package than Mathlib uses, for example of Batteries, `zan cache get` stops with an error, as `lake exe cache get` does. Use the commit of Mathlib, or set `mathlib-cache: false`.

**The list of files.** Each cache has a list of its files with their SHA-256. At the next restore, the action checks each file. If a file of a package is missing or differs, the action does not use the build of that package, writes a warning, and Lake builds it again. A cache with no list is not used.

**When it saves.** The action saves at the end of the job, also when a step failed, so the next run does not build the good modules again. It saves nothing when:

- the job was cancelled or ran out of time, because a stopped Lake can leave half-written files,
- the build is the same as the restored one,
- the job has the cache of this commit already,
- the pull request comes from a fork: that code is not trusted, and its cache would only be visible to that pull request.

If a step ran out of time (`timeout-minutes` of a step), the action saves the build without the modules that Lake did not finish.

**The keys.** The key has the runner system, the project directory, the mode (`all` or `needed`), the `cache-key-suffix`, the toolchain, the manifest, the commit and the job name. So a job never restores the cache of another toolchain, mode or suffix. Two jobs of one commit both save. A job first tries the caches of its commit, from any job, and then the newest one. The jobs of a matrix all have the same job name. If they build different things, give each one a `cache-key-suffix`.

**Always run your build.** `cache-hit: exact` means that a job of this commit saved a cache. It does not mean that the build passed, because the action also saves after a failed step. So do not use it to skip `lake build`. If nothing changed, the build takes only a moment.

The keys start with `setup-zan-v3`. Versions up to v1.2.0 used other keys, so the first run after an update from them has no cache.

## Inputs

| Input | Default | What it does |
|---|---|---|
| `version` | the zan release of this version of the action | The zan version, for example `0.0.11`, or `latest`. |
| `working-directory` | `.` | The directory of your Lean project. |
| `toolchain` | from `lean-toolchain` | A toolchain for this job, for example `leanprover/lean4:v4.37.1`. |
| `mathlib-cache` | `auto` | Get the Mathlib cache. `auto` gets only the Mathlib modules that the project imports, when the project depends on Mathlib (see below). `needed` is the same as `auto`. `all` gets all of the Mathlib cache. `false` gets nothing. `true` is an old name of `all`. |
| `cache` | `true` | `false` turns the cache off. `read-only` restores it and does not save it. Pull requests from forks always use `read-only`. |
| `cache-key-suffix` | empty | Text to add to the cache key, for example to keep the caches of matrix jobs apart. |
| `github-token` | the token of the job | Used only to find the latest zan release. |

### Only the Mathlib modules that the project imports

By default the action gets only the Mathlib modules that your project imports, not all of the Mathlib cache. lean-action gets all of it. The action runs `zan cache get --needed`. zan reads the imports of each `.lean` file in the project directory, and of the packages that the Mathlib cache does not build. These files include the libraries, the tests, the test and lint drivers, the executables and the scripts. zan then gets those Mathlib modules and their imports. For a project that imports `Mathlib.Data.Real.Basic`, that is 835 of 9,211 modules. The log tells how many modules the action got, for example:

```
Got the 2131 Mathlib modules that the project imports (closure 43689c4f940f12c2). To get all of them, set mathlib-cache: all
```

zan up to 0.0.10 also tells the number of all modules, so there the line starts with `Got 2131 of 9211 Mathlib modules`.

The action gets all of the Mathlib cache, and the log names the first file that causes it, when:

- a file imports `Mathlib`, which is all of Mathlib,
- git tracks a `.lean` file in a directory whose name starts with `.`, or a link to a directory, because zan does not read these,
- zan cannot read the imports of a file, or cannot get the modules,
- the zan version is older than 0.0.9.

If a later step imports a Mathlib module that no file of the project imports, Lake builds that module and its missing imports from source. This can occur when a step makes a file during the job, or when a program loads modules while it runs. Then set `mathlib-cache: all`. A get of only the modules that the project imports has its own cache keys, with a digest of the modules that zan got.

## Outputs

| Output | Value |
|---|---|
| `zan-version` | The zan version that the action installed. |
| `toolchain` | The toolchain of the project. |
| `mathlib` | `true` if the action got the Mathlib cache. |
| `cache-hit` | `exact` for a cache of this commit, from any job, `partial` for the cache of an earlier commit, `none` for no cache. |

## Speed

On 2026-12-23 we built a small Mathlib project 5 times for each kind of run on `ubuntu-latest`, with setup-zan v1.2.0 and with lean-action v1.8.0. The table gives the median job time in seconds, with the range. The default of setup-zan gets only the modules that the project imports: 2,131 of 9,211 Mathlib modules for this project. With `mathlib-cache: all`, setup-zan gets all of them, the same as lean-action. lean-action had its default settings.

| Run | setup-zan, default | setup-zan, `all` | lean-action v1.8.0 |
|---|---|---|---|
| Cold: no cache | 36 (32-39) | 76 (56-85) | 136 (114-145) |
| Warm: the same commit again | 31 (28-37) | 52 (51-59) | 72 (57-92) |
| New commit: the cache of the commit before | 34 (30-35) | 59 (52-73) | 93 (83-123) |

The setup-zan cache holds about 0.2 MiB. The lean-action cache holds about 2.1 GiB, because it holds all of `.lake`. Times on hosted runners change from run to run. Some runners have a slower disk, and then the get of all of the Mathlib cache takes up to 30 s more. Three of the cold runs with `all` had such a runner ([why](docs/speed.md#why-some-runs-with-all-were-slower)).

[All runs and the method](docs/speed.md)

## Security

The action downloads zan from its GitHub release and checks the SHA-256 of the archive against the checksum file of the release.

The action treats a restored cache as data that it does not trust. It puts files only in the `.lake/build` directories of the project and of the packages in its manifest, follows no link, and uses no build that has a link in it. The list of files finds damage. It does not prove who made the cache: a workflow of your repository that can save a cache can also save a list.

## License

Apache-2.0
