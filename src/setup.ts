// The main step: install zan and the toolchain, restore the cache, and get
// the Mathlib cache.

import * as fs from "node:fs";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { check, isRealDir, LIST, List, merge, parseList, digest, walk } from "./build";
import { gitPackages, isPackageName, packageDirs, readManifest } from "./manifest";
import { needsAll, projectFiles } from "./needed";
import { cacheKeys, Keys, mib, readToolchain, stageDir, usesMathlib } from "./project";
import { output, run, together } from "./run";
import { EXE, installZan, resolveVersion } from "./zan";

export async function setup(): Promise<void> {
  const workspace = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const project = path.resolve(workspace, core.getInput("working-directory") || ".");
  if (!fs.existsSync(project)) {
    throw new Error(`the working directory ${project} does not exist`);
  }

  const version = await resolveVersion(core.getInput("version"), core.getInput("github-token"));
  const bin = await core.group(`Install zan ${version}`, () => installZan(version));
  core.addPath(bin);
  core.exportVariable("ZAN_NO_PROGRESS", "1");
  if (noSync(process.env)) {
    core.exportVariable("ZAN_NO_SYNC", "1");
    core.info("This runner is thrown away after the job, so zan does not wait for the disk (ZAN_NO_SYNC=1)");
  }
  core.setOutput("zan-version", version);
  const zan = path.join(bin, `zan${EXE}`);
  const lake = path.join(bin, `lake${EXE}`);

  const override = core.getInput("toolchain").trim();
  if (override) {
    core.exportVariable("ZAN_TOOLCHAIN", override);
  }
  const toolchain = override || readToolchain(project);
  core.setOutput("toolchain", toolchain ?? "");
  if (!toolchain) {
    core.info(`${project} has no lean-toolchain file, so the action installs no toolchain`);
    core.setOutput("mathlib", "false");
    core.setOutput("cache-hit", "none");
    return;
  }
  const mode = cacheMode(core.getInput("cache"));
  const stage = stageDir(project);

  // The toolchain and the packages do not depend on each other, so the
  // action gets them at the same time. If one part fails, the action stops
  // the other one. It then saves no cache, because only the end of this
  // step tells the post step what to save.
  const want = mathlibCache(core.getInput("mathlib-cache"), project);
  const mathlib = want !== "none";
  const early = mathlib && getsEarly(process.platform, version);
  // The digest of the modules that a needed get got. The key of the cache
  // has it, so the action restores the build after the get.
  let closure: string | undefined;
  const get = async (signal?: AbortSignal) => {
    if (want === "needed") {
      closure = await getNeeded(zan, version, project, signal);
    } else {
      await run(zan, ["cache", "get"], project, { signal });
    }
  };
  await core.group(`Install ${toolchain} and get the packages${early ? " and the Mathlib cache" : ""}`, () =>
    together([
      {
        name: `the install of ${toolchain}`,
        work: (signal) => run(zan, ["toolchain", "install", toolchain], project, { signal }),
      },
      {
        name: early ? "the get of the Mathlib cache" : "the get of the packages",
        work: async (signal) => {
          await fetchPackages(project, signal);
          if (early) {
            await get(signal);
          }
        },
      },
    ]),
  );
  if (mathlib && !early) {
    await core.group(
      want === "needed" ? "Get the Mathlib modules that the project imports" : "Get the Mathlib cache",
      () => get(),
    );
  }
  core.setOutput("mathlib", String(mathlib));

  const keys = cacheKeys(project, toolchain, core.getInput("cache-key-suffix"), closure);
  let hit = "none";
  if (mode !== "false") {
    const found = await core.group("Restore the build", () => restore(stage, keys, project));
    if (found) {
      await placePackages(stage, project, workspace, lake);
      hit = found.startsWith(keys.commit) ? "exact" : "partial";
      core.saveState("found", found);
    }
    fs.rmSync(stage, { recursive: true, force: true });
  }
  core.setOutput("cache-hit", hit);

  core.saveState("project", project);
  core.saveState("workspace", workspace);
  core.saveState("stage", stage);
  core.saveState("key", keys.key);
  core.saveState("mode", mode);
  core.saveState("mathlib", String(mathlib));
}

/**
 * Set `ZAN_NO_SYNC=1` only on a GitHub-hosted runner, also for a `container:`
 * job there, because GitHub throws away the machine after the job. Then a
 * toolchain install does not wait until its data is on the disk. After a
 * power loss the store could have damaged files, but nobody uses the store of
 * that machine again. A self-hosted runner can keep its store, so it keeps
 * the syncs. A value that the user set stays: zan reads an empty value, `0`
 * and `false` as "sync".
 */
export function noSync(env: NodeJS.ProcessEnv): boolean {
  return env.RUNNER_ENVIRONMENT === "github-hosted" && env.ZAN_NO_SYNC === undefined;
}

/** The `cache` input, with `read-only` for a pull request from a fork. */
function cacheMode(input: string): "true" | "false" | "read-only" {
  const value = input.trim().toLowerCase() || "true";
  if (value !== "true" && value !== "false" && value !== "read-only") {
    throw new Error(`cache must be true, false or read-only, not "${input}"`);
  }
  if (value === "true" && fromFork()) {
    core.info("This pull request comes from a fork, so the action does not save the cache");
    return "read-only";
  }
  return value;
}

function fromFork(): boolean {
  const file = process.env.GITHUB_EVENT_PATH;
  if (!file || !fs.existsSync(file)) {
    return false;
  }
  try {
    const event = JSON.parse(fs.readFileSync(file, "utf8")) as {
      pull_request?: { head?: { repo?: { full_name?: string } } };
    };
    const head = event.pull_request?.head?.repo?.full_name;
    return head !== undefined && head !== process.env.GITHUB_REPOSITORY;
  } catch {
    return false;
  }
}

/**
 * What the `mathlib-cache` input asks for: all of the Mathlib cache, only the
 * modules that the project imports, or nothing. `auto` and `needed` get
 * only the modules that the project imports, and nothing when the project
 * does not depend on Mathlib. `true` is the old name of `all`.
 */
export function mathlibCache(input: string, project: string): "all" | "needed" | "none" {
  const value = input.trim().toLowerCase() || "auto";
  switch (value) {
    case "auto":
    case "needed":
      return usesMathlib(project) ? "needed" : "none";
    case "all":
    case "true":
      return "all";
    case "false":
      return "none";
    default:
      throw new Error(`mathlib-cache must be auto, needed, all, true or false, not "${input}"`);
  }
}

/** True if zan `version` is the release `since` or a later version. */
function isSince(version: string, since: [number, number, number]): boolean {
  const parts = version.split("-")[0].split(".").map(Number);
  for (let i = 0; i < since.length; i++) {
    if (parts[i] !== since[i]) {
      return parts[i] > since[i];
    }
  }
  return !version.includes("-");
}

/** True if zan `version` has `zan cache get --needed`. */
export function hasNeeded(version: string): boolean {
  return isSince(version, [0, 0, 9]);
}

/**
 * Whether the action gets the Mathlib cache during the toolchain install.
 * From 0.0.11, zan on Linux has its own `leantar`, so it unpacks the files
 * before the toolchain is there. Elsewhere the unpack waits for the
 * toolchain, so the action starts the get after the install.
 */
export function getsEarly(platform: NodeJS.Platform, version: string): boolean {
  return platform === "linux" && isSince(version, [0, 0, 11]);
}

/** The first 64 KiB of a file of the project, which holds its header. */
function readHead(project: string, file: string): string {
  const fd = fs.openSync(path.join(project, file), "r");
  try {
    const buffer = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, n).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Get the Mathlib modules that the project imports with
 * `zan cache get --needed`, and give the digest of the modules that it got:
 * `none` when the project imports no module of the cache. Get all of the
 * cache, and give `undefined`, when zan cannot find the right modules.
 */
async function getNeeded(
  zan: string,
  version: string,
  project: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const getAll = async (why: string) => {
    core.info(`${why}, so the action gets all of the Mathlib cache`);
    await run(zan, ["cache", "get"], project, { signal });
    return undefined;
  };
  if (!hasNeeded(version)) {
    return getAll(`zan ${version} cannot get only the modules that the project imports`);
  }
  const why = needsAll(await projectFiles(project), (file) => readHead(project, file));
  if (why) {
    return getAll(why);
  }
  let text: string;
  try {
    text = await output(zan, ["--json", "cache", "get", "--needed"], project, signal);
  } catch (err) {
    signal?.throwIfAborted();
    return getAll(`zan could not get the modules that the project imports (${err instanceof Error ? err.message : String(err)})`);
  }
  const got = neededResult(text);
  for (const line of got.log) {
    core.info(line);
  }
  if (got.fallback) {
    return getAll(got.fallback);
  }
  return got.closure;
}

/**
 * Read the JSON lines of `zan --json cache get --needed`: the digest in the
 * `cache.got` event, or `undefined` when zan got all of the cache, the lines
 * for the log, and the reason to get all of the cache if zan could not find
 * the right modules.
 */
export function neededResult(text: string): { closure?: string; log: string[]; fallback?: string } {
  const log: string[] = [];
  let closure: string | undefined;
  let fallback: string | undefined;
  let got = false;
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      continue;
    }
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      log.push(line);
      continue;
    }
    if (event.type !== "cache.got") {
      // The events of the download and the unpack have no message.
      if (typeof event.message !== "string") {
        continue;
      }
      const message = event.message;
      log.push(event.type === "warning" || event.type === "error" ? `${event.type}: ${message}` : message);
      if (event.type === "warning" && fallback === undefined) {
        const file = /^zan cannot read the imports of `(.+?)`/.exec(message);
        if (file) {
          fallback = `zan cannot read the imports of ${file[1]}`;
        }
      }
      continue;
    }
    got = true;
    const modules = Number(event.modules);
    // zan up to 0.0.10 tells how many modules a get of all would have.
    const all = typeof event.all === "number" ? event.all : undefined;
    if (event.needed === false) {
      // In Mathlib itself, zan gets all.
      closure = undefined;
      log.push(`Got all ${modules} Mathlib modules, because this project is Mathlib`);
    } else if (typeof event.closure === "string" && /^[0-9a-f]{1,64}$/.test(event.closure)) {
      if (all !== undefined && modules >= all) {
        closure = undefined;
        log.push(`Got all ${all} Mathlib modules, because the project imports all of them`);
      } else {
        closure = event.closure;
        const what =
          all === undefined
            ? `the ${modules} Mathlib ${modules === 1 ? "module" : "modules"} that the project imports`
            : `${modules} of ${all} Mathlib modules, the ones that the project imports`;
        log.push(`Got ${what} (closure ${closure}). To get all of them, set mathlib-cache: all`);
      }
    } else {
      closure = "none";
      log.push("No file of the project imports a module of the Mathlib cache, so zan got nothing");
    }
  }
  if (!got && fallback === undefined) {
    fallback = "zan did not tell which modules it got";
  }
  return { closure, log, fallback };
}

/**
 * Get each Git package of the manifest at its commit, with no history. Lake
 * then finds the packages in place and does not clone them. A full clone
 * of Mathlib takes about a minute on a GitHub runner. If a package fails a
 * check of the manifest or a fetch fails, the action leaves it to Lake.
 */
async function fetchPackages(project: string, signal: AbortSignal): Promise<void> {
  const manifest = readManifest(project);
  if (!manifest) {
    core.info("The project has no lake-manifest.json that the action can read, so Lake gets the packages");
    return;
  }
  const { ok, rejected } = gitPackages(project, manifest);
  for (const name of rejected) {
    core.info(`${name}: the manifest entry is not one that the action fetches. Lake gets this package`);
  }
  const work = ok.filter((p) => !fs.existsSync(p.target));
  await Promise.all(
    work.map(async (p) => {
      try {
        fs.mkdirSync(p.target, { recursive: true });
        await run("git", ["-c", "init.defaultBranch=main", "init", "--quiet"], p.target, { signal });
        await run("git", ["remote", "add", "--", "origin", p.url], p.target, { signal });
        await run("git", ["fetch", "--quiet", "--depth", "1", "--", "origin", p.rev], p.target, { signal });
        await run("git", ["-c", "advice.detachedHead=false", "checkout", "--quiet", p.rev, "--"], p.target, { signal });
        core.info(`${p.name}: ${p.url} at ${p.rev}`);
      } catch (err) {
        fs.rmSync(p.target, { recursive: true, force: true, maxRetries: 5 });
        if (signal.aborted) {
          return;
        }
        core.info(`${p.name}: ${err instanceof Error ? err.message : String(err)}. Lake gets this package`);
      }
    }),
  );
  signal.throwIfAborted();
}

/**
 * Restore the cache into `stage`, check it, and put the build of the project
 * in place. The result is the key of the cache, or `undefined` if there is
 * no cache or nothing in it is good.
 */
async function restore(stage: string, keys: Keys, project: string): Promise<string | undefined> {
  fs.rmSync(stage, { recursive: true, force: true });
  let found: string | undefined;
  try {
    found = await cache.restoreCache([stage], keys.key, keys.restoreKeys);
  } catch (err) {
    core.warning(`setup-zan could not restore the cache: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!found) {
    core.info(`No cache for ${keys.key}`);
    return undefined;
  }
  const good = await checkStage(stage);
  core.info(good.log);
  for (const warning of good.warnings) {
    core.warning(warning);
  }
  if (good.digest === undefined || good.builds === 0) {
    core.info(`The action uses nothing of ${found}`);
    return undefined;
  }
  if (good.warnings.length === 0) {
    core.saveState("digest", good.digest);
  }
  const build = path.join(stage, "build");
  if (isRealDir(build)) {
    const count = merge(build, path.join(project, ".lake", "build"), walk(build).files);
    core.info(`Restored ${count} files of the build of the project from ${found}`);
  }
  return found;
}

/**
 * Check each build in `stage` against the list of the cache, and delete the
 * ones that differ, so that Lake builds them. The cache can be damaged or
 * can come from someone else, so this follows no link and takes no path from
 * the list.
 */
export async function checkStage(
  stage: string,
): Promise<{ builds: number; digest?: string; log: string; warnings: string[] }> {
  const start = performance.now();
  const file = path.join(stage, LIST);
  let list: List | undefined;
  if (isRealDir(stage) && fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    list = parseList(fs.readFileSync(file, "utf8"));
  }
  if (!list) {
    fs.rmSync(stage, { recursive: true, force: true });
    return { builds: 0, log: "", warnings: ["The cache has no good list of its files, so the action does not use it"] };
  }
  const names = fs.existsSync(path.join(stage, "build")) ? ["build"] : [];
  const packages = path.join(stage, "packages");
  if (isRealDir(packages)) {
    names.push(...fs.readdirSync(packages).map((name) => `packages/${name}`));
  } else {
    fs.rmSync(packages, { recursive: true, force: true });
  }
  const warnings: string[] = [];
  for (const name of names) {
    const why = await check(path.join(stage, name), name, list);
    if (why) {
      fs.rmSync(path.join(stage, name), { recursive: true, force: true });
      const what = name === "build" ? "the project" : `the package ${name.slice("packages/".length)}`;
      warnings.push(`The cached build of ${what} is damaged (${why}), so the action does not use it`);
    }
  }
  const bytes = [...list.values()].reduce((sum, entry) => sum + entry.size, 0);
  const seconds = ((performance.now() - start) / 1000).toFixed(2);
  return {
    builds: names.length - warnings.length,
    digest: digest(fs.readFileSync(file, "utf8")),
    log: `Checked ${list.size} files (${mib(bytes)}) of the cache in ${seconds} s`,
    warnings,
  };
}

/**
 * Put the restored builds of packages in place. Lake must clone the
 * packages first, so if a package is not there, the action runs `lake env`
 * once, which clones the packages and builds nothing.
 */
async function placePackages(stage: string, project: string, workspace: string, lake: string): Promise<void> {
  const restored = path.join(stage, "packages");
  if (!isRealDir(restored)) {
    return;
  }
  const names = fs.readdirSync(restored).filter((name) => isPackageName(name));
  let dirs = packageDirs(project, workspace);
  if (names.some((name) => !fs.existsSync(dirs.get(name)?.root ?? ""))) {
    try {
      await core.group("Resolve the packages with Lake", () => run(lake, ["env"], project, { quiet: true }));
    } catch (err) {
      core.warning(`setup-zan could not get the packages: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    dirs = packageDirs(project, workspace);
  }
  for (const name of names) {
    const root = dirs.get(name)?.root;
    if (!root || !fs.existsSync(root)) {
      core.info(`The project has no package ${name} now, so its build is not used`);
      continue;
    }
    const from = path.join(restored, name);
    const count = merge(from, path.join(root, ".lake", "build"), walk(from).files);
    core.info(`Restored ${count} files of the build of the package ${name}`);
  }
}
