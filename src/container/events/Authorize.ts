import Event, { EventInterface } from "../../package/Observer/Event.js";

export default class Authorize extends Event implements EventInterface {
  /**
   *
   * @param {params} recieves the Event parameters
   * declared when the event is emitted
   * @param {next} [DO NOT FORGET TO CALL]
   * next when validated
   */
  async validate(params, next) {
    next(); // `await emit()` waits for fire(), with or without await here
  }

  /**
   * called when the event  is emitted
   * all through out the Chasi Instance
   * @param {params}
   * contains the property that have
   * been passed on emit.
   */
  async fire(params) {}
}
