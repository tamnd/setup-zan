// Unit tests for the settings that the action gives to zan.

import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { headerImports, needsAll, trackedEntries } from "../../src/needed";
import { cacheKeys, Keys } from "../../src/project";
import { getsEarly, hasNeeded, mathlibCache, neededResult, noSync } from "../../src/setup";

test("ZAN_NO_SYNC is set only on a GitHub-hosted runner", () => {
  assert.ok(noSync({ RUNNER_ENVIRONMENT: "github-hosted" }));
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "self-hosted" }));
  assert.ok(!noSync({}));
});

test("a ZAN_NO_SYNC of the user stays", () => {
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "github-hosted", ZAN_NO_SYNC: "" }));
  assert.ok(!noSync({ RUNNER_ENVIRONMENT: "github-hosted", ZAN_NO_SYNC: "1" }));
});

test("mathlib-cache gives all, needed or none", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  assert.equal(mathlibCache("auto", dir), "none");
  assert.equal(mathlibCache("needed", dir), "none");
  assert.equal(mathlibCache("all", dir), "all");
  assert.equal(mathlibCache("true", dir), "all");
  assert.equal(mathlibCache("false", dir), "none");
  fs.writeFileSync(path.join(dir, "lake-manifest.json"), JSON.stringify({ packages: [{ name: "mathlib" }] }));
  assert.equal(mathlibCache("", dir), "needed");
  assert.equal(mathlibCache(" Needed ", dir), "needed");
  assert.equal(mathlibCache("All", dir), "all");
  assert.throws(() => mathlibCache("some", dir), /auto, needed, all, true or false/);
  fs.rmSync(dir, { recursive: true });
});

test("zan 0.0.9 and later have --needed", () => {
  assert.ok(!hasNeeded("0.0.8"));
  assert.ok(!hasNeeded("0.0.9-rc1"));
  assert.ok(hasNeeded("0.0.9"));
  assert.ok(hasNeeded("0.0.10"));
  assert.ok(hasNeeded("0.1.0-rc1"));
  assert.ok(hasNeeded("1.0.0"));
});

test("the closure comes from the cache.got event", () => {
  const lines = [
    '{"zan":1,"type":"warning","t":1,"code":"Z0000","message":"a warning"}',
    '{"zan":1,"type":"cache.detail","t":1,"message":"Read the imports of 9 files of the project: 8 modules of the Mathlib cache."}',
    '{"zan":1,"type":"cache.unpacked","t":2,"files":3}',
    '{"zan":1,"type":"cache.got","t":2,"backend":"mathlib","needed":true,"all":9211,"closure":"00ab12cd34ef5678","modules":835}',
    "",
  ].join("\n");
  const got = neededResult(lines);
  assert.equal(got.closure, "00ab12cd34ef5678");
  assert.equal(got.fallback, undefined);
  assert.deepEqual(got.log, [
    "warning: a warning",
    "Read the imports of 9 files of the project: 8 modules of the Mathlib cache.",
    "Got 835 of 9211 Mathlib modules, the ones that the project imports (closure 00ab12cd34ef5678). " +
      "To get all of them, set mathlib-cache: all",
  ]);
  assert.equal(neededResult('{"zan":1,"type":"cache.got","needed":true,"modules":0}\n').closure, "none");
});

test("an event without the number of all modules gives the closure and no NaN", () => {
  const event = (modules: number) => `{"zan":1,"type":"cache.got","needed":true,"closure":"0a","modules":${modules}}\n`;
  assert.deepEqual(neededResult(event(2131)), {
    closure: "0a",
    fallback: undefined,
    log: ["Got the 2131 Mathlib modules that the project imports (closure 0a). To get all of them, set mathlib-cache: all"],
  });
  assert.deepEqual(neededResult(event(1)).log, [
    "Got the 1 Mathlib module that the project imports (closure 0a). To get all of them, set mathlib-cache: all",
  ]);
});

test("a get of all modules has the keys of all", () => {
  const mathlib = neededResult('{"zan":1,"type":"cache.got","needed":false,"modules":9211}\n');
  assert.equal(mathlib.closure, undefined);
  assert.equal(mathlib.fallback, undefined);
  const every = neededResult('{"zan":1,"type":"cache.got","needed":true,"all":9211,"closure":"0a","modules":9211}\n');
  assert.equal(every.closure, undefined);
  assert.equal(every.fallback, undefined);
  assert.deepEqual(every.log, ["Got all 9211 Mathlib modules, because the project imports all of them"]);
});

test("the action gets all when zan cannot find the modules", () => {
  assert.equal(neededResult("").fallback, "zan did not tell which modules it got");
  const unread = [
    '{"zan":1,"type":"warning","message":"zan cannot read the imports of `T/Bad.lean`: it is not UTF-8. It gets no module for that file."}',
    '{"zan":1,"type":"cache.got","needed":true,"all":9211,"closure":"0a","modules":10}',
  ].join("\n");
  assert.equal(neededResult(unread).fallback, "zan cannot read the imports of T/Bad.lean");
});

test("the header gives the imports", () => {
  const text = [
    "/- Copyright. /- nested -/ -/",
    "module",
    "-- import Fake",
    "public import Mathlib.Data.Nat.Basic",
    "meta import all «Foo».Bar",
    "import Mathlib",
    "",
    "/-! Docs. import Nope -/",
    "theorem x : True := trivial",
    "import Later",
  ].join("\n");
  assert.deepEqual(headerImports(text), ["Mathlib.Data.Nat.Basic", "Foo.Bar", "Mathlib"]);
  assert.deepEqual(headerImports("prelude\nimport Init.Core\n"), ["Init.Core"]);
  assert.deepEqual(headerImports(""), []);
});

test("the first file that zan cannot use names the reason", () => {
  const files: Record<string, string> = {
    "A.lean": "import Mathlib.Data.Nat.Basic\n",
    "scripts/Run.lean": "import Mathlib\n",
    ".ci/Check.lean": "import Mathlib.Logic.Basic\n",
  };
  const read = (file: string) => {
    if (!(file in files)) {
      throw new Error("no file");
    }
    return files[file];
  };
  assert.equal(needsAll([{ path: "A.lean" }], read), undefined);
  assert.equal(needsAll([{ path: "A.lean" }, { path: "scripts/Run.lean" }], read), "scripts/Run.lean imports all of Mathlib");
  assert.equal(
    needsAll([{ path: ".ci/Check.lean" }, { path: "scripts/Run.lean" }], read),
    ".ci/Check.lean is in a directory that zan does not read",
  );
  assert.equal(
    needsAll([{ path: "lib", linkToDir: true }], read),
    "lib is a link to a directory, and zan does not read the files in it",
  );
  assert.equal(needsAll([{ path: "Gone.lean" }], read), undefined);
});

test("a link to a .lean file is read through the link, as zan reads it", () => {
  // zan reads a link to a file by its link name, also when the target is in
  // a directory that zan does not read or outside the project.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  fs.mkdirSync(path.join(dir, ".hidden"));
  fs.writeFileSync(path.join(dir, ".hidden", "All.lean"), "import Mathlib\n");
  fs.writeFileSync(path.join(outside, "Some.lean"), "import Mathlib.Logic.Basic\n");
  fs.symlinkSync(path.join(".hidden", "All.lean"), path.join(dir, "All.lean"));
  fs.symlinkSync(path.join(outside, "Some.lean"), path.join(dir, "Some.lean"));
  const text = ["120000 aaaa 0\tAll.lean", "120000 bbbb 0\tSome.lean", ""].join("\0");
  const isDir = (file: string) => fs.statSync(path.join(dir, file)).isDirectory();
  const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8");
  const entries = trackedEntries(text, isDir);
  assert.deepEqual(entries, [{ path: "All.lean" }, { path: "Some.lean" }]);
  assert.equal(needsAll(entries, read), "All.lean imports all of Mathlib");
  assert.equal(needsAll([{ path: "Some.lean" }], read), undefined);
  fs.rmSync(dir, { recursive: true });
  fs.rmSync(outside, { recursive: true });
});

test("git ls-files gives the .lean files and the links to directories", () => {
  const text = [
    "100644 aaaa 0\tA.lean",
    "100644 bbbb 0\tREADME.md",
    "120000 cccc 0\tlib",
    "120000 dddd 0\tfile.lean",
    "160000 eeee 0\tsub",
    "",
  ].join("\0");
  const entries = trackedEntries(text, (file) => file === "lib");
  assert.deepEqual(entries, [{ path: "A.lean" }, { path: "lib", linkToDir: true }, { path: "file.lean" }]);
});

test("a needed get has its own cache keys with the closure", () => {
  const all = cacheKeys("/w/p", "leanprover/lean4:v4.37.1", "");
  const needed = cacheKeys("/w/p", "leanprover/lean4:v4.37.1", "", "00ab12cd34ef5678");
  assert.ok(!all.key.includes("needed"));
  assert.ok(needed.key.includes("-needed-"));
  assert.ok(needed.key.includes("-00ab12cd34ef5678-"));
  assert.equal(needed.restoreKeys.length, 4);
  for (const k of needed.restoreKeys) {
    assert.ok(needed.key.startsWith(k));
    assert.ok(!all.key.startsWith(k));
  }
});

test("no restore key of one mode and suffix is a prefix of a key of another", () => {
  const toolchain = "leanprover/lean4:v4.37.1";
  const all: { name: string; keys: Keys }[] = [];
  for (const closure of [undefined, "00ab12cd34ef5678"]) {
    for (const suffix of ["", "a", "a-b", "needed"]) {
      all.push({ name: `${closure ?? "all"} "${suffix}"`, keys: cacheKeys("/w/p", toolchain, suffix, closure) });
    }
  }
  for (const one of all) {
    for (const k of one.keys.restoreKeys) {
      assert.ok(one.keys.key.startsWith(k), `${one.name}: ${k}`);
    }
    for (const other of all) {
      if (other === one) {
        continue;
      }
      for (const k of one.keys.restoreKeys) {
        assert.ok(!other.keys.key.startsWith(k), `${one.name} restores ${other.name}: ${k}`);
      }
    }
  }
});

test("the keys of a toolchain do not restore the keys of a longer name", () => {
  const release = cacheKeys("/w/p", "leanprover/lean4:v4.38.0", "");
  const rc = cacheKeys("/w/p", "leanprover/lean4:v4.38.0-rc1", "");
  for (const k of release.restoreKeys) {
    assert.ok(!rc.key.startsWith(k), k);
  }
});

test("two jobs of one commit have their own keys and restore each other's", () => {
  const a = cacheKeys("/w/p", "leanprover/lean4:v4.38.0", "", undefined, "build-a");
  const b = cacheKeys("/w/p", "leanprover/lean4:v4.38.0", "", undefined, "build b");
  assert.notEqual(a.key, b.key);
  assert.equal(a.commit, b.commit);
  assert.equal(b.key, `${b.commit}build_b`);
  assert.equal(b.restoreKeys[0], b.commit);
  assert.ok(a.key.startsWith(b.restoreKeys[0]));
});

test("the keys of v1.2.0 are not used", () => {
  const { restoreKeys } = cacheKeys("/w/p", "leanprover/lean4:v4.38.0", "");
  for (const k of restoreKeys) {
    assert.ok(k.startsWith("setup-zan-v3-"));
  }
});

test("only zan 0.0.11 and later on Linux gets the Mathlib cache during the install", () => {
  assert.ok(getsEarly("linux", "0.0.11"));
  assert.ok(getsEarly("linux", "0.1.0"));
  assert.ok(!getsEarly("linux", "0.0.10"));
  assert.ok(!getsEarly("linux", "0.0.11-rc.1"));
  assert.ok(!getsEarly("darwin", "0.0.11"));
  assert.ok(!getsEarly("win32", "0.0.11"));
});
