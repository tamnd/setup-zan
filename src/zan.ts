// Find, download, check and install a zan release.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as core from "@actions/core";
import * as tc from "@actions/tool-cache";

/** The zan release that this version of the action installs by default. */
export const DEFAULT_VERSION = "0.0.10";

const REPO = "tamnd/zan";

/** The names of the proxies that the zan installers make. */
const PROXIES = ["zanx", "lean", "lake", "leanc", "leanmake", "leanchecker", "lean-beam", "lean-beam-mcp"];

/** The extension of programs on this system. */
export const EXE = process.platform === "win32" ? ".exe" : "";

/** Turn the `version` input into a version number. */
export async function resolveVersion(input: string, token: string): Promise<string> {
  let version = input.trim();
  if (version === "") {
    return DEFAULT_VERSION;
  }
  if (version === "latest") {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "setup-zan",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers });
    if (!res.ok) {
      throw new Error(`could not find the latest zan release: GitHub answered ${res.status} ${res.statusText}`);
    }
    const release = (await res.json()) as { tag_name?: string };
    version = release.tag_name ?? "";
  }
  version = version.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`"${input}" is not a zan version. Give a version such as 0.0.10, or latest`);
  }
  return version;
}

/** The name of the release archive for this runner. */
function archiveName(): string {
  const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch as string];
  const os = {
    linux: "unknown-linux-musl",
    darwin: "apple-darwin",
    win32: "pc-windows-msvc",
  }[process.platform as string];
  if (!arch || !os || (os === "pc-windows-msvc" && arch !== "x86_64")) {
    throw new Error(`zan has no release for ${process.platform} on ${process.arch}`);
  }
  return `zan-${arch}-${os}${os === "pc-windows-msvc" ? ".zip" : ".tar.gz"}`;
}

/**
 * Install zan `version` in the tool cache of the runner, with the proxies
 * next to it, and give the directory.
 */
export async function installZan(version: string): Promise<string> {
  let dir = tc.find("zan", version, process.arch);
  if (dir) {
    core.info(`zan ${version} is in the tool cache`);
  } else {
    const archive = archiveName();
    const base = `https://github.com/${REPO}/releases/download/v${version}`;
    core.info(`Downloading ${base}/${archive}`);
    const file = await tc.downloadTool(`${base}/${archive}`);
    const sums = await tc.downloadTool(`${base}/sha256.sum`);
    checkSum(file, archive, fs.readFileSync(sums, "utf8"));
    const extracted = archive.endsWith(".zip") ? await tc.extractZip(file) : await tc.extractTar(file);
    const inner = path.join(extracted, archive.replace(/\.(zip|tar\.gz)$/, ""));
    dir = await tc.cacheDir(inner, "zan", version, process.arch);
  }
  const zan = path.join(dir, `zan${EXE}`);
  for (const name of PROXIES) {
    const proxy = path.join(dir, name + EXE);
    if (!fs.existsSync(proxy)) {
      try {
        fs.linkSync(zan, proxy);
      } catch {
        fs.copyFileSync(zan, proxy);
      }
    }
  }
  return dir;
}

/** Check `file` against the line for `name` in the checksum file `sums`. */
function checkSum(file: string, name: string, sums: string): void {
  let expected: string | undefined;
  for (const line of sums.split(/\r?\n/)) {
    const [hash, entry] = line.trim().split(/\s+/);
    if (entry && entry.replace(/^\*/, "") === name) {
      expected = hash.toLowerCase();
    }
  }
  if (!expected) {
    throw new Error(`sha256.sum of the release has no line for ${name}`);
  }
  const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== expected) {
    throw new Error(`the SHA-256 of ${name} is ${actual}, but the release says ${expected}`);
  }
  core.info(`SHA-256 of ${name} is correct: ${actual}`);
}
