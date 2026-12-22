// The Lake manifest of the project, with checks on each value that the
// action uses in a path or in a Git command. The action leaves a package
// that fails a check to Lake.

import * as fs from "node:fs";
import * as path from "node:path";

/** A package in the Lake manifest, as JSON gives it. */
export interface RawPackage {
  name?: unknown;
  type?: unknown;
  url?: unknown;
  rev?: unknown;
  subDir?: unknown;
}

export interface Manifest {
  packagesDir?: unknown;
  packages?: unknown;
}

/** A Git package that the action can fetch. */
export interface GitPackage {
  name: string;
  url: string;
  rev: string;
  /** The directory of the clone, directly in the packages directory. */
  target: string;
}

/** Whether `child` is `parent` or a path inside it. */
export function inside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** A package name is one path component, and not `.` or `..`. */
export function isPackageName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name !== "" &&
    name !== "." &&
    name !== ".." &&
    !/[/\\:\0]/.test(name)
  );
}

/** A Git commit: 40 or 64 hexadecimal digits. */
export function isRev(rev: unknown): rev is string {
  return typeof rev === "string" && /^([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(rev);
}

/** A URL that Git cannot read as an option. */
export function isUrl(url: unknown): url is string {
  return typeof url === "string" && url !== "" && !url.startsWith("-") && !url.includes("\0");
}

/**
 * A `subDir` is empty or relative, with no `..` and no empty components.
 * `null` and a missing value mean the root of the clone.
 */
export function isSubDir(sub: unknown): sub is string | null | undefined {
  if (sub === undefined || sub === null || sub === "") {
    return true;
  }
  if (typeof sub !== "string" || sub.includes("\0") || path.isAbsolute(sub) || /^[A-Za-z]:/.test(sub)) {
    return false;
  }
  return sub.split(/[/\\]/).every((part) => part !== "" && part !== "." && part !== "..");
}

/** The manifest of the project, or `undefined` if it is missing or not valid JSON. */
export function readManifest(project: string): Manifest | undefined {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(path.join(project, "lake-manifest.json"), "utf8"));
    return typeof value === "object" && value !== null ? (value as Manifest) : undefined;
  } catch {
    return undefined;
  }
}

/** The packages of the manifest, or none. */
export function rawPackages(manifest: Manifest | undefined): RawPackage[] {
  const list = manifest?.packages;
  return Array.isArray(list) ? list.filter((p): p is RawPackage => typeof p === "object" && p !== null) : [];
}

/**
 * The packages directory of the project. It is `undefined` if the manifest
 * puts it outside the project.
 */
export function packagesDir(project: string, manifest: Manifest | undefined): string | undefined {
  const value = manifest?.packagesDir ?? path.join(".lake", "packages");
  if (typeof value !== "string" || value === "") {
    return undefined;
  }
  const dir = path.resolve(project, value);
  return inside(project, dir) && dir !== path.resolve(project) ? dir : undefined;
}

/**
 * The Git packages of the manifest that pass the checks, and the names of
 * the packages that do not.
 */
export function gitPackages(project: string, manifest: Manifest | undefined): { ok: GitPackage[]; rejected: string[] } {
  const ok: GitPackage[] = [];
  const rejected: string[] = [];
  const dir = packagesDir(project, manifest);
  for (const p of rawPackages(manifest)) {
    if (p.type !== "git") {
      continue;
    }
    const label = typeof p.name === "string" ? p.name : "a package with no name";
    if (!dir || !isPackageName(p.name) || !isRev(p.rev) || !isUrl(p.url)) {
      rejected.push(label);
      continue;
    }
    const target = path.join(dir, p.name);
    if (path.dirname(target) !== dir) {
      rejected.push(label);
      continue;
    }
    ok.push({ name: p.name, url: p.url, rev: p.rev, target });
  }
  return { ok, rejected };
}

/**
 * The root directory of each package of the project. A package with a
 * `subDir` has its root under the clone. Without a manifest, each
 * directory in `.lake/packages` is a package. A package that fails a check
 * is not in the result.
 */
export function packageDirs(project: string): Map<string, string> {
  const dirs = new Map<string, string>();
  const manifest = readManifest(project);
  const dir = packagesDir(project, manifest);
  if (!dir) {
    return dirs;
  }
  const add = (name: unknown, sub: unknown) => {
    if (!isPackageName(name) || !isSubDir(sub)) {
      return;
    }
    const clone = path.join(dir, name);
    const root = path.join(clone, typeof sub === "string" ? sub : "");
    if (path.dirname(clone) === dir && inside(clone, root)) {
      dirs.set(name, root);
    }
  };
  if (manifest && Array.isArray(manifest.packages)) {
    for (const p of rawPackages(manifest)) {
      add(p.name, p.subDir);
    }
  } else if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        add(entry.name, undefined);
      }
    }
  }
  return dirs;
}
