---
name: backend-runtime
description: Use when changing how the backend is built, started or stopped, the HTTP pipeline in start/http.ts, or anything the reverse proxy is relied on for: the build, main.ts and the start/ stages, and the proxy contract.
---

# Build, start and the proxy

## Build

- `npm run build` at the root: the backend (`tsc -p backend/tsconfig.json` to `.dist-backend/`), the frontend,
  then the build tools (see `tools/`). The Dockerfile runs the same.
- `rootDir: "src"` is required (the CLI expects a flat `main.js`). Relative imports keep `.ts`; tsc rewrites
  them. Decorators are legacy, with metadata. Specs are left out.

## Start (`backend/src/main.ts`)

`npm start` runs `node --enable-source-maps .dist-backend/main.js`. `main.ts` keeps the order and the shutdown;
each stage is its own file in `backend/src/start/`:

1. `loadServerConfig` and the logger.
2. `prepareDatabase` (`start/database.ts`): connect, migrate, seed (see `backend-database`).
3. `startHub` (`start/hub.ts`): the realtime hub and the services it asks. It is built before the ports, which
   need it; it reads the ports and the monitor only when frames flow.
4. The monitor and `buildPorts` (`core/compose.ts`).
5. `startHttp` (`start/http.ts`): `buildApp` (with the built client in production), the pipeline, `serve`, and
   `attachRealtime` IMMEDIATELY after `serve` (an await between them lets an upgrade reach the page catch-all).
6. `startJobs` (`start/jobs.ts`, see `backend-jobs`).
7. The build watch: a new build under a running server makes it exit with 75 so a supervisor restarts it on the
   new files.
8. `handleShutdownSignals`: jobs, then sockets with a close frame, then the database.

## The built client (`core/http/client.ts`)

The frontend is client-only: no server render and no prerender. In production `mountClient` serves
`.dist-frontend` (hashed `/assets/` for a year), and any other navigation gets `index.html` at 200 with the api
manifest spliced in; the client router draws its own not-found page. A missing file asked for by anything but a
navigation stays a 404. In development vite serves the page.

## The pipeline (`start/http.ts`)

`app`, `ownTypes`, `requestId({ trustInbound: config.trustProxy })`, `precompressed` (the built assets'
`.br`/`.gz`, production only), `signInRateLimit`, `metricsAt`. Nothing else.

## The reverse proxy owns the edge

The server speaks plain HTTP behind one proxy (nginx or Traefik). The proxy does TLS and HSTS, the security
headers, compressing what the app writes, and the per-address limits on `/api` and `/ws`. Don't add those back
to the server. The full config is in `docs/operations/self-hosting.md`. What the server relies on:

- `config.trustProxy` (production) decides whether forwarded headers are believed; the client address is the
  LAST `X-Forwarded-For` entry, so the proxy appends to it. Nothing but the proxy may reach the port.
- The proxy's `X-Request-Id` is kept, so log lines can be matched.
- `Host` forwarded; `/ws` upgraded with a 60 s read timeout; bodies up to 64 MiB (chat files); upstream
  keep-alive under the server's 5 s.
- Health: `GET /api/healthz` answers `{"status":"ok","database":true}`.
- The server takes at most `SOCKETS_MOST` (4000) sockets; `core/realtime/limits.ts`.

## What catches a mistake

`backend/src/tests/app.spec.ts`, `core/http/tests/` (`build-watch`, `client`, `compression`, `rate-limit`, `ops`,
`origin`), `npm run backend:test:ws`, and `npm run build` itself (its budgets fail on size).
