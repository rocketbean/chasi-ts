import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Compiled } from "./compiled";

const WEB = path.join(process.cwd(), "src/container/html/web");

/** CHA-24: Windows ignores capitals in file names, Linux does not. */
describe("the imports of the front end", () => {
  /** Whether each part of the path is written exactly like this on the disk. */
  const exact = (file: string) => {
    const parts = path.relative(WEB, file).split(path.sep);
    return parts.every((name, i) => {
      const folder = path.join(WEB, ...parts.slice(0, i));
      return fs.existsSync(folder) && fs.statSync(folder).isDirectory() && fs.readdirSync(folder).includes(name);
    });
  };
  const wrong = () => {
    const found: string[] = [];
    for (const name of fs.readdirSync(WEB, { recursive: true, encoding: "utf8" })) {
      if (!/\.(js|ts|vue|html)$/.test(name) || /(^|[\\/])(\.out|node_modules|assets)[\\/]/.test(name)) continue;
      const file = path.join(WEB, name);
      // without comments and code samples
      const text = fs.readFileSync(file, "utf8").replace(/`[^`]*`|<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      for (const [, from] of text.matchAll(/(?:^\s*import\s+(?:[\w*{}\s,$]+\s+from\s+)?|\bimport\(\s*|^\s*\}\s*from\s+|\bsrc=)["']((?:\.{1,2}|@|\/src)\/[^"'?$]+)["']/gm)) {
        const at = from.startsWith("@") ? path.join(WEB, "src", from.slice(1)) : from.startsWith("/") ? path.join(WEB, from) : path.resolve(path.dirname(file), from);
        if (![at, ...[".vue", ".js", ".ts", ".css"].map((end) => at + end), path.join(at, "index.js")].some(exact)) found.push(`${name}: ${from}`);
      }
    }
    return found;
  };

  test("are written exactly like the files, also the capitals", () => {
    expect(wrong()).toEqual([]);
  });
});

/** CHA-25: a front end that cannot be built must not look like a success. */
describe("a front end that cannot be built", () => {
  const app = new Compiled("3051");
  const main = () => path.join(app.dir, "src/container/html/web/src/main.js");
  const on = { CHASI_COMPILER: "true" };
  let good = "";

  beforeAll(() => {
    app.make();
    good = fs.readFileSync(main(), "utf8");
  }, 120_000);
  afterAll(() => app.remove());

  const broken = (run: () => ReturnType<Compiled["boot"]>) => {
    fs.writeFileSync(main(), `import "./not-there.js";\n${good}`);
    try {
      const r = run();
      expect(r.started, r.out).toBe(false);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("not-there.js");
    } finally {
      fs.writeFileSync(main(), good);
    }
  };

  test("stops npm run build with code 1", () => {
    // npm run build copies the files itself, before it starts build.js
    broken(() => {
      fs.cpSync(path.join(app.dir, "src/container/html"), path.join(app.dir, "dist/container/html"), { recursive: true });
      return app.boot(undefined, on, "build.js");
    });
  }, 30_000);

  test("stops the start with code 1", () => {
    broken(() => app.boot(undefined, on));
  }, 30_000);

  test("stops the start with code 1, also with workers", () => {
    broken(() => app.boot(undefined, { ...on, CLUSTER: "true", WORKERS: "2" }));
  }, 30_000);

  test("a good one builds with code 0, and starts", () => {
    fs.cpSync(path.join(app.dir, "src/container/html"), path.join(app.dir, "dist/container/html"), { recursive: true });
    const built = app.boot(undefined, on, "build.js");
    expect(built.code, built.out).toBe(0);
    const started = app.boot(undefined, on);
    expect(started.started, started.out).toBe(true);
  }, 60_000);
});
