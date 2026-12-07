import type { EntityManager } from 'typeorm';

import { TABLE_PRIZE_PER_PLAYER, houseOf, potOf, winnerShareOf } from './coins.policy.ts';
import type { CoinService } from './coins.service.ts';

/**
 * A paid table's stakes, held in coins instead of on a chain: locked when the table fills, paid
 * to the winner when it ends, given back when it falls apart. Every move runs inside the
 * caller's own transaction (the match's), under the balances' row locks, and carries the match
 * in its ledger key, so a table settled twice still pays once.
 *
 * This is the piece the vault's escrow calls once its chain locking is retired: `lock` where the
 * vault locks, `settle` where it pays the winner, `refund` where it gives the stakes back.
 *
 * The economy (2026-12-07 ~11:17, floor settled ~11:24, replaces the earlier 5% fee): every
 * player pays the entry; the winner's prize is HALF the pot — the prize per player times the
 * seats — with a 150 floor, so a 2-player winner still profits. The other half stays with the
 * app and reaches no account. Worked examples (entry 100): 2 players → pot 200 → winner 150,
 * app 50; 4 players (Ludo) → pot 400 → winner 200, app 200. The entry is the table's own stake;
 * the prize per player comes from the table's game (`prizeFor`), overridable per table.
 *
 * TEAM GAMES — SETTLED by the user 2026-12-07 ~11:25: the floor applies PER WINNER. In a 2v2
 * (Hokm, Ludo 2v2 — 4 players) the solo prize would be 200 and splitting it evenly would pay
 * each winner 100 — net zero. So each winner's share is floored at 150: team prize 300 total
 * (150 per winner, net +50 each), app keeps 100 (pot 400 − 300). `settle` below pays the floored
 * share to each winner.
 */
export function createCoinEscrow(coins: CoinService)
{
    return {
        /** Locks every seat's entry for `matchId`. Throws `coins-funds` when a seat is short. */
        async lock(runner: EntityManager, matchId: string, seats: readonly { userId: string; entry: number }[])
        {
            for (const seat of seats)
            {
                if (seat.entry > 0)
                {
                    await coins.apply(runner, seat.userId, -seat.entry, 'table-entry', matchId, `table-entry:${ matchId }:${ seat.userId }`);
                }
            }
        },

        /**
         * Pays the winner's prize to `winners`: each winner's floored share (`winnerShareOf` —
         * solo: the whole prize; a 2v2 team win: 150 each, 300 total). A winner paid already
         * (the same key) is paid nothing again. The house half is never credited anywhere.
         */
        async settle(runner: EntityManager, matchId: string, winners: readonly string[], entry: number, seats: number, prizePerPlayer: number = TABLE_PRIZE_PER_PLAYER)
        {
            const pot = potOf(entry, seats);
            const share = winnerShareOf(seats, winners.length, prizePerPlayer);
            const prize = share * winners.length;

            for (const winner of winners)
            {
                if (share > 0)
                {
                    await coins.apply(runner, winner, share, 'table-win', matchId, `table-win:${ matchId }:${ winner }`);
                }
            }

            return { pot, prize, house: houseOf(entry, seats, prizePerPlayer, winners.length), share };
        },

        /** Gives every seat's entry back for `matchId`: a table that never played. */
        async refund(runner: EntityManager, matchId: string, seats: readonly { userId: string; entry: number }[])
        {
            for (const seat of seats)
            {
                if (seat.entry > 0)
                {
                    await coins.apply(runner, seat.userId, seat.entry, 'table-refund', matchId, `table-refund:${ matchId }:${ seat.userId }`);
                }
            }
        }
    };
}

export type CoinEscrow = ReturnType<typeof createCoinEscrow>;
