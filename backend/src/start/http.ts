import { fileURLToPath } from 'node:url';

import { logRequests, pipeline, requestId } from '@azerothjs/http';
import { serve } from '@azerothjs/http/node';
import type { Logger } from '@azerothjs/logger';

import { callFrames } from '../api/calls/index.ts';
import { chatFrames } from '../api/chat/index.ts';
import { matchFrames } from '../api/matches/index.ts';
import { buildApp, requestLog } from '../app.ts';
import type { Services } from '../core/compose.ts';
import { dataSource } from '../core/db/data-source.ts';
import type { ServerConfig } from '../core/env.ts';
import { ownTypes, precompressed } from '../core/http/compression.ts';
import { metricsAt } from '../core/http/metrics.ts';
import type { createOps } from '../core/http/ops.ts';
import { signInRateLimit } from '../core/http/rate-limit.ts';
import type { createMonitor } from '../core/ops/monitor.ts';
import { attachRealtime } from '../core/realtime/gateway.ts';
import type { Hub } from '../core/realtime/hub.ts';
import { SOCKETS_MOST } from '../core/realtime/limits.ts';

const CLIENT_DIR = fileURLToPath(new URL('../../.dist-frontend', import.meta.url));

export interface HttpStart
{
    config: ServerConfig;
    log: Logger;
    ports: Services;
    hub: Hub;
    ops: ReturnType<typeof createOps>;
    monitor: ReturnType<typeof createMonitor>;
}

/**
 * The app on its port, and the realtime gateway on the same server: what the reverse proxy forwards
 * to. In production this process also serves the browser its pages; under `azeroth dev` vite does.
 */
export async function startHttp({ config, log, ports, hub, ops, monitor }: HttpStart)
{
    const serving = config.servePages;

    const app = buildApp({
        db: dataSource,
        config,
        log,
        ports,
        observe: ops.observer(logRequests(requestLog(log))),
        client: serving ? CLIENT_DIR : undefined
    });

    const handler = pipeline(
        app,
        ownTypes,

        // The proxy's id, when it sends one, so a line here and its line in the proxy's log are found
        // together.
        requestId({ trustInbound: config.trustProxy }),

        // The reverse proxy owns the edge: TLS and HSTS, the security headers, compressing what the
        // app writes, and the per-address ceilings on /api and /ws. What stays here is the app's own.
        ...(serving ? [precompressed(CLIENT_DIR, ['/assets/'])] : []),

        // The two routes a signed-out caller makes rows and accounts with keep a tight ceiling of
        // their own, beside the proxy's.
        signInRateLimit({ apiLimit: config.apiRateMax, trustProxy: config.trustProxy }),

        // Inside the limiters, so a guess at the token is metered like any other request.
        metricsAt(config.metricsToken, () => monitor.metrics())
    );

    const served = await serve(handler, { port: config.port, hostname: config.host });

    // IMMEDIATELY after `serve`, with nothing awaited in between: until the upgrade listener is
    // registered, an Upgrade-flagged request falls through to `mountClient`'s catch-all, and every
    // awaited statement here widens that window from a tick into however long the await takes.
    const detachRealtime = attachRealtime(served.server, {
        principal: (request) => ports.identity.principal(request),
        frames: { ...callFrames(), ...chatFrames(), ...matchFrames(ports, log) },
        hub,
        config,
        log,
        limits: { sockets: SOCKETS_MOST },
        watch: monitor
    });

    return { served, detachRealtime, serving };
}
