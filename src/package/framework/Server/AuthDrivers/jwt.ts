import { AuthDriver, Iobject } from "../../Interfaces.js";
import jwt from "jsonwebtoken";
import Models from "../../Database/Models.js";
import Endpoint from "../../Router/Endpoint.js";
import { Request, Response, NextFunction } from "express";
import { RouteExceptions } from "Chasi/Router";

/** The token itself is the problem. Anything else that goes wrong is a problem of the server. */
class InvalidToken extends Error {}

export default class JWTDriver implements AuthDriver {
  public authExceptions: RouteExceptions[] = [];
  public encryptionkey: string;

  constructor(public property: Iobject) {
    this.property = property;
    this.authExceptions = this.property.AuthRouteExceptions;
  }

  /** Gives back the user of a login token. Throws when the token is not valid, or when the user does not exist anymore. */
  async verify(token: string): Promise<any> {
    let _id: unknown;
    try {
      _id = (jwt.verify(token, this.property.key as string) as jwt.JwtPayload)._id;
    } catch (e: unknown) {
      throw new InvalidToken((e as Error).message);
    }
    if (!_id || typeof _id === "object") throw new InvalidToken("The token has no user.");
    const user = await Models.collection[this.property.model as string].findOne({ _id }).catch((e: Error) => {
      if (e.name === "CastError") return null; // not an id
      throw e;
    });
    if (!user) throw new InvalidToken("The user of this token does not exist.");
    return user;
  }

  authorize(ep: Endpoint, AuthRouteExceptions: RouteExceptions[]): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async (request: Request, response: Response, next: NextFunction) => {
      try {
        const checkException = AuthRouteExceptions.findIndex((obj) => {
          if (
            obj.url == ep.path &&
            obj.m.toUpperCase() == ep.property.method.toUpperCase()
          )
            return obj;
        });
        if (checkException < 0) {
          const _t = request.header("Authorization")?.replace("Bearer ", "") ?? "";
          (request as Request & { auth: unknown }).auth = { user: await this.verify(_t), _t };
        }
      } catch (e: unknown) {
        const status = e instanceof InvalidToken ? 401 : 500;
        if (status === 500) Logger.error(`Checking a login token failed: ${(e as Error)?.stack ?? e}`);
        const caveatConfig = (Caveat as unknown as Record<string, Record<string, unknown>>).config;
        response.status(status).send(caveatConfig?.responses?.[String(status)]);
        return;
      }
      next();
    };
  }
}
