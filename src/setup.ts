// The main step: install zan and the toolchain, restore the cache, and get
// the Mathlib cache.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { gitPackages, isPackageName, packageDirs, readManifest } from "./manifest";
import { needsAll, projectFiles } from "./needed";
import { cacheKeys, mib, move, readToolchain, size, usesMathlib } from "./project";
import { output, run } from "./run";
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
  const stage = path.join(
    process.env.RUNNER_TEMP ?? os.tmpdir(),
    "setup-zan",
    crypto.createHash("sha256").update(project).digest("hex").slice(0, 12),
  );

  // The toolchain and the packages do not depend on each other, so the
  // action gets them at the same time.
  // The action waits for both, so no fetch goes on after a failure.
  await core.group(`Install ${toolchain} and get the packages`, async () => {
    const [install, fetch] = await Promise.allSettled([
      run(zan, ["toolchain", "install", toolchain], project),
      fetchPackages(project),
    ]);
    for (const result of [install, fetch]) {
      if (result.status === "rejected") {
        throw result.reason;
      }
    }
  });

  // The key of a needed get names the modules that it got, so the action
  // restores the build after the get.
  const want = mathlibCache(core.getInput("mathlib-cache"), project);
  const mathlib = want !== "none";
  core.setOutput("mathlib", String(mathlib));
  let closure: string | undefined;
  if (want === "needed") {
    closure = await core.group("Get the Mathlib modules that the project imports", () =>
      getNeeded(zan, version, project),
    );
  } else if (want === "all") {
    await core.group("Get the Mathlib cache", () => run(zan, ["cache", "get"], project));
  }

  const { key, restoreKeys } = cacheKeys(project, toolchain, core.getInput("cache-key-suffix"), closure);
  let hit = "none";
  if (mode !== "false") {
    hit = await core.group("Restore the build", () => restore(stage, key, restoreKeys, project));
  }
  core.setOutput("cache-hit", hit);
  await placePackages(stage, project, lake);

  core.saveState("project", project);
  core.saveState("stage", stage);
  core.saveState("key", key);
  core.saveState("hit", hit);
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

/** The first zan version that has `zan cache get --needed`. */
const NEEDED_SINCE = [0, 0, 9];

/** True if zan `version` has `zan cache get --needed`. */
export function hasNeeded(version: string): boolean {
  const parts = version.split("-")[0].split(".").map(Number);
  for (let i = 0; i < NEEDED_SINCE.length; i++) {
    if (parts[i] !== NEEDED_SINCE[i]) {
      return parts[i] > NEEDED_SINCE[i];
    }
  }
  return !version.includes("-");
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
async function getNeeded(zan: string, version: string, project: string): Promise<string | undefined> {
  const getAll = async (why: string) => {
    core.info(`${why}, so the action gets all of the Mathlib cache`);
    await run(zan, ["cache", "get"], project);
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
    text = await output(zan, ["--json", "cache", "get", "--needed"], project);
  } catch (err) {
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
    const all = Number(event.all);
    if (event.needed === false) {
      // In Mathlib itself, zan gets all.
      closure = undefined;
      log.push(`Got all ${modules} Mathlib modules, because this project is Mathlib`);
    } else if (typeof event.closure === "string" && /^[0-9a-f]{1,64}$/.test(event.closure)) {
      if (modules >= all) {
        closure = undefined;
        log.push(`Got all ${all} Mathlib modules, because the project imports all of them`);
      } else {
        closure = event.closure;
        log.push(
          `Got ${modules} of ${all} Mathlib modules, the ones that the project imports (closure ${closure}). ` +
            "To get all of them, set mathlib-cache: all",
        );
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
async function fetchPackages(project: string): Promise<void> {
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
        await run("git", ["-c", "init.defaultBranch=main", "init", "--quiet"], p.target);
        await run("git", ["remote", "add", "--", "origin", p.url], p.target);
        await run("git", ["fetch", "--quiet", "--depth", "1", "--", "origin", p.rev], p.target);
        await run("git", ["-c", "advice.detachedHead=false", "checkout", "--quiet", p.rev, "--"], p.target);
        core.info(`${p.name}: ${p.url} at ${p.rev}`);
      } catch (err) {
        fs.rmSync(p.target, { recursive: true, force: true });
        core.info(`${p.name}: ${err instanceof Error ? err.message : String(err)}. Lake gets this package`);
      }
    }),
  );
}

/** Restore the cache into `stage`, and put the build of the project in place. */
async function restore(stage: string, key: string, restoreKeys: string[], project: string): Promise<string> {
  fs.rmSync(stage, { recursive: true, force: true });
  let found: string | undefined;
  try {
    found = await cache.restoreCache([stage], key, restoreKeys);
  } catch (err) {
    core.warning(`setup-zan could not restore the cache: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!found) {
    core.info(`No cache for ${key}`);
    return "none";
  }
  core.info(`Restored ${mib(size(stage))} from ${found}`);
  const build = path.join(stage, "build");
  const target = path.join(project, ".lake", "build");
  if (fs.existsSync(build) && !fs.existsSync(target)) {
    move(build, target);
    core.info("Restored the build of the project");
  } else if (!fs.existsSync(build)) {
    core.info(`The cache has no build of the project, only: ${fs.readdirSync(stage).join(", ")}`);
  }
  return found === key ? "exact" : "partial";
}

/**
 * Put the restored builds of packages in place. Lake must clone the
 * packages first, so if a package is not there, the action runs `lake env`
 * once, which clones the packages and builds nothing.
 */
async function placePackages(stage: string, project: string, lake: string): Promise<void> {
  const restored = path.join(stage, "packages");
  if (!fs.existsSync(restored)) {
    return;
  }
  const names = fs.readdirSync(restored).filter((name) => isPackageName(name));
  const missing = (dirs: Map<string, string>) =>
    names.some((name) => !dirs.has(name) || !fs.existsSync(dirs.get(name) as string));
  let dirs = packageDirs(project);
  if (missing(dirs)) {
    try {
      await core.group("Resolve the packages with Lake", () => run(lake, ["env"], project, true));
    } catch (err) {
      core.warning(`setup-zan could not get the packages: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    dirs = packageDirs(project);
  }
  for (const name of names) {
    const root = dirs.get(name);
    if (!root || !fs.existsSync(root)) {
      core.info(`The project has no package ${name} now, so its build is not used`);
      continue;
    }
    const target = path.join(root, ".lake", "build");
    if (!fs.existsSync(target)) {
      move(path.join(restored, name), target);
      core.info(`Restored the build of the package ${name}`);
    }
  }
}
