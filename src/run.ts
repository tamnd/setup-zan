// Run a program and wait for it.

import { ChildProcess, spawn } from "node:child_process";

/**
 * Run `program` with `args` in `cwd`, with the output of the program in the
 * log. Fails if the program fails. With `quiet`, the standard output of the
 * program is not in the log. When `signal` aborts, this stops the program,
 * waits for its end and fails.
 */
export async function run(
  program: string,
  args: string[],
  cwd: string,
  { quiet = false, signal }: { quiet?: boolean; signal?: AbortSignal } = {},
): Promise<void> {
  signal?.throwIfAborted();
  const child = spawn(program, args, {
    cwd,
    stdio: ["ignore", quiet ? "ignore" : "inherit", "inherit"],
    detached: hasGroup(signal),
  });
  await end(child, [program, ...args], signal);
}

/**
 * Run `program` with `args` in `cwd` and give its standard output. The
 * standard error of the program is in the log. Fails if the program fails.
 * `signal` stops the program, as in `run`.
 */
export async function output(program: string, args: string[], cwd: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const child = spawn(program, args, { cwd, stdio: ["ignore", "pipe", "inherit"], detached: hasGroup(signal) });
  const chunks: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  try {
    await end(child, [program, ...args], signal);
  } catch (err) {
    process.stdout.write(Buffer.concat(chunks));
    throw err;
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Whether a program that `signal` can stop gets its own process group. Then
 * the action also stops the programs that it started, for example the
 * `leantar` of `zan cache get`. Windows has no such groups.
 */
function hasGroup(signal?: AbortSignal): boolean {
  return signal !== undefined && process.platform !== "win32";
}

/** Wait for the end of `child`, and stop it when `signal` aborts. */
function end(child: ChildProcess, command: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      if (child.pid === undefined || !hasGroup(signal)) {
        child.kill();
        return;
      }
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // The program has ended already.
      }
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", reject);
    child.on("close", (code, by) => {
      signal?.removeEventListener("abort", stop);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command.join(" ")} ${by ? `was stopped by ${by}` : `exited with status ${code}`}`));
      }
    });
  });
}

/** A part of a step, with a name for the error. */
export interface Part {
  name: string;
  work: (signal: AbortSignal) => Promise<unknown>;
}

/**
 * Do `parts` at the same time. If one fails, stop the others, wait for their
 * end, and fail with the error of the first one. So nothing goes on in the
 * background after an error.
 */
export async function together(parts: Part[]): Promise<void> {
  const stop = new AbortController();
  let first: Error | undefined;
  await Promise.all(
    parts.map(async ({ name, work }) => {
      try {
        await work(stop.signal);
      } catch (err) {
        if (first === undefined) {
          first = new Error(`${name} failed: ${err instanceof Error ? err.message : String(err)}`);
          stop.abort();
        }
      }
    }),
  );
  if (first) {
    throw first;
  }
}
