// The files of a build in the cache, and the list that tells which files the
// cache must have. Nothing here follows a link, and no path in a list is
// used as a path on the disk: the action walks the restored directories, and
// only looks up what it finds in the list.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";

/** A regular file, with its path relative to a directory, with `/`. */
export interface File {
  path: string;
  size: number;
  mtime: number;
}

/** The size and the SHA-256 of a file in a list. */
export interface Entry {
  size: number;
  sha256: string;
}

/** The files of a cache, by their paths in the cache. */
export type List = Map<string, Entry>;

/** The name of the list in the cache. */
export const LIST = "files.json";

/** The files that the action hashes at the same time. */
const JOBS = 16;

/** The regular files under `dir`, and the links and special files there. */
export function walk(dir: string): { files: File[]; others: string[] } {
  const files: File[] = [];
  const others: string[] = [];
  const stack = [""];
  while (stack.length > 0) {
    const sub = stack.pop() as string;
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const file = sub === "" ? entry.name : `${sub}/${entry.name}`;
      if (entry.isDirectory()) {
        stack.push(file);
      } else if (entry.isFile()) {
        const stat = fs.lstatSync(path.join(dir, file));
        files.push({ path: file, size: stat.size, mtime: stat.mtimeMs });
      } else {
        others.push(file);
      }
    }
  }
  return { files, others };
}

/** Whether `dir` is a directory, and not a link to one. */
export function isRealDir(dir: string): boolean {
  return fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** The SHA-256 of each of `files` in `dir`. */
export async function hashAll(dir: string, files: File[]): Promise<string[]> {
  const hashes = new Array<string>(files.length);
  let next = 0;
  const work = async () => {
    while (next < files.length) {
      const i = next++;
      const hash = crypto.createHash("sha256");
      const file = path.join(dir, files[i].path);
      if (files[i].size <= 1 << 20) {
        hash.update(await fs.promises.readFile(file));
      } else {
        await pipeline(fs.createReadStream(file, { highWaterMark: 1 << 20 }), hash);
      }
      hashes[i] = hash.digest("hex");
    }
  };
  await Promise.all(Array.from({ length: JOBS }, work));
  return hashes;
}

/** The text of a list. The same files always give the same text. */
export function listText(list: List): string {
  const files = [...list].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({ version: 1, files: files.map(([file, e]) => [file, e.size, e.sha256]) });
}

/** The digest of a list, to see if a build is the same as the restored one. */
export function digest(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

/** Read the text of a list, or give `undefined` if it is not one. */
export function parseList(text: string): List | undefined {
  try {
    const value = JSON.parse(text) as { version?: unknown; files?: unknown };
    if (value.version !== 1 || !Array.isArray(value.files)) {
      return undefined;
    }
    const list: List = new Map();
    for (const [file, size, sha256] of value.files as [unknown, unknown, unknown][]) {
      if (typeof file !== "string" || typeof size !== "number" || typeof sha256 !== "string") {
        return undefined;
      }
      list.set(file, { size, sha256 });
    }
    return list;
  } catch {
    return undefined;
  }
}

/**
 * Check the restored build in `dir`, which is `name` in the cache. The
 * result is `undefined` if the build has the files of the list with the same
 * bytes, and nothing else. Otherwise it is the reason not to use the build.
 */
export async function check(dir: string, name: string, list: List): Promise<string | undefined> {
  if (!isRealDir(dir)) {
    return "it is not a directory";
  }
  const { files, others } = walk(dir);
  if (others.length > 0) {
    return `${others[0]} is a link or a special file`;
  }
  for (const file of files) {
    const entry = list.get(`${name}/${file.path}`);
    if (!entry) {
      return `${file.path} is not in the list of the cache`;
    }
    if (entry.size !== file.size) {
      return `${file.path} has ${file.size} bytes, and not ${entry.size}`;
    }
  }
  const found = new Set(files.map((file) => `${name}/${file.path}`));
  for (const file of list.keys()) {
    if (file.startsWith(`${name}/`) && !found.has(file)) {
      return `${file.slice(name.length + 1)} is missing`;
    }
  }
  const hashes = await hashAll(dir, files);
  const bad = files.findIndex((file, i) => list.get(`${name}/${file.path}`)?.sha256 !== hashes[i]);
  return bad < 0 ? undefined : `${files[bad].path} has another SHA-256 than when it was saved`;
}

/**
 * The module or program that a file of a build belongs to: the path up to
 * the first `.` of the file name, without the directory for the kind of
 * output. So `lib/lean/A/B.olean.hash` and `ir/A/B.c` both give `A/B`.
 */
export function unit(file: string): string {
  const rest = file.replace(/^(lib\/lean|lib|ir)\//, "");
  const dir = rest.slice(0, rest.lastIndexOf("/") + 1);
  const name = rest.slice(dir.length);
  const dot = name.indexOf(".", 1);
  return dir + (dot < 0 ? name : name.slice(0, dot));
}

/**
 * The modules that a stopped Lake did not finish. Lake writes the trace of a
 * module after its other files. So if a file is newer than each trace of its
 * module, Lake was stopped while it built that module again, and an old
 * trace could later make a half-written file look up to date. A module with
 * no trace is no problem, because Lake builds it.
 */
export function unfinished(files: File[]): Set<string> {
  const traces = new Map<string, number>();
  for (const file of files) {
    if (file.path.endsWith(".trace")) {
      const name = unit(file.path);
      traces.set(name, Math.max(traces.get(name) ?? 0, file.mtime));
    }
  }
  const bad = new Set<string>();
  for (const file of files) {
    // Lake writes these files at other times. They are no build outputs.
    if (/\.(hash|trace|nobuild|json|rsp)$/.test(file.path)) {
      continue;
    }
    const name = unit(file.path);
    const trace = traces.get(name);
    if (trace !== undefined && file.mtime > trace) {
      bad.add(name);
    }
  }
  return bad;
}

/**
 * Move `files` from the build in `from` to the build in `to`, and give the
 * number of files. It skips each module that has a file in `to` already,
 * because files of two builds of one module can disagree. It also skips a
 * file if a link is on the way to it, and does nothing if `to` is a link.
 */
export function merge(from: string, to: string, files: File[]): number {
  if (!isRealDir(to)) {
    if (fs.lstatSync(to, { throwIfNoEntry: false })) {
      return 0;
    }
    fs.mkdirSync(to, { recursive: true });
  }
  const there = walk(to);
  const units = new Set([...there.files.map((file) => file.path), ...there.others].map(unit));
  const root = fs.realpathSync(to);
  const dirs = new Map<string, boolean>();
  let count = 0;
  for (const file of files) {
    if (units.has(unit(file.path))) {
      continue;
    }
    const target = path.join(to, file.path);
    const dir = path.dirname(target);
    let ok = dirs.get(dir);
    if (ok === undefined) {
      ok = makeDir(root, path.relative(to, dir));
      dirs.set(dir, ok);
    }
    if (ok) {
      moveFile(path.join(from, file.path), target);
      count++;
    }
  }
  return count;
}

/** Make the directory `sub` of `root`, or give `false` if a link is on the way. */
function makeDir(root: string, sub: string): boolean {
  let dir = root;
  for (const part of sub.split(path.sep)) {
    dir = path.join(dir, part);
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) {
      fs.mkdirSync(dir);
    } else if (!stat.isDirectory()) {
      return false;
    }
  }
  return true;
}

/** Move a file, and copy it if a rename is not possible. */
export function moveFile(from: string, to: string): void {
  try {
    fs.renameSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
    const stat = fs.statSync(from);
    fs.utimesSync(to, stat.atime, stat.mtime);
    fs.rmSync(from, { force: true });
  }
}
