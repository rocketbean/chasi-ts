import Controller from "./Controller.js";
import Endpoint from "./Endpoint.js";
import Group from "./Group.js";
import Router from "./Router.js";
import Base from "../../Base.js";
import { controllerMessage, unknownMiddlewareMessage } from "../../bootErrors.js";
import { RouterConfigInterface } from "Chasi/Router";
import Authentication from "../Server/Authentication.js";
export default class Registry extends Base {
  controllers: Controller[] = [];
  routes: Endpoint[] = [];
  middlewares: Function[] = [];

  constructor(public property: RouterConfigInterface) {
    super();
    this.property = property;
  }

  /***
   * collecting Controller resource
   * registered from RouteService Container
   */
  async loadControllers() {
    if (Array.isArray(this.property.ControllerDir)) {
      await Promise.all(
        this.property.ControllerDir.map(async (dir) => {
          await this.registerControllerDir(dir);
        }),
      );
    }
  }

  /***
   * fetch and invokes the [Controller]class
   * @param dir Controller directory
   */
  async registerControllerDir(dir: string) {
    let controllers = await this.NamespacedfetchFilesFromDir(dir);
    await Promise.all(
      Object.keys(controllers).map(async (key) => {
        let controller = new (controllers[key] as new () => Controller)();
        if (controller instanceof Controller) {
          await Router.registerController(key, controller);
        }
      }),
    );
  }

  /***
   * Registers an enpoint
   * • [Registry]instance
   * • assign authentication driver
   * @param endpoint
   */
  async register(endpoint: Endpoint) {
    if (
      !this.property.auth ||
      this.property.auth === null ||
      this.property.auth === ""
    )
      endpoint.useAuth = (_req, _res, next) => {
        next();
      };
    else {
      this.attachAuthToEndpoint(endpoint);
    }
    await this.routes.push(endpoint);
  }

  /***
   * validate and assigns
   * the Authentication[Driver][authorize] method
   * which should return a function
   * to be used as route[middleware]
   * @param endpoint Endpoint class instance
   */
  attachAuthToEndpoint(endpoint: Endpoint) {
    let driver = Authentication.$drivers[this.property.auth as string];
    if (!driver)
      Caveat.handle(`missing Authentication driver ${this.property.auth}`);
    endpoint.useAuth = driver.authorize(
      endpoint,
      this.property.AuthRouteExceptions,
    );
  }

  /***
   * expanding each routes [routes[]]
   * and consuming Group and Router Layers
   * aligning properties
   * [middleware][before][after][prefix]
   */
  async expand() {
    await Promise.all(
      this.routes.map(async (ep: Endpoint, _index: number) => {
        if (!ep.registered) {
          // An error in here stops the start: a route must not go live without its middleware or controller.
          await this.setRouterLayer(ep);
          await this.consumeRouteGroup(ep);
          this.constructEndpoint(ep);
          await this.bindMiddlewares(ep);
          this.bindMethods(ep);
          ep.path = ep.path.replace("//", "/");
          ep.uPath = ep.property.method + ep.path.replace("//", "/");
          this.pullDynamicRoute(ep);
          ep.registered = true;
        }
      }),
    );
  }

  pullDynamicRoute(ep: Endpoint) {
    if (ep.uPath.includes(":")) {
      ep.isDynamic = true;
      this.routes = this.routes.filter((e) => e.uPath !== ep.uPath);
      this.routes.push(ep);
    }
  }

  /***
   * Route consuming Router Layer
   */
  async setRouterLayer(ep: Endpoint) {
    this.constructRouterEp(ep);
    if ("before" in this.property) ep.pushBefore(this.property.before);
    if ("after" in this.property) ep.pushAfter(this.property.after);
    if (this.property.sdk) {
      const handlers = Array.isArray(this.property.sdk)
        ? this.property.sdk
        : [this.property.sdk];
      ep.pushSdkHandlers(handlers as any[]);
    }
  }

  /***
   * Bind Middlewares from
   * Route Container layer
   */
  async bindMiddlewares(ep: Endpoint): Promise<void> {
    if ("middleware" in this.property) {
      if (typeof this.property.middleware === "string") {
        this.property.middleware = [this.property.middleware];
      }
      this.property.middleware.forEach((mw: string) => ep.pushMiddleware(mw));
    }
    ep.middlewares.map((mw: string) => {
      if (!(mw in Router.Middlewares)) {
        throw new Error(unknownMiddlewareMessage(this.routeName(ep), mw, Object.keys(Router.Middlewares)));
      } else {
        if(!ep.excludeFromMw.includes(mw))
          ep.$middlewares.push(Router.Middlewares[mw])
      };
    });
  }

  /***
   * Route consuming Groups Layer
   *
   */
  async consumeRouteGroup(ep: Endpoint) {
    if (ep.groups.length > 0) {
      await Promise.all(
        ep.groups.map(async (group: Group) => {
          this.constructRoutePath(ep, group);
          this.constructMiddleware(ep, group);
          this.constructControllerPath(ep, group);
          this.constructBeforeFn(ep, group);
          this.constructAfterFn(ep, group);
          this.constructSdkHandlers(ep, group);
        }),
      );
    }
  }

  constructSdkHandlers(ep: Endpoint, group: Group) {
    if (!group.property.sdk) return;
    const handlers = Array.isArray(group.property.sdk)
      ? group.property.sdk
      : [group.property.sdk];
    ep.pushSdkHandlers(handlers as any[]);
  }

  /***
   * binding [Controller]class and method
   * connected to the [Endpoint]class
   * if the route is appointed to a controller
   * @param ep [Endpoint] class that handles the route
   */
  bindMethods(ep: Endpoint) {
    if (typeof ep.property.controller !== "string") return;
    const given = ep.controller ?? "";
    // Resolve a bare controller name within THIS router's own
    // ControllerDir(s) — not the global default — so a router that points
    // its ControllerDir at e.g. "container/controllers/v2" finds
    // v2/UserController without the caller hard-coding the "v2/" prefix.
    if (given && !given.includes("/")) ep.controller = this.resolveControllerDir(given);

    const { exact, partial } = given ? this.findControllers(ep.controller) : { exact: [], partial: [] };
    const found = exact.length ? exact : partial;
    if (found.length !== 1)
      throw new Error(controllerMessage(this.routeName(ep), given, found, Object.keys(Router.Controllers)));

    const { instance } = Router.Controllers[found[0]];
    if (typeof instance[ep.method] !== "function")
      throw new Error(`Chasi did not start: the route ${this.routeName(ep)} asks for the method "${ep.method}", which ${found[0]} does not have.`);
    ep.$controller = instance;
    ep.$method = instance[ep.method].bind(instance);
  }

  /***
   * Resolve a bare controller name against this router's own `ControllerDir(s)`
   * (the same dirs its controllers were registered from), so per-router
   * ControllerDir overrides actually take effect. Returns the first configured
   * dir that has a matching registered controller; falls back to the global
   * default dir when the router declares none / none match.
   * @param name bare controller name, e.g. "UserController"
   */
  resolveControllerDir(name: string): string {
    const configured = this.property.ControllerDir;
    const dirs = Array.isArray(configured)
      ? configured
      : configured
        ? [configured]
        : [];
    const candidates = dirs.map((dir) => ({ path: `${dir}/${name}`, ...this.findControllers(`${dir}/${name}`) }));
    // a controller with exactly this name wins, also when it is in a later dir
    const best = candidates.find((c) => c.exact.length) ?? candidates.find((c) => c.partial.length);
    if (best) return best.path;
    return `${Router.defaultControllerDir}/${name}`;
  }

  /** The controllers with exactly this name or path, and those whose path only contains it. */
  private findControllers(name: string): { exact: string[]; partial: string[] } {
    const wanted = name.toLowerCase();
    const keys = Object.keys(Router.Controllers);
    const plain = (key: string) => key.toLowerCase().replace(/\.[jt]s$/, "");
    return {
      exact: keys.filter((key) => plain(key) === wanted || plain(key).endsWith(`/${wanted}`)),
      partial: keys.filter((key) => plain(key).includes(wanted)),
    };
  }

  private routeName(ep: Endpoint): string {
    return `[${String(ep.property.method).toUpperCase()}] ${ep.path}`;
  }

  sanitizeRoute(str: string, _log: boolean = false) {
    let length = str.length;
    if (str[0] === "/") str = str.substring(1, str.length);
    if (str[length - 1] === "/") {
      str = str.slice(0, length - 1);
    }
    return str;
  }

  constructEndpoint(ep: Endpoint) {
    ep.property.endpoint = this.sanitizeRoute(ep.property.endpoint);
    ep.path += "/" + ep.property.endpoint;
    ep.path = "/" + ep.path.split("/").filter(p => p !== '').join('/')

  }

  constructRouterEp(ep: Endpoint) {
    this.property.prefix = this.sanitizeRoute(this.property.prefix);
    ep.path += "/" + this.property.prefix;
  }

  constructRoutePath(ep: Endpoint, group: Group) {
    this.sanitizeRoute(group.property.prefix, true),
      (group.property.prefix = this.sanitizeRoute(group.property.prefix));
    ep.path += "/" + group.property.prefix;

  }

  constructControllerPath(ep: Endpoint, group: Group) {
    if (group.property.controller != "") {
      let controllerPath = group.property.controller.split("@");
      if(controllerPath.length > 1) {
        if(!ep.controller) {
          ep.property.controller = `${controllerPath[1]}@${ep.property.controller}`;
          ep.controller = `${controllerPath[1]}`;
        }

      };
      ep.controller = controllerPath[0] + "/" + ep.controller;
    }
  }

  constructMiddleware(ep: Endpoint, group: Group) {
    if (typeof group.property.middleware === "string") {
      group.property.middleware = [group.property.middleware];
    }
    group.property.middleware.map((mw: string) => {
      ep.pushMiddleware(mw);
    });
  }

  constructBeforeFn(ep: Endpoint, group: Group) {
    ep.pushBefore(group.property.before);
  }

  constructAfterFn(ep: Endpoint, group: Group) {
    ep.pushAfter(group.property.after);
  }
}
