# AGENTS.md

Instructions for coding agents working in this repository. Baziche is an npm workspace: `backend/` (the
server: API, realtime, game engines, database) and `frontend/` (the app). Each has its section below.

## Backend

TypeScript on AzerothJS (`@azerothjs/http`, `@azerothjs/ws`), TypeORM on PostgreSQL, vitest. A modular
monolith in `backend/src`: features in `api/<module>/`, game rules in `engines/`, shared infrastructure in
`core/` (`core/compose.ts` wires everything, from the pieces in `core/compose/`), the start in `main.ts` and `start/`, development-only code in
`dev/`. Before changing an area, load its skill from the table below.

### Commands (from the repo root)

| Command | What it does |
|---|---|
| `npm run backend:test` | every backend spec, no database |
| `npm run backend:test:ws` | the socket suite, on a real port |
| `npm run check:full` | typechecks the backend and its specs |
| `npm run build` | builds the server and the client, with the size budgets |
| `npm run backend:migration:new -- <Name>` | writes a migration file from the entities (development database) |

### Hard rules

- `backend/src/contract.ts` and every `*.contract.ts` stay pure: types and pure values only. The frontend
  imports `contract.ts`, so nothing there may touch the database, the network or Node.
- The database changes only when the server starts (`start/database.ts`, `core/db/migrate.ts`); there is no
  command that migrates or syncs it.
- Entities (`core/db/entities.ts`) and migrations (`core/db/migrations/index.ts`) are registered by hand. No globs.
- A NOT NULL column added to a table with rows needs a default in its entity.
- Game rules under `engines/<game>/rules/` are pure: no I/O, no clock, no `Math.random`.
- Server-only work goes on `Services.jobs`, never on `Ports`.
- The reverse proxy owns TLS, HSTS, security headers, compression and per-address limits; don't add them to the server.
- Postgres specs are opt-in (`ARCADE_TEST_POSTGRES`) and make their own throwaway databases; never point them
  at one that holds data.
- Style: 4 spaces, LF, single quotes, Allman braces, named exports, `.ts` on relative imports, doc comments
  that say why.
- Commits: one per concern, no `Co-Authored-By` line.

### Skills

Each skill is a folder in `skills/` with a `SKILL.md`. This table and the skills say the same
(`backend/src/tests/agents-skills.spec.ts` fails when they don't).

| Skill | Path | Use when |
|---|---|---|
| `backend-config` | `skills/backend-config/SKILL.md` | Use when adding or changing an environment variable, a log line, an ops measure or alert, or code that only development may run: core/env.ts, .env.example, the logger, core/ops and the dev/ folder. |
| `backend-database` | `skills/backend-database/SKILL.md` | Use when adding or changing a TypeORM entity, a column, an index or a CHECK, writing a migration, or touching the reference seeds: what every start does to the database, and when a migration file is needed. |
| `backend-engines` | `skills/backend-engines/SKILL.md` | Use when changing a game's rules, its wire schema or its AI player under backend/src/engines, or adding a new game: the Engine contract, what keeps rules pure, and every place a game is registered. |
| `backend-jobs` | `skills/backend-jobs/SKILL.md` | Use when adding or changing work the server runs by itself (a sweep, a recovery pass, a periodic check) or anything about how the server stops: Services.jobs, start/jobs.ts and the shutdown in main.ts. |
| `backend-module` | `skills/backend-module/SKILL.md` | Use when adding or changing an API route or module under backend/src/api, or anything exported through contract.ts: the files a module is made of, what may import what, how it is wired in, auth, errors, and what the frontend sees. |
| `backend-realtime` | `skills/backend-realtime/SKILL.md` | Use when adding or changing a WebSocket frame, a frame handler, the hub, presence, calls or voice over the socket, or a live notice sent after a write: how frames are parsed, limited, handled and sent. |
| `backend-runtime` | `skills/backend-runtime/SKILL.md` | Use when changing how the backend is built, started or stopped, the HTTP pipeline in start/http.ts, or anything the reverse proxy is relied on for: the build, main.ts and the start/ stages, and the proxy contract. |
| `backend-testing` | `skills/backend-testing/SKILL.md` | Use when writing, moving or running backend specs, or when one fails: the vitest modes, where specs live, the Postgres specs that only run when asked, the specs that read source as text, and which slow ones time out under load. |
| `frontend-design` | `skills/frontend-design/SKILL.md` | Use whenever anything the user sees in frontend/src is added or changed, a page, a component, a sheet, a row or a button: which shared/ui piece, colour token and button look and size each job takes, the 4px grid, the spacing step for gap, padding and margin, control heights and touch targets, radii, shadows, motion, the type sizes, and the checks a screen passes before it is done. |
| `frontend-page-standard` | `skills/frontend-page-standard/SKILL.md` | Use when building a page in frontend/src, reworking one, or judging whether one is finished: the standard the onboarding page (/) sets, the shape of the file, the column and its rhythm, the one primary action, how the page says what is wrong, and the screenshots that prove it. |
| `frontend-structure` | `skills/frontend-structure/SKILL.md` | Use when adding, moving or deciding where a file goes in frontend/src, adding a route or a feature, or importing across folders: the app, features, shared and engine layers, what may import what, how a feature's routes reach the router, and the chunks the build keeps apart. |
| `frontend-ui` | `skills/frontend-ui/SKILL.md` | Use when adding or changing anything the user sees in frontend/src: a page, a component, a class, a colour, a size, a motion or a layout. Styling is done with Tailwind classes in the .ts component, never in a .css file, and a piece more than one feature could use lives in shared/ui. |

## Frontend

AzerothJS components written as plain TypeScript (`componentScope` and `h()`, no templates and no compiler),
styled with Tailwind CSS v4, grouped by feature the way `backend/src/api` is grouped by module. Before
adding or moving a file, or importing across folders, load `frontend-structure`; before changing anything
the user sees, load `frontend-ui`, and for which piece, colour, button, spacing, size, radius and type, `frontend-design`; to build, rework or finish a page, `frontend-page-standard` (the standard the onboarding at `/` sets).

### Layout of `frontend/src`

| Folder | Holds |
|---|---|
| `app/` | The entry (`main.ts`), `App.ts`, `routes.ts` (only spreads the features' routes), `shell/` (the frame every `/app` page sits in) and the error pages |
| `features/<name>/` | One feature (`account`, `admin`, `calls`, `channels`, `chat`, `donate`, `games`, `groups`, `market`, `notifications`, `shop`, `social`, `support`, `wallet`): `components/`, `pages/`, `stores/`, `services/`, `lib/`, `data/` as it needs them, and `routes.ts` |
| `shared/` | What no one feature owns: `ui/`, `api/` (the client, the socket, the connection), `crypto/`, `i18n/`, `lib/`, `data/`, `stores/`, `styles/`, `icons/` |
| `engine/` | The game tables: `core/` (stage, vfx, sound, motion, pointer, layout, bridge, scenes), `looks/`, and one folder per game |
| `locales/` | The message catalogues |

### Commands (from the repo root)

| Command | What it does |
|---|---|
| `npm run check --workspace frontend` | typechecks the frontend |
| `npm run frontend:test` | every frontend spec (`npx vitest run` in `frontend/` does the same) |
| `npm run build` | the client and `tools/budgets.mjs` |

### Hard rules

- `app` imports `features`, which import `shared` and `engine`; `engine` may import `shared`. `shared/` and
  `engine/` never import a feature or `app/`, and no feature imports `app/`. A piece two layers both need
  moves down into `shared/`. `frontend/tests/boundaries.spec.ts` enforces this.
- A feature's routes live in its `routes.ts`, each page behind `chunk(() => import(...))`; `app/routes.ts`
  only spreads them, with the `/app` catch-all last.
- A file that `tools/budgets.mjs` or `tools/art/` names by path (the lazy rules, the boards and scene
  registries, the stage, the vfx, the sound packs) moves with its path updated there too.
- Moving a file is `git mv` and fixed imports, never a rename or a logic change in the same commit.
- Style with Tailwind classes in the component. No new `.css` file and no new rule in `shared/styles/app.css`;
  a theme token goes in `shared/styles/tokens.css`, a shared utility in `shared/styles/base.css`.
- A component more than one feature can use lives in `frontend/src/shared/ui/`. Anything drawn in two
  places or more, in one feature or across features, is one piece reused, never two copies.
- Only `shared/ui` builds HTML (its elements come from `shared/ui/tags.ts`, which nothing else imports). A
  feature's components and pages compose `shared/ui`'s pieces, with no element, `h()` or class of their own;
  the files that have moved are listed in `frontend/tests/ui-layer.spec.ts`, starting with the onboarding page.
- The app is client-only: nothing renders or prerenders a page on the server. The backend serves the
  built `index.html` for every navigation (`backend/src/core/http/client.ts`) and the browser renders it.
- The server's address is decided only in `shared/api/`, so the app can also run as its own SPA and in a
  Tauri shell.
