# Speed: the method and the runs

The [README](../README.md#speed) gives the median times. This page tells how we got them and links each run.

The runs used setup-zan v1.2.0 with zan 0.0.10. The default of setup-zan gets only the Mathlib modules that the project imports. With `mathlib-cache: all`, setup-zan gets all of the Mathlib cache, the same as lean-action. If a later step imports a Mathlib module that the project does not import, Lake builds it from source.

## The method

- The project is the Mathlib sample in [`test/mathlib`](../test/mathlib), with Lean v4.37.1.
- The workflow is `.github/workflows/compare.yml`, on the branch `compare-0010`. It ran setup-zan v1.2.0 (the default or `mathlib-cache: all`) or lean-action v1.8.0, then `lake build`. lean-action ran with `build: true`, `test: false` and `lint: false`.
- All 45 runs used `ubuntu-latest`, image ubuntu26 20261214.36.1, with 4 cores and 15 GB of RAM. The CPU changed between runs: AMD EPYC 7763, 9V74 and 9V45, and Intel Xeon 6973P-C, 6975P-C, Platinum 8573C and Platinum 8370C.
- For setup-zan we set only `version: 0.0.10` and `cache-key-suffix` (`default` or `all`), to keep the caches of the two setup-zan kinds apart. lean-action had its default settings.
- There were 5 rounds. Each round had a cold run, a warm run and a run on a new commit for each tool, and the order of the tools changed in each round.
  - Cold: we deleted the caches of the tool first. The log of each cold run shows that the restore found no cache.
  - Warm: the same commit again, so the cache key was an exact hit.
  - New commit: an empty commit, so the restore used the cache of the commit before.
- The time is the time of the job, from its start to its end.
- All 45 runs passed, and we removed none. Round 4 stopped for 1.5 hours after the warm run of setup-zan with `all`, and then went on with the next run.
- On these runners setup-zan sets `ZAN_NO_SYNC=1`, so zan does not wait for the disk. elan does not wait for the disk either.

## What each tool built and saved

- The default of setup-zan got 2,131 of 9,211 Mathlib modules. The other two got all of them.
- On a cold run, all three built the 9 modules of the sample. lean-action also built the tool that gets the Mathlib cache (41 jobs in `lake exe cache get`).
- On warm runs and on new commits, no tool built anything.
- The setup-zan cache holds the build of the project, 198 to 227 KiB, with the default and with `all`. It does not hold the toolchain or the Mathlib files, which setup-zan downloads again.
- The lean-action cache holds all of `.lake`, about 2,099 MiB.

## The runs

The time of each job, with a link to its run:

| Run | Tool | Round 1 | Round 2 | Round 3 | Round 4 | Round 5 |
|---|---|---|---|---|---|---|
| cold | setup-zan, default | [39 s](https://github.com/tamnd/setup-zan/actions/runs/51312440634) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/51316069867) | [36 s](https://github.com/tamnd/setup-zan/actions/runs/51318469544) | [36 s](https://github.com/tamnd/setup-zan/actions/runs/51320715133) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/51341989755) |
| cold | setup-zan, `all` | [81 s](https://github.com/tamnd/setup-zan/actions/runs/51312632098) | [85 s](https://github.com/tamnd/setup-zan/actions/runs/51315133525) | [76 s](https://github.com/tamnd/setup-zan/actions/runs/51318674208) | [63 s](https://github.com/tamnd/setup-zan/actions/runs/51321013387) | [56 s](https://github.com/tamnd/setup-zan/actions/runs/51341155360) |
| cold | lean-action v1.8.0 | [114 s](https://github.com/tamnd/setup-zan/actions/runs/51312986016) | [140 s](https://github.com/tamnd/setup-zan/actions/runs/51315482219) | [124 s](https://github.com/tamnd/setup-zan/actions/runs/51318016085) | [145 s](https://github.com/tamnd/setup-zan/actions/runs/51321307055) | [136 s](https://github.com/tamnd/setup-zan/actions/runs/51341471663) |
| warm | setup-zan, default | [28 s](https://github.com/tamnd/setup-zan/actions/runs/51313433610) | [30 s](https://github.com/tamnd/setup-zan/actions/runs/51316763832) | [34 s](https://github.com/tamnd/setup-zan/actions/runs/51319259606) | [31 s](https://github.com/tamnd/setup-zan/actions/runs/51321866262) | [37 s](https://github.com/tamnd/setup-zan/actions/runs/51342964472) |
| warm | setup-zan, `all` | [59 s](https://github.com/tamnd/setup-zan/actions/runs/51313573337) | [52 s](https://github.com/tamnd/setup-zan/actions/runs/51316210800) | [53 s](https://github.com/tamnd/setup-zan/actions/runs/51319454020) | [52 s](https://github.com/tamnd/setup-zan/actions/runs/51322053763) | [51 s](https://github.com/tamnd/setup-zan/actions/runs/51342292447) |
| warm | lean-action v1.8.0 | [90 s](https://github.com/tamnd/setup-zan/actions/runs/51313867885) | [72 s](https://github.com/tamnd/setup-zan/actions/runs/51316455783) | [57 s](https://github.com/tamnd/setup-zan/actions/runs/51319010964) | [65 s](https://github.com/tamnd/setup-zan/actions/runs/51339730275) | [92 s](https://github.com/tamnd/setup-zan/actions/runs/51342601642) |
| new | setup-zan, default | [32 s](https://github.com/tamnd/setup-zan/actions/runs/51314218509) | [35 s](https://github.com/tamnd/setup-zan/actions/runs/51317809084) | [35 s](https://github.com/tamnd/setup-zan/actions/runs/51320186628) | [34 s](https://github.com/tamnd/setup-zan/actions/runs/51340058143) | [30 s](https://github.com/tamnd/setup-zan/actions/runs/51343927482) |
| new | setup-zan, `all` | [59 s](https://github.com/tamnd/setup-zan/actions/runs/51314452590) | [56 s](https://github.com/tamnd/setup-zan/actions/runs/51316989714) | [59 s](https://github.com/tamnd/setup-zan/actions/runs/51320414458) | [52 s](https://github.com/tamnd/setup-zan/actions/runs/51340283219) | [73 s](https://github.com/tamnd/setup-zan/actions/runs/51343193281) |
| new | lean-action v1.8.0 | [83 s](https://github.com/tamnd/setup-zan/actions/runs/51314787559) | [86 s](https://github.com/tamnd/setup-zan/actions/runs/51317266555) | [118 s](https://github.com/tamnd/setup-zan/actions/runs/51319739137) | [123 s](https://github.com/tamnd/setup-zan/actions/runs/51340629822) | [93 s](https://github.com/tamnd/setup-zan/actions/runs/51343552663) |

## Why some runs with `all` were slower

`zan cache get` downloads and unpacks the 9,211 files (460.3 MiB) of the Mathlib cache. With `all`, it took 48.6 to 55.3 s in the cold runs of rounds 1 to 3 and in the new-commit run of round 5. In the other 11 runs it took 29.8 to 37.2 s. Before the restore of the cache, a cold run and a warm run do the same work. The log shows that the toolchain install ends before the get starts. The Actions cache restore comes after the get, and the save is in the post step. So these steps do not run at the same time as the get.

To find the cause, we ran setup-zan with `all` 12 more times on the branch `diag-cold-all`, a cold run and a warm run in turn. In these runs zan printed its events with their times (`ZAN_JSON=1`), and a script read the CPU and network counters each second. The table gives the time of the get, the time when the last file was downloaded, and the share of CPU time during the get that was busy or that waited for the disk:

| Run | Get | Download done | CPU busy | Waits for the disk |
|---|---|---|---|---|
| d1 cold | [29.6 s](https://github.com/tamnd/setup-zan/actions/runs/51344480463) | 8.9 s | 95% | 1% |
| d1 warm | [31.1 s](https://github.com/tamnd/setup-zan/actions/runs/51344798090) | 8.5 s | 91% | 3% |
| d2 cold | [30.6 s](https://github.com/tamnd/setup-zan/actions/runs/51345397257) | 8.4 s | 93% | 2% |
| d2 warm | [50.3 s](https://github.com/tamnd/setup-zan/actions/runs/51345651348) | 6.1 s | 34% | 60% |
| d3 cold | [43.6 s](https://github.com/tamnd/setup-zan/actions/runs/51346657736) | 7.4 s | 49% | 48% |
| d3 warm | [55.5 s](https://github.com/tamnd/setup-zan/actions/runs/51347016673) | 7.0 s | 33% | 62% |
| d4 cold | [36.9 s](https://github.com/tamnd/setup-zan/actions/runs/51347602586) | 6.4 s | 54% | 43% |
| d4 warm | [59.1 s](https://github.com/tamnd/setup-zan/actions/runs/51347913650) | 6.6 s | 32% | 63% |
| d5 cold | [52.0 s](https://github.com/tamnd/setup-zan/actions/runs/51348272707) | 7.1 s | 36% | 59% |
| d5 warm | [30.4 s](https://github.com/tamnd/setup-zan/actions/runs/51348638679) | 5.6 s | 64% | 32% |
| d6 cold | [49.7 s](https://github.com/tamnd/setup-zan/actions/runs/51348960640) | 7.0 s | 37% | 59% |
| d6 warm | [30.4 s](https://github.com/tamnd/setup-zan/actions/runs/51349271749) | 10.6 s | 93% | 2% |

The download was done after 5.6 to 10.6 s in all runs, and zan never waited for the toolchain. The slow gets (36.9 to 59.1 s) were 4 cold and 3 warm runs. In each of them the CPU waited for the disk 43% to 63% of the time. In 4 of the 5 fast gets it waited 1% to 3%, and in one 32%. So the cause is the disk of the runner, which is slower on some runners than on others. It is not the cold cache. The 45 runs did not record the disk. Their slow gets fell on 3 cold runs and 1 new-commit run, and on no warm run, by chance.
