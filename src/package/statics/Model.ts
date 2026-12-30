import mongoose, { Schema } from "mongoose";
import Models from "../framework/Database/Models.js";

export default class Model extends Models {
  /**
   * Registers a Mongoose schema against a named MongoDB connection.
   * Returns a Mongoose Model bound to that connection's live socket.
   *
   * @param name       Schema / collection name
   * @param schema     Mongoose Schema object
   * @param connection Connection key from config/database.ts (default: "_")
   */
  static connect<T = {}, K = {}>(
    name: string,
    schema: Schema<T, K>,
    connection: string = "_"
  ): mongoose.Model<T, K> {
    if (!Model.$databases) return Model.later(name, () => Model.connect<T, K>(name, schema, connection));
    try {
      if (Model.$databases[connection].config.driver === "mongodb") {
        if (Model.$databases[connection]?.connection) {
          return Model.$databases[connection]?.connection?.model(
            name,
            schema
          ) as mongoose.Model<T, K>;
        }
      }
    } catch (e) {
      Logger.log(`Model[${name}] unable to connect to Con[${connection}]`);
      Logger.log(e);
    }
  }

  /**
   * Events and service providers load before the databases connect. A model that they import is a stand-in,
   * which makes the real model on its first use.
   */
  private static later(name: string, make: () => any): any {
    let real: any;
    const model = () => {
      if (!real && Model.$databases) real = make();
      if (!real) throw new Error(`The model "${name}" can't be used yet, because its database is not connected.`);
      return real;
    };
    const standIn = new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "modelName") return name;
        if (prop === "then") return undefined; // so that an async function can return it
        return model()[prop];
      },
      set: (_t, prop, value) => Reflect.set(model(), prop, value),
      has: (_t, prop) => prop in model(),
      construct: (_t, args, by) => Reflect.construct(model(), args, by === standIn ? model() : by),
    });
    return standIn;
  }

  /**
   * Returns the live Drizzle query client for a named connection.
   * Use this inside a model or controller to run Drizzle queries:
   *
   *   const db = Model.drizzle("myPgConn");
   *   const rows = await db.select().from(users);
   *
   * Schema tables are also accessible via this.models.connectionName.tableName.
   *
   * @param connection Connection key from config/database.ts (default: "_")
   */
  static drizzle(connection: string = "_"): any {
    const driver = Model.$databases[connection];
    if (!driver) {
      throw new Error(`[Drizzle] No connection found for "${connection}".`);
    }
    if (driver.driverName !== "drizzle") {
      throw new Error(
        `[Drizzle] Connection "${connection}" uses driver "${driver.driverName}", not "drizzle".`
      );
    }
    return driver.connection;
  }

  /**
   * Returns the live Prisma client for a named connection.
   *
   *   const db = Model.prisma("mysql");
   *   const rows = await db.user.findMany();
   *
   * @param connection Connection key from config/database.ts (default: "_")
   */
  static prisma(connection: string = "_"): any {
    const driver = Model.$databases[connection];
    if (!driver) {
      throw new Error(`[Prisma] No connection found for "${connection}".`);
    }
    if (driver.driverName !== "prisma") {
      throw new Error(
        `[Prisma] Connection "${connection}" uses driver "${driver.driverName}", not "prisma".`
      );
    }
    return driver.connection;
  }
}
