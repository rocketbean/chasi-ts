import { spawn } from "node:child_process";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Compiled } from "./compiled";

/** CHA-9, 10 and 14: login tokens, and models in events and services. Needs MongoDB on port 27017. */
const app = new Compiled("3056");
const URL_ = "http://localhost:3056/api/users";
const DB = "chasi_logins";
const DAY = 86400;
let server: ReturnType<typeof spawn>;
let db: mongoose.Connection;
let out = "";
let ann: any, token: string, key: string;

const post = async (path: string, body: object) => (await fetch(URL_ + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
const probe = (auth: string) => fetch(`${URL_}/probe`, { headers: { Authorization: `Bearer ${auth}` } });
const signup = (name: string) => post("/signup", { name, alias: name, email: `${name}@example.test`, password: "long enough" });
const signin = async (name: string) => (await post("/signin", { email: `${name}@example.test`, pass: "long enough" })).token as string;

beforeAll(async () => {
  app.make();
  app.edit("container/http/api.js", (t) => t.replace('route.post("/signin"', 'route.get("/probe", "UserController@probe"); route.post("/signin"'));
  app.edit("container/controllers/v1/UserController.js", (t) => t.replace("async index(", `async probe(request) {
    const p = { email: request.auth.user.email };
    await this.$observer.emit("authorized", p);
    return { ...p.out, inController: (await this.user.findOne({ email: p.email })).email, inService: await globalThis.inService(p.email) };
  }
  async index(`));
  app.edit("container/events/Authorize.js", (t) => `import User from "../models/user.js";\n` + t.replace("async fire(params) {", `async fire(params) {
    const u = await User.findOne({ email: params.email });
    params.out = { inEvent: u.email, isUser: u instanceof User, made: new User({ name: "x" }) instanceof User };`));
  app.edit("container/services/SocketServiceProvider.js", (t) => `import Model from "../models/user.js";\nglobalThis.inService = async (email) => (await Model.findOne({ email })).email;\n` + t);
  // a database problem that the test can switch on
  app.edit("container/models/user.js", (t) => t.replace("userSchema.methods.generateAuthToken", `userSchema.pre("findOne", async () => { if ((await import("node:fs")).existsSync("broken")) throw new Error("the database is broken"); });\nuserSchema.methods.generateAuthToken`));
  db = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${DB}`).asPromise();
  await db.dropDatabase();
  const env = app.env(undefined, { dbConStringDev: "mongodb://127.0.0.1:27017/", dbConStringTest: "mongodb://127.0.0.1:27017/", devDatabaseName: DB, database: "dev" });
  delete env.loginLifetime;
  key = env.oauthkey!;
  server = spawn(process.execPath, ["dist/server.js"], { cwd: app.dir, env });
  server.stdout!.on("data", (d) => (out += d));
  server.stderr!.on("data", (d) => (out += d));
  for (let i = 0; !(await fetch("http://localhost:3056").then(() => true, () => false)); i++) {
    if (i > 60) throw new Error(out);
    await new Promise((r) => setTimeout(r, 250));
  }
  ann = await signup("ann");
  token = await signin("ann");
}, 150_000);
afterAll(async () => {
  server?.kill("SIGKILL");
  await new Promise((r) => setTimeout(r, 500));
  await db?.dropDatabase();
  await db?.close();
  app.remove();
});

test("a model that an event or a service imports works there, and in controllers", async () => {
  const r = await probe(token);
  expect(r.status, out).toBe(200);
  expect(await r.json()).toEqual({ inEvent: ann.email, isUser: true, made: true, inController: ann.email, inService: ann.email });
});

describe("a login token", () => {
  test("lasts 7 days", () => {
    const { iat, exp } = jwt.decode(token) as jwt.JwtPayload;
    expect(exp! - iat!).toBe(7 * DAY);
  });

  test("gives 401 when its time is over, when it has no valid user, or another key", async () => {
    const _id = ann._id;
    const old = jwt.sign({ _id, iat: Math.floor(Date.now() / 1000) - 8 * DAY }, key, { expiresIn: "7d" });
    for (const t of [old, jwt.sign({}, key), jwt.sign({ _id: "not-an-id" }, key), jwt.sign({ _id: { $ne: null } }, key), jwt.sign({ _id }, "another key"), "", "x"]) expect((await probe(t)).status).toBe(401);
  });

  test("from before the update, without an end date, still works", async () => {
    expect((await probe(jwt.sign({ _id: ann._id }, key))).status).toBe(200);
  });

  test("gives 401 after its user is deleted", async () => {
    const tom = await signup("tom");
    const his = await signin("tom");
    expect((await probe(his)).status).toBe(200);
    await db.collection("users").deleteOne({ email: tom.email });
    expect((await probe(his)).status).toBe(401);
  });

  test("gives 500 when the database has a problem, and the log says so", async () => {
    fs.writeFileSync(`${app.dir}/broken`, "");
    try {
      expect((await probe(token)).status).toBe(500);
    } finally {
      fs.unlinkSync(`${app.dir}/broken`);
    }
    expect(out).toContain("the database is broken");
    expect((await probe(token)).status).toBe(200);
  });
});

test("a login lifetime without a unit stops the start", () => {
  const r = app.boot(undefined, { ServerPort: "3057", loginLifetime: "7" });
  expect(r.code, r.out).toBe(1);
  expect(r.out).toMatch(/login lifetime "7"[^]*such as 7d/);
}, 20_000);

test("a model that is used before the database connects says so", () => {
  const r = app.with("container/services/SocketServiceProvider.js", (t) => t.replace(/async boot\(\) \{/, "async boot() { await Model.findOne({});"), () => app.boot(undefined, { ServerPort: "3057" }));
  expect(r.code, r.out).toBe(1);
  expect(r.out).toContain("can't be used yet, because its database is not connected");
}, 20_000);
