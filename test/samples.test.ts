import { spawn } from "node:child_process";
import mongoose from "mongoose";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Compiled } from "./compiled";

/** CHA-2, 4, 7, 15, 16 and 17: the sample code that every new project starts with. Needs MongoDB on port 27017. */
const app = new Compiled("3052");
const URL_ = "http://localhost:3052";
const DB = "chasi_samples";
const run = Date.now();
let server: ReturnType<typeof spawn>;
let db: mongoose.Connection;
let token = "";
let ann: any, bob: any;

const call = async (method: string, path: string, body?: object, auth = token) => {
  const r = await fetch(`${URL_}/api/users${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` }, body: body && JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const signup = async (name: string, more = {}) => (await call("POST", "/signup", { name, alias: `${name}${run}`, email: `${name}${run}@example.test`, password: "long enough", ...more })).body;

beforeAll(async () => {
  app.make();
  // the sample has methods for these routes, but no routes
  const routes = ["get /:user index", "patch /:user update", "delete /:user delete"].map((r) => r.split(" ")).map(([m, p, f]) => `route.${m}("${p}", "UserController@${f}");`).join("");
  app.edit("container/http/api.js", (t) => t.replace('route.post("/signin"', `${routes} route.post("/signin"`));
  db = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${DB}`).asPromise();
  await db.dropDatabase();
  let out = "";
  server = spawn(process.execPath, ["dist/server.js"], { cwd: app.dir, env: app.env(undefined, { dbConStringDev: "mongodb://127.0.0.1:27017/", dbConStringTest: "mongodb://127.0.0.1:27017/", devDatabaseName: DB, database: "dev" }) });
  server.stdout!.on("data", (d) => (out += d));
  server.stderr!.on("data", (d) => (out += d));
  for (let i = 0; ; i++) {
    if (await fetch(URL_).then(() => true, () => false)) break;
    if (i > 60) throw new Error(out);
    await new Promise((r) => setTimeout(r, 250));
  }
  ann = await signup("ann");
  bob = await signup("bob");
  token = (await call("POST", "/signin", { email: ann.email, pass: "long enough" })).body.token;
}, 150_000);
afterAll(async () => {
  server?.kill("SIGKILL");
  await new Promise((r) => setTimeout(r, 500));
  await db?.dropDatabase();
  await db?.close();
  app.remove();
});

describe("the sample user", () => {
  test("is saved in the default database, not in the one for tests", async () => {
    expect(await db.collection("users").countDocuments()).toBe(2);
  });

  test("each id gives back its own user, without the password", async () => {
    for (const user of [ann, bob]) expect((await call("GET", `/${user._id}`)).body).toMatchObject({ _id: user._id, name: user.name });
    expect((await call("GET", `/${ann._id}`)).body).not.toHaveProperty("password");
  });

  test("a user that does not exist gives 404", async () => {
    const nobody = String(new mongoose.Types.ObjectId());
    for (const method of ["GET", "PATCH", "DELETE"]) for (const id of [nobody, "not-an-id"]) expect((await call(method, `/${id}`, method === "GET" ? undefined : {})).status).toBe(404);
  });

  test("only the fields of the list can be set, when signing up and when updating", async () => {
    const app1 = String(new mongoose.Types.ObjectId());
    const eve = await signup("eve", { apps: [app1], createdAt: "2001-01-01T00:00:00Z" });
    expect(eve.apps).toEqual([]);
    expect(eve.createdAt).not.toContain("2001");
    const r = await call("PATCH", `/${eve._id}`, { name: "Eve 2", apps: [app1], createdAt: "2001-01-01T00:00:00Z", save: "x", $set: { apps: [app1] } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "Eve 2", apps: [] });
    expect(r.body.createdAt).toBe(eve.createdAt);
  });

  test("a new password works, and is not saved as text", async () => {
    await call("PATCH", `/${bob._id}`, { password: "another one" });
    expect((await call("POST", "/signin", { email: bob.email, pass: "another one" })).status).toBe(200);
    expect((await db.collection("users").findOne({ email: bob.email }))!.password).not.toContain("another");
  });

  test("a deleted user is gone, and the others stay", async () => {
    const tom = await signup("tom");
    expect((await call("DELETE", `/${tom._id}`)).body).toBe(true);
    expect((await call("GET", `/${tom._id}`)).status).toBe(404);
    expect((await call("GET", `/${ann._id}`)).status).toBe(200);
  });
});

describe("the sample live connection", () => {
  const open: WebSocket[] = [];
  afterAll(() => open.forEach((w) => w.close()));
  /** The messages of a connection, or the answer when it is refused. */
  const connect = (query: string, headers = {}) =>
    new Promise<{ refused?: string; ws: WebSocket; got: any[] }>((done) => {
      const ws = new WebSocket(`ws://localhost:3052/${query}`, { headers });
      const got: any[] = [];
      ws.on("message", (m) => got.push(JSON.parse(String(m))));
      ws.on("open", () => { open.push(ws); done({ ws, got }); });
      ws.on("error", (e) => done({ refused: e.message, ws, got }));
    });
  const send = async (c: { ws: WebSocket }, event: string, payload: object) => {
    c.ws.send(JSON.stringify({ event, payload }));
    await new Promise((r) => setTimeout(r, 150));
  };

  test("is refused without a token, with a wrong one, and for a deleted user", async () => {
    const tim = await signup("tim");
    const old = (await call("POST", "/signin", { email: tim.email, pass: "long enough" })).body.token;
    await call("DELETE", `/${tim._id}`);
    for (const query of ["", "?token=", "?token=nope", `?token=${old}`]) expect((await connect(query)).refused, query).toContain("401");
  });

  test("works with the token in the address or in the header", async () => {
    expect((await connect(`?token=${token}`)).refused).toBeUndefined();
    expect((await connect("", { Authorization: `Bearer ${token}` })).refused).toBeUndefined();
  });

  test("only someone who joined a channel can send to it", async () => {
    const [a, b] = [await connect(`?token=${token}`), await connect(`?token=${token}`)];
    await send(a, "channel:join", { name: "room" });
    await send(b, "channel:send", { name: "room", data: "from outside" });
    expect(JSON.stringify(a.got)).not.toContain("from outside");
    expect(b.got.at(-1)).toMatchObject({ event: "error", payload: { message: 'join channel "room" first' } });
    await send(b, "channel:send", { name: "no such room", data: "x" });
    expect(b.got.at(-1).payload.message).toBe('join channel "no such room" first');
    await send(b, "channel:join", { name: "room" });
    await send(b, "channel:send", { name: "room", data: "from inside" });
    expect(JSON.stringify(a.got)).toContain("from inside");
    await send(b, "channel:leave", { name: "room" });
    await send(b, "channel:send", { name: "room", data: "after leaving" });
    expect(JSON.stringify(a.got)).not.toContain("after leaving");
  });
});
