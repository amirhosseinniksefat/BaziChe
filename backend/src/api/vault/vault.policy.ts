/**
 * The stakes a table may be played for, in whole coins. A coin is one whole coin in the database;
 * there is no smaller unit, no token and no chain behind it.
 *
 * The table economy lives in one place — `api/coins/coins.policy.ts` — and this file re-exports
 * it: entry 100, prize 50 per player, winner takes half the pot with a 150 floor (see there). A percentage fee
 * no longer exists anywhere.
 *
 * `WEI_PER_NURA` and `weiOf` stay, and only for the forecast markets and the admin shop money,
 * which still settle in NURA and still import them: they are not the vault's any more, and they go
 * when the markets do.
 */
import { GAME_PRIZE_PER_PLAYER, TABLE_ENTRY_FEE, TABLE_PRIZE_MIN, TABLE_PRIZE_PER_PLAYER, houseOf, potOf, prizeFor, prizeOf, prizeShareOf, prizeTotalOf, winnerShareOf } from '../coins/coins.contract.ts';

export { GAME_PRIZE_PER_PLAYER, TABLE_ENTRY_FEE, TABLE_PRIZE_MIN, TABLE_PRIZE_PER_PLAYER, houseOf, potOf, prizeFor, prizeOf, prizeShareOf, prizeTotalOf, winnerShareOf };

/** The ladder a quick game offers: free tables aside, these are the entries a table may take. */
export const LADDER_COINS = [100, 500, 2_000, 10_000, 50_000] as const;

/** The ladder as the wire carries it: strings, because a stake travels as a string and a table's stake is compared as one. */
export const STAKE_LADDER: readonly string[] = LADDER_COINS.map((coins) => String(coins));

/** The most coins a table may be played for. */
export const MAX_STAKE_COINS = 1_000_000;

/** The least a table may be opened for: 100 coins, the example entry fee and the smallest paid rung. */
export const MIN_TABLE_STAKE = 100;

export const BREAK_DAYS = [1, 7, 30] as const;

export type BreakDays = typeof BREAK_DAYS[number];

export const ESCROW_STATES = ['locking', 'open', 'settling', 'settled', 'refunding', 'refunded', 'reclaimed', 'failed'] as const;

export type EscrowState = typeof ESCROW_STATES[number];

export const ELIGIBILITIES = ['yes', 'paid-wallet', 'paid-minor', 'paid-terms', 'paid-break'] as const;

export type Eligibility = typeof ELIGIBILITIES[number];

export interface Standing
{
    address: string | null;
    minor: boolean;
    accepted: boolean;
    onBreak: boolean;
}

/**
 * Whether this account may play for coins.
 *
 * The questions are asked in order: a wallet, then age, then the terms, then a break. The wallet
 * question is only asked where a wallet is still the way in — the forecast markets — and the coin
 * tables pass `{ wallet: false }`: a password account has no wallet, and a missing wallet must
 * not lock every coin table for it.
 */
export function eligibilityOf(standing: Standing, opts: { wallet?: boolean } = {}): Eligibility
{
    if ((opts.wallet ?? true) && standing.address === null)
    {
        return 'paid-wallet';
    }

    if (standing.minor)
    {
        return 'paid-minor';
    }

    if (!standing.accepted)
    {
        return 'paid-terms';
    }

    return standing.onBreak ? 'paid-break' : 'yes';
}

/** A stake as the wire carries it: whole coins, above nothing, in at most ten digits. */
export function coinOf(text: string)
{
    if (!/^[0-9]{1,10}$/.test(text))
    {
        return null;
    }

    const coins = Number(text);
    return coins > 0 ? coins : null;
}

/**
 * A stake somebody chose for a table they open: from 100 coins to the app's most, and never past
 * what the vault itself will hold. Quick play keeps to the ladder, where two people have to ask for the same one.
 */
export function fitsVault(amount: string, ceiling: number)
{
    const coins = coinOf(amount);

    return coins !== null && coins >= MIN_TABLE_STAKE && coins <= ceiling && coins <= MAX_STAKE_COINS;
}

export function onLadder(amount: string, ceiling: number)
{
    return STAKE_LADDER.includes(amount) && Number(amount) <= ceiling && Number(amount) <= MAX_STAKE_COINS;
}

export function maskOf(seats: readonly number[])
{
    return seats.reduce((mask, seat) => mask | (1 << seat), 0);
}

export function seatsOfMask(mask: number)
{
    const seats: number[] = [];

    for (let seat = 0; seat < 9; seat += 1)
    {
        if ((mask >> seat) & 1)
        {
            seats.push(seat);
        }
    }

    return seats;
}

/** Kept for the forecast markets, which still settle in NURA. Not the vault's any more. */
export const WEI_PER_NURA = 10n ** 18n;

/** Kept for the forecast markets, which still settle in NURA. Not the vault's any more. */
export function weiOf(text: string)
{
    if (!/^[0-9]{1,40}$/.test(text))
    {
        return null;
    }

    const wei = BigInt(text);
    return wei > 0n ? wei : null;
}

/**
 * Kept for the admin vault panel and the stake-rate UI, which still settle in NURA, and for the
 * forecast markets' admin money: the fee band a vault may charge, the most it may hold, and the
 * step a stake must keep to. They are not the coin vault's any more, and they go when the admin
 * panel gets its coin version (per-game prize control instead of a fee).
 */
export const MIN_FEE_BPS = 100;

/** The most a vault fee may be: 15%. */
export const MAX_FEE_BPS = 1_500;

/** The most NURA a vault may hold, as the admin panel names it. */
export const MAX_STAKE_NURA = 10_000_000;

/** The most NURA a vault may hold, in wei. */
export const MAX_STAKE_WEI = BigInt(MAX_STAKE_NURA) * WEI_PER_NURA;

/** The step a NURA stake must keep to: 0.0001 NURA. */
export const STAKE_STEP_WEI = 10n ** 14n;
