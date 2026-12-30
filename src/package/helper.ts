import env from "dotenv";
import Logger from "./Logger/index.js";
import ExceptionHandler from "./framework/ErrorHandler/index.js";
import path from "path";
import { fileURLToPath } from "url";
declare global {
  /**
   * used for getting
   * [env]vars
   */
  var checkout: Function;

  /***
   * pointing to Logger::class
   * "./Logger"
   */
  var Logger: Logger;

  /**
   * ChasiGlobal for
   * ErrorHandling as
   * the framework intend
   * to avoid unintentional
   * interferance of the process
   */
  var Caveat: ExceptionHandler;

  /**
   * BasePath
   * similar to default
   * ___location
   */
  var ___location: string;

  /**
   * BasePath for development[TS]
   * similar to default
   * ___location
   */
  var __devDirname: string;

  /**
   * this path just
   * ensures that the path
   * included can be used for
   * getting files
   */
  var __filepath: string;

  /**
   * server basepath
   */
  var __basepath: string;

  var __devFilepath: string;

  var __isTest: Function;

  /**
   * True when the app is booted in build/headless mode (via src/build.ts).
   * Read across the boot to force single-process, skip the compiler, run
   * provider build() hooks, and exit instead of listening.
   */
  var __chasiBuild: boolean;

  /**
   * True only while a provider's build() hook is executing (set by
   * Consumer.buildFromProviders). In build mode, chasi's own lifecycle logs are
   * silenced except during this window, so provider build output stays visible.
   */
  var __chasiBuildPhase: boolean;

  /**
   * the Chasi::configuration
   * path directory
   */
  var _configpath_: string;

  var __deepEqual: Function;

  var __deepMerge: <
    T extends { [key: string]: any },
    U extends { [key: string]: any }
  >(
    target: T,
    ...sources: U[]
  ) => (T & U) | T;

  var _getMethods: Function;

  var __getRandomStr: Function;

  var __getRandomNum: Function;

  var $app: any;
}

export default (async () => {
  env.config();
  var configPath = "config";
  global._configpath_ = configPath;

  global.__isTest = () => process.env["NODE_ENV"] === "test";
  global.checkout = (val: any, backup: any) => {
    if (val == undefined || val == null) return backup;
    else return val;
  };

  global.Logger = Logger.init();

  global.___location = path.join(
    path.normalize(fileURLToPath(import.meta.url)),
    "../../"
  );

  global.__devDirname = path.join(
    path.normalize(fileURLToPath(import.meta.url)),
    "../../../src"
  );

  global.__devFilepath = path.join(
    path.normalize(fileURLToPath(import.meta.url)),
    "../../"
  );

  global.__filepath = path.join(path.normalize(fileURLToPath(import.meta.url)), "../../");

  global._getMethods = (obj) => {
    return Object.getOwnPropertyNames(obj).filter((item) => item);
  };

  global.__getRandomStr = (length: number) => {
    let result = "";
    const characters =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const charactersLength = characters.length;
    let counter = 0;
    while (counter < length) {
      result += characters.charAt(Math.floor(Math.random() * charactersLength));
      counter += 1;
    }
    return result;
  };

  global.__getRandomNum = (min: number, max: number): number => {
    return Math.floor(Math.random() * (max - min + 1) + min);
  };

  global.Caveat = new ExceptionHandler();
  await ExceptionHandler.handleProcessError();

  /****
   * Default Property Accessors
   */
  global.__deepEqual = function (object1: Object, object2: Object) {
    const isObject = (object) => {
      return object != null && typeof object === "object";
    };
    const keys1 = Object.keys(object1);
    const keys2 = Object.keys(object2);
    if (keys1.length !== keys2.length) {
      return false;
    }
    for (const key of keys1) {
      const val1 = object1[key];
      const val2 = object2[key];
      const areObjects = isObject(val1) && isObject(val2);
      if (
        (areObjects && !__deepEqual(val1, val2)) ||
        (!areObjects && val1 !== val2)
      ) {
        return false;
      }
    }
    return true;
  };

  global.__deepMerge = function <
    T extends { [key: string]: any },
    U extends { [key: string]: any }
  >(target: T, ...sources: U[]): (T & U) | T {
    function isObject(item: object) {
      return item && typeof item === "object" && !Array.isArray(item);
    }
    if (!sources.length) return target;
    const source = sources.shift();

    if (isObject(target) && isObject(source)) {
      for (const key of Object.keys(source)) {
        // "__proto__" would lead to Object.prototype, which all objects share
        if (["__proto__", "constructor", "prototype"].includes(key)) continue;
        if (isObject(source[key])) {
          if (!isObject(target[key])) Object.assign(target, { [key]: {} });
          __deepMerge(target[key], source[key]);
        } else {
          Object.assign(target, { [key]: source[key] });
        }
      }
    }
    return __deepMerge(target, ...sources);
  };
})();
