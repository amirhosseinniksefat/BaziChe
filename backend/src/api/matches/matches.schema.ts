import { object, number, literal, enumOf, array, boolean } from '@azerothjs/schema';
import { string } from '../../core/lib/wire.ts';
import { matchBoard, matchLog, matchPlay } from '../../engines/engines.schema.ts';
import { tableLook } from '../shop/shop.contract.ts';
import { ESCROW_STATES } from '../vault/vault.contract.ts';

/**
 * One seat, as the ENVELOPE knows it: who is in it and how their match went.
 *
 * Deliberately not where they stand on a board. This shape is shared by every game, and a colour, a
 * set of tokens and a home count are ludo's idea of a seat - a hokm seat has a team and a hand, a
 * poker seat has a stack and two cards nobody else may see. Those live in the board below, which
 * the engine composes PER VIEWER.
 */
export const matchPlayer = object({
    seat: number(),
    ai: literal(true).optional(),
    who: string(),

    /**
     * Turns this seat has let run out IN A ROW, which is the number that decides a forfeit.
     *
     * It travels because the table has to be able to see it. The server plays a missed turn and
     * ends the seat on the third in a row, and until this column reached a screen the whole rule
     * happened silently: nobody knew somebody had gone quiet, nobody knew a seat was one miss from
     * ending, and the first anyone saw was a player vanishing from a game they were in.
     */
    timeouts: number().optional(),

    result: enumOf(['won', 'drawn', 'lost', 'abandoned', 'void']).optional(),

    exit: enumOf(['resign', 'left', 'timeout']).optional(),

    /**
     * What the game did to this seat's rating. Both or neither, and absent for a match that did not
     * move one - a room that emptied is recorded and scores nothing, so a client that renders a
     * change here is rendering something that happened.
     */
    ratingBefore: number().optional(),
    ratingAfter: number().optional(),

    side: number({ int: true, min: 0, max: 8 }).optional(),
    place: number({ int: true, min: 1, max: 9 }).optional(),

    /** What this seat's player had chosen for this game's table as it started; absent when it is all Classic. */
    look: tableLook.optional()
});

export const matchView = object({
    id: string(),
    tableId: string(),
    game: string(),
    rev: number(),
    seats: number(),
    players: array(matchPlayer),

    /** Whose turn it is, as a seat. The engine's own index never crosses the wire. */
    turn: number().optional(),

    /** This viewer's chair, absent for somebody who is only watching. */
    mine: number().optional(),

    /** What this viewer may see of the board, and nothing they may not. */
    view: matchBoard,

    remainingMs: number({ int: true, min: 0 }).optional(),
    winner: number().optional(),
    outcome: enumOf(['won', 'drawn', 'abandoned']).optional(),
    voided: literal(true).optional(),
    startedAt: string(),
    finishedAt: string().optional()
});

export const matchEvent = object({
    rev: number(),
    seat: number(),
    at: string(),
    log: matchLog
});

export const matchDelta = object({ match: matchView, events: array(matchEvent) });

/**
 * What an action answers.
 *
 * `applied` is three values rather than a boolean because "you already did this" and "the board
 * moved on" are different answers, and neither is a failure: a retried request and a tap that
 * crossed a realtime frame are both ordinary. Conflating them is the shape that made an empty
 * presence delta unable to say somebody had left.
 */
export const matchAck = object({
    match: matchView,
    applied: enumOf(['now', 'already', 'stale']),
    actionRev: number({ int: true, min: 1 }).optional(),
    events: array(matchEvent)
});

/**
 * `key` is the caller's name for ONE intention, held across retries. Without it two identical rolls
 * both apply - after a six the turn has not passed, so the second is perfectly legal.
 *
 * `rev` is the revision the caller believed it was acting on, so an action composed against a board
 * that has since moved writes nothing rather than landing for a different reason.
 */
export const matchActionInput = object({
    key: string({ min: 1, max: 64 }),
    rev: number({ int: true, min: 0, max: 2_147_483_647 }).optional()
});

export const matchPlayInput = object({
    key: string({ min: 1, max: 64 }),
    rev: number({ int: true, min: 0, max: 2_147_483_647 }),
    play: matchPlay
});

/**
 * A game as a spectator sees it: the board as it stands, which is the engine's view for no seat.
 *
 * The board inside is an ordinary `matchView` with no `mine` and no `moves`, so it draws through
 * the same renderer a player uses. A watcher has no chair and no legal moves, and a view that
 * cannot name one cannot offer one; nor a hand, a hole card or anything else a seat keeps to itself.
 */
export const matchWatch = object({
    match: matchView,

    /** Whether the game is still being played. */
    live: boolean(),

    events: array(matchEvent)
});

const proofSeat = object({
    seat: number(),
    who: string(),
    address: string(),
    commit: string(),
    secret: string(),
    nonce: string(),
    deadline: number(),
    signature: string()
});

const proofAction = object({
    rev: number(),
    seat: number(),
    kind: enumOf(['open', 'play', 'forfeit']),
    payload: string(),
    events: string(),
    randomness: string()
});

export const matchProof = object({
    randomness: object({
        protocol: literal('stake-v2'),
        matchId: string(),
        lastRev: number({ int: true, min: 1 }),
        voided: boolean()
    }),
    game: string(),
    seats: array(number()),
    chainId: number(),
    vault: string(),
    amount: string(),
    feeBps: number(),
    state: enumOf(ESCROW_STATES),
    players: array(proofSeat),
    actions: array(proofAction),
    openTx: string().optional(),
    closeTx: string().optional()
});

/** One table with a game running on it, as somebody looking for something to watch sees it. */
export const watchableTable = object({
    id: string(),
    aiPlayers: array(string()).optional(),
    code: string(),
    game: string(),
    /** What the host called the table; absent when it was left unnamed. */
    name: string().optional(),
    seats: number(),
    players: array(string()),
    startedAt: string()
});

export const watchableTables = object({ tables: array(watchableTable) });

export const historyQuery = object({ cursor: string().optional() });
