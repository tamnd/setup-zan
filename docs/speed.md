# Speed: the method and the runs

The [README](../README.md#speed) gives the median times. This page tells how we got them and links each run.

The runs used setup-zan v1.1.0. Since v1.2.0, the default of setup-zan gets only the Mathlib modules that the project imports, as `mathlib-cache: needed` did in these runs. In the tables, "setup-zan, `needed`" is the default of v1.2.0, and "setup-zan" is `mathlib-cache: all`. lean-action gets all of the Mathlib cache. If a later step imports a Mathlib module that the project does not import, Lake builds it from source.

## The method

- The project is the Mathlib sample in [`test/mathlib`](../test/mathlib), with Lean v4.37.1.
- The workflow is `.github/workflows/compare.yml`, on the branch `compare-009`. It ran setup-zan, setup-zan with `mathlib-cache: needed`, or lean-action v1.8.0, then `lake build`. lean-action ran with `build: true`, `test: false` and `lint: false`.
- All 45 runs used `ubuntu-latest`, image ubuntu26 20261214.36.1, with 4 cores and 15 GB of RAM. The CPU changed between runs: AMD EPYC 7763, 9V74 and 9V45, and Intel Xeon 6973P-C, 6975P-C, Platinum 8573C and Platinum 8370C.
- For setup-zan we set only `cache-key-suffix` (`all` or `needed`), to keep the caches of the two setup-zan kinds apart. lean-action had its default settings.
- setup-zan ran the code of v1.1.0 with the older `setup-zan-v1` cache keys. Only the names of the keys are different.
- There were 5 rounds. Each round had a cold run, a warm run and a run on a new commit for each tool, and the order of the tools changed in each round.
  - Cold: we deleted the caches of the tool first. The log of each cold run shows that the restore found no cache.
  - Warm: the same commit again, so the cache key was an exact hit.
  - New commit: an empty commit, so the restore used the cache of the commit before.
- The time is the time of the job, from its start to its end.
- On these runners setup-zan sets `ZAN_NO_SYNC=1`, so zan does not wait for the disk. elan does not wait for the disk either.

## What each tool built and saved

- With `needed`, setup-zan got 2,131 of 9,211 Mathlib modules. The other two got all of them.
- On a cold run, all three built the 9 jobs of the sample. lean-action also built the tool that gets the Mathlib cache (21 jobs in `lake exe cache get`).
- On warm runs and on new commits, no tool built anything.
- The setup-zan cache holds the build of the project, 7.4 MiB. It does not hold the toolchain or the Mathlib files, which setup-zan downloads again.
- The lean-action cache holds all of `.lake`, 2,098 to 2,099 MiB.

## The runs

The time of each job, with a link to its run:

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
