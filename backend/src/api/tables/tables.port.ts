import type { Note } from '../../core/logger.ts';
import type { WriteListener } from '../../core/realtime/live.ts';
import type { MatchLoad, createMatchService } from '../matches/index.ts';
import type { createChatService } from '../chat/index.ts';
import type { createSocialService } from '../friends/index.ts';
import type { Notification } from '../notifications/notifications.contract.ts';
import { seatsOfMask } from '../vault/vault.contract.ts';
import type { createStakeService } from '../vault/index.ts';
import { isClock } from './tables.clocks.ts';
import { noInvitee, tableRefusal, type TableRow, type createTableService } from './tables.service.ts';
import type { TablePort, TableSummary } from './tables.types.ts';

/** What createTablePort is given by the composition root. */
export interface TablePortDeps
{
    note?: Note;
    stakes: ReturnType<typeof createStakeService>;
    table: ReturnType<typeof createTableService>;
    here: (userIds: readonly string[]) => ReadonlySet<string>;
    match: ReturnType<typeof createMatchService>;
    mustTable: (me: string, tableId: string, token?: string) => Promise<TableRow>;
    courtesy: (what: string, run: () => Promise<void>) => Promise<void>;
    startPushed: (me: string, tableId: string) => Promise<MatchLoad>;
    nudgeTurn: (load: MatchLoad, actor: string | null) => Promise<void>;
    ringTable: (row: TableRow, ...also: string[]) => Promise<void>;
    live?: WriteListener;
    social: ReturnType<typeof createSocialService>;
    tell: (input: { userId: string; kind: Notification['kind']; actorId: string | null; ref: Record<string, string>; dedupeKey: string; }) => Promise<void>;
    chat: ReturnType<typeof createChatService>;
    walkAway: (me: string, tableId: string, forfeit: boolean) => Promise<void>;

    /** Fills every free chair with a system player and starts the game; the refusal, or null once done. */
    fillWithAi: (me: string, tableId: string) => Promise<FillRefusal | null>;
}

type FillRefusal ='table-closed' | 'not-host' | 'ai-off' | 'not-ready' | 'ai-none';

const FILL_REFUSED: Record<FillRefusal, () => Error> = {
    'table-closed': () => tableRefusal('table-closed', 'This table is closed.'),
    'not-host': () => tableRefusal('not-host', 'Only the host fills the table.'),
    'ai-off': () => tableRefusal('ai-off', 'This table cannot be filled with AI players.'),
    'not-ready': () => tableRefusal('not-ready', 'Everyone at the table has to be ready, and nobody invited still on the way.'),
    'ai-none': () => tableRefusal('ai-none', 'There are not enough AI players free right now.')
};

/** Tables: where people sit down to play, quick tables, and parties that go to one together: the port the routes call. */
export function createTablePort({ note, stakes, table, here, match, mustTable, courtesy, startPushed, nudgeTurn, ringTable, live, social, tell, chat, walkAway, fillWithAi }: TablePortDeps): TablePort
{
    const asTable = (row: TableRow) =>
    {
        const summary: TableSummary = {
            id: row.id,
            code: row.code,
            ...(row.name === null ? {} : { name: row.name }),
            game: row.game,
            seats: row.seats,
            mode: row.mode,
            privacy: row.privacy,
            target: row.target,
            cube: row.cube,
            blinds: row.blinds,
            ...(isClock(row.clock) ? { clock: row.clock } : {}),
            chat: row.chat,
            voice: row.voice,
            teams: row.teams,
            status: row.status,
            chairs: row.chairs.map((chair) => ({
                seat: chair.seat,
                ready: chair.ready,
                host: chair.host,
                ...(chair.ai ? { ai: true as const } : {}),
                ...(chair.who === null ? {} : { who: chair.who }),
                ...(chair.invited === null ? {} : { invited: chair.invited })
            })),
            taken: row.taken,
            createdAt: row.created_at.toISOString()
        };

        if (row.host !== null)
        {
            summary.host = row.host;
        }
        if (row.mine !== null)
        {
            summary.mine = row.mine;

            // Only somebody sitting here is given the thread. A non-player holding the id could
            // not read it anyway, and an id with no use is an id that should not have been sent.
            if (row.conversation_id !== null)
            {
                summary.conversationId = row.conversation_id;
            }
        }
        if (row.match_id !== null)
        {
            summary.matchId = row.match_id;
        }
        if (row.last_match_id !== null)
        {
            summary.lastMatchId = row.last_match_id;
        }
        if (row.room_id !== null)
        {
            summary.roomId = row.room_id;
        }
        if (row.removed)
        {
            summary.removed = true;
        }
        if (row.closed_by_staff)
        {
            summary.closedBy = 'staff';
        }
        if (row.link_token)
        {
            summary.linkToken = row.link_token;
        }
        if (row.quick)
        {
            summary.quick = true;
        }
        if (row.kept_out.length > 0)
        {
            summary.keptOut = row.kept_out;
        }
        if (row.stake !== null)
        {
            summary.stake = row.stake;
        }
        if (row.money !== null)
        {
            summary.money = {
                state: row.money.state,
                ...(row.money.feeBps === null ? {} : { feeBps: row.money.feeBps }),
                ...(row.money.openTx === null ? {} : { openTx: row.money.openTx }),
                ...(row.money.closeTx === null ? {} : { closeTx: row.money.closeTx }),
                ...(row.money.winners === null ? {} : { winners: seatsOfMask(row.money.winners) }),
                ...(row.money.error === null ? {} : { failed: row.money.error }),
                ...(row.money.blame === null ? {} : { blame: row.money.blame })
            };
        }
        return summary;
    };

    return {
        async quick(me, input)
        {
            const began = performance.now();
            const refused = (error: unknown) =>
            {
                note?.('quick play refused', { game: input.game, who: me, code: (error as { code?: string }).code ?? 'error' });

                throw error;
            };

            // A quick game is always paid: a stake is required, live only, on the ladder,
            // and an account that may play for coins. The lock itself waits until the table
            // fills. A request without a stake is refused rather than opened free.
            if (input.stake === undefined)
            {
                throw tableRefusal('paid-stake', 'Every table is played for 100 Coins.');
            }

            if ((input.mode ?? 'live') !== 'live')
            {
                throw tableRefusal('paid-pace', 'Only a live table can be played for coins.');
            }

            await stakes.prepareSearch(me, input.game, input.stake).catch(refused);

            const found = await table.quick(
                me,
                input,
                here,
                (tx) => match.playingAt(tx, me)
            ).catch(refused);
            let after = await mustTable(me, found.id);
            const outcome = found.seated ? (after.is_host ? 'opened' : 'joined') : after.match_id === null ? 'already waiting' : 'already playing';

            if (after.status === 'ready' && after.chairs.every((chair) => chair.ready))
            {
                await courtesy(after.stake === null ? 'quick start' : 'stake lock', async () =>
                {
                    if (after.stake !== null)
                    {
                        await stakes.lockIfReady(found.id);
                        return;
                    }

                    const load = await startPushed(me, found.id);

                    await courtesy('turn notice', () => nudgeTurn(load, me));
                });
                after = await mustTable(me, found.id);
            }

            if (found.seated)
            {
                await ringTable(after);
            }

            note?.('quick play', {
                game: after.game,
                who: me,
                asked: { seats: input.seats, mode: input.mode, target: input.target, blinds: input.blinds, cube: input.cube, teams: input.teams, clock: input.clock, stake: input.stake },
                outcome,
                table: after.id,
                match: after.match_id,
                taken: after.taken,
                seats: after.seats,
                away: found.passed?.away ?? 0,
                missed: found.passed?.missed ?? 0,
                letGo: found.left?.length ?? 0,
                ms: Math.round(performance.now() - began)
            });

            for (const gone of found.left ?? [])
            {
                await courtesy('table ring', async () =>
                {
                    if (gone.conversationId !== null)
                    {
                        live?.chatChanged(gone.conversationId, me);
                    }
                    live?.tableChanged(gone.tableId, [...await table.peopleAt(gone.tableId), me]);
                });
            }

            return asTable(after);
        },

        async mine(me)
        {
            const rows = await table.mine(me);
            const turns = await match.turnsAt(me, rows.flatMap((row) => row.match_id === null ? [] : [row.match_id]));

            return rows.map((row) =>
            {
                const summary = asTable(row);
                const yourTurn = row.match_id === null ? undefined : turns.get(row.match_id);

                return yourTurn === undefined ? summary : { ...summary, yourTurn };
            });
        },

        async view(me, tableId, token)
        {
            const found = await table.byId(me, tableId, token);

            if (found !== null)
            {
                live?.tableViewed(me, found.id);
            }
            return found === null ? null : asTable(found);
        },

        async byCode(me, code)
        {
            const found = await table.byCode(me, code);
            return found === null ? null : asTable(found);
        },

        async create(me, input)
        {
            const stake = await stakes.mayOpen(me, input.stake, input.mode);
            const guests = await Promise.all(input.invitees.map((handle) => social.personByHandle(handle)));
            const known = guests.filter((person): person is NonNullable<typeof person> => person !== null);

            const made = await table.create(me, { ...input, invitees: known.map((person) => person.id), stake });
            live?.tableChanged(made.id, [me, ...known.map((person) => person.id)]);

            for (const person of known)
            {
                await courtesy('invite notice', () => tell({
                    userId: person.id,
                    kind: 'table-invite',
                    actorId: me,
                    ref: { tableId: made.id },
                    dedupeKey: `table:${ made.id }`
                }));
            }

            /**
             * A table opened in a room is ANNOUNCED there, and that line is the only way anybody
             * learns of it.
             *
             * A room table is deliberately absent from the global open list - that is the whole
             * point of it - so without this the host would be sitting alone at a table nobody
             * else could discover, in the room they opened it for. `courtesy` because the table
             * is the fact and the announcement is the notice: a failed line must not undo an
             * opened table.
             */
            if (made.room_id !== null)
            {
                const host = await social.person(me);

                await courtesy('table line', async () =>
                {
                    await chat.post(
                        made.room_id!,
                        'invite',
                        { key: 'chat.line.table', params: { who: host?.handle ?? '', game: made.game, tableId: made.id } },
                        me
                    );
                    live?.chatChanged(made.room_id!);
                });
            }

            return asTable(made);
        },

        async claim(me, tableId, token)
        {
            const seen = await table.byId(me, tableId, token);

            if (seen !== null && seen.stake !== null && seen.mine === null)
            {
                await stakes.playerOf(me);
            }

            const seat = await table.claimSeat(me, tableId, token);
            const after = await mustTable(me, tableId, seat === null ? token : undefined);

            if (seat !== null)
            {
                await ringTable(after);
            }
            return { table: asTable(after), seat };
        },

        leave: (me, tableId, forfeit) => walkAway(me, tableId, forfeit),

        async setReady(me, tableId, ready)
        {
            const seen = await mustTable(me, tableId);

            if (seen.stake === null)
            {
                await table.setReady(me, seen.id, ready);
            }
            else if (ready)
            {
                await stakes.ready(me, seen.id);
                await courtesy('stake lock', async () =>
                {
                    await stakes.lockIfReady(seen.id);
                });
            }
            else
            {
                await stakes.unready(me, seen.id);
            }

            const after = await mustTable(me, tableId);
            await ringTable(after);
            return asTable(after);
        },

        quickStake: (me, game, stake) => stakes.prepareSearch(me, game, stake),

        async stake(me, tableId)
        {
            const seen = await mustTable(me, tableId);

            return await stakes.prepare(me, seen.id);
        },

        async invite(me, tableId, handle)
        {
            const other = await social.personByHandle(handle);
            if (other === null)
            {
                throw noInvitee();
            }

            await table.invite(me, tableId, other.id);
            const after = await mustTable(me, tableId);

            await tell({
                userId: other.id,
                kind: 'table-invite',
                actorId: me,
                ref: { tableId: after.id },
                dedupeKey: `table:${ after.id }`
            });

            /**
             * And the table's own thread records who was asked.
             *
             * `MessageKind: 'invite'` and `chat.line.invite` were both reserved with nothing
             * writing either. It goes in the TABLE's room rather than into a direct message,
             * deliberately: a line in a DM would create a conversation between two people as a
             * side effect of an invitation, which is a thing nobody asked for. Who was invited
             * is part of this room's history the way who joined a group is part of that one's.
             */
            if (after.conversation_id !== null)
            {
                await courtesy('invite line', async () =>
                {
                    await chat.post(
                        after.conversation_id!,
                        'invite',
                        { key: 'chat.line.invite', params: { who: handle } },
                        me
                    );
                    live?.chatChanged(after.conversation_id!);
                });
            }

            await ringTable(after, other.id);
            return asTable(after);
        },

        async remove(me, tableId, handle)
        {
            const gone = await table.remove(me, tableId, handle);
            const after = await mustTable(me, tableId);

            await courtesy('table ring', async () =>
            {
                if (gone.conversationId !== null)
                {
                    live?.chatChanged(gone.conversationId, gone.userId);
                }
                live?.tableChanged(after.id, [...await table.peopleAt(after.id), gone.userId]);
            });

            await courtesy('removal notice', () => tell({
                userId: gone.userId,
                kind: 'table-removed',
                actorId: me,
                ref: { tableId: after.id, game: after.game },
                dedupeKey: `removed:${ after.id }`
            }));

            return asTable(after);
        },

        async fillAi(me, tableId)
        {
            const before = await mustTable(me, tableId);
            const refused = await fillWithAi(me, before.id);

            if (refused !== null)
            {
                throw FILL_REFUSED[refused]();
            }

            const after = await mustTable(me, tableId);
            await ringTable(after);
            return asTable(after);
        },

        async close(me, tableId)
        {
            const before = await mustTable(me, tableId);
            const people = await table.peopleAt(before.id);

            await table.close(me, before.id);

            if (before.conversation_id !== null)
            {
                live?.chatChanged(before.conversation_id);
            }
            live?.tableChanged(before.id, people);
        },

        async setVoice(me, tableId, voice)
        {
            await table.setVoice(me, tableId, voice);
            const after = await mustTable(me, tableId);
            await ringTable(after);
            return asTable(after);
        }
    };
}
