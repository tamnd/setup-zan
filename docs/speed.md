# Speed: the method and the runs

The [README](../README.md#speed) gives the median times. This page tells how we got them and links each run.

The runs used setup-zan v1.3.2 with zan 0.0.13, on 2026-12-27. The default of setup-zan gets only the Mathlib modules that the project imports. With `mathlib-cache: all`, setup-zan gets all of the Mathlib cache, the same as lean-action. If a later step imports a Mathlib module that the project does not import, Lake builds it from source.

## The method

- The project is the Mathlib sample in [`test/mathlib`](../test/mathlib), with Lean v4.37.1.
- The workflow is `.github/workflows/compare.yml`, on the branch `compare-0013`. It ran setup-zan v1.3.2 (the default or `mathlib-cache: all`) or lean-action v1.8.0, then `lake build`. lean-action ran with `build: true`, `test: false` and `lint: false`.
- All 45 jobs used `ubuntu-latest`, image ubuntu26 20261214.36.1, with 4 cores and 15 GB of RAM. The CPU changed between jobs: AMD EPYC 7763, 9V74 and 9V45, and Intel Xeon 6973P-C, 6975P-C, Platinum 8573C and Platinum 8370C.
- For setup-zan we set only `version: 0.0.13`, `working-directory` and `cache-key-suffix`, to keep the caches of the two setup-zan kinds apart. lean-action had its default settings.
- There were 5 rounds. Each round had a cold run, a warm run and a run on a new commit. In each run the three tools started at the same time, each on its own runner.
  - Cold: we deleted the caches first.
  - Warm: the same commit again, so the cache key was an exact hit.
  - New commit: an empty commit, so the restore used the cache of the commit before.
- The time is the time of the job, from its start to its end.
- All 45 jobs passed, and we removed none.
- On these runners setup-zan sets `ZAN_NO_SYNC=1`, so zan does not wait for the disk. elan does not wait for the disk either.

## What each tool built and saved

- The default of setup-zan got 2,131 of 9,211 Mathlib modules. The other two got all of them.
- On a cold run, all three built the 9 modules of the sample. lean-action also built the tool that gets the Mathlib cache.
- On warm runs and on new commits, no tool built anything.
- The setup-zan cache holds the build of the project, about 0.2 MiB, with the default and with `all`. It does not hold the toolchain or the Mathlib files, which setup-zan downloads again.
- The lean-action cache holds all of `.lake`, about 2,099 MiB.

## The runs

The time of each job, with a link to it:

| Run | Tool | Round 1 | Round 2 | Round 3 | Round 4 | Round 5 |
|---|---|---|---|---|---|---|
| cold | setup-zan, default | [31 s](https://github.com/tamnd/setup-zan/actions/runs/52096428296/job/161087020404) | [41 s](https://github.com/tamnd/setup-zan/actions/runs/52097285532/job/161089793222) | [26 s](https://github.com/tamnd/setup-zan/actions/runs/52098062708/job/161092285411) | [37 s](https://github.com/tamnd/setup-zan/actions/runs/52098754952/job/161094475529) | [31 s](https://github.com/tamnd/setup-zan/actions/runs/52099465546/job/161096748120) |
| cold | setup-zan, `all` | [79 s](https://github.com/tamnd/setup-zan/actions/runs/52096428296/job/161087020349) | [45 s](https://github.com/tamnd/setup-zan/actions/runs/52097285532/job/161089793502) | [41 s](https://github.com/tamnd/setup-zan/actions/runs/52098062708/job/161092285347) | [40 s](https://github.com/tamnd/setup-zan/actions/runs/52098754952/job/161094475317) | [83 s](https://github.com/tamnd/setup-zan/actions/runs/52099465546/job/161096748392) |
| cold | lean-action v1.8.0 | [123 s](https://github.com/tamnd/setup-zan/actions/runs/52096428296/job/161087019977) | [146 s](https://github.com/tamnd/setup-zan/actions/runs/52097285532/job/161089793601) | [113 s](https://github.com/tamnd/setup-zan/actions/runs/52098062708/job/161092285116) | [128 s](https://github.com/tamnd/setup-zan/actions/runs/52098754952/job/161094475509) | [125 s](https://github.com/tamnd/setup-zan/actions/runs/52099465546/job/161096748516) |
| warm | setup-zan, default | [24 s](https://github.com/tamnd/setup-zan/actions/runs/52096702307/job/161087917907) | [27 s](https://github.com/tamnd/setup-zan/actions/runs/52097588365/job/161090755317) | [33 s](https://github.com/tamnd/setup-zan/actions/runs/52098313562/job/161093103921) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/52099029161/job/161095355387) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/52099743153/job/161097635934) |
| warm | setup-zan, `all` | [74 s](https://github.com/tamnd/setup-zan/actions/runs/52096702307/job/161087918157) | [66 s](https://github.com/tamnd/setup-zan/actions/runs/52097588365/job/161090755324) | [41 s](https://github.com/tamnd/setup-zan/actions/runs/52098313562/job/161093103821) | [74 s](https://github.com/tamnd/setup-zan/actions/runs/52099029161/job/161095355151) | [75 s](https://github.com/tamnd/setup-zan/actions/runs/52099743153/job/161097636107) |
| warm | lean-action v1.8.0 | [87 s](https://github.com/tamnd/setup-zan/actions/runs/52096702307/job/161087918141) | [92 s](https://github.com/tamnd/setup-zan/actions/runs/52097588365/job/161090755110) | [76 s](https://github.com/tamnd/setup-zan/actions/runs/52098313562/job/161093103501) | [68 s](https://github.com/tamnd/setup-zan/actions/runs/52099029161/job/161095355551) | [67 s](https://github.com/tamnd/setup-zan/actions/runs/52099743153/job/161097636292) |
| new | setup-zan, default | [33 s](https://github.com/tamnd/setup-zan/actions/runs/52097043441/job/161089014844) | [112 s](https://github.com/tamnd/setup-zan/actions/runs/52097798687/job/161091435986) | [33 s](https://github.com/tamnd/setup-zan/actions/runs/52098533212/job/161093785109) | [24 s](https://github.com/tamnd/setup-zan/actions/runs/52099223904/job/161095974131) | [32 s](https://github.com/tamnd/setup-zan/actions/runs/52099931679/job/161098239376) |
| new | setup-zan, `all` | [55 s](https://github.com/tamnd/setup-zan/actions/runs/52097043441/job/161089014269) | [68 s](https://github.com/tamnd/setup-zan/actions/runs/52097798687/job/161091435635) | [38 s](https://github.com/tamnd/setup-zan/actions/runs/52098533212/job/161093785472) | [73 s](https://github.com/tamnd/setup-zan/actions/runs/52099223904/job/161095974512) | [72 s](https://github.com/tamnd/setup-zan/actions/runs/52099931679/job/161098239654) |
| new | lean-action v1.8.0 | [111 s](https://github.com/tamnd/setup-zan/actions/runs/52097043441/job/161089014499) | [117 s](https://github.com/tamnd/setup-zan/actions/runs/52097798687/job/161091435995) | [85 s](https://github.com/tamnd/setup-zan/actions/runs/52098533212/job/161093785355) | [112 s](https://github.com/tamnd/setup-zan/actions/runs/52099223904/job/161095974773) | [82 s](https://github.com/tamnd/setup-zan/actions/runs/52099931679/job/161098239669) |

One job of setup-zan took 112 s, the run on a new commit in round 2. The Git clone of Mathlib took 100 s in place of the usual 9 to 13 s. The rest of that job took as long as usual.

## Why some runs with `all` were slower

With `all`, zan downloads and unpacks 9,211 files. In 5 of the 15 jobs this took about 20 s. In one it took 37 s, and in the other 9 it took 46 to 57 s. The work is the same each time.

We looked for the cause earlier, with zan 0.0.10. We ran setup-zan with `all` 12 times on the branch `diag-cold-all`, a cold run and a warm run in turn. In these runs zan printed its events with their times (`ZAN_JSON=1`), and a script read the CPU and network counters each second. The table gives the time of the get, the time when the last file was downloaded, and the share of CPU time during the get that was busy or that waited for the disk:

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

The download was done after 5.6 to 10.6 s in all runs, and zan never waited for the toolchain. The slow gets (36.9 to 59.1 s) were 4 cold and 3 warm runs. In each of them the CPU waited for the disk 43% to 63% of the time. In 4 of the 5 fast gets it waited 1% to 3%, and in one 32%. So the cause is the disk of the runner, which is slower on some runners than on others. It is not the cold cache. The 45 jobs above did not record the disk, so for them this is the likely cause, not a measured one.
