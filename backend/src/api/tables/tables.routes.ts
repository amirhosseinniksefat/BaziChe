import { feature } from '@azerothjs/http/api';
import type { SessionGuard } from '../../core/http/auth.ts';
import { orNotFound } from '../../core/http/found.ts';
import { ack } from '../../core/lib/wire.ts';
import type { MatchPort } from '../matches/matches.contract.ts';
import { watchableTables } from '../matches/matches.contract.ts';
import { matchView } from '../matches/matches.contract.ts';
import { personRef } from '../friends/friends.contract.ts';
import { stakeTerms } from '../vault/vault.contract.ts';
import {
    leaveInput,
    openQuery,
    partyInput,
    partyState,
    quickStakeInput,
    readyInput,
    seatResult,
    tableCreateInput,
    tableList,
    tableQuickInput,
    tableSummary,
    voiceSwitch
} from './tables.schema.ts';
import type { PartyPort, TablePort } from './tables.types.ts';

/** Tables: where people sit down to play, quick tables, and parties that go to one together: the routes. */
export function tablesRoutes(ports: { match: MatchPort; party: PartyPort; table: TablePort }, session: SessionGuard)
{
    return {
        /**
         * Tables.
         *
         * A table is a SEAT CONTAINER. Nothing here starts, plays or scores a game, and nothing
         * pretends to: the domain stops at the seam a game engine plugs into, so the furthest a
         * table gets is `ready` - every chair taken.
         *
         * Guarded at the feature. Reads are open to any signed-in account for a public table,
         * and a table this caller cannot see answers exactly as one that does not exist.
         */
        tables: feature('/tables', [session], (routes) => ({
            /** Where this account is already sitting. Survives a reload and a second device. */
            mine: routes.get('/mine', { output: tableList }, async (context) => ({
                tables: await ports.table.mine(context.principal.userId)
            })),

            create: routes.post('/', { input: tableCreateInput, output: tableSummary }, (context) => ports.table.create(context.principal.userId, context.input)),

            quick: routes.post('/quick', { input: tableQuickInput, output: tableSummary }, (context) => ports.table.quick(context.principal.userId, context.input)),

            quickStake: routes.post('/quick/stake', { input: quickStakeInput, output: stakeTerms }, (context) => ports.table.quickStake(context.principal.userId, context.input.game, context.input.stake)),

            linked: routes.get('/:id/invite/:token', { output: tableSummary }, async (context) =>
                orNotFound(await ports.table.view(context.principal.userId, context.params.id, context.params.token), 'No table there.')),

            claimLinked: routes.post('/:id/invite/:token/seat', { output: seatResult }, async (context) =>
            {
                const { table, seat } = await ports.table.claim(context.principal.userId, context.params.id, context.params.token);
                return seat === null ? { table } : { table, seat };
            }),

            /** Resolves the short code somebody pasted into a chat. */
            byCode: routes.get('/code/:code', { output: tableSummary }, async (context) =>
                orNotFound(await ports.table.byCode(context.principal.userId, context.params.code), 'No table there.')),

            view: routes.get('/:id', { output: tableSummary }, async (context) =>
                orNotFound(await ports.table.view(context.principal.userId, context.params.id), 'No table there.')),

            /**
             * Sits down.
             *
             * 200 either way, with `seat` absent when the table filled up first. Two people
             * reaching for the last chair is the ordinary case, not an exception - and an error
             * would make the loser's client show a failure for something that simply happened.
             */
            claim: routes.post('/:id/seat', { output: seatResult }, async (context) =>
            {
                const claimed = await ports.table.claim(context.principal.userId, context.params.id);
                return claimed.seat === null
                    ? { table: claimed.table }
                    : { table: claimed.table, seat: claimed.seat };
            }),

            leave: routes.post('/:id/leave', { input: leaveInput, output: ack }, async (context) =>
            {
                await ports.table.leave(context.principal.userId, context.params.id, context.input.forfeit);
                return { ok: true };
            }),

            ready: routes.post('/:id/ready', { input: readyInput, output: tableSummary },
                (context) => ports.table.setReady(context.principal.userId, context.params.id, context.input.ready, context.input.signature)),

            stake: routes.post('/:id/stake', { output: stakeTerms }, (context) => ports.table.stake(context.principal.userId, context.params.id)),

            /**
             * Tables with a game running on them, declared BEFORE `/:id` so the literal is not
             * swallowed by the parameter pattern.
             */
            watchable: routes.get('/watching', { query: openQuery, output: watchableTables }, (context) =>
                ports.match.watchable(context.principal.userId, context.query.game ?? null)),

            invite: routes.post('/:id/invite', { input: personRef, output: tableSummary },
                (context) => ports.table.invite(context.principal.userId, context.params.id, context.input.id)),

            remove: routes.post('/:id/remove', { input: personRef, output: tableSummary },
                (context) => ports.table.remove(context.principal.userId, context.params.id, context.input.id)),

            /** The host fills every free chair with AI players, and the game starts. */
            fillAi: routes.post('/:id/fill', { output: tableSummary },
                (context) => ports.table.fillAi(context.principal.userId, context.params.id)),

            close: routes.post('/:id/close', { output: ack }, async (context) =>
            {
                await ports.table.close(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            voice: routes.post('/:id/voice', { input: voiceSwitch, output: tableSummary },
                (context) => ports.table.setVoice(context.principal.userId, context.params.id, context.input.voice)),

            /**
             * Deals the board.
             *
             * A table verb rather than a match one, because until this runs there is no match to
             * address. Any seated player may press it once every chair is taken and everybody is
             * ready: the precondition is already unanimous, so asking the host as well would be
             * ceremony that strands a table whose host closed the tab. Pressing it twice, or four
             * people pressing it at once, answers with the one match that exists.
             */
            start: routes.post('/:id/start', { output: matchView },
                (context) => ports.match.start(context.principal.userId, context.params.id))
        })),

        parties: feature('/parties', [session], (routes) => ({
            state: routes.get('/', { output: partyState }, (context) => ports.party.state(context.principal.userId)),

            invite: routes.post('/', { input: partyInput, output: partyState },
                (context) => ports.party.invite(context.principal.userId, context.input.id, context.input.game)),

            accept: routes.post('/:id/accept', { output: partyState },
                (context) => ports.party.accept(context.principal.userId, context.params.id)),

            decline: routes.post('/:id/decline', { output: ack }, async (context) =>
            {
                await ports.party.decline(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            leave: routes.post('/:id/leave', { output: ack }, async (context) =>
            {
                await ports.party.leave(context.principal.userId, context.params.id);
                return { ok: true };
            })
        }))
    };
}
