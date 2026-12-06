import type { DataSource } from 'typeorm';

import { stuckKindOf, type Stuck } from '../../api/admin/index.ts';
import { createSeatFiller } from '../../api/system/index.ts';
import { strikes } from '../../api/tables/tables.contract.ts';
import { AGENTS } from '../../engines/ai/agents.ts';
import { affectedBy } from '../lib/rows.ts';
import type { WriteListener } from '../realtime/live.ts';
import type { Bells } from './bells.ts';
import type { Games } from './games.ts';
import type { DomainServices } from './services.ts';

export interface TurnSweep
{
    played: number;
    stuck: { matchId: string; game: string; reason: string }[];
}

export interface TableSweep
{
    stoodUp: number;
    closed: number;

    /** Tables closed because nobody had played at them for an hour. */
    idle: number;
    failed: { tableId: string; reason: string }[];
}

const WAITING_SEATS = 500;

const IDLE_TABLES = 200;

const TIDY: Record<string, string> = {
    nonces: `delete from siwe_nonces where expires_at < now() - interval '1 day'`,
    recoveryNonces: `delete from recovery_nonces where expires_at < now() - interval '1 day'`,
    sessions: `delete from sessions
                where expires_at < now() - interval '30 days'
                   or revoked_at < now() - interval '30 days'`,
    pushes: `delete from push_subscriptions where failed_at is not null`
};

export interface SweepsDeps
{
    db: DataSource;
    live?: WriteListener;

    /** Who of these has a socket open now. */
    here: (userIds: readonly string[]) => ReadonlySet<string>;
    services: DomainServices;
    bells: Bells;
    games: Games;

    /** Wakes the stakes' sweep when a match ends. */
    kick: () => void;
}

/** The passes over tables and matches the server runs by itself (`start/jobs.ts` runs them), and the housekeeping. */
export function createSweeps({ db, live, here, services, bells, games, kick }: SweepsDeps)
{
    const { table, match } = services;
    const { courtesy } = bells;
    const { pushMatch, nudgeTurn, finished, startPushed } = games;

    const otherServers = async () =>
        (await db.query<{ others: number }[]>(
            `select count(distinct application_name)::int as others
               from pg_stat_activity
              where datname = current_database()
                and application_name like 'baziche %'
                and application_name <> current_setting('application_name')`
        ))[0].others;

    const tidy = async () =>
    {
        const gone: Record<string, number> = {};

        for (const [what, sql] of Object.entries(TIDY))
        {
            gone[what] = affectedBy(await db.query(sql));
        }

        return gone;
    };

    /** The matches a turn could not be played in, and since when: the admin's overview reads it. */
    const stuckMatches = new Map<string, Stuck>();

    const sweepTurns = async (forMs: number): Promise<TurnSweep> =>
    {
        const until = Date.now() + forMs;
        const stuck: TurnSweep['stuck'] = [];
        let played = 0;

        while (Date.now() < until)
        {
            const expired = await match.expireNext();

            if (expired === null)
            {
                break;
            }

            if (!expired.played)
            {
                stuck.push({ matchId: expired.matchId, game: expired.game, reason: expired.reason });

                if (!stuckMatches.has(expired.matchId))
                {
                    stuckMatches.set(expired.matchId, { since: new Date(), kind: stuckKindOf(expired.reason) });
                }

                continue;
            }

            stuckMatches.delete(expired.matchId);
            played += 1;
            await courtesy('game push', () => pushMatch(expired.matchId, expired.before));

            const load = await match.peek(expired.matchId);

            if (load === null)
            {
                continue;
            }

            await courtesy('turn notice', () => nudgeTurn(load, null));

            if (load.match.finishedAt !== null)
            {
                await finished(expired.matchId);
                live?.tableChanged(load.match.tableId, await table.peopleAt(load.match.tableId));
                kick();
            }
        }

        return { played, stuck };
    };

    let struck: ReadonlySet<string> = new Set<string>();

    const sweepTables = async (): Promise<TableSweep> =>
    {
        const waiting = await table.waitingSeats(WAITING_SEATS);
        const around = here(waiting.map((seat) => seat.userId));
        const { vacate, next } = strikes(struck, waiting.filter((seat) => !around.has(seat.userId)));
        const failed: TableSweep['failed'] = [];
        let stoodUp = 0;
        let closed = 0;

        struck = next;

        for (const seat of vacate)
        {
            const gone = await table.vacate(seat.tableId, seat.userId, here).catch((error: unknown) =>
            {
                failed.push({ tableId: seat.tableId, reason: error instanceof Error ? error.message : String(error) });

                return null;
            });

            if (gone === null)
            {
                continue;
            }

            stoodUp += 1;
            closed += gone.closed ? 1 : 0;

            await courtesy('table ring', async () =>
            {
                if (gone.conversationId !== null)
                {
                    live?.chatChanged(gone.conversationId, seat.userId);
                }
                live?.tableChanged(seat.tableId, [...await table.peopleAt(seat.tableId), seat.userId]);
            });
        }

        let idle = 0;

        for (const tableId of await table.idle(IDLE_TABLES))
        {
            const shut = await table.retire(tableId).catch((error: unknown) =>
            {
                failed.push({ tableId, reason: error instanceof Error ? error.message : String(error) });

                return null;
            });

            if (shut === null)
            {
                continue;
            }

            idle += 1;

            await courtesy('table ring', async () =>
            {
                if (shut.conversationId !== null)
                {
                    live?.chatChanged(shut.conversationId);
                }
                live?.tableChanged(tableId, await table.peopleAt(tableId));
            });
        }

        return { stoodUp, closed, idle, failed };
    };

    const seatFiller = createSeatFiller(db, new Set(Object.keys(AGENTS)));

    const fillSeats = (forMs: number) => seatFiller.sweep(forMs, here, {
        start: async (userId, tableId) =>
        {
            const load = await startPushed(userId, tableId);

            await courtesy('turn notice', () => nudgeTurn(load, userId));
        },
        changed: async (tableId, gone, conversationId) =>
        {
            if (conversationId !== null)
            {
                live?.chatChanged(conversationId, ...gone);
            }
            live?.tableChanged(tableId, [...await table.peopleAt(tableId), ...gone]);
        }
    });

    /**
     * The host's own fill: every free chair taken by a system player, then the game started as the
     * last of them, as the sweep does when a table fills. Answers the refusal, or null once done.
     */
    const fillNow = async (me: string, tableId: string) =>
    {
        const filled = await seatFiller.fillNow(me, tableId);

        if ('refused' in filled)
        {
            return filled.refused;
        }

        if (filled.conversationId !== null)
        {
            live?.chatChanged(filled.conversationId);
        }

        if (filled.last !== null)
        {
            const load = await startPushed(filled.last, tableId);

            await courtesy('turn notice', () => nudgeTurn(load, filled.last));
        }

        return null;
    };

    return { otherServers, tidy, stuckMatches, sweepTurns, sweepTables, fillSeats, fillNow };
}
