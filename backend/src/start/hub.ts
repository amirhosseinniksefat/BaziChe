import type { Logger } from '@azerothjs/logger';

import { createIdentityService } from '../api/auth/index.ts';
import { callRoom } from '../api/calls/index.ts';
import { createChatService, createFranking } from '../api/chat/index.ts';
import { maySeeOnline } from '../api/friends/friends.contract.ts';
import { createSocialService } from '../api/friends/index.ts';
import { voiceCall } from '../api/tables/index.ts';
import type { Services } from '../core/compose.ts';
import { dataSource } from '../core/db/data-source.ts';
import type { ServerConfig } from '../core/env.ts';
import { SESSION_TTL_SECONDS } from '../core/http/auth.ts';
import { keyedQueue } from '../core/lib/keyed-queue.ts';
import type { createMonitor } from '../core/ops/monitor.ts';
import { createHub } from '../core/realtime/hub.ts';
import { SOCKETS_PER_ACCOUNT } from '../core/realtime/limits.ts';
import { CALL_ROOM } from '../core/realtime/rooms.ts';

export interface HubStart
{
    config: ServerConfig;
    log: Logger;

    /** The ports, which are built after the hub because they tell it what changed: read when asked. */
    ports: () => Services;

    /** The monitor, read when a frame is delivered. */
    monitor: () => ReturnType<typeof createMonitor>;
}

/**
 * The hub, and the domain services it asks.
 *
 * Built before the ports on purpose: the hub needs domain services to answer its questions, and
 * `buildPorts` needs the hub to notify after a write. The services are cheap closures over the
 * DataSource, so building a second set here costs nothing and keeps the cycle from existing; what
 * the hub asks of the ports and the monitor it asks when the time comes, not when it is built.
 */
export function startHub({ config, log, ports, monitor }: HubStart)
{
    const social = createSocialService(dataSource);
    const chat = createChatService(dataSource, social, createFranking(config.secret));
    const identity = createIdentityService(dataSource, {
        origin: config.origin,
        sessionTtlSeconds: SESSION_TTL_SECONDS
    });

    /** One person's comings and goings in a call's room are written in the order they happened. */
    const moves = keyedQueue();

    const hub = createHub({
        now: () => Date.now(),
        maySeeOnline,
        accountMax: SOCKETS_PER_ACCOUNT,

        async edgesFor(userId)
        {
            const loaded = await social.edgesFor(userId);
            if (loaded === null)
            {
                return { party: { id: userId, isMinor: false, allowStrangerMessages: false, showOnline: false }, handle: userId, friends: new Set(), blocks: new Set(), loadedAt: Date.now() };
            }
            return { ...loaded, loadedAt: Date.now() };
        },

        recipientsOf: (conversationId) => chat.recipients(conversationId),
        aliveSessions: (ids) => identity.aliveSessions(ids),

        touchSeen: (ids) =>
        {
            void social.touchSeen(ids).catch((error) => log.debug('last-seen touch failed', { error }));
        },

        leaving: (ids) =>
        {
            void social.lastSeen(ids).catch((error) => log.debug('last-seen write failed', { error }));
        },

        report: (error, where) => log.error('realtime failure', { where, error }),

        async voiceCall(userId, room)
        {
            if (room.startsWith(CALL_ROOM))
            {
                return await callRoom(dataSource, userId, room);
            }

            const call = await voiceCall(dataSource, userId, room);

            return call === null ? null : { call, held: false, lines: true, most: null };
        },

        voiceMoved: (userId, call, here) =>
        {
            void moves.run(userId, () => ports().jobs.callMoved(userId, call, here))
                .catch((error: unknown) => log.error('realtime failure', { where: 'realtime.call', error }));
        },

        async mayTalk(a, b)
        {
            const [there, back] = await Promise.all([social.mayMessage(a, b), social.mayMessage(b, a)]);
            return there === null && back === null;
        },

        pulse: () => ports().pulse(),

        delivered: (ms) => monitor().delivered(ms)
    });

    return { hub, chat };
}
