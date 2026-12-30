import Cluster from "cluster";
import Base from "../../Base.js";
import SessionWriter from "./writers/FileWriter.js";
import ServiceCluster from "./ServiceCluster.js";
import horizon from "../../statics/horizon/config.js";
import Writer from "../../Logger/types/Writer.js";
import { v4 as uuidv4 } from "uuid";
import { Handler } from "../../Handler.js";
import { Iobject } from "./../Interfaces.js";
import PipeHandler from "./PipeHandler.js";
import Logger from "../../Logger/index.js";
import SessionStorage from "./Storage.js";
import { started } from "./Start.js";
import { checkAuthKeys } from "../Server/AuthKey.js";

export default class Session {
  public id = uuidv4();
  public static _conf;
  public writer: SessionWriter;
  public nodeVer: number;

  static nodeVer = Number(process.version.match(/^v(\d+\.\d+)/)[1]);

  constructor(public config: Iobject) {
    this.config = config;
  }

  private $app: Handler;

  attachApp($app: Handler) {
    this.$app = $app;
  }

  /**
   * checking [node version]
   * to return [isMaster] || [isPrimary] property
   **/
  static checkMainThread(): Function | boolean {
    if (Session.nodeVer < 16) return Cluster.isMaster;
    else return Cluster.isPrimary;
  }

  static async createHandler(
    session: Session,
    config: Iobject,
    pipe?: PipeHandler,
  ) {
    let $app = await Handler.init(config, pipe);
    session.attachApp($app);
    return $app;
  }

  static getConfig(conf: string) {
    return Session._conf[conf];
  }

  static async validates(config) {
    if (!config?.compiler?.enabled) return;
    // Use a wrapper so the second "subject" arg isn't misread as a buffer encoding.
    Writer.log = (msg: any) => process.stdout.write(String(msg));
  }

  static async beforeSessionHook(config: Iobject) {
    if (Session.checkMainThread()) {
      Session._conf = { ...config };
      // Build/headless mode skips the pre-app hook (e.g. the Vite compiler) —
      // artifacts come from provider build() hooks and the process never serves.
      if (globalThis.__chasiBuild) return;
      await config.server.hooks.beforeApp(Session.getConfig);
    }
  }

  static async initialize(config: Iobject) {
    config = <Iobject>Base.mergeObjects(horizon, config);
    // Register the developer's Logger write-method bindings (container config)
    // before boot logging begins, so they fire on every Logger.log/info/warn/error.
    Logger.setBindings(config.container?.LoggerBindings);
    // Before the project's own hook and before any worker, so that a bad key stops everything once.
    // A build never answers requests, so it does not need the key. Workers were checked by the main process.
    const warnings = !globalThis.__chasiBuild && Session.checkMainThread() ? checkAuthKeys(config) : [];
    // Build/headless mode is always single-process — force clustering off so the
    // registry + provider build() hooks run once in this process, then it exits.
    if (globalThis.__chasiBuild) config.server.serviceCluster.enabled = false;
    await Session.beforeSessionHook(config);
    if (!config.server?.serviceCluster?.enabled) await Session.validates(config);
    let session = new Session(config);
    let cluster = new ServiceCluster(session);
    await cluster.createStorage();
    Writer.log = cluster.storage.write.bind(cluster.storage);
    // Build mode: write straight to stdout (no cluster storage aggregation), so
    // the provider build() output the Writer gate lets through actually prints
    // and isn't truncated by the process.exit(0) at the end of the build.
    if (globalThis.__chasiBuild)
      Writer.log = (msg: any) => process.stdout.write(String(msg));
    warnings.forEach((w) => Logger.init().warn(w)); // earlier than this the log would lose them
    if (config.server.serviceCluster.enabled) {
      global.Logger = Logger.init()
      if (Session.checkMainThread()) {
        await cluster.createCluster();
        started();
        SessionStorage.state = 1; // set storage on ready state, for logging
      } else {
        const pipe = new PipeHandler(); // only a worker has these two pipes
        await cluster.storage.setPipe(pipe);
        return await Session.createHandler(session, config, pipe);
      }
    } else {
      return await Session.createHandler(session, config);
    }
  }
}
