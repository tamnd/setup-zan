// Find the files of a project for which `zan cache get --needed` cannot
// give the right modules, so that the action gets all of the Mathlib cache.

import * as fs from "node:fs";
import * as path from "node:path";
import { output } from "./run";

/** A `.lean` file of a project, with its path relative to the project. */
export interface Entry {
  path: string;
  /** The file is a link to a directory. */
  linkToDir?: boolean;
}

/**
 * The reason to get all of the Mathlib cache in place of the modules that
 * the project imports, with the first file that causes it, or `undefined`.
 * zan reads the imports of each `.lean` file of the project, but it does
 * not go into directories whose name starts with `.` or through links to
 * directories. A file that imports `Mathlib` needs all of the cache.
 */
export function needsAll(entries: Entry[], read: (file: string) => string): string | undefined {
  for (const entry of entries) {
    const parts = entry.path.split("/");
    if (entry.linkToDir) {
      return `${entry.path} is a link to a directory, and zan does not read the files in it`;
    }
    if (!entry.path.endsWith(".lean")) {
      continue;
    }
    if (parts.some((part) => part.startsWith("."))) {
      return `${entry.path} is in a directory that zan does not read`;
    }
    let text: string;
    try {
      text = read(entry.path);
    } catch {
      continue;
    }
    if (headerImports(text).includes("Mathlib")) {
      return `${entry.path} imports all of Mathlib`;
    }
  }
  return undefined;
}

/**
 * The `.lean` files and the links that git tracks in `project`, from
 * `git ls-files -s -z`. If the project is not in a git repository, the
 * files that zan reads.
 */
export async function projectFiles(project: string): Promise<Entry[]> {
  let text: string;
  try {
    text = await output("git", ["ls-files", "-s", "-z", "--", "."], project);
  } catch {
    return walk(project);
  }
  return trackedEntries(text, (file) => {
    try {
      return fs.statSync(path.join(project, file)).isDirectory();
    } catch {
      return false;
    }
  });
}

/**
 * The entries of the output of `git ls-files -s -z`: the `.lean` files, and
 * the links to directories. `isDir` tells if a link goes to a directory.
 */
export function trackedEntries(text: string, isDir: (file: string) => boolean): Entry[] {
  const entries: Entry[] = [];
  for (const record of text.split("\0")) {
    const tab = record.indexOf("\t");
    if (tab < 0) {
      continue;
    }
    const mode = record.slice(0, record.indexOf(" "));
    const file = record.slice(tab + 1);
    if (mode === "120000" && isDir(file)) {
      entries.push({ path: file, linkToDir: true });
    } else if (file.endsWith(".lean")) {
      entries.push({ path: file });
    }
  }
  return entries;
}

/** The `.lean` files under `project` that zan reads, in sorted order. */
function walk(project: string): Entry[] {
  const entries: Entry[] = [];
  const stack = [""];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let names: fs.Dirent[];
    try {
      names = fs.readdirSync(path.join(project, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const name of names) {
      if (name.name.startsWith(".")) {
        continue;
      }
      const file = dir === "" ? name.name : `${dir}/${name.name}`;
      if (name.isDirectory()) {
        stack.push(file);
      } else if (file.endsWith(".lean")) {
        entries.push({ path: file });
      }
    }
  }
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * The modules that the header of a Lean file imports. The header is the
 * `module` and `prelude` words and the `import` commands before the first
 * other word. Comments can be between them.
 */
export function headerImports(text: string): string[] {
  const modules: string[] = [];
  let i = 0;
  let afterImport = false;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i++;
    } else if (text.startsWith("--", i)) {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end + 1;
    } else if (text.startsWith("/-", i)) {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        if (text.startsWith("/-", i)) {
          depth++;
          i += 2;
        } else if (text.startsWith("-/", i)) {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
    } else {
      const match = /^[^\s]+/.exec(text.slice(i, i + 1024));
      const word = match ? match[0] : "";
      i += word.length || 1;
      if (afterImport) {
        if (word === "all") {
          continue;
        }
        modules.push(word.replace(/[«»]/g, ""));
        afterImport = false;
      } else if (word === "import") {
        afterImport = true;
      } else if (!["module", "prelude", "public", "meta"].includes(word)) {
        break;
      }
    }
  }
  return modules;
}
