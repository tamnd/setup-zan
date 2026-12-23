// The post step: save the build of the project and of the packages that no
// remote cache has.

import * as fs from "node:fs";
import * as path from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { digest, File, hashAll, isRealDir, LIST, List, listText, moveFile, unfinished, unit, walk } from "./build";
import { mathlibPackages, packageDirs } from "./manifest";
import { mib, move } from "./project";
import { downloadedFile } from "./setup";

/** A build to save. */
interface Build {
  /** The name in the cache: `build` or `packages/<name>`. */
  name: string;
  dir: string;
  files: File[];
  /** The build has nothing but `files`. */
  whole: boolean;
}

export async function save(): Promise<void> {
  const project = core.getState("project");
  const workspace = core.getState("workspace");
  const stage = core.getState("stage");
  const key = core.getState("key");
  if (!project || !workspace || !stage || !key) {
    return;
  }
  const mode = core.getState("mode");
  if (mode !== "true") {
    core.info(`The cache input is ${mode}, so the action saves nothing`);
    return;
  }
  if (core.getState("found") === key) {
    core.info(`The cache ${key} is there already, so the action saves nothing`);
    return;
  }

  const start = performance.now();
  const builds = findBuilds(project, workspace, core.getState("mathlib") === "true", readDownloaded(stage));
  const list: List = new Map();
  let bytes = 0;
  for (const build of builds) {
    const hashes = await hashAll(build.dir, build.files);
    build.files.forEach((file, i) => {
      list.set(`${build.name}/${file.path}`, { size: file.size, sha256: hashes[i] });
      bytes += file.size;
    });
  }
  if (list.size === 0) {
    core.info("There is no build to save");
    return;
  }
  const seconds = ((performance.now() - start) / 1000).toFixed(2);
  core.info(`Hashed ${list.size} files (${mib(bytes)}) in ${seconds} s`);
  const text = listText(list);
  if (digest(text) === core.getState("digest")) {
    core.info(`The build is the same as in ${core.getState("found")}, so the action saves nothing`);
    return;
  }

  fs.rmSync(stage, { recursive: true, force: true });
  const undo: (() => void)[] = [];
  try {
    for (const build of builds) {
      core.info(`Save ${path.relative(project, build.dir)}`);
      const to = path.join(stage, build.name);
      if (build.whole) {
        move(build.dir, to);
        undo.push(() => move(to, build.dir));
        continue;
      }
      for (const { path: file } of build.files) {
        fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true });
        moveFile(path.join(build.dir, file), path.join(to, file));
        undo.push(() => moveFile(path.join(to, file), path.join(build.dir, file)));
      }
    }
    fs.writeFileSync(path.join(stage, LIST), text);
    const id = await cache.saveCache([stage], key);
    if (id !== -1) {
      core.info(`Saved ${mib(bytes)} as ${key}`);
      await core.summary.addRaw(`setup-zan saved ${mib(bytes)} of build outputs as \`${key}\`\n`).write();
    }
  } finally {
    // Put the builds back, for the steps after this one and for runners
    // that keep the workspace.
    for (const back of undo.reverse()) {
      back();
    }
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** The files that the Mathlib cache gave to each package, with size and time. */
type Downloaded = Record<string, [string, number, number][]>;

function readDownloaded(stage: string): Downloaded {
  const file = downloadedFile(stage);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Downloaded) : {};
}

/**
 * The builds of the project and of its packages, without the packages that
 * the Mathlib cache has, without the files that it gave, and without
 * modules that Lake did not finish.
 */
export function findBuilds(project: string, workspace: string, mathlib: boolean, downloaded: Downloaded): Build[] {
  const dirs = packageDirs(project, workspace);
  const skip = mathlib ? mathlibPackages(dirs) : new Set<string>();
  const roots: [string, string][] = [["build", project]];
  for (const [name, { root }] of dirs) {
    if (!skip.has(name)) {
      roots.push([`packages/${name}`, root]);
    }
  }
  const builds: Build[] = [];
  for (const [name, root] of roots) {
    const dir = path.join(root, ".lake", "build");
    if (!isRealDir(dir)) {
      continue;
    }
    const all = walk(dir);
    const got = new Map((downloaded[name.slice("packages/".length)] ?? []).map(([file, size, mtime]) => [file, `${size} ${mtime}`]));
    const mine = all.files.filter((file) => name === "build" || got.get(file.path) !== `${file.size} ${file.mtime}`);
    const bad = unfinished(mine);
    if (bad.size > 0) {
      core.info(`Lake was stopped while it built ${[...bad].slice(0, 5).join(", ")}${bad.size > 5 ? " and others" : ""}, so the action does not save them`);
    }
    const files = mine.filter((file) => !bad.has(unit(file.path)));
    if (files.length > 0) {
      builds.push({ name, dir, files, whole: files.length === all.files.length && all.others.length === 0 });
    }
  }
  return builds;
}
