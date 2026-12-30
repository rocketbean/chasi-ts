import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const STRONG = "0123456789abcdef".repeat(4);

/** The compiled app in a folder of its own, started as its own process, the way a server is. */
export class Compiled {
  dir = "";
  constructor(private port: string) {}

  make() {
    // no .env in here, so nothing on this computer changes the result
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "chasi-app-"));
    spawnSync(process.execPath, [path.join(ROOT, "node_modules/typescript/bin/tsc"), "--outDir", path.join(this.dir, "dist")], { cwd: ROOT, encoding: "utf8" });
    fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(this.dir, "node_modules"), "junction");
    fs.cpSync(path.join(ROOT, "src/container/html"), path.join(this.dir, "src/container/html"), { recursive: true }); // copied to dist at the start
    fs.copyFileSync(path.join(ROOT, "package.json"), path.join(this.dir, "package.json"));
    // these tests need no database, so they should not wait for one
    const config = path.join(this.dir, "dist/config/database.js");
    fs.writeFileSync(config, fs.readFileSync(config, "utf8").replaceAll("serverSelectionTimeoutMS: 5000", "serverSelectionTimeoutMS: 200"));
  }

  remove() {
    fs.unlinkSync(path.join(this.dir, "node_modules")); // only the link
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  /** The settings for a start. Without a key when it is null. */
  env(oauthkey: string | null = STRONG, more: Record<string, string> = {}): Record<string, string | undefined> {
    const own = { NODE_ENV: "", CHASI_COMPILER: "false", APISPEC_ENABLED: "false", SDKBUILDER_ENABLED: "false", CLUSTER: "", environment: "local", ServerPort: this.port, dbConStringDev: "mongodb://127.0.0.1:1/", dbConStringTest: "mongodb://127.0.0.1:1/", Log_Level: "2", ...more, ...(oauthkey === null ? {} : { oauthkey }) };
    // Windows ignores capitals in these names, so an OAUTHKEY from outside would win
    const names = [...Object.keys(own), "oauthkey"].map((n) => n.toLowerCase());
    return { ...Object.fromEntries(Object.entries(process.env).filter(([n]) => !names.includes(n.toLowerCase()))), ...own };
  }

  /** Starts it and waits. "started" means that it was still running when the time was over. */
  boot(oauthkey: string | null = STRONG, more: Record<string, string> = {}, file = "server.js") {
    const p = spawnSync(process.execPath, [path.join(this.dir, "dist", file)], { cwd: this.dir, env: this.env(oauthkey, more), encoding: "utf8", timeout: 9000, killSignal: "SIGKILL" });
    return { started: p.error !== undefined, code: p.status, out: `${p.stdout}${p.stderr}` };
  }

  /** Changes a compiled file. Gives back the old text. */
  edit(file: string, change: (text: string) => string): string {
    const at = path.join(this.dir, "dist", file);
    const text = fs.readFileSync(at, "utf8");
    const changed = change(text);
    if (changed === text) throw new Error(`Nothing changed in ${file}`);
    fs.writeFileSync(at, changed);
    return text;
  }

  /** Changes a compiled file during one call. */
  with<T>(file: string, change: (text: string) => string, run: () => T): T {
    const text = this.edit(file, change);
    try {
      return run();
    } finally {
      fs.writeFileSync(path.join(this.dir, "dist", file), text);
    }
  }
}
