---
name: frontend-structure
description: Use when adding, moving or deciding where a file goes in frontend/src, adding a route or a feature, or importing across folders: the app, features, shared and engine layers, what may import what, how a feature's routes reach the router, and the chunks the build keeps apart.
---

# Where frontend code lives

`frontend/src` is grouped by feature, the way `backend/src/api` is grouped by module. Four layers, and
`locales/` beside them:

```
src/
  app/            the entry and the shell: main.ts, App.ts, routes.ts,
                  shell/ (app shell, rail, bars, strips), pages/ (error, missing)
  features/<name>/  components/ pages/ stores/ services/ lib/ data/ routes.ts
  shared/         ui/ api/ crypto/ i18n/ lib/ data/ stores/ styles/ icons/
  engine/         core/ (stage, vfx, sound, motion, pointer, layout, bridge, scenes)
                  looks/ chess/ backgammon/ hokm/ poker/ ludo/
  locales/        the message catalogues
```

The features are `account`, `admin`, `calls`, `channels`, `chat`, `donate`, `games`, `groups`, `market`,
`notifications`, `shop`, `social`, `support` and `wallet`. A feature only has the subfolders it needs.

## What may import what

```
app  ->  features  ->  shared, engine
                       engine -> shared
```

- `shared/` and `engine/` never import `features/` or `app/`; `shared/` never imports `engine/`.
- A feature never imports `app/`. What a feature and the app both need (`chunk()`, `defineMeta()`) is in
  `shared/lib`.
- A feature may import another feature's files directly for now. The rule meant to replace that (only
  through the other feature's `index.ts`) waits on an audit: a barrel that re-exports a module with
  top-level side effects (a `createStore(...)` at module scope) makes every importer load that module's
  chunk, which moves code into the first paint. Don't add an `index.ts` until that is done.
- Two layers that need each other: move the piece both use down into `shared/`. Never import upward.

`frontend/tests/boundaries.spec.ts` reads `src/` as text and fails on every one of these, on any import of
the old file-kind folders (`components/`, `pages/`, `stores/`, `services/`, `lib/`, `data/`, `game/`,
`icons/`, `styles/` at the top of `src/`), and on an import of a file that isn't there.

## Placing a file

1. The feature whose pages use it owns it: `features/<name>/<kind>/`, with the kind folder named for
   what the file is (a `*.component.ts` in `components/`, a `*.store.ts` in `stores/`, a `*.page.ts` in
   `pages/`, a `*.service.ts` in `services/`, plain helpers in `lib/`, fixed tables in `data/`). In
   `shared/ui` a component drops the suffix: `button.ts`, `text-field.ts`.
2. Used by three or more features and knowing nothing about any of them: `shared/`. A building block the
   user sees goes in `shared/ui` (load `frontend-ui`); a generic helper in `shared/lib`; a store with no
   feature words (overlay, toasts, theme, shell) in `shared/stores`.
3. Anything a game table draws, plays or animates: `engine/<game>/` for one game (its felt, layout,
   table, helpers in `helpers/`, looks in `looks/`), `engine/looks/` for looks several games share,
   `engine/core/` for what every table runs on.
4. The app's own frame, the shell every `/app` page sits in: `app/shell/`. A shell piece that belongs to
   one feature (the wallet panel, the account menu) lives in that feature, and the shell imports it.

Known placements that the rules alone wouldn't give:

| File | Where | Why |
|---|---|---|
| `guards.ts` | `features/account/lib/` | it reads the session store; features can't import `app/` |
| `chunks.ts`, `route-meta.ts` | `shared/lib/` | every feature's `routes.ts` and `app/routes.ts` use them |
| `api.ts`, `realtime.source.ts`, `connection.store.ts` | `shared/api/` | the one place that talks to the server |
| keys, sealing, device id and state, recovery | `shared/crypto/` | chat, groups, calls and wallet all seal |
| `match.ts` | `engine/core/` | the tables and the scenes read it |
| the sound packs (`.cues`, `.bed`) | `engine/core/sound/` | `tools/art/*` and `tools/budgets.mjs` read that one folder |
| toast host | `features/social/components/` | it reads the people store |
| site header, footer, drawer | `features/account/components/` | they read the session |

## Routes

Each feature with pages exports its routes from its own `routes.ts`, and `app/routes.ts` only spreads them:

```ts
import type { PageRoute } from '@azerothjs/kit';

import { chunk } from '../../shared/lib/chunks.ts';
import { defineMeta } from '../../shared/lib/route-meta.ts';

/** The support desk, under /app: a reader's own tickets. */
export const supportAppRoutes: PageRoute[] = [
    { path: 'support', lazy: chunk(() => import('./pages/support.page.ts')), meta: defineMeta({ title: 'support.title', tab: 'support', parent: '/app/me/settings' }) },
    { path: 'support/:id', lazy: chunk(() => import('./pages/support.page.ts')), meta: defineMeta({ title: 'support.title', tab: 'support', parent: '/app/support' }) }
];
```

- `<feature>Routes` are top-level (`/`, `/admin`); `<feature>AppRoutes` are children of `/app`.
- Every page is `lazy: chunk(() => import(...))`. A static import of a page puts it in the first chunk.
- The router takes the first route that matches, so order matters: the `/app` catch-all `*rest` stays
  last in `app/routes.ts`, and a more specific path goes before a looser one inside a feature.
- A guard comes from `features/account/lib/guards.ts`, and keeps its render mode (`render: 'client'`).

## Chunks and the budgets

`npm run build` ends in `tools/budgets.mjs`, which refuses a build where something meant to stay lazy is
in the first chunk, a board renderer leaves its own chunk, or a chunk outgrows its ceiling. It names files
by path (`MUST_BE_LAZY`, the boards registry in `features/games/components/boards.ts`, the scene registry
in `engine/core/scenes.ts`, the stage and vfx engines, the sound packs). When you move one of those files,
update its path in `tools/budgets.mjs`, or the art tools under `tools/art/` for the sound packs.

Chunk names come from file names. Renaming a file renames its chunk; moving it doesn't.

## Moving files

1. `git mv` the file, keeping its name. No logic change, no export renamed in the same commit.
2. Rewrite every relative import of it in `frontend/src`, `frontend/tests`, `tools/` and `backend/src`
   (a backend spec reads `frontend/src/shared/icons` and the games' table rules), and its own imports.
   Search for the old path as a string too: `new URL('./x', import.meta.url)`, `vi.mock('...')` and the
   tools' `join(...)` paths.
3. Check: `npm run check --workspace frontend`, `npm run frontend:test`, and `npm run build` when a lazy
   file, a route or the engine moved.

## The platforms it runs on

The frontend runs as its own single-page app and, later, inside Tauri for Android, iOS, Windows and Linux.
Keep what differs per platform in two places:

- `app/`: the entry (`main.ts`, the browser's; the app is client-only, with no server render). A Tauri entry
  would be another file here, not a branch inside a feature.
- `shared/api/`: where the server is. `api.ts` asks for `/api` and `realtime.source.ts` opens
  `/ws` on `window.location.host`, so both follow the page's origin. A shell served from `tauri://` needs
  one origin setting read by those two files; no feature should build a server url itself.

## Commands

| Command | What it does |
|---|---|
| `npm run check --workspace frontend` | typechecks `frontend/` |
| `npm run frontend:test` | every frontend spec, `boundaries.spec.ts` included |
| `npx vitest run tests/boundaries.spec.ts` (in `frontend/`) | only the layer rules |
| `npm run build` | the client and the budgets |
