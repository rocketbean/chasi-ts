import { beforeEach, describe, expect, test, vi } from "vitest";

/** CHA-5, 12 and 13: what an event sees, when `emit` is ready, and what happens with an error. */
const errors: string[] = [];
const writer = new Proxy({}, { get: () => () => {} });
vi.stubGlobal("Logger", { writer: () => writer, writers: new Proxy({}, { get: () => writer }), error: (m: unknown) => errors.push(String(m)), log: () => {} });
const { default: Observer } = await import("../../src/package/Observer/index");
const { default: Event } = await import("../../src/package/Observer/Event");

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seen: [string, unknown, unknown][];
let hooks: any;
const make = async (instance: any, key = "mine") => {
  const observer = new Observer({ events: {}, beforeEmit: hooks.before, afterEmit: hooks.after } as any);
  await observer.register(key, instance);
  return observer;
};
beforeEach(() => {
  errors.length = 0;
  seen = [];
  hooks = { before: async () => {}, after: async () => {} };
});

test("calls at the same time never see the options of each other", async () => {
  class Mine extends Event {
    #secret = "still works";
    async validate(p: any, next: Function) { await wait(p.id % 3); seen.push(["validate", p.id, (this.options as any).id]); next(); }
    async fire(p: any) { await wait(p.id % 5); seen.push(["fire", p.id, (this.options as any).id]); expect(this.#secret).toBe("still works"); }
  }
  hooks.before = async function (this: any, p: any) { await wait(p.id % 2); seen.push(["before", p.id, this.options.id]); };
  hooks.after = async function (this: any, p: any) { await wait(p.id % 4); seen.push(["after", p.id, this.options.id]); };
  const observer = await make(new Mine());
  const heard: number[] = [];
  observer.when("mine", async (_: unknown, p: any) => { heard.push(p.id); });
  await Promise.all(Array.from({ length: 100 }, (_, id) => observer.emit("mine", { id })));
  expect(seen).toHaveLength(400);
  expect(seen.filter(([, own, got]) => own !== got)).toEqual([]);
  expect(heard.sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, id) => id));
});

test("await emit() waits for fire(), listeners and afterEmit, when validate only calls next()", async () => {
  const done: string[] = [];
  hooks.after = async () => { await wait(20); done.push("after"); };
  const observer = await make(new (class extends Event {
    async validate(_: any, next: Function) { next(); }
    async fire() { await wait(20); done.push("fire"); }
  })());
  observer.when("mine", async () => { await wait(20); done.push("listener"); });
  await observer.emit("mine", {});
  expect(done).toEqual(["fire", "listener", "after"]);
});

test("without next(), nothing runs", async () => {
  const fire = vi.fn();
  await (await make(new (class extends Event { async validate() {} fire = fire; })())).emit("mine", {});
  expect(fire).not.toHaveBeenCalled();
});

test("an event can have its own beforeEmit and afterEmit", async () => {
  const done: string[] = [];
  await (await make(new (class extends Event {
    async validate(_: any, next: Function) { next(); }
    async beforeEmit() { done.push("before"); }
    async fire() { done.push("fire"); }
    async afterEmit() { done.push("after"); }
  })())).emit("mine", {});
  expect(done).toEqual(["before", "fire", "after"]);
  expect(errors).toEqual([]);
});

describe("an error is logged with the name of the event, and emit does not fail", () => {
  const fail = () => { throw new Error("oh no"); };
  const cases: Record<string, any> = {
    validate: { validate: fail, fire() {} },
    "fire, with plain next()": { async validate(_: any, next: Function) { next(); }, async fire() { await wait(1); fail(); } },
    "fire, with await next()": { async validate(_: any, next: Function) { await next(); }, fire: fail },
    afterEmit: { async validate(_: any, next: Function) { next(); }, fire() {}, afterEmit: fail },
  };
  for (const [name, methods] of Object.entries(cases))
    test(name, async () => {
      await expect((await make(Object.assign(new Event(), methods))).emit("mine", {})).resolves.toBeUndefined();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/"mine"[^]*oh no/);
    });

  test("a listener", async () => {
    const observer = await make(Object.assign(new Event(), { async validate(_: any, next: Function) { next(); }, fire() {} }));
    observer.when("mine", fail);
    await observer.emit("mine", {});
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/"mine"[^]*oh no/);
  });
});
