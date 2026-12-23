// What the action reads from a Lean project, and where the build of the
// project and of its packages is.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** The toolchain in `lean-toolchain`, or `undefined` if the file is missing. */
export function readToolchain(project: string): string | undefined {
  const file = path.join(project, "lean-toolchain");
  if (!fs.existsSync(file)) {
    return undefined;
  }
  const toolchain = fs.readFileSync(file, "utf8").trim();
  return toolchain === "" ? undefined : toolchain;
}

/** The package names in the Lake manifest `file`, or none if it is missing. */
export function manifestPackages(file: string): string[] {
  if (!fs.existsSync(file)) {
    return [];
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as { packages?: { name?: string }[] };
    return (manifest.packages ?? []).map((p) => p.name ?? "").filter((n) => n !== "");
  } catch {
    return [];
  }
}

/** Whether the manifest of the project names Mathlib. */
export function usesMathlib(project: string): boolean {
  return manifestPackages(path.join(project, "lake-manifest.json")).some((n) => n.toLowerCase() === "mathlib");
}

/** The directory that holds the cache of `project` during a restore or a save. */
export function stageDir(project: string): string {
  const id = crypto.createHash("sha256").update(project).digest("hex").slice(0, 12);
  return path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), "setup-zan", id);
}

/** The keys of a cache. */
export interface Keys {
  key: string;
  /** What each key of the same commit starts with, also of another job. */
  commit: string;
  restoreKeys: string[];
}

/**
 * The cache key and the keys to try when it is missing. `closure` is the
 * digest of the Mathlib modules that `zan cache get --needed` got, or
 * `undefined` when the action got all of the Mathlib cache or none.
 *
 * Each field before the job ends with `-`, and no such field contains `-`
 * itself: the mode is `all` or `needed`, the suffix and the paths are hashes
 * of a fixed length, and `-` in the toolchain becomes `_`. So a restore key
 * of one mode, suffix or toolchain is never a prefix of a key of another
 * one. A needed get also has the closure after the manifest.
 *
 * The job is the last field, so two jobs that build different targets of one
 * commit both save. A job first tries a cache of the same commit from any
 * job, and then the newest cache.
 */
export function cacheKeys(
  project: string,
  toolchain: string,
  suffix: string,
  closure?: string,
  job: string = process.env.GITHUB_JOB ?? "",
): Keys {
  const short = (text: string) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
  const manifest = path.join(project, "lake-manifest.json");
  const lock = fs.existsSync(manifest) ? short(fs.readFileSync(manifest, "utf8")) : "none";
  const workspace = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const where = short(path.relative(workspace, project).split(path.sep).join("/"));
  const mode = closure === undefined ? "all" : "needed";
  const name = toolchain.replace(/[^A-Za-z0-9.]+/g, "_");
  const base = `setup-zan-v3-${process.platform}-${process.arch}-${where}-${mode}-${short(suffix.trim())}-${name}-`;
  const withManifest = `${base}${lock}-`;
  const last = closure === undefined ? withManifest : `${withManifest}${closure.replace(/[^A-Za-z0-9]+/g, "")}-`;
  const commit = `${last}${process.env.GITHUB_SHA ?? "local"}-`;
  return {
    key: `${commit}${job.replace(/[^A-Za-z0-9_-]+/g, "_") || "job"}`,
    commit,
    restoreKeys: [...new Set([commit, last, withManifest, base])],
  };
}

/** Move the directory `from` to `to`, and copy it if a rename is not possible. */
export function move(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch {
    fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/** A size in MiB, for the log. */
export function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}
