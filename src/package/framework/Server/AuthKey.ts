import { Iobject } from "../Interfaces.js";

/**
 * Keys that Chasi shipped in the past. Everyone can read them, so everyone could make a valid login with them.
 * scripts/key.mjs has the same list.
 */
export const PUBLIC_KEYS = ["chasi", "chasi-dev"];
export const SAFE_LENGTH = 32;

/** What is wrong with a key, or null. */
export function keyProblem(key: unknown): string | null {
  const text = typeof key === "string" ? key.trim() : "";
  if (!text) return "is missing";
  if (PUBLIC_KEYS.includes(text.toLowerCase())) return "is a sample key that everyone knows";
  return null;
}

/**
 * Looks at the key of every authentication driver before anything starts. Only for drivers that use the JWT handler of
 * Chasi: a handler of the project itself decides what it needs. Gives back warnings, because the log is not ready yet.
 */
export function checkAuthKeys(config: Iobject): string[] {
  const drivers = Object.entries((config.authentication?.drivers ?? {}) as Record<string, Iobject>).filter(([, d]) => d && !d.handler);
  const problems = drivers.map(([name, d]) => [name, keyProblem(d.key)]).filter(([, problem]) => problem);
  if (problems.length) {
    throw new Error(
      `Chasi did not start. ${problems.map(([name, problem]) => `The key of the authentication driver "${name}" ${problem}.`).join(" ")} ` +
        `Run "npm run key" to save a safe oauthkey in .env, or set the key in src/config/authentication.ts.`,
    );
  }
  // "7" would mean 7 milliseconds, so the unit has to be there
  const wrong = drivers.find(([, d]) => d.expiresIn && !/^[1-9]\d*\s*[smhdwy]$/.test(String(d.expiresIn)));
  if (wrong)
    throw new Error(
      `Chasi did not start. The login lifetime "${wrong[1].expiresIn}" of the authentication driver "${wrong[0]}" is not clear. ` +
        `Write a number and s, m, h, d, w or y, such as 7d. It is loginLifetime in .env, or expiresIn in src/config/authentication.ts.`,
    );
  if (config.server?.environment === "local") return [];
  return drivers
    .filter(([, d]) => (d.key as string).trim().length < SAFE_LENGTH)
    .map(([name]) => `The key of the authentication driver "${name}" is shorter than ${SAFE_LENGTH} characters, so it is easier to guess.`);
}
