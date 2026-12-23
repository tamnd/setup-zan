// Unit tests for the list of the files in the cache, and for what the action
// restores and saves.

import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { digest, hashAll, LIST, List, listText, merge, parseList, unfinished, unit, walk } from "../../src/build";
import { findBuilds } from "../../src/save";
import { checkStage } from "../../src/setup";

const SHA1 = "58f6e1abecd1dd1ec62c854c5c1d0aa266502bcf";
const OTHER = "0".repeat(40);

/** A new directory with `files`. */
function tree(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  add(dir, files);
  return dir;
}

function add(dir: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
}

const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), "utf8");
const names = (dir: string) => walk(dir).files.map((file) => file.path).sort();

/** A restored cache with `files` and a list of them. */
async function stageOf(files: Record<string, string>): Promise<string> {
  const stage = tree(files);
  const all = walk(stage).files;
  const hashes = await hashAll(stage, all);
  const list: List = new Map(all.map((file, i) => [file.path, { size: file.size, sha256: hashes[i] }]));
  fs.writeFileSync(path.join(stage, LIST), listText(list));
  return stage;
}

const BUILDS = {
  "build/lib/lean/A.olean": "olean of A",
  "build/lib/lean/A.trace": "trace of A",
  "packages/dep/lib/lean/Dep.olean": "olean of Dep",
};

test("a list keeps its files, and the same files give the same text", () => {
  const list: List = new Map([
    ["b", { size: 1, sha256: "x" }],
    ["__proto__", { size: 2, sha256: "y" }],
  ]);
  const text = listText(list);
  assert.deepEqual(new Map([...(parseList(text) as List)].sort()), new Map([...list].sort()));
  assert.equal(digest(text), digest(listText(new Map([...list].reverse()))));
  for (const bad of ["", "{}", "null", '{"version":2,"files":[]}', '{"version":1,"files":[["a",1]]}', '{"version":1,"files":[1]}']) {
    assert.equal(parseList(bad), undefined, bad);
  }
});

test("a good cache is used", async () => {
  const stage = await stageOf(BUILDS);
  const got = await checkStage(stage);
  assert.deepEqual(got.warnings, []);
  assert.equal(got.builds, 2);
  assert.equal(got.digest, digest(read(stage, LIST)));
  fs.rmSync(stage, { recursive: true });
});

test("a large file is hashed as a stream", async () => {
  const stage = await stageOf({ "build/big": "x".repeat(3 << 20), "build/empty": "" });
  assert.equal((await checkStage(stage)).builds, 1);
  fs.writeFileSync(path.join(stage, "build/big"), `${"x".repeat((3 << 20) - 1)}y`);
  assert.equal((await checkStage(stage)).builds, 0);
  fs.rmSync(stage, { recursive: true });
});

test("a build with a changed, short, missing or extra file is not used, and the others are", async () => {
  const file = "build/lib/lean/A.olean";
  const cases: [string, RegExp, (stage: string) => void][] = [
    ["changed", /another SHA-256/, (s) => fs.writeFileSync(path.join(s, file), "olean of B")],
    ["short", /has 5 bytes, and not 10/, (s) => fs.writeFileSync(path.join(s, file), "olean")],
    ["missing", /lib\/lean\/A.olean is missing/, (s) => fs.rmSync(path.join(s, file))],
    ["extra", /not in the list/, (s) => fs.writeFileSync(path.join(s, "build/lib/lean/B.olean"), "")],
  ];
  for (const [name, why, damage] of cases) {
    const stage = await stageOf(BUILDS);
    damage(stage);
    const got = await checkStage(stage);
    assert.equal(got.builds, 1, name);
    assert.equal(got.warnings.length, 1, name);
    assert.match(got.warnings[0], /build of the project is damaged/);
    assert.match(got.warnings[0], why);
    assert.ok(!fs.existsSync(path.join(stage, "build")), name);
    assert.ok(fs.existsSync(path.join(stage, "packages", "dep")), name);
    fs.rmSync(stage, { recursive: true });
  }
});

test("a cache with no good list is not used", async () => {
  for (const text of [undefined, "", '{"version":1}']) {
    const stage = tree(BUILDS);
    if (text !== undefined) {
      fs.writeFileSync(path.join(stage, LIST), text);
    }
    const got = await checkStage(stage);
    assert.equal(got.builds, 0);
    assert.equal(got.digest, undefined);
    assert.match(got.warnings[0], /no good list/);
    assert.ok(!fs.existsSync(stage));
  }
});

test("a link in the cache is not followed", async () => {
  const outside = tree({ "A.olean": "olean of A", dir: "" });
  const link = (stage: string, to: string, name: string) => {
    fs.rmSync(path.join(stage, name), { recursive: true });
    fs.symlinkSync(to, path.join(stage, name));
  };
  for (const [name, to] of [
    ["build/lib/lean/A.olean", path.join(outside, "A.olean")],
    ["build/lib/lean", outside],
    ["build", outside],
  ]) {
    const stage = await stageOf(BUILDS);
    link(stage, to, name);
    const got = await checkStage(stage);
    assert.equal(got.builds, 1, name);
    assert.equal(got.warnings.length, 1, name);
    fs.rmSync(stage, { recursive: true });
  }
  const stage = await stageOf(BUILDS);
  link(stage, outside, "packages");
  assert.equal((await checkStage(stage)).builds, 1);
  assert.ok(!fs.existsSync(path.join(stage, "packages")));
  const list = await stageOf(BUILDS);
  fs.renameSync(path.join(list, LIST), path.join(outside, LIST));
  fs.symlinkSync(path.join(outside, LIST), path.join(list, LIST));
  assert.equal((await checkStage(list)).builds, 0);
  // Nothing outside changed.
  assert.deepEqual(names(outside), ["A.olean", "dir", LIST].sort());
  for (const dir of [outside, stage]) {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a path in the list is only looked up", async () => {
  const stage = await stageOf(BUILDS);
  const list = parseList(read(stage, LIST)) as List;
  for (const file of ["../../x", "/etc/passwd", "packages/../../x"]) {
    list.set(file, { size: 1, sha256: "x" });
  }
  fs.writeFileSync(path.join(stage, LIST), listText(list));
  assert.equal((await checkStage(stage)).builds, 2);
  list.set("build/../../x", { size: 1, sha256: "x" });
  fs.writeFileSync(path.join(stage, LIST), listText(list));
  assert.match((await checkStage(stage)).warnings[0], /\.\.\/\.\.\/x is missing/);
  fs.rmSync(stage, { recursive: true });
});

test("each output of a module has the same unit", () => {
  for (const file of ["lib/lean/A/B.olean", "lib/lean/A/B.olean.private.hash", "ir/A/B.c", "ir/A/B.c.o.export.trace", "lib/A/B.trace"]) {
    assert.equal(unit(file), "A/B", file);
  }
  assert.equal(unit("bin/app.exe"), "bin/app");
  assert.equal(unit("lib/lean/A.olean"), "A");
});

test("a merge keeps the modules that are there and follows no link", () => {
  const from = tree({ "lib/lean/A.olean.hash": "old", "ir/A.c": "old", "lib/lean/B.olean": "B", "lib/lean/C/D.olean": "D" });
  const to = tree({ "lib/lean/A.olean": "new" });
  const outside = tree({});
  fs.symlinkSync(outside, path.join(to, "lib/lean/C"));
  assert.equal(merge(from, to, walk(from).files), 1);
  assert.deepEqual(names(to), ["lib/lean/A.olean", "lib/lean/B.olean"]);
  assert.deepEqual(names(outside), []);
  // The build directory itself is a link.
  const link = path.join(outside, "build");
  fs.symlinkSync(to, link);
  assert.equal(merge(from, link, walk(from).files), 0);
  for (const dir of [from, to, outside]) {
    fs.rmSync(dir, { recursive: true });
  }
});

test("a module with a file that is newer than its trace is not finished", () => {
  const file = (name: string, mtime: number) => ({ path: name, size: 1, mtime });
  const files = [
    file("lib/lean/Good.olean", 1),
    file("lib/lean/Good.trace", 2),
    file("lib/lean/Good.olean.hash", 3),
    file("ir/Good.setup.json", 3),
    file("ir/Good.c.o.export", 4),
    file("ir/Good.c.o.export.trace", 4),
    file("lib/lean/New.olean", 9),
    file("lib/lean/Half.trace", 2),
    file("ir/Half.c", 9),
    file("bin/app", 9),
    file("bin/app.trace", 8),
  ];
  assert.deepEqual([...unfinished(files)].sort(), ["Half", "bin/app"]);
});

test("the action saves the project, other commits and path packages, and no Mathlib file", () => {
  const work = tree({
    "app/lake-manifest.json": JSON.stringify({
      packages: [
        { type: "git", name: "mathlib", rev: SHA1 },
        { type: "git", name: "same", rev: SHA1 },
        { type: "git", name: "other", rev: OTHER },
        { type: "git", name: "mine", rev: SHA1 },
        { type: "path", name: "near", dir: "../near" },
        { type: "path", name: "far", dir: "../../far" },
        { type: "path", name: "self", dir: "." },
      ],
    }),
    "app/.lake/packages/mathlib/lake-manifest.json": JSON.stringify({
      packages: [
        { type: "git", name: "same", rev: SHA1.toUpperCase() },
        { type: "git", name: "other", rev: SHA1 },
      ],
    }),
    "app/.lake/build/lib/lean/App.olean": "",
    "near/.lake/build/lib/lean/Near.olean": "",
  });
  const app = path.join(work, "app");
  for (const name of ["mathlib", "same", "other", "mine"]) {
    add(path.join(app, ".lake/packages", name, ".lake/build"), { "a.olean": "", "b.olean": "" });
  }
  const got = walk(path.join(app, ".lake/packages/other/.lake/build")).files.find((f) => f.path === "a.olean")!;
  const builds = findBuilds(app, work, true, { other: [["a.olean", got.size, got.mtime]] });
  assert.deepEqual(
    builds.map((b) => [b.name, b.whole, b.files.map((f) => f.path).sort()]),
    [
      ["build", true, ["lib/lean/App.olean"]],
      ["packages/other", false, ["b.olean"]],
      ["packages/mine", true, ["a.olean", "b.olean"]],
      ["packages/near", true, ["lib/lean/Near.olean"]],
    ],
  );
  assert.equal(findBuilds(app, work, false, {}).length, 6);
  fs.rmSync(work, { recursive: true });
});
