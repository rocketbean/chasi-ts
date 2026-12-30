import "./package/helper.js";
import Base from "./package/Base.js";
import { Handler } from "./package/Handler.js";
import { failStart } from "./package/framework/Chasi/Start.js";
import Session from "./package/framework/Chasi/Session.js";

export default await (async(): Promise<Handler> => {
  try {
    return await Session.initialize(await Base.Ignition());
  } catch (e: unknown) {
    failStart(e);
    throw e;
  }
})();
