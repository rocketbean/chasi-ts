/** The messages that Chasi shows when a route can't be protected or found, so that it refuses to start. */

/***
 * Edit distance between two names, used only to suggest a fix.
 */
function distance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n];
}

/***
 * The name that was probably meant, or undefined when nothing is close enough.
 * A suggestion is only a suggestion: Chasi never substitutes it and carries on.
 */
export function closestName(value: string, names: string[]): string | undefined {
  const wanted = value.trim().toLowerCase();
  if (names.length === 0 || wanted.length === 0) return undefined;

  let best = names[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const name of names) {
    const score = distance(wanted, name.trim().toLowerCase());
    if (score < bestScore) {
      bestScore = score;
      best = name;
    }
  }

  // a name that differs more than this is another name, not a typo
  const limit = Math.max(1, Math.floor(wanted.length / 3) + 1);
  return bestScore <= limit ? best : undefined;
}

/***
 * The last part of a path, which is the name the developer wrote.
 */
export function lastName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1].trim();
}

/***
 * CHA-8: a middleware name that does not exist.
 */
export function unknownMiddlewareMessage(route: string, given: string, known: string[]): string {
  const names = known.slice().sort();
  const near = closestName(given, names);

  return [
    `Chasi did not start: the route ${route} uses the middleware "${given}", and no middleware with that name exists.`,
    near ? `Did you mean "${near}"?` : undefined,
    `Middleware that does exist: ${names.length > 0 ? names.join(", ") : "(none yet)"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/***
 * CHA-6: no controller fits the name, or more than one does.
 */
export function controllerMessage(route: string, given: string, found: string[], known: string[]): string {
  const names = known.slice().sort();

  if (found.length === 0) {
    const near = closestName(given, names.map(lastName));
    return [
      `Chasi did not start: the route ${route} asks for the controller "${given}", and no controller with that name exists.`,
      near ? `Did you mean "${near}"?` : undefined,
      `Controllers that do exist: ${names.length > 0 ? names.join(", ") : "(none yet)"}`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `Chasi did not start: the name "${given}" fits ${found.length} controllers, so Chasi cannot choose between them:`,
    `  ${found.join("\n  ")}`,
    `The route ${route} needs the full path, for example container/controllers/v1/UserController.`,
  ].join("\n");
}
