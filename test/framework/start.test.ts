import http from "node:http";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Compiled } from "./compiled";

/** CHA-18: a start that fails must end, with an exit code that Docker and hosting platforms can see. */
const app = new Compiled("3048");
const PROVIDER = "container/services/SocketServiceProvider.js";
const inBoot = (code: string) => (text: string) => text.replace(/async boot\(\) \{/, `async boot() { ${code}`);
const failed = (r: ReturnType<Compiled["boot"]>, reason: string | RegExp) => {
  expect(r.started, r.out).toBe(false);
  expect(r.code, r.out).toBe(1);
  expect(r.out).toMatch(reason);
  expect(r.out.match(/Chasi did not start\.\n/g), r.out).toHaveLength(1);
};

beforeAll(() => app.make(), 120_000);
afterAll(() => app.remove());

describe("a start that fails ends with code 1 and says why", () => {
  test("the HTTPS certificate is missing", () => {
    failed(app.boot(undefined, { environment: "dev", devKey: "nope.pem", devCert: "nope.pem" }), /Unable to load HTTPS key file/);
  }, 20_000);

  test("the port is not a port", () => {
    failed(app.boot(undefined, { ServerPort: "abc" }), /Invalid ServerPort value/);
  }, 20_000);

  test("the port is in use", async () => {
    const other = http.createServer();
    await new Promise<void>((done) => other.listen(3049, done));
    try {
      failed(app.boot(undefined, { ServerPort: "3049" }), /in use/);
    } finally {
      other.close();
    }
  }, 20_000);

  test("the database is needed, but it is not there", () => {
    const r = app.with("config/database.js", (t) => t.replace("bootWithDB: false", "bootWithDB: true"), () => app.boot());
    failed(r, /ECONNREFUSED/);
  }, 20_000);

  test("a service provider throws", () => {
    failed(app.with(PROVIDER, inBoot('throw new Error("my provider");'), () => app.boot()), /my provider/);
  }, 20_000);

  test("something waits forever, and nothing else is left to do", () => {
    failed(app.with(PROVIDER, inBoot("await new Promise(() => {});"), () => app.boot()), /before the server was ready/);
  }, 20_000);

  test("a build", () => {
    failed(app.with(PROVIDER, inBoot('throw new Error("my provider");'), () => app.boot(undefined, {}, "build.js")), /my provider/);
  }, 20_000);

  test("the workers can't start: they are not started again and again", () => {
    const r = app.with(PROVIDER, inBoot('throw new Error("my provider");'), () => app.boot(undefined, { CLUSTER: "true", WORKERS: "2" }));
    expect(r.started, r.out).toBe(false);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("because a worker could not start");
    expect(r.out.match(/Error: my provider/g)!.length).toBeLessThanOrEqual(2);
  }, 20_000);
});

test("a worker that fails later is replaced, without stopping the others", () => {
  // the second worker fails until the file is there; the first try makes it
  const mark = app.dir.replaceAll("\\", "/") + "/tried";
  const code = `const fs = await import("node:fs"); if (process.env.lead === "0") { if (!fs.existsSync("${mark}")) { await new Promise((r) => setTimeout(r, 2500)); fs.writeFileSync("${mark}", ""); throw new Error("only once"); } console.error("second try"); }`;
  const r = app.with(PROVIDER, inBoot(code), () => app.boot(undefined, { CLUSTER: "true", WORKERS: "2" }));
  expect(r.started, r.out).toBe(true);
  expect(r.out).toContain("only once");
  expect(r.out).toContain("second try");
}, 20_000);

describe("everything else stays the same", () => {
  test("starts with one process, and with workers", () => {
    for (const more of [{}, { CLUSTER: "true", WORKERS: "2" }]) {
      const r = app.boot(undefined, more as Record<string, string>);
      expect(r.started, r.out).toBe(true);
      expect(r.out).not.toContain("did not start");
    }
  }, 30_000);

  test("a project that ends its start on purpose with code 0 keeps it", () => {
    expect(app.with(PROVIDER, inBoot("process.exit(0);"), () => app.boot()).code).toBe(0);
  }, 20_000);

  test("an error after the start does not stop the server", () => {
    const later = 'setTimeout(() => { throw new Error("later"); }, 5000);';
    const r = app.with(PROVIDER, inBoot(later), () => app.boot());
    expect(r.started, r.out).toBe(true);
    expect(r.out).toContain("later");
  }, 20_000);
});
