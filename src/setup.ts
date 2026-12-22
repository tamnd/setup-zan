// The main step: install zan and the toolchain, restore the cache, and get
// the Mathlib cache.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { cacheKeys, mib, move, packageDirs, readToolchain, size, usesMathlib } from "./project";
import { run } from "./run";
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
  const { key, restoreKeys } = cacheKeys(project, toolchain, core.getInput("cache-key-suffix"));
  let hit = "none";
  if (mode !== "false") {
    hit = await core.group("Restore the build", () => restore(stage, key, restoreKeys, project));
  }
  core.setOutput("cache-hit", hit);

  // The toolchain and the packages do not depend on each other, so the
  // action gets them at the same time.
  await core.group(`Install ${toolchain} and get the packages`, () =>
    Promise.all([run(zan, ["toolchain", "install", toolchain], project), fetchPackages(project)]),
  );

  const mathlib = wantMathlib(core.getInput("mathlib-cache"), project);
  core.setOutput("mathlib", String(mathlib));
  if (mathlib) {
    await core.group("Get the Mathlib cache", () => run(zan, ["cache", "get"], project));
  }
  await placePackages(stage, project, lake);

  core.saveState("project", project);
  core.saveState("stage", stage);
  core.saveState("key", key);
  core.saveState("hit", hit);
  core.saveState("mode", mode);
  core.saveState("mathlib", String(mathlib));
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

function wantMathlib(input: string, project: string): boolean {
  const value = input.trim().toLowerCase() || "auto";
  if (value === "auto") {
    return usesMathlib(project);
  }
  if (value !== "true" && value !== "false") {
    throw new Error(`mathlib-cache must be auto, true or false, not "${input}"`);
  }
  return value === "true";
}

/** A package in the Lake manifest. */
interface Package {
  name?: string;
  type?: string;
  url?: string;
  rev?: string;
}

/**
 * Get each Git package of the manifest at its commit, with no history. Lake
 * then finds the packages in place and does not clone them. A full clone
 * of Mathlib takes about a minute on a GitHub runner. If a fetch fails, the
 * action leaves the package to Lake.
 */
async function fetchPackages(project: string): Promise<void> {
  const file = path.join(project, "lake-manifest.json");
  if (!fs.existsSync(file)) {
    core.info("The project has no lake-manifest.json");
    return;
  }
  let manifest: { packagesDir?: string; packages?: Package[] };
  try {
    manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    core.info("lake-manifest.json is not valid JSON, so Lake gets the packages");
    return;
  }
  const dir = path.resolve(project, manifest.packagesDir ?? path.join(".lake", "packages"));
  const work = (manifest.packages ?? []).filter(
    (p) => p.type === "git" && p.name && p.url && p.rev && !fs.existsSync(path.join(dir, p.name)),
  );
  await Promise.all(
    work.map(async (p) => {
      const target = path.join(dir, p.name as string);
      try {
        fs.mkdirSync(target, { recursive: true });
        await run("git", ["-c", "init.defaultBranch=main", "init", "--quiet"], target);
        await run("git", ["remote", "add", "origin", p.url as string], target);
        await run("git", ["fetch", "--quiet", "--depth", "1", "origin", p.rev as string], target);
        await run("git", ["-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD"], target);
        core.info(`${p.name}: ${p.url} at ${p.rev}`);
      } catch (err) {
        fs.rmSync(target, { recursive: true, force: true });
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
  const names = fs.readdirSync(restored);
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
