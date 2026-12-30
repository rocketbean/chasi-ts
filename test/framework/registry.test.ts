import { expect, test, vi } from "vitest";

/** CHA-6: which controller a route gets, whatever loads first. */
const writer = new Proxy({}, { get: () => () => {} });
vi.stubGlobal("Logger", { writer: () => writer, writers: new Proxy({}, { get: () => writer }), error: () => {}, log: () => {} });
const { default: Registry } = await import("../../src/package/framework/Router/Registry");
const { default: Router } = await import("../../src/package/framework/Router/Router");

const pick = (names: string[], wanted: string) => {
  Router.Controllers = Object.fromEntries(names.map((n) => [`container/controllers/${n}`, { instance: { index: () => n } }]));
  const ep: any = { controller: wanted, method: "index", path: "/x", property: { controller: `${wanted}@index`, method: "get" } };
  new Registry({ ControllerDir: ["container/controllers/v1", "container/controllers/v2"] } as any).bindMethods(ep);
  return ep.$method();
};
const ALL = ["v1/UserController", "v1/UserControllerOld", "v2/UserController2", "v2/Shop"];

test("the exact name wins in every loading order", () => {
  for (const names of [ALL, [...ALL].reverse()]) {
    expect(pick(names, "UserController")).toBe("v1/UserController");
    expect(pick(names, "usercontroller")).toBe("v1/UserController");
    expect(pick(names, "v1/UserController")).toBe("v1/UserController");
    expect(pick(names, "Shop")).toBe("v2/Shop");
    // only part of the name fits in v1, all of it in v2
    expect(pick([...names, "v1/ShopOld"], "Shop")).toBe("v2/Shop");
  }
});

test("a part of one name still works, and a part of several does not", () => {
  expect(pick(["v1/UserController"], "User")).toBe("v1/UserController");
  expect(() => pick(ALL, "User")).toThrow(/v1\/UserController\n[^]*v1\/UserControllerOld/);
  expect(() => pick(ALL, "Nobody")).toThrow(/"Nobody"/);
});
