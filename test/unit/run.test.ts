// Unit tests for the programs that the action runs at the same time.

import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { output, run, together } from "../../src/run";

// A program that writes its process id to a file and runs for a minute.
const LONG = `require("node:fs").writeFileSync("pid", String(process.pid)); setTimeout(() => {}, 60000);`;
// A program that fails when the other one runs.
const FAILS = `
  const timer = setInterval(() => {
    if (require("node:fs").existsSync("pid")) {
      clearInterval(timer);
      process.exitCode = 3;
    }
  }, 20);
`;

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPid(dir: string): number {
  const pid = Number(fs.readFileSync(path.join(dir, "pid"), "utf8"));
  assert.ok(pid > 0);
  return pid;
}

test("a failed install stops the get", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  let next = false;
  const start = performance.now();
  await assert.rejects(
    together([
      { name: "the install", work: (signal) => run(process.execPath, ["-e", FAILS], dir, { signal }) },
      {
        name: "the get",
        work: async (signal) => {
          await output(process.execPath, ["-e", LONG], dir, signal);
          next = true;
        },
      },
    ]),
    /^Error: the install failed: [^]* exited with status 3$/,
  );
  assert.ok(performance.now() - start < 30000);
  assert.ok(!next);
  assert.ok(!runs(readPid(dir)));
});

test("a failed get stops the install", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  const start = performance.now();
  await assert.rejects(
    together([
      { name: "the install", work: (signal) => run(process.execPath, ["-e", LONG], dir, { signal }) },
      { name: "the get", work: (signal) => output(process.execPath, ["-e", FAILS], dir, signal) },
    ]),
    /^Error: the get failed: [^]* exited with status 3$/,
  );
  assert.ok(performance.now() - start < 30000);
  assert.ok(!runs(readPid(dir)));
});

test("no program starts after a failure", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  await assert.rejects(
    together([
      { name: "the install", work: () => Promise.reject(new Error("no such toolchain")) },
      {
        name: "the get",
        work: async (signal) => {
          await sleep(50);
          await run(process.execPath, ["-e", LONG], dir, { signal });
        },
      },
    ]),
    /^Error: the install failed: no such toolchain$/,
  );
  assert.ok(!fs.existsSync(path.join(dir, "pid")));
});

test("a stop also ends the programs that the program started", { skip: process.platform === "win32" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  const parent = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(LONG)}], { stdio: "ignore" });`;
  await assert.rejects(
    together([
      { name: "the install", work: (signal) => run(process.execPath, ["-e", FAILS], dir, { signal }) },
      { name: "the get", work: (signal) => run(process.execPath, ["-e", parent], dir, { signal }) },
    ]),
    /^Error: the install failed/,
  );
  const pid = readPid(dir);
  for (let i = 0; i < 100 && runs(pid); i++) {
    await sleep(50);
  }
  assert.ok(!runs(pid));
});

test("parts that work all end", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sz-"));
  let text = "";
  await together([
    { name: "the install", work: (signal) => run(process.execPath, ["-e", ""], dir, { signal }) },
    {
      name: "the get",
      work: async (signal) => {
        text = await output(process.execPath, ["-e", `console.log("done")`], dir, signal);
      },
    },
  ]);
  assert.equal(text.trim(), "done");
});
