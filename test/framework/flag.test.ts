import { afterEach, expect, test, vi } from "vitest";
import { flag } from "../../src/package/flag";

/** CHA-11: `CLUSTER=false` turned clustering on, because the text "false" counts as true. */
afterEach(() => vi.restoreAllMocks());

test.each(["true", "1", "yes", "on", "TRUE", " Yes ", "On"])("%j is on", (v) => expect(flag(v, false, "A")).toBe(true));
test.each(["false", "0", "no", "off", "", "  ", "FALSE", " No ", "Off"])("%j is off", (v) => expect(flag(v, true, "A")).toBe(false));

test("a missing setting uses its default", () => {
  expect([flag(undefined, true, "A"), flag(undefined, false, "A")]).toEqual([true, false]);
});

test("an unknown word uses the default, and warns once", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect([flag("maybe", true, "B"), flag("maybe", false, "B")]).toEqual([true, false]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toMatch(/B.*maybe/);
});
