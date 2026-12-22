// The post step: save the build of the project and of the packages that no
// remote cache has.

import * as fs from "node:fs";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { mathlibPackages, mib, move, size } from "./project";

export async function save(): Promise<void> {
  const project = core.getState("project");
  const stage = core.getState("stage");
  const key = core.getState("key");
  if (!project || !stage || !key) {
    return;
  }
  const mode = core.getState("mode");
  if (mode !== "true") {
    core.info(`The cache input is ${mode}, so the action saves nothing`);
    return;
  }
  if (core.getState("hit") === "exact") {
    core.info(`The cache ${key} was restored, so the action saves nothing`);
    return;
  }

  // The Mathlib cache has the builds of Mathlib and of its packages.
  const skip = core.getState("mathlib") === "true" ? mathlibPackages(project) : new Set<string>();
  const moves: [string, string][] = [];
  const build = path.join(project, ".lake", "build");
  if (fs.existsSync(build)) {
    moves.push([build, path.join(stage, "build")]);
  }
  const packages = path.join(project, ".lake", "packages");
  if (fs.existsSync(packages)) {
    for (const name of fs.readdirSync(packages)) {
      const dir = path.join(packages, name, ".lake", "build");
      if (!skip.has(name) && fs.existsSync(dir)) {
        moves.push([dir, path.join(stage, "packages", name)]);
      }
    }
  }
  if (moves.length === 0) {
    core.info("There is no build to save");
    return;
  }

  fs.rmSync(stage, { recursive: true, force: true });
  const done: [string, string][] = [];
  try {
    for (const [from, to] of moves) {
      move(from, to);
      done.push([from, to]);
    }
    const bytes = size(stage);
    const id = await cache.saveCache([stage], key);
    if (id !== -1) {
      core.info(`Saved ${mib(bytes)} as ${key}`);
      await core.summary.addRaw(`setup-zan saved ${mib(bytes)} of build outputs as \`${key}\`\n`).write();
    }
  } finally {
    // Put the builds back, for the steps after this one and for runners
    // that keep the workspace.
    for (const [from, to] of done.reverse()) {
      move(to, from);
    }
  }
}
