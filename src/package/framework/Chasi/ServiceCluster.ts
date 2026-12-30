import fs from "fs";
import { serviceClusterConfig } from "../Interfaces.js";
import Session from "./Session.js";
import cluster, { Worker as ClusterWorker } from "cluster";
import Storage from "./Storage.js";
import Pipeline from "./Pipeline.js"
import StreamBucket from "./StreamBucket.js";
import { PIPE_DELIM } from "./PipeHandler.js";
import { START_FAILED } from "./Start.js";
export type ServicePipeProp = {
  service: string;
  action: string;
  transmit: unknown;
}

export default class ServiceCluster {
  static nodeVer = Number(process.version.match(/^v(\d+\.\d+)/)[1]);

  public config: serviceClusterConfig;
  public storage: Storage;
  public pids: string[] = [];
  public ids: string[] = [];
  public workers: ClusterWorker[] = [];
  private leadWorkerId: number | null = null;
  private shuttingDown = false;
  // cluster.fork(env) expects a flat key/value object — nesting an "env" key
  // inside it would stringify to "[object Object]" in the worker's process.env.
  private forkOpts: Record<string, string> = {
    FORCE_COLOR: "3",
  };

  constructor(public $session: Session) {
    this.$session = $session;
    this.config = $session.config.server.serviceCluster;
  }

  /**
   * Stores Cluster
   * information.
   */
  get ClusterData() {
    return {
      threads: this.config.workers,
      pids: this.pids,
      ids: this.ids,
      process: process.pid,
      scheduling: this.config.schedulingPolicy,
    };
  }

  getMethods = (obj: object): string[] =>
    Object.getOwnPropertyNames(obj).filter((item) => typeof (obj as Record<string, unknown>)[item] === "function");

  /**
   * returns process
   * performance
   */
  get ClusterPerf() {
    return {
      cpuAvg: process.cpuUsage(),
      mem: process.memoryUsage(),
    };
  }

  /**
   * creating general purpose
   * app SessionStorage.
   * pointed to the lead
   * thread. as only one of the
   * threads app instance will be logged
   * except for [exceptions] and [logs]
   */
  async createStorage() {
    this.storage = new Storage(this.config);
    return;
  }

  /**
   * writing cluster data
   * after specifying the lead
   * thread.
   */
  setPrimeSession(_process: string | number, _pids?: string[]): void {
  }

  /**
   * configure primary thread
   * assign SchedulingPolicy
   * assign settings from
   * './config/server:[serviceCluster][settings]'
   */
  setupPrimaryThread() {
    cluster.schedulingPolicy =
      this.config.schedulingPolicy == 1 ? cluster.SCHED_NONE : cluster.SCHED_RR;
      cluster.setupPrimary({
        ...this.config.settings,
        silent: true,
        stdio: [null, null, null, "pipe", "pipe", "ipc"],
      });
  }

  /**
   * Wrap a payload in the shared frame delimiters so the worker's PipeHandler
   * can reassemble it across stream chunk boundaries. Without framing, coalesced
   * or split writes break JSON.parse on the worker and the message is dropped.
   */
  private frame(payload: string): string {
    return PIPE_DELIM.start + payload + PIPE_DELIM.end;
  }

  async broadcast(message: string): Promise<void> {
    const framed = this.frame(message);
    await Promise.all(this.workers.map(async (worker: ClusterWorker) => {
      await (worker.process.stdio[4] as NodeJS.WritableStream).write(framed);
    }));
  }

  async setMessagingProto(worker: ClusterWorker): Promise<void> {
    const pl = new Pipeline();
    const streamBucket: StreamBucket = new StreamBucket(worker, this.consumeStream.bind(this));
    pl.setEncoding("utf8"); // a letter such as é can be split over two chunks
    pl.on("data", (chunk: string) => {
      streamBucket.appendStreamData(chunk);
    });
    (worker.process.stdio[3] as NodeJS.ReadableStream).pipe(pl);
  }

  async consumeStream(worker: ClusterWorker, chunk: string): Promise<string | void> {
    try {
      const _prop: Record<string, unknown> = JSON.parse(chunk);
      const action = _prop.action as string;

      if (action.includes("getTty")) {
        const { columns, rows } = process.stdout;
        (worker.process.stdio[4] as NodeJS.WritableStream).write(
          this.frame(JSON.stringify({ action, transmit: { columns, rows } })),
        );
      }

      if (cluster.isPrimary) {
        if (action.includes("getClusterData")) {
          this.storage.setClusterData(this.ClusterData);
        }
        if (action.includes("logData")) {
          const transmit = _prop.transmit as Record<string, unknown>;
          const worker  = _prop.worker as { pid: number; id: number };
          const target  = (transmit.target as string) || "logs";
          const msg     = String(transmit.message);
          // Structured sections (boot, database, routeRegistry, services…) already
          // carry visual formatting baked in — prepending a raw text prefix breaks
          // their padding. Only tag exceptions so the originating worker is clear.
          const entry = target === "exceptions" ? `[w${worker.id}:${worker.pid}] ${msg}` : msg;
          this.storage.write(entry, target);
        }
        if (action.includes("server::ready")) {
          const worker = _prop.worker as Record<string, unknown>;
          const transmit = _prop.transmit as Record<string, unknown>;
          if (transmit?.port != null) {
            process.env.ServerPort = String(transmit.port);
          }
          this.storage.write(`Worker ${worker.id}  pid ${worker.pid}  ready\n`, "workers");
        }
      }

      if (action.includes("service:")) {
        await this.handleServiceActions(worker, _prop as unknown as ServicePipeProp);
      }
      if (action.includes("websock")) {
        await this.handleSocketActions(worker, _prop);
      }
      if (action.includes("clearAll")) {
        console.clear();
      }

      return chunk;
    } catch (e: unknown) {
      this.storage.write(`[consumeStream] ${String(e)}`, "exceptions");
    }
  }

  async handleServiceActions(_worker: ClusterWorker, _prop: ServicePipeProp): Promise<void> {
    setTimeout(async () => {
      try {
        await this.broadcast(
          JSON.stringify({
            service: _prop.service,
            action: `service:${_prop.service}`,
            transmit: _prop,
          }),
        );
      } catch (e: unknown) {
        this.storage.write(`[handleServiceActions] ${String(e)}`, "exceptions");
      }
    }, 20);
  }

  async handleSocketActions(worker: ClusterWorker, _prop: Record<string, unknown>): Promise<void> {
    try {
      const action = _prop.action as string;
      if (action.includes("event")) {
        // Exclude the originating worker — it already fired the event locally.
        // Broadcasting back to it would cause every event handler to run twice.
        const others = this.workers.filter((w) => w.id !== worker.id);
        const framed = this.frame(JSON.stringify({ action: "socket:fire", transmit: _prop }));
        await Promise.all(
          others.map((w) =>
            (w.process.stdio[4] as NodeJS.WritableStream).write(framed)
          )
        );
      } else {
        await this.broadcast(JSON.stringify({ action, transmit: _prop }));
      }
    } catch (e: unknown) {
      this.storage.write(`[handleSocketActions] ${String(e)}`, "exceptions");
    }
  }

  /**
   * cluster forking process
   * invokes after configuring
   * cluster settings
   */
  async createCluster(): Promise<number> {
    return new Promise<number>((res, rej) => {
      try {
        this.setupPrimaryThread();
        // Set TERM_COLS on the primary's process.env so every forked worker
        // inherits the correct terminal width (workers have no TTY themselves).
        process.env.TERM_COLS = String(process.stdout.columns || 100);
        // Each worker adds one listener per event to these two, and takes it away when it ends.
        for (const out of [process.stdout, process.stderr]) out.setMaxListeners(out.getMaxListeners() + this.config.workers);
        for (let i = 0; i < this.config.workers; i++) {
          process.env["lead"] = "0";
          if (i === 0) process.env["lead"] = "1";
          cluster.fork(this.forkOpts);
        }

        cluster.on("fork", (worker: ClusterWorker) => {
          // Both must be read: a worker stops for good when the pipe is full.
          (worker.process.stdout as NodeJS.ReadableStream).pipe(process.stdout);
          (worker.process.stderr as NodeJS.ReadableStream).pipe(process.stderr);
          this.setMessagingProto(worker);
          this.workers.push(worker);
          this.pids.push(`${worker.process.pid}`);
          this.ids.push(`${worker.id}`);
          // First worker forked becomes the lead.
          if (this.leadWorkerId === null) this.leadWorkerId = worker.id;
        });
        // Workers that listened at least once. As long as there is none, a worker that fails means that the app can't start.
        const listened = new Set<number>();
        cluster.on("listening", (worker: ClusterWorker) => listened.add(worker.id));
        const giveUp = () => {
          if (this.shuttingDown) return;
          this.shuttingDown = true;
          this.storage.destroy();
          for (const worker of this.workers) {
            try { worker.process.kill("SIGKILL"); } catch { /* already gone */ }
          }
          fs.writeSync(process.stderr.fd, "Chasi did not start, because a worker could not start.\n");
          process.exitCode = 1;
          setTimeout(() => process.exit(1), 200);
        };
        cluster.on("exit", (deadWorker: ClusterWorker, code: number | null) => {
          this.workers = this.workers.filter((w) => w.id !== deadWorker.id);
          this.pids = this.pids.filter((p) => p !== `${deadWorker.process.pid}`);
          this.ids = this.ids.filter((id) => id !== `${deadWorker.id}`);
          // During shutdown an exiting worker must NOT be replaced — otherwise
          // the re-fork keeps rebinding the port and the runtime never stops.
          if (this.shuttingDown) return;
          if (code && !listened.size) return giveUp();
          // Restore the correct lead flag before re-forking so the replacement
          // worker inherits the same role as the one that crashed.
          const lead = deadWorker.id === this.leadWorkerId;
          const replace = () => {
            if (this.shuttingDown) return;
            process.env["lead"] = lead ? "1" : "0";
            const newWorker = cluster.fork(this.forkOpts);
            if (lead) this.leadWorkerId = newWorker.id;
          };
          // a replacement that can't start is tried again, but not as fast as the computer can
          if (code && !listened.has(deadWorker.id)) setTimeout(replace, 1000);
          else replace();
        });

        const shutdown = () => {
          if (this.shuttingDown) return; // idempotent (SIGINT + SIGTERM)
          this.shuttingDown = true;      // stop on("exit") from re-forking
          this.storage.destroy();
          for (const worker of this.workers) {
            try { worker.disconnect(); } catch { /* already gone */ }
          }
          // Force-kill any worker still holding its port after a drain window,
          // then exit so the primary never lingers or orphans workers.
          setTimeout(() => {
            for (const worker of this.workers) {
              try { worker.process.kill("SIGKILL"); } catch { /* already gone */ }
            }
            process.exit(0);
          }, 5000).unref();
        };
        process.once("SIGTERM", shutdown);
        process.once("SIGINT", shutdown);
        cluster.on("message", (worker: ClusterWorker, message: unknown) => {
          if (message !== START_FAILED) return;
          if (!listened.size) return giveUp();
          // On Windows a worker can't end while it still reads from this pipe, so it would never be replaced.
          (worker.process.stdio[4] as unknown as { destroy(): void }).destroy();
        });
        res(1);
      } catch (e: unknown) {
        console.log(e);
        rej(e);
        process.exit(1);
      }
    });
  }
}
