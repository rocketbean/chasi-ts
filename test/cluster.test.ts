import { spawn } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { Compiled } from "./compiled";

/** What the workers print goes through the main process. That must never stop a worker, and leave nothing behind. */
const PORT = "3054";
const app = new Compiled(PORT);
const PROVIDER = "container/services/SocketServiceProvider.js";
const inBoot = (code: string) => (text: string) => text.replace(/async boot\(\) \{/, `async boot() { ${code}`);

/** Starts the app with workers that also run `code`, and stops it when `use` is done. */
async function cluster(workers: number, code: string, use: (out: () => string, until: (what: () => boolean, seconds: number) => Promise<void>) => Promise<void>) {
  const old = app.edit(PROVIDER, inBoot(code));
  const p = spawn(process.execPath, [path.join(app.dir, "dist/server.js")], { cwd: app.dir, env: app.env(undefined, { CLUSTER: "true", WORKERS: String(workers) }) as NodeJS.ProcessEnv });
  let out = "";
  p.stdout.setEncoding("utf8");
  p.stderr.setEncoding("utf8");
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const ended = new Promise((done) => p.once("close", done));
  const until = async (what: () => boolean, seconds: number) => {
    for (const end = Date.now() + seconds * 1000; !what(); await new Promise((r) => setTimeout(r, 100))) {
      if (Date.now() > end) throw new Error(`It did not happen. The end of the output:\n${out.slice(-1500)}`);
    }
  };
  try {
    await use(() => out, until);
  } finally {
    p.kill("SIGKILL");
    await ended;
    app.edit(PROVIDER, () => old);
  }
}

beforeAll(() => app.make(), 120_000);
afterAll(() => app.remove());

test("a worker that prints a lot goes on working, and all of it arrives (CHA-19)", async () => {
  const code = 'setTimeout(() => { for (let i = 0; i < 2000; i++) console.log("line " + i + " " + "é".repeat(300)); console.log("the last line"); globalThis.printed = true; }, 4000);';
  await cluster(1, code, async (out, until) => {
    await until(() => out().includes("the last line"), 15);
    expect(out().match(/line \d+ é{300}(?!é)/g)).toHaveLength(2000);
    const answer = await fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(5000) });
    expect(answer.status).toBeGreaterThan(0);
  });
}, 40_000);

test("many workers start without a warning (CHA-20)", async () => {
  await cluster(12, 'console.error("worker " + process.pid);', async (out, until) => {
    await until(() => new Set(out().match(/worker \d+/g)).size === 12, 30);
    await new Promise((r) => setTimeout(r, 1000));
    expect(out()).not.toContain("MaxListenersExceededWarning");
  });
}, 60_000);

test("workers that were replaced leave no listeners behind (CHA-20)", async () => {
  // more replacements than the limit allows, so one listener that stays per worker would give the warning
  const code = 'console.error("worker " + process.pid); if (process.env.lead === "0") setTimeout(() => process.exit(1), 4000);';
  await cluster(6, code, async (out, until) => {
    await until(() => new Set(out().match(/worker \d+/g)).size >= 28, 80);
    expect(out()).not.toContain("MaxListenersExceededWarning");
  });
}, 100_000);

test("large messages between workers arrive whole, also with special letters (CHA-23)", async () => {
  const code = `const pipe = SocketServiceProvider.$pipe;
    pipe.on("service:big", (d) => console.error("got " + process.pid + " " + d.transmit.n + " " + /^é{50000}$/.test(d.transmit.text) + ";"));
    if (process.env.lead === "0") setTimeout(() => { for (let n = 0; n < 20; n++) pipe.write({ service: "big", action: "service:big", transmit: { n, text: "é".repeat(50000) } }); }, 4000);`;
  await cluster(2, code, async (out, until) => {
    await until(() => (out().match(/got \d+ \d+ \w+;/g) ?? []).length === 40, 20);
    expect(out().match(/got \d+ \d+ false;/g)).toBeNull();
  });
}, 40_000);
