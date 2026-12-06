---
name: backend-module
description: Use when adding or changing an API route or module under backend/src/api, or anything exported through contract.ts: the files a module is made of, what may import what, how it is wired in, auth, errors, and what the frontend sees.
---

# An API module

Every feature is a folder `backend/src/api/<module>/`. A small, complete example is `api/support/`; a large one
is `api/chat/`.

## The files

| File | Holds |
|---|---|
| `<m>.schema.ts` | Wire schemas from `@azerothjs/schema`. Strings use `string()` from `core/lib/wire.ts` (refuses NUL), never the raw one. Shared helpers there too: `ack`, `cursorQuery`, `sinceQuery`, `WEI`. |
| `<m>.types.ts` | `Infer<typeof schema>` types and the port interface (`SupportPort`). A port method takes `me` (the user id) first and answers `null` for "not there, or not yours". |
| `<m>.rules.ts`, `.pages.ts`, ... | Pure constants and helpers (limits, page sizes). |
| `<m>.refusals.ts` | `{ 'word': status } as const` and an `isXRefusal` guard. The words are API: the frontend branches on them. |
| `<m>.routes.ts` | `<m>Routes(ports, session)`. Imports schemas, types, `core/http/*`, `core/lib/wire.ts` and other modules' `*.contract.ts` only. Never a service or an entity. |
| `<m>.service.ts` | `create<M>Service(db, ...)`: the TypeORM work. Throws `HttpError`. |
| `<m>.port.ts` | `create<M>Port(deps: <M>PortDeps)`: adapts services to the port; checks abilities. |
| `<m>.contract.ts` | The pure public surface: schemas, types, port type, rules, refusals. Never the routes (they import `@azerothjs/http`). Nothing that reaches the database. |
| `<m>.realtime.ts` | `<m>Frames()`: socket frame handlers (only calls, chat, matches). See `backend-realtime`. |
| `entities/<kebab>.entity.ts` | TypeORM classes; snake_case tables and columns; `!` fields. See `backend-database`. |
| `internal/` | Private helpers for the module's own port and service. |
| `index.ts` | One-line doc comment, `export * from './<m>.contract.ts'`, the port and service factories, the entities, and `<M>_ENTITIES`. |
| `tests/*.spec.ts` | Specs beside the code. See `backend-testing`. |

## What may import what

- Server code in another module imports `../<other>/index.ts`.
- Schemas, types and routes import `../<other>/<other>.contract.ts`, so the browser's typecheck never meets a
  decorated entity.
- Nobody outside a module imports its `internal/` (one spec does: `api/tables/tests/party-policy.spec.ts`).
- Under `core/`, only `core/compose.ts`, the pieces in `core/compose/`, and `core/db/entities.ts` import modules.
- `backend/src/contract.ts` is the ONE backend file the frontend imports (368 imports). Everything in it, and in
  every `*.contract.ts`, must be a type or a pure value: no database, network or Node. Vite's development
  server loads every file the contract reaches as it is, so one value import of `@azerothjs/http` (or its `/api`
  entry) breaks every page with "AsyncLocalStorage is not a constructor"; `@azerothjs/http/api/shared` is the
  browser's half. A `node:` import breaks it the same way (hashing the browser shares is in `core/lib/hash.ts`).
  `backend/src/tests/contract-pure.spec.ts` follows the imports and fails on either.

## A new route

1. The schema in `<m>.schema.ts`, its type in `<m>.types.ts`, the method on the port interface.
2. Implement it in `<m>.port.ts` (and the service).
3. Add it inside the module's `feature(...)` in `<m>.routes.ts`:
   `name: routes.get('/path/:id', { query, input, output }, (ctx) => ports.x.name(ctx.principal.userId, ...))`.
   The key becomes `client.<m>.<name>` in the frontend.
4. A type or constant the frontend needs: export it from `<m>.contract.ts`, then from `backend/src/contract.ts`.

## A new module

1. The files above.
2. `backend/src/api.ts`: an entry in `type Ports`, `xRoutes` imported from `./api/x/x.routes.ts`, and
   `...xRoutes(ports, session)` in `buildApi` (the spread
   order is the manifest's order).
3. `backend/src/core/compose.ts`: import `createXPort` from `../api/x/index.ts` and add `x: createXPort({...})` to
   the object `buildPorts` returns. What it is handed comes from the pieces in `core/compose/`: the domain
   services (`services.ts`), notifications and doorbells (`bells.ts`), matches and parties (`games.ts`), calls
   (`calls.ts`), the chain's work (`money.ts`), the sweeps (`sweeps.ts`). A new service shared by several
   modules goes in the piece it belongs to, and is returned from it.
4. Its entities in `core/db/entities.ts`.
5. A `// api/x` section in `contract.ts` (alphabetical).

Binary or non-JSON endpoints (voice, chat files, avatars, `/api/healthz`) are raw routes in `backend/src/app.ts`;
`mountClient` (the built client) stays last there.

## Auth and errors

- `requireSession` (`core/http/auth.ts`) builds the `SessionGuard`; put it on the whole `feature(...)`, so a route
  added later is guarded by default. `ctx.principal` is `{ userId, handle, isMinor, sessionId }`. There is
  one kind of member: a wallet app and the wallet a browser keeps for its owner (`api/wallet/`, the relay
  it signs through) sign in the same way and reach the same routes.
- Abilities are checked in the port: `await ableTo(me, 'support') === null ? null : ...`.
- `onlyAdmin` (`core/http/found.ts`) turns a port's `null` into a 404. Forbidden looks the same as missing on
  purpose.
- Errors: `new HttpError(status, 'A sentence.', { code: word })`, usually through a small refusal helper. A 500
  reaches the client as `{ error: { code: 'internal' } }`; only 5xx is logged as an error.
- No per-route rate limits: the reverse proxy meters per address; `signInRateLimit` guards the sign-in routes
  (`core/http/rate-limit.ts`).

## Style

`.editorconfig`: 4 spaces, LF, single quotes. Allman braces. Named exports only. Relative imports keep `.ts`;
`import type` for types. Factories `createXService` / `createXPort`, route builders `xRoutes`. Doc comments in
plain prose say WHY, often naming the failure a choice prevents. Spec names read as sentences.

## What catches a mistake

- `npm run check:full` typechecks the backend and its specs, including the parity specs that import
  `frontend/src`.
- `backend/src/tests/app.spec.ts` builds the app with fake ports and checks the manifest and errors.
- Renaming a route key, schema field or refusal word breaks the frontend: run the frontend's typecheck
  (`npm run check --workspace frontend`) too.
