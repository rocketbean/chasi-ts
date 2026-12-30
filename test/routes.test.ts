import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Compiled } from "./compiled";

/** CHA-6, 8 and 11: a route without its middleware or controller stops the start; on/off settings are read as such. */
const app = new Compiled("3058");
const API = "container/http/api.js";
const DIR = "dist/container/controllers/v1";
const route = (code: string) => (t: string) => t.replace('route.post("/signin"', `${code} route.post("/signin"`);
const refused = (r: ReturnType<Compiled["boot"]>, ...parts: (string | RegExp)[]) => {
  expect(r.started, r.out).toBe(false);
  expect(r.code, r.out).toBe(1);
  for (const p of parts) expect(r.out).toMatch(p);
};
/** Runs with copies of the sample controller. `fake` goes into their `index`. */
const copies = <T>(names: string[], run: () => T): T => {
  const at = (n: string) => path.join(app.dir, DIR, `${n}.js`);
  const text = fs.readFileSync(at("UserController"), "utf8");
  names.forEach((n) => fs.writeFileSync(at(n), text));
  try {
    return run();
  } finally {
    names.forEach((n) => fs.unlinkSync(at(n)));
  }
};

beforeAll(() => app.make(), 120_000);
afterAll(() => app.remove());

describe("an unknown middleware stops the start", () => {
  test("of a route, with the closest name", () => {
    refused(app.with(API, route('route.get("/x", "UserController@index").middleware("auht");'), () => app.boot()), /\/api\/users\/x/i, '"auht"', 'Did you mean "auth"');
  }, 20_000);
  test("of a group", () => {
    refused(app.with(API, route('route.group({ prefix: "g", middleware: "blok" }, () => { route.get("/x", "UserController@index"); });'), () => app.boot()), '"blok"', /g\/x/);
  }, 20_000);
  test("of a router", () => {
    refused(app.with("container/services/RouterServiceProvider.js", (t) => t.replace(/middleware: [^,]+,/, 'middleware: ["blok"],'), () => app.boot()), '"blok"');
  }, 20_000);
  test("a known one starts", () => {
    const r = app.with(API, route('route.get("/x", "UserController@index").middleware("auth");'), () => app.boot());
    expect(r.started, r.out).toBe(true);
  }, 20_000);
});

describe("the controller of a route", () => {
  test("starts with similar names next to the exact one", () => {
    const r = copies(["UserControllerOld", "AUserController"], () => app.boot());
    expect(r.started, r.out).toBe(true);
  }, 20_000);
  test("a name that fits several controllers stops the start and shows them", () => {
    refused(copies(["ShopOne", "ShopTwo"], () => app.with(API, route('route.get("/x", "Shop@index");'), () => app.boot())), "ShopOne", "ShopTwo", /\/x/);
  }, 20_000);
  test("an unknown controller", () => {
    refused(app.with(API, route('route.get("/x", "UserControler@index");'), () => app.boot()), '"UserControler"', 'Did you mean "UserController"');
  }, 20_000);
  test("an unknown method", () => {
    refused(app.with(API, route('route.get("/x", "UserController@nope");'), () => app.boot()), '"nope"', /\/x/);
  }, 20_000);
});

test("CLUSTER=false runs one process, and CLUSTER=true several", () => {
  const pids = (CLUSTER: string) => {
    const r = app.with("container/services/SocketServiceProvider.js", (t) => t.replace(/async boot\(\) \{/, "async boot() { console.error(`<pid ${process.pid}>`);"), () => app.boot(undefined, { CLUSTER, WORKERS: "2" }));
    expect(r.started, r.out).toBe(true);
    return new Set(r.out.match(/<pid \d+>/g)).size;
  };
  expect(pids("false")).toBe(1);
  expect(pids("true")).toBeGreaterThan(1);
}, 40_000);
