// The main step: install zan and the toolchain, restore the cache, and get
// the Mathlib cache.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { cacheKeys, mib, move, readToolchain, size, usesMathlib } from "./project";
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
  await core.group(`Install ${toolchain}`, () => run(zan, ["toolchain", "install", toolchain], project));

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
  const packages = path.join(project, ".lake", "packages");
  if (names.some((name) => !fs.existsSync(path.join(packages, name)))) {
    try {
      await core.group("Get the packages", () => run(lake, ["env"], project, true));
    } catch (err) {
      core.warning(`setup-zan could not get the packages: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
  }
  for (const name of names) {
    const target = path.join(packages, name, ".lake", "build");
    if (fs.existsSync(path.join(packages, name)) && !fs.existsSync(target)) {
      move(path.join(restored, name), target);
      core.info(`Restored the build of the package ${name}`);
    }
  }
}
