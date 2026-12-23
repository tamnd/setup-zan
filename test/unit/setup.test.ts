// Unit tests for the settings that the action gives to zan.

import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { cacheKeys } from "../../src/project";
import { mathlibCache, neededResult, noSync } from "../../src/setup";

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
  assert.equal(mathlibCache("true", dir), "all");
  assert.equal(mathlibCache("false", dir), "none");
  fs.writeFileSync(path.join(dir, "lake-manifest.json"), JSON.stringify({ packages: [{ name: "mathlib" }] }));
  assert.equal(mathlibCache("", dir), "all");
  assert.equal(mathlibCache(" Needed ", dir), "needed");
  assert.throws(() => mathlibCache("all", dir), /auto, needed, true or false/);
  fs.rmSync(dir, { recursive: true });
});

test("the closure comes from the cache.got event", () => {
  const lines = [
    '{"zan":1,"type":"warning","t":1,"code":"Z0000","message":"a warning"}',
    '{"zan":1,"type":"cache.got","t":2,"backend":"mathlib","needed":true,"all":9211,"closure":"00ab12cd34ef5678","modules":835}',
    "",
  ].join("\n");
  const got = neededResult(lines);
  assert.equal(got.closure, "00ab12cd34ef5678");
  assert.deepEqual(got.log, ["warning: a warning", "Got 835 of 9211 Mathlib modules (closure 00ab12cd34ef5678)"]);
  assert.equal(neededResult('{"zan":1,"type":"cache.got","needed":true,"modules":0}\n').closure, "none");
  assert.equal(neededResult('{"zan":1,"type":"cache.got","needed":false,"modules":9211}\n').closure, "all");
});

test("a needed get has its own cache keys with the closure", () => {
  const all = cacheKeys("/w/p", "leanprover/lean4:v4.37.1", "");
  const needed = cacheKeys("/w/p", "leanprover/lean4:v4.37.1", "", "00ab12cd34ef5678");
  assert.ok(!all.key.includes("needed"));
  assert.ok(needed.key.includes("-needed-"));
  assert.ok(needed.key.includes("-00ab12cd34ef5678-"));
  assert.equal(needed.restoreKeys.length, 3);
  for (const k of needed.restoreKeys) {
    assert.ok(needed.key.startsWith(k));
    assert.ok(!all.key.startsWith(k));
  }
});

test("no restore key of one mode and suffix is a prefix of a key of another", () => {
  const toolchain = "leanprover/lean4:v4.37.1";
  const all: { name: string; keys: { key: string; restoreKeys: string[] } }[] = [];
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
