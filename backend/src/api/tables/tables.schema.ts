import { array, boolean, enumOf, literal, number, object } from '@azerothjs/schema';
import { VOICE_SCOPES } from './tables.voices.ts';
import { string } from '../../core/lib/wire.ts';
import { ESCROW_STATES } from '../vault/vault.contract.ts';
import { CLOCKS } from './tables.clocks.ts';
import { TABLE_NAME, TABLE_NAME_MAX } from './tables.name.ts';
import { PARTY_STAGES, PARTY_ENDS } from './party/party.rules.ts';

export const voiceScope = enumOf(VOICE_SCOPES);

export const voiceSwitch = object({ voice: voiceScope });

export const tableMode = enumOf(['live', 'turns']);

/**
 * Who may sit down, and every level is read by a query.
 *
 * `invite` is what `private` was called while it did nothing at all - `byId` had no privacy check,
 * so a table offered as "Only people you invite can sit down" was joinable by anybody holding the
 * code. `friends` was equally empty, because the open list filtered on `public` strictly and a
 * friends table was therefore invisible to friends too.
 *
 * `room` cannot be CHOSEN on this input. It is what a table gets by being opened from a
 * conversation, and `create` derives it from whether a room came with the request - the two are one
 * fact, and a caller able to send them separately is a caller able to send a `public` table with a
 * private group's room attached to it.
 */
export const tablePrivacy = enumOf(['invite', 'room', 'friends', 'public']);

export const tableLinkAudience = enumOf(['friends', 'everyone']);

/** The three levels a table with blinds can be played at. A closed set, so it is an enum. */
export const tableBlinds = enumOf(['low', 'mid', 'high']);

/**
 * `ready` means every chair is taken. It does NOT mean playing.
 *
 * There is no game engine behind a table and none is implied: this domain stops at the seam a
 * game plugs into, and a status that claimed otherwise would be the first thing in it that was
 * not true.
 */
export const tableStatus = enumOf(['open', 'ready', 'playing', 'closed']);

export const tableMoney = object({
    state: enumOf(ESCROW_STATES),
    /** The chain fee this game was opened under — null for coin games, which pay no fee. */
    feeBps: number().optional(),
    openTx: string().optional(),
    closeTx: string().optional(),
    winners: array(number()).optional(),
    failed: string().optional(),
    blame: string().optional()
});

/** One chair. `who` and `invited` are handles, because that is how the wire names a person. */
export const tableSeat = object({
    seat: number(),
    ai: literal(true).optional(),
    who: string().optional(),
    invited: string().optional(),
    ready: boolean(),
    host: boolean()
});

/**
 * A table, as everything that renders one needs it.
 *
 * `id` is the uuid and `code` is the short thing a person reads out - unlike a group, whose slug
 * IS its id, because a table code is disposable and a table is usually reached by link.
 */
export const tableSummary = object({
    id: string(),
    code: string(),

    /** What the host called the table, absent when they left it unnamed. */
    name: string().optional(),
    game: string(),
    seats: number(),
    mode: tableMode,
    privacy: tablePrivacy,
    target: number(),
    cube: boolean(),
    blinds: string(),

    /** The time control each side plays under (`table/clocks.ts`). Absent at a game with none and at a turn-based table. */
    clock: enumOf(CLOCKS).optional(),
    chat: boolean(),
    voice: voiceScope,
    teams: boolean(),
    status: tableStatus,
    host: string().optional(),
    chairs: array(tableSeat),
    taken: number(),

    /** This viewer's chair, absent when they are not sitting here. */
    mine: number().optional(),

    /** Absent for somebody who has not sat down: no chair, no thread. */
    conversationId: string().optional(),

    /** The game being played here, absent until somebody starts one. */
    matchId: string().optional(),

    lastMatchId: string().optional(),

    yourTurn: boolean().optional(),

    /**
     * The conversation this table was opened in, absent for a table opened from the games pages.
     *
     * Not the table's own `conversationId`, which every table has. This is the room whose members
     * are its guest list, and it is on the wire so a client can say "in Friday Night Crew" rather
     * than leaving a person to wonder why a table they can see is not in the public list.
     */
    roomId: string().optional(),

    removed: boolean().optional(),

    closedBy: literal('staff').optional(),

    quick: boolean().optional(),
    linkToken: string().optional(),

    keptOut: array(string()).optional(),

    stake: string().optional(),

    money: tableMoney.optional(),

    createdAt: string()
});

export const tableList = object({ tables: array(tableSummary) });

export const tableCreateInput = object({
    linkAudience: tableLinkAudience.optional(),

    /** Optional: English letters, digits and `_`, at most 16 (`tables.name.ts`). */
    name: string({ min: 1, max: TABLE_NAME_MAX, pattern: TABLE_NAME }).optional(),
    game: string({ max: 32 }),
    seats: number({ int: true, min: 2, max: 32 }),
    mode: tableMode,
    privacy: tablePrivacy,
    target: number({ int: true, min: 0, max: 9999 }),
    cube: boolean(),
    blinds: tableBlinds,

    /** Asked for, and normalized like the cube: a game with no controls, or a turn-based table, stores none. */
    clock: enumOf(CLOCKS).optional(),
    chat: boolean(),
    voice: voiceScope,
    teams: boolean(),

    /** Handles. Each one holds a chair until they take it or the host gives it away. */
    invitees: array(string({ max: 32 })),

    /**
     * The conversation to open this table IN, making its members the guest list.
     *
     * Absent for a table opened from the games pages, which is the global kind. Present for one
     * opened from a chat thread or a group, which is the kind the other people in that room can
     * join and nobody else can see - and it DECIDES the privacy rather than travelling beside it,
     * so `privacy` is ignored when this is here.
     */
    roomId: string({ max: 64 }).optional(),

    stake: string({ max: 40 }).optional()
});

export const tableQuickInput = object({
    humansOnly: boolean().optional(),
    game: string({ max: 32 }),
    seats: number({ int: true, min: 2, max: 9 }).optional(),
    mode: tableMode.optional(),
    target: number({ int: true, min: 1, max: 9999 }).optional(),
    blinds: tableBlinds.optional(),
    cube: boolean().optional(),
    teams: boolean().optional(),
    clock: enumOf(CLOCKS).optional(),
    voice: voiceScope,
    stake: string({ max: 40 }).optional()
});

export const quickStakeInput = object({ game: string({ max: 32 }), stake: string({ max: 40 }) });

export const readyInput = object({ ready: boolean() });

export const leaveInput = object({ forfeit: boolean() });

export const openQuery = object({ game: string().optional(), mode: tableMode.optional() });

/** What a seat claim answers: the chair, or nothing when there was none to be had. */
export const seatResult = object({
    table: tableSummary,
    seat: number().optional()
});

export const partyStage = enumOf(PARTY_STAGES);

export const partyEnd = enumOf(PARTY_ENDS);

export const partyView = object({
    id: string(),
    game: string(),
    leader: string(),
    member: string(),
    stage: partyStage,
    remainingMs: number({ int: true, min: 0 })
});

export const partyInvite = object({
    id: string(),
    game: string(),
    from: string(),
    remainingMs: number({ int: true, min: 0 })
});

export const partyEnded = object({
    id: string(),
    reason: partyEnd,
    by: string().optional()
});

export const partyState = object({
    party: partyView.optional(),
    invites: array(partyInvite),
    ended: partyEnded.optional()
});

export const partyInput = object({
    id: string({ max: 32 }),
    game: string({ max: 32 })
});
