import Controller from "../../../package/statics/Controller.js";
import Model from "../../../package/statics/Model.js";
import bc from "bcryptjs";
import type { User } from "Chasi/Http/v1";

/**
 * The fields that people may set on a user. Everything else in the request is ignored.
 * Add your own fields here, but never one that gives rights, such as a role.
 */
const WRITABLE = ["name", "alias", "email", "password"];

const writable = (body: Record<string, unknown> = {}) =>
  Object.fromEntries(Object.entries(body).filter(([field]) => WRITABLE.includes(field)));

/** Chasi looks up ":user" in the path and puts the result in "__user". */
const found = (request) => {
  const user = request.params.__user;
  if (!user) throw { status: 404, message: "User not found" };
  return user;
};

export default class UserController extends Controller {
  get user() {
    return this.models.user;
  }

  /**
   * Write a New ModelEntry
   * @param {request} [ExpressRequest] Object
   * @return {} translated as [ExpressResponse] Object
   * */
  async create(request: User.CreateRequest, response) {
    // maybe add some validations here ?
    let {email} = request.body;
    if (await this.user.findOne({email})) {
      throw {
        status: 400,
        message: "Email already exists"
      }
    }
    return await this.user.create(writable(request.body))
  }


  /**
   * refers to a single (User) ObjectModel[index]
   * @param {request} [ExpressRequest] Object
   * @return {Object} translated as [ExpressResponse] Object
   * */
  async index(request, response) {
    return found(request);
  }

  /**
   * lists a (User) ObjectModel[index]
   * @param {request} [ExpressRequest] Object
   * @return {Object} translated as [ExpressResponse] Object
   * */
  async list(request, response) {
    return await this.user.find({})
  }

  /**
   * Delete an ObjectModel[]
   * @param {request} [ExpressRequest] Object
   * @return {Bool} translated as [ExpressResponse] Object
   *
   * */
  async delete(request, response) {
    const { deletedCount } = await found(request).deleteOne();
    return deletedCount === 1;
  }

  /**
   * Update an ObjectModel[]
   * @param {request} [ExpressRequest] Object
   * @return {Object} translated as [ExpressResponse] Object
   * */
  async update(request, response) {
    // check here if the signed-in user (request.auth.user) may change this one
    const user = Object.assign(found(request), writable(request.body));
    return await user.save();
  }

  /**
   * return the user object 
   * with JWT Auth token
   * @param {request} [ExpressRequest] Object
   * @return {Object} translated as [ExpressResponse] Object
   * */
  async signin (request: User.SigninRequest, response) {
    try {
      let {email, pass} = request?.body
      let user = await this.user.findByCredentials(email, pass)
      let token = await user.generateAuthToken("dev");
      return {user, token};
    } catch(e: any) {
      throw e;
    }
  }

}
