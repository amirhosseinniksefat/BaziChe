import type { MatchPlay } from '../../engines/engines.schema.ts';
import { WATCH_TAIL } from '../../engines/shared/turns.ts';
import type { createAchieveService } from '../profile/index.ts';
import type { createTableService } from '../tables/index.ts';
import type { createStakeService } from '../vault/index.ts';
import { voidedOf, type MatchLoad, type createMatchService } from './matches.service.ts';
import type { MatchEventLog, MatchPort, MatchView } from './matches.types.ts';

const WATCHABLE_MAX = 48;

/** What createMatchPort is given by the composition root. */
export interface MatchPortDeps
{
    match: ReturnType<typeof createMatchService>;
    asMatch: (load: MatchLoad) => MatchView;
    logged: (events: { rev: number; seat: number; at: Date; log: MatchEventLog['log'] }[]) => MatchEventLog[];
    startPushed: (me: string, tableId: string) => Promise<MatchLoad>;
    courtesy: (what: string, run: () => Promise<void>) => Promise<void>;
    nudgeTurn: (load: MatchLoad, actor: string | null) => Promise<void>;
    played: (me: string, matchId: string, want: { play: MatchPlay | null; key: string; rev?: number }) => Promise<{ match: MatchView; applied: 'now' | 'already' | 'stale'; actionRev?: number; events: MatchEventLog[] }>;
    achieve: ReturnType<typeof createAchieveService>;
    table: ReturnType<typeof createTableService>;
    stakes: ReturnType<typeof createStakeService>;
}

/** Matches: games being played and played, the actions in them and their records: the port the routes call. */
export function createMatchPort({ match, asMatch, logged, startPushed, courtesy, nudgeTurn, played, achieve, table, stakes }: MatchPortDeps): MatchPort
{
    return {
        view: async (me, matchId) =>
        {
            const load = await match.view(me, matchId);

            return load === null ? null : asMatch(load);
        },

        since: async (me, matchId, rev) =>
        {
            const found = await match.since(me, matchId, rev);

            if (found === null)
            {
                return null;
            }

            return { match: asMatch(found.load), events: logged(found.events) };
        },

        start: async (me, tableId) =>
        {
            const load = await startPushed(me, tableId);

            await courtesy('turn notice', () => nudgeTurn(load, me));

            return asMatch(load);
        },

        play: async (me, matchId, input) =>
            await played(me, matchId, { play: input.play, key: input.key, rev: input.rev }),

        resign: async (me, matchId, input) => await played(me, matchId, { play: null, key: input.key, rev: input.rev }),

        history: (me, cursor) => match.history(me, cursor),

        record: (handle) => achieve.recordOf(handle),
        ladder: (handle, game, family) => achieve.ladderOf(handle, game, family),

        leaderboard: (game, window, after) => achieve.leaderboardOf(game, window, after),

        /**
         * The game as it stands, for nobody's seat. What a watcher may see is the engine's view
         * and log for no seat, never a matter of when they look: a live board tells a watcher
         * strictly less than it tells any player, and anybody who wanted to coach a player could
         * watch that player's own screen, so the thirty seconds watchers were held back protected
         * nothing.
         */
        async watch(me, matchId, rev)
        {
            const load = await match.peek(matchId);

            if (load === null)
            {
                return null;
            }

            /**
             * Checked whether or not the game is still going.
             *
             * It used to be `found.live && ...`, which read as an optimisation and was a hole:
             * a match that had FINISHED skipped the table check entirely, so any signed-in
             * caller holding a match id could read the final board of a game played at a
             * private room table they were never in - the players, the positions and who won.
             * A game being over does not make the room it was played in public.
             */
            if (!await table.watchableTable(me, load.match.tableId))
            {
                return null;
            }

            const shown = load.match.rev;
            const from = rev === null || !Number.isFinite(rev) ? shown : Math.min(Math.max(Math.trunc(rev), 0), shown);
            const events = shown - from > WATCH_TAIL ? [] : await match.told(load, from);

            return { match: asMatch(load), live: load.match.finishedAt === null, events: logged(events) };
        },

        async proof(me, matchId)
        {
            const played = await match.proof(me, matchId);
            const paid = played === null ? null : await stakes.proofOf(matchId);

            if (played === null || paid === null)
            {
                return null;
            }

            const who = new Map(played.players.map((player) => [player.seat, player.who]));

            return {
                randomness: {
                    protocol: 'stake-v2',
                    matchId: played.match.id,
                    lastRev: played.match.rev,
                    voided: voidedOf(played.match.state)
                },
                game: played.match.game,
                seats: played.players.map((player) => player.seat),
                chainId: paid.chainId,
                vault: paid.vault,
                amount: paid.escrow.amount,
                feeBps: paid.escrow.feeBps,
                state: paid.escrow.state,
                players: paid.seats.map((seat) => ({
                    seat: seat.seat,
                    who: who.get(seat.seat) ?? '',
                    address: seat.address,
                    commit: seat.commitment,
                    secret: seat.secret,
                    nonce: seat.nonce,
                    deadline: Math.floor(seat.deadline.getTime() / 1000),
                    signature: seat.signature
                })),
                actions: played.actions.map((action) => ({
                    rev: action.rev,
                    seat: action.seat,
                    kind: action.kind,
                    payload: JSON.stringify(action.payload),
                    events: JSON.stringify(action.events),
                    randomness: JSON.stringify(action.randomness ?? null)
                })),
                ...(paid.escrow.openTx === null ? {} : { openTx: paid.escrow.openTx }),
                ...(paid.escrow.closeTx === null ? {} : { closeTx: paid.escrow.closeTx })
            };
        },

        async watchable(me, game)
        {
            const rows = await table.watchable(me, game, WATCHABLE_MAX);

            return {
                tables: rows.map((row) => ({
                    id: row.id,
                    code: row.code,
                    game: row.game,
                    ...(row.name == null ? {} : { name: row.name }),
                    seats: row.seats,
                    players: row.players ?? [],
                    ...(row.ai_players == null ? {} : { aiPlayers: row.ai_players }),
                    startedAt: row.started_at.toISOString()
                }))
            };
        }
    };
}
