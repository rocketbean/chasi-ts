# Changelog

All notable changes to **chasi-ts** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [4.3.3] - 2026-12-30

A tidier start for new projects, and corrected docs. The framework itself does not change, so
an existing project does not have to update.

### Changed

- **The tests of Chasi itself are now in `test/framework/`.** A new project only needs the
  small example in `test/`, and from version 1.1.1 the CLI leaves the rest out.
- The README explains how to test your own project, and that the example needs a MongoDB.

### Fixed

- **The docs match version 1.1.0 of the CLI.** Two links went to a package that does not exist,
  and some file names were wrong.

### Removed

- The old command `chasis` in `package.json`. The command is `chasi`.

## [4.3.2] - 2026-12-30

Chasi did not start on Linux with the default settings. Please update if your server runs
there.

### Fixed

- **Chasi starts on Linux with the default settings.** The front end imported
  `./App.vue`, but the file is called `app.vue`. Windows does not mind, Linux does: the
  front-end build failed, and Chasi ended without starting.
- **A failed front-end build is no longer reported as a success.** `npm run build`, and
  the start of the server, now end with exit code 1, so that pipelines, Docker and
  hosting platforms notice. Before, they ended with 0.

  An update does not change the code in `src/container` of your project, so please
  compare it with `modules/compilerEngine/lib/Builder.ts` and `html/web/src/main.js`.

## [4.3.1] - 2026-12-30

Fixes for cluster mode (`CLUSTER=true`). Projects that run in one process do not change.

### Fixed

- **A worker no longer freezes after it has printed about 100 KB.** Nobody read what a
  worker printed with `console.log`, so the worker stopped when the pipe was full. What
  workers print is now shown in the terminal. Before, it was lost.
- **A worker that ends by itself is replaced.** Its process used to hang, on Windows and
  on Linux, and no new worker came.
- **Special letters arrive whole** in live messages between workers. Letters such as é,
  Japanese text and emoji could break in long messages.
- **No more `MaxListenersExceededWarning`** at the start with many workers.
- `.gitignore` also covers `.env.*`, `*.log`, `coverage` and `*.tsbuildinfo`.

## [4.3.0] - 2026-12-30

### Security

- **Chasi no longer starts with a missing or publicly known login key.** Without
  `oauthkey` it used to sign logins with `chasi-dev`, and `template.env` came with
  `chasi`. Anyone could make a valid login with these. Now Chasi stops at the
  start, with exit code 1, when the key of a built-in JWT driver is missing,
  `chasi` or `chasi-dev`.

  **Before you update:** if your project has no key of its own, run `npm run key`
  once, and copy the key to every server of the same environment. Everyone then
  has to sign in again. Projects that already have their own key change nothing.

- **The sample code is safer.** An update does not change the code in `src/container`
  of your project, so please compare it with these files:
  - `controllers/v1/UserController.ts`: signing up and `update` only save the fields
    `name`, `alias`, `email` and `password`. Before, a request could set every field.
  - `services/SocketServiceProvider.ts`: the live connection needs a login token.
    Before, everyone who could reach the server could connect, read and send.
  - `net/web.ts`: only someone who joined a channel can send to it, and `mayJoin`
    decides who may join.
  - `models/user.ts` and `config/authentication.ts`: a login ends after 7 days, or after
    `loginLifetime` in `.env`. Before, it never ended. Tokens from before this change have
    no end date and keep working until the key changes (`npm run key`).

- **A login token of a deleted user gives 401.** Before, the request went on with
  `request.auth.user` set to `null`. A problem with the database now gives 500 and is
  logged; it used to give 401.
- **A route never starts without its middleware or controller.** With a misspelled
  middleware the route used to run without that protection, and a controller name could
  pick another controller whose name contains it. Chasi now does not start, and shows
  the route, the wrong name and the names that exist. The exact controller name wins.

  **Before you update:** a project with such a mistake started before, and will not
  start now. Fix the name that the message shows.

### Added

- **`npm run key`** saves a random `oauthkey` in `.env`. It never replaces a key of
  your own.
- A warning at the start when a login key is shorter than 32 characters, except
  with `environment=local`.
- `verify(token)` of the JWT driver gives back the user of a login token, for example
  for a WebSocket. The SocketServer README described it, but it did not exist.

### Changed

- `template.env` has an empty `oauthkey`, and a `testDatabaseName`.
- **A start that fails now ends with exit code 1** and shows the reason. Before, it
  ended with code 0, or the process kept running without a server, for example with a
  missing certificate or a port in use. With clustering, Chasi stops when the first
  workers can't start; it used to start them again and again.

  **Before you update:** Docker, PM2 or your hosting can now see such a failure and
  may restart the app. A command that Chasi runs on purpose and that ends with
  `process.exit(0)` keeps code 0.
- **On/off settings in `.env` are read as real on or off**: `true`, `1`, `yes` and `on`, or
  `false`, `0`, `no`, `off` and empty. `CLUSTER=false` used to turn clustering on. `0`, `no`
  and empty counted as on for the other settings, and now mean off. The settings are read
  in `src/config`, which an update does not change: copy the `flag(...)` lines from there.
- **`await emit(...)` waits until the event is done**, also when `validate` calls `next()`
  without `await`. A slow event can make such a request slower; leave out `await` when
  nothing has to wait.
- The sample user model uses the default connection instead of `test`. If you copy it
  into a project that already has users, move them to the default database first, or
  keep `"test"` as the third argument of `Model.connect`.

### Fixed

- Two calls of the same event at the same time no longer see each other's `this.options`.
- An error in an event is logged with the name of the event. It used to disappear.
  `emit` still does not fail.
- An event with its own `beforeEmit` and `afterEmit` runs. It never did.
- A model that an event or service provider imports works, there and in controllers. It
  used to stay empty in the whole app, and every protected route answered 401.
- Sample `UserController`: `index` gives back the user with the requested id, `delete`
  deletes the user, and a user that does not exist gives 404.

## [4.3.0], first part - 2026-07-06

A developer-tooling and lifecycle release: a typed, multi-output SDK; a headless
`npm run build` artifact layer; Logger write-method bindings; per-router
controller resolution; and a compiler that is on by default.

### Added

- **Typed SDK output.** `SdkBuilder` can emit a sibling `.d.ts` next to the `.js`
  (opt-in `output[].typed.enabled`) — full request/response types with **zero
  runtime change** (the `.js` is byte-identical). `typed.emit: "inline"` (default)
  copies the referenced types in for a self-contained, portable artifact;
  `"import"` references a shared `typeModule` barrel. Request types are read from
  controller method signatures; a verified `<Name>Response` sibling becomes the
  response type, else `any`.
- **Multi-output SDK.** `sdkbuilder.output` is now an array of independent outputs
  — each with its own `namespace`, `enabled`, `host`, `routers`, `httpClient`,
  `exclude`, `filename`, `formatter`, and `typed` — so one project can emit
  several SDKs in a single build.
- **Router selectors.** `output[].routers` entries may be
  `{ router, namespace?, filter?, naming? }` — pick a subset of endpoints, wrap
  them under a namespace, and choose `naming: "controller"` (default,
  controller-method names, nested `namespace.<resource>.<method>`) or `"http"`.
- **`npm run build` build layer.** Compiles `dist`, then runs each provider's new
  `build()` hook so modules (SdkBuilder, ApiSpec, the compiler) emit their
  artifacts headlessly — no server boot — exiting non-zero on failure (CI).
- **`LoggerBindings`** (`container.ts`) — functions run on every Logger write
  method (`.log`/`.info`/`.warn`/`.error`) with the method name + the exact args,
  in declaration order; a throwing binding can't break logging.
- **Per-router `ControllerDir`.** A bare controller name (`"UserController@…"`)
  now resolves within the router's own `ControllerDir` — a router pointing at
  `container/controllers/v2` no longer needs the `v2/` prefix.
- **Multi-directory `modelsDir`** plus a `DEEP_TEST_MODELS`-gated entry so the
  deep-test suite can load fixture models that never ship.

### Changed

- **Compiler on by default.** `compiler.enabled` now defaults on
  (`checkout(CHASI_COMPILER, "true")`); set `CHASI_COMPILER=false` to disable
  (API-only servers, tests booting from source).
- Model/controller loader (`Base.getFileDirectories`) now only picks up
  `.ts`/`.js` sources, so stray artifacts (e.g. macOS `.DS_Store`) can no longer
  abort boot.
- `postbuild` npm script renamed to `copy:assets` (run by `npm run build`).

### Fixed

- **Cluster shutdown.** SIGINT/SIGTERM no longer re-fork exiting workers, so the
  runtime stops cleanly and releases its port; workers drain in-flight requests
  on disconnect, with a SIGKILL fallback.
- **Cluster port binding.** Workers listen once on the shared port instead of
  scanning the range, removing the `MaxListenersExceededWarning`.

## [4.2.0] - 2026-06-24

A dependency-modernization release moving the framework onto the current majors of
its core stack. **This release is not backward-compatible with 4.1.x** — the
dependency majors and the removal of `testMode` require app-side changes (see
_Breaking Changes_ and _Migration_ below).

### Breaking Changes

- **`testMode` flag removed.** Replaced by `NODE_ENV=test` + `CHASI_COMPILER=false`
  with filesystem auto-detection — the app boots from `/src` in-process without the
  Vite build step. Update `.env.test` accordingly.
- **Express 5.** `req.body` now defaults to `undefined` (was `{}`); bare `"*"`
  wildcard routes are no longer valid and are auto-translated (see _Fixed_).
- **Mongoose 9.** `pre("save")` hooks are now async and no longer receive a `next`
  callback; models must use `ObjectId` ids.
- **Prisma 7.** `datasource.url` was removed from the schema — connections now go
  through a driver adapter configured in `prisma.config.ts`.
- **Node engine** raised to `>=20.19.0`.

### Added

- Express 5 legacy-wildcard translation (`*`, `/*`, `/files/*` → `/{*splat}`) so
  existing catch-all routes keep working across the upgrade.
- `.well-known` static support (dotfiles `allow`) and refined `express.static`
  dotfiles handling.
- Cross-platform dynamic-import resolution (`importSpecifier` / `withModuleExt`):
  `file://` URLs on win32, raw paths elsewhere, `.js`-else-`.ts` auto-detect.
- Prisma 7 driver-adapter client (`prisma.config.ts` + `@prisma/adapter-pg`).
- **deep-test** behavioral conformance suite expanded with new lanes: cluster
  (real-app-routing, behavior-parity, db-race, static-dotfiles), DB integrity
  (Mongo, Prisma), build (postbuild), plus Express 5 routing & middleware-runtime
  unit tests and supporting harnesses.
- RFC 0001 — Database Uniformity ("uniform plumbing, native queries").
- Web-engine version document `v4.2.0.json`, registered as the default version.

### Changed

- **Dependency majors:** Express 5, path-to-regexp v8, Mongoose 9, Prisma 7,
  Vite 8 (Rolldown/Oxc), Vitest 4, `@types/node` 22, TypeScript 6.
- `req.body` shield middleware added so handlers still receive `{}` under Express 5.
- `bin.chasis` now points at `@rocketbean/create-chasi-ts`.
- `postbuild` copies `container/html` and (optionally) the generated Prisma client.
- Documentation updated throughout to v4.2.0.

### Removed

- The `testMode` flag and its dev/prod caveats.
- ~16 unused packages from `dependencies`/`devDependencies`.
- `src/package` dead code: unused imports and locals, and the vestigial
  `methodHandler` Proxy trap in the route `Collector` (the tested `methods`
  introspection field was retained).

### Fixed

- Hardened `Exception.setInvoker()` against stack frames where every line matches a
  common invoker (no longer crashes on an undefined frame).
- Mongoose 9 user-model signup regression (`next is not a function`).

### Migration (4.1.x → 4.2.0)

1. Replace `testMode="enabled"` in `.env.test` with `NODE_ENV=test` and
   `CHASI_COMPILER=false`.
2. Convert `pre("save")` hooks to `async` and drop the `next` callback.
3. Move Prisma connection config out of `schema.prisma` into `prisma.config.ts`
   and install the appropriate driver adapter.
4. Replace any bare `"*"` wildcard routes with named wildcards if you bind them
   manually (framework-collected routes are translated automatically).
5. Ensure Node `>=20.19.0`.

[4.2.0]: https://github.com/rocketbean/chasi-ts/releases/tag/4.2.0
