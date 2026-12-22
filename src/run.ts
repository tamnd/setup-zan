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
        const how = signal ? `was stopped by ${signal}` : `exited with status ${code}`;
        reject(new Error(`${[program, ...args].join(" ")} ${how}`));
      }
    });
  });
}
