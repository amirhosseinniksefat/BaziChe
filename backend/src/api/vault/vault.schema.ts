import { object, union, literal, number, record, boolean, array, enumOf } from '@azerothjs/schema';
import { string, WEI } from '../../core/lib/wire.ts';
import { BREAK_DAYS, ELIGIBILITIES, ESCROW_STATES } from './vault.policy.ts';

/**
 * The amount the admin money routes take, in wei — the admin vault panel, the shop and the
 * markets still settle in NURA, so their ceiling, fees and withdraw forms name an amount this
 * way. Not a coin amount: coin tables never take one.
 */
export const vaultAmountInput = object({ amount: string({ pattern: WEI }) });

const vaultBalances = object({
    /** The coins in the balance. */
    coins: number({ int: true, min: 0 }),
    /** The coins locked in live tables. */
    locked: number({ int: true, min: 0 })
});

/**
 * The vault as the reader finds it: always open now — coins need no chain — the entry, the prize
 * per player, the games' prizes, the most a table may take, the ladder, whether they may play,
 * and their balance.
 */
export const vaultState = object({
    configured: literal(true),
    entry: number({ int: true, min: 0 }),
    prizePerPlayer: number({ int: true, min: 0 }),
    /** The prize per player each game pays; a game named nowhere pays `prizePerPlayer`. */
    games: record(number()),
    maxStake: number({ int: true, min: 1 }),
    reclaimAfter: number(),
    paused: boolean(),
    ladder: array(string()),
    may: enumOf(ELIGIBILITIES),
    breakUntil: string().optional(),
    balances: vaultBalances.optional()
});

export const vaultGame = object({
    id: string(),
    game: string(),
    amount: number({ int: true, min: 1 }),
    prizePerPlayer: number({ int: true, min: 0 }),
    seats: number(),
    seat: number(),
    state: enumOf(ESCROW_STATES),
    won: boolean().optional(),
    share: number({ int: true, min: 0 }).optional(),
    match: string().optional(),
    at: string()
});

export const vaultGames = object({ games: array(vaultGame), cursor: string().optional() });

export const vaultGamesQuery = object({ cursor: string({ max: 80 }).optional() });

export const vaultBreakInput = object({ days: union(BREAK_DAYS.map((days) => literal(days))) });

export const vaultTermsInput = object({ adult: literal(true) });

/**
 * What a table's stake is, for the client to show before anybody presses ready: the entry in
 * coins, the prize per player of its game, and the caller's balance. Nothing is locked here —
 * the lock happens when every chair is ready.
 */
export const stakeQuote = object({
    stake: number({ int: true, min: 0 }),
    prizePerPlayer: number({ int: true, min: 0 }),
    balance: number({ int: true, min: 0 })
});
