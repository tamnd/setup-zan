// Unit tests for the checks on the Lake manifest.

import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { gitPackages, isPackageName, isRev, isSubDir, isUrl, packageDirs, packagesDir } from "../../src/manifest";

const SHA1 = "58f6e1abecd1dd1ec62c854c5c1d0aa266502bcf";
const SHA256 = "a".repeat(64);

function project(manifest: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-zan-test-"));
  fs.writeFileSync(path.join(dir, "lake-manifest.json"), JSON.stringify(manifest));
  return dir;
}

test("a package name is one path component", () => {
  for (const name of ["mathlib", "Qq", "lean4-cli", "a.b"]) {
    assert.ok(isPackageName(name), name);
  }
  for (const name of ["", ".", "..", "../x", "../../x", "a/b", "a\\b", "C:", "a\0b", 5, null, undefined]) {
    assert.ok(!isPackageName(name), String(name));
  }
});

test("a rev is a full commit hash", () => {
  assert.ok(isRev(SHA1));
  assert.ok(isRev(SHA256));
  for (const rev of ["-x", "--upload-pack=touch x", "main", "v4.37.1", SHA1.slice(1), `${SHA1}0`, `-${SHA1.slice(1)}`, 1]) {
    assert.ok(!isRev(rev), String(rev));
  }
});

test("a url cannot be an option", () => {
  assert.ok(isUrl("https://github.com/leanprover-community/mathlib4"));
  for (const url of ["", "-u", "--upload-pack=touch x", "a\0b", null]) {
    assert.ok(!isUrl(url), String(url));
  }
});

test("a subDir stays in the clone", () => {
  for (const sub of [undefined, null, "", "test/dep", "a\\b"]) {
    assert.ok(isSubDir(sub), String(sub));
  }
  for (const sub of ["..", "../x", "a/../b", "/abs", "C:\\x", "C:x", "a//b", "./a", 3]) {
    assert.ok(!isSubDir(sub), String(sub));
  }
});

test("the packages directory stays in the project", () => {
  const root = path.resolve("/work/project");
  assert.equal(packagesDir(root, {}), path.join(root, ".lake", "packages"));
  assert.equal(packagesDir(root, { packagesDir: "deps" }), path.join(root, "deps"));
  for (const dir of ["..", "../outside", "/abs", ".", "", 7]) {
    assert.equal(packagesDir(root, { packagesDir: dir }), undefined, String(dir));
  }
});

test("only checked Git packages are fetched", () => {
  const dir = project({
    packages: [
      { type: "git", name: "good", url: "https://example.com/good", rev: SHA1 },
      { type: "git", name: "../../x", url: "https://example.com/x", rev: SHA1 },
      { type: "git", name: "dash", url: "https://example.com/d", rev: "-x" },
      { type: "git", name: "opt", url: "--upload-pack=x", rev: SHA1 },
      { type: "git", name: "branch", url: "https://example.com/b", rev: "main" },
      { type: "path", name: "local", dir: "../local" },
    ],
  });
  const { ok, rejected } = gitPackages(dir, JSON.parse(fs.readFileSync(path.join(dir, "lake-manifest.json"), "utf8")));
  assert.deepEqual(
    ok.map((p) => p.name),
    ["good"],
  );
  assert.equal(ok[0].target, path.join(dir, ".lake", "packages", "good"));
  assert.deepEqual(rejected, ["../../x", "dash", "opt", "branch"]);
  fs.rmSync(dir, { recursive: true });
});

test("no Git package is fetched if the packages directory is outside", () => {
  const manifest = { packagesDir: "../elsewhere", packages: [{ type: "git", name: "good", url: "https://e.com/g", rev: SHA1 }] };
  const dir = project(manifest);
  const { ok, rejected } = gitPackages(dir, manifest);
  assert.equal(ok.length, 0);
  assert.deepEqual(rejected, ["good"]);
  assert.equal(packageDirs(dir).size, 0);
  fs.rmSync(dir, { recursive: true });
});

test("package roots use subDir and skip bad entries", () => {
  const dir = project({
    packages: [
      { name: "dep", subDir: "test/dep" },
      { name: "plain", subDir: null },
      { name: "..", subDir: null },
      { name: "up", subDir: "../../x" },
      { name: "a/b" },
    ],
  });
  const packages = path.join(dir, ".lake", "packages");
  assert.deepEqual(
    [...packageDirs(dir)].map(([name, { root }]) => [name, root]),
    [
      ["dep", path.join(packages, "dep", "test", "dep")],
      ["plain", path.join(packages, "plain")],
    ],
  );
  fs.rmSync(dir, { recursive: true });
});
