import cluster from "cluster";
import fs from "fs";

/**
 * Keeps track of the start of this process, so that a start that fails ends with exit code 1. Docker, PM2 and hosting
 * platforms only see that code. Once the server listens, nothing in here stops it anymore.
 */
export const START_FAILED = "chasi:start-failed";

let ready = false;
let failure: unknown = null;

/** The server listens, or the main process has started its workers. */
export const started = (): void => {
  ready = true;
};

/** Was this error already shown as the reason of the failed start? */
export const alreadyShown = (e: unknown): boolean => failure !== null && failure === e;

/** The start can't go on: shows why, and ends the process with code 1. */
export function failStart(e: unknown): void {
  if (ready || failure !== null) return;
  failure = e ?? new Error("Unknown reason");
  const text = failure instanceof Error ? (failure.stack ?? failure.message) : String(failure);
  // written at once, because the end of the process would cut off a normal log
  fs.writeSync(process.stderr.fd, `${text.includes("Chasi did not start") ? "" : "Chasi did not start.\n"}${text}\n`);
  if (__isTest()) return; // here Chasi runs inside of the test runner
  process.exitCode = 1;
  if (cluster.isWorker) process.send?.(START_FAILED);
  // an open database connection would keep the process alive; the wait lets the last logs through
  setTimeout(() => process.exit(1), 200);
}

/** A start that ends without an error, because nothing is left to do, did not work either. */
export function watchStart(): void {
  process.on("beforeExit", () => {
    if (!__isTest()) failStart(new Error("The start stopped before the server was ready."));
  });
}
