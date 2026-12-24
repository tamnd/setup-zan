// Run a program and wait for it.

import { spawn } from "node:child_process";

/**
 * Run `program` with `args` in `cwd`, with the output of the program in the
 * log. Fails if the program fails. With `quiet`, the standard output of the
 * program is not in the log.
 */
export function run(program: string, args: string[], cwd: string, quiet = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(failure(program, args, code, signal));
      }
    });
  });
}

/**
 * Run `program` with `args` in `cwd` and give its standard output. The
 * standard error of the program is in the log. Fails if the program fails.
 */
export function output(program: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, stdio: ["ignore", "pipe", "inherit"] });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks).toString("utf8"));
      } else {
        process.stdout.write(Buffer.concat(chunks));
        reject(failure(program, args, code, signal));
      }
    });
  });
}

function failure(program: string, args: string[], code: number | null, signal: NodeJS.Signals | null): Error {
  const how = signal ? `was stopped by ${signal}` : `exited with status ${code}`;
  return new Error(`${[program, ...args].join(" ")} ${how}`);
}
