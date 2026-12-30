import cluster from "cluster";

/** Reads an on/off setting. A setting in .env is always text, and the text "false" counts as true. */

const ON = new Set(["true", "1", "yes", "on"]);
const OFF = new Set(["false", "0", "no", "off", ""]);

const warned = new Set<string>();

/***
 * @param value [string | undefined] what the environment holds. `undefined` means
 * the setting is not there at all, which is different from an empty value.
 * @param fallback [boolean] the setting's own default, kept per call site.
 * @param name [string] the setting's name, used in the warning and to warn once.
 * @returns [boolean] a real true or false, never text.
 */
export function flag(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;

  const given = value.trim().toLowerCase();
  if (ON.has(given)) return true;
  if (OFF.has(given)) return false;

  // workers read the same settings, so only the main process warns
  if (cluster.isPrimary && !warned.has(name)) {
    warned.add(name);
    console.warn(
      `Chasi: the setting ${name} is "${value}", which is not a yes/no word. ` +
      `Using the default (${fallback}). Use true, 1, yes or on, or false, 0, no, off or empty.`,
    );
  }

  return fallback;
}
