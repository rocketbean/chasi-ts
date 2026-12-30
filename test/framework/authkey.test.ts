import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "dotenv";
import { Compiled } from "./compiled";
import { checkAuthKeys, PUBLIC_KEYS } from "../../src/package/framework/Server/AuthKey";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";

/**
 * CHA-1: the key that signs logins. Chasi must not start with a key that is missing or that everyone knows.
 * The compiled app runs as its own process, the way a server does.
 */
const ROOT = process.cwd();
const STRONG = "f".repeat(20) + "0123456789abcdef".repeat(3);
const app = new Compiled("3047");
const boot = app.boot.bind(app);

beforeAll(() => app.make(), 120_000);
afterAll(() => app.remove());

describe("starting", () => {
  test.each([["missing", null], ["empty", ""], ["only spaces", "  "], ["chasi", "chasi"], ["other capitals", " Chasi-Dev "]])("stops when the key is %s", (_name, key) => {
    const { started, code, out } = boot(key);
    expect(started, out).toBe(false);
    expect(code).not.toBe(0);
    expect(out).toContain("npm run key");
    expect(out).toContain("oauthkey");
  }, 20_000);

  test("stops once with several workers", () => {
    const { started, code, out } = boot("chasi", { CLUSTER: "true", WORKERS: "2" });
    expect(started, out).toBe(false);
    expect(code).not.toBe(0);
    expect(out.match(/npm run key/g)).toHaveLength(1);
  }, 20_000);

  test("starts with a key of its own, and never shows it", () => {
    const { started, out } = boot(STRONG);
    expect(started, out).toBe(true);
    expect(out).not.toContain(STRONG);
    expect(out).not.toContain("short");
  }, 20_000);

  test("a build needs no key", () => {
    const { code, out } = boot(null, {}, "build.js");
    expect(code, out).toBe(0);
    expect(out).not.toContain("npm run key");
  }, 20_000);
});

describe("checking the keys", () => {
  const config = (environment: string, drivers: object) => ({ server: { environment }, authentication: { drivers } });
  afterEach(() => { process.exitCode = undefined; });

  test("warns about a short key, but not on a local setup, and never shows it", () => {
    const [warning] = checkAuthKeys(config("dev", { a: { key: STRONG }, b: { key: "a-short-one" } }));
    expect(warning).toContain('"b" is shorter than 32');
    expect(warning).not.toContain("a-short-one");
    expect(checkAuthKeys(config("local", { b: { key: "a-short-one" } }))).toEqual([]);
  });

  test("looks at every driver, except those with a handler of the project", () => {
    expect(() => checkAuthKeys(config("local", { a: { key: STRONG }, b: { key: "chasi" } }))).toThrow('"b" is a sample key');
    expect(() => checkAuthKeys(config("local", { a: { key: STRONG }, own: { handler: "container/auth/own" } }))).not.toThrow();
    expect(() => checkAuthKeys({})).not.toThrow();
  });
});

describe("npm run key", () => {
  let at = "";
  const env = () => fs.readFileSync(path.join(at, ".env"), "utf8");
  const run = (text?: string) => {
    if (text !== undefined) fs.writeFileSync(path.join(at, ".env"), text);
    const p = spawnSync(process.execPath, [path.join(ROOT, "scripts/key.mjs")], { cwd: at, encoding: "utf8" });
    return { code: p.status, out: `${p.stdout}${p.stderr}` };
  };
  beforeEach(() => { at = fs.mkdtempSync(path.join(os.tmpdir(), "chasi-env-")); });
  afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

  test.each([["no line", "A=1\nB=2"], ["an empty line", "A=1\noauthkey=\nB=2\n"], ["only spaces", "A=1\noauthkey=   \nB=2\n"], ["chasi", "A=1\noauthkey=chasi\nB=2\n"], ["chasi-dev with a comment", "A=1\noauthkey = Chasi-Dev # old\nB=2\n"], ["two lines", "A=1\noauthkey=\noauthkey=chasi\nB=2\n"], ["Windows line ends", "A=1\r\noauthkey=chasi\r\nB=2\r\n"]])("makes a key when there is %s", (_name, text) => {
    const { code, out } = run(text);
    const now = parse(env());
    expect(code, out).toBe(0);
    expect(now.oauthkey).toMatch(/^[0-9a-f]{64}$/);
    expect(now).toMatchObject({ A: "1", B: "2" });
    expect(out).not.toContain(now.oauthkey);
    expect(env().replace(/\r\n/g, "").includes("\n")).toBe(!text.includes("\r\n"));
    const first = env();
    expect(run().out).toContain("nothing was changed"); // the second time
    expect(env()).toBe(first);
  });

  test("leaves a key of your own alone, and does not show it", () => {
    const text = "# mine\noauthkey=my-own-key\n";
    expect(run(text).out).not.toContain("my-own-key");
    expect(env()).toBe(text);
  });

  test("makes a different key each time", () => {
    run("oauthkey=\n");
    const first = parse(env()).oauthkey;
    run("oauthkey=\n");
    expect(parse(env()).oauthkey).not.toBe(first);
  });

  test("does not make a .env by itself", () => {
    const { code, out } = run();
    expect(code).toBe(1);
    expect(out).toContain("template.env");
    expect(fs.existsSync(path.join(at, ".env"))).toBe(false);
  });

  test("knows the same sample keys as Chasi", () => {
    expect(fs.readFileSync("scripts/key.mjs", "utf8")).toContain(`const PUBLIC_KEYS = ${JSON.stringify(PUBLIC_KEYS).replace(/,/g, ", ")};`);
  });
});
