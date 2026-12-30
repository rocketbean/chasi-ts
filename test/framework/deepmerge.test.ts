import { describe, it, expect, afterEach, beforeAll } from "vitest";

/**
 * The default export of helper.ts is a promise. __deepMerge is assigned after
 * an await in there, so the tests have to wait for it.
 */
import ready from "../../src/package/helper.ts";

/**
 * __deepMerge prototype pollution.
 *
 * How it happened, before the fix:
 *
 *   1. JSON.parse('{"__proto__": {...}}') makes a real own key "__proto__".
 *   2. target["__proto__"] is Object.prototype, which is an object, so the
 *      merge went into it and changed every object in the app.
 *
 * What stops it is the check that skips this name. Object.keys() alone does not:
 * the key is the source's own, so Object.keys() returns it. Do not remove the check.
 *
 * `constructor` did not pollute, because isObject() is false for functions. It and
 * `prototype` are skipped as extra safety.
 */
describe("__deepMerge", () => {
  beforeAll(async () => {
    await ready;
  });

  afterEach(() => {
    // A polluted prototype leaks into every later test in the file, so clean up
    // even when an assertion fails.
    delete (Object.prototype as any).polluted;
    delete (Object.prototype as any).evil;
  });

  it("does not pollute Object.prototype via __proto__", () => {
    const source = JSON.parse('{"__proto__": {"polluted": true}}');

    global.__deepMerge({}, source);

    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted")).toBe(false);
  });

  it("does not pollute via constructor.prototype", () => {
    const source = JSON.parse('{"constructor": {"prototype": {"evil": true}}}');

    global.__deepMerge({}, source);

    expect(({} as any).evil).toBeUndefined();
    expect((Object.prototype as any).evil).toBeUndefined();
  });

  it("still merges ordinary nested objects", () => {
    // Guards against the fix rejecting too much.
    const target: any = { a: 1, nested: { keep: 1 } };
    global.__deepMerge(target, { b: 2, nested: { add: 2 } });

    expect(target).toEqual({ a: 1, b: 2, nested: { keep: 1, add: 2 } });
  });

  it("ignores inherited keys, so a prototype-level key cannot reach target", () => {
    const parent = { inherited: "x" };
    const source = Object.create(parent) as any;
    source.own = 1;

    const target: any = { own: 0 };
    global.__deepMerge(target, source);

    expect(target.inherited).toBeUndefined();
  });

  it("does not pollute from a deeper level", () => {
    const source = JSON.parse('{"a": {"b": {"__proto__": {"polluted": true}}}}');

    const target: any = global.__deepMerge({ a: { b: { keep: 1 } } }, source);

    expect(({} as any).polluted).toBeUndefined();
    expect(target.a.b.polluted).toBeUndefined();
    expect(target).toEqual({ a: { b: { keep: 1 } } });
  });

  it.each([0, "", false, null, 5, "text", true, [[1]]])("an object replaces %j, because the later source wins", (old) => {
    expect(global.__deepMerge({ x: old }, { x: { y: 1 } })).toEqual({ x: { y: 1 } });
  });

  it("later sources win over earlier ones, also with 0, empty text and false", () => {
    expect(global.__deepMerge({ a: 1, b: "x", c: true, d: { e: 1 } }, { a: 2 }, { a: 0, b: "", c: false, d: null } as any)).toEqual({ a: 0, b: "", c: false, d: null });
  });

  it("does not change the sources", () => {
    const first = { x: { a: 1 } };
    global.__deepMerge({}, first, { x: { b: 2 } } as any);

    expect(first).toEqual({ x: { a: 1 } });
  });

  it("replaces an array with an array rather than merging index by index", () => {
    // isObject() excludes arrays, so this is the leaf branch. If that predicate
    // ever widens to accept arrays, Object.assign would add named properties to
    // the target array instead of replacing it.
    expect(global.__deepMerge({ x: [1, 2, 3] }, { x: [9] } as any)).toEqual({ x: [9] });
  });

  it("drops the denied keys instead of merging them", () => {
    // Documents a real trade-off: the denylist is by name, so a config that
    // legitimately carries a `constructor` or `prototype` key loses that key.
    // Better than pollution, but it is data loss and should stay deliberate.
    const target: any = { keep: 1 };
    global.__deepMerge(target, { constructor: { a: 1 }, prototype: { b: 2 }, keep: 3 } as any);

    expect(target).toEqual({ keep: 3 });
  });
});
