import { HttpError } from '@azerothjs/http';
import { IsNull, LessThan, type DataSource, type EntityManager } from 'typeorm';

import { cursorOf, keyOf, keysetAfter, olderThan } from '../../core/lib/keyset.ts';
import { COIN_REFUSALS, type CoinRefusal } from './coins.refusals.ts';
import { COIN_START, dailyFor, dayOf, OPEN_FOR_MS, PASS_ROWS, discountBonusOf, totalOf, type CoinPack, type LedgerReason } from './coins.policy.ts';
import { createDiscountService } from './discounts.ts';
import { CoinBalance } from './entities/coin-balance.entity.ts';
import { CoinLedger } from './entities/coin-ledger.entity.ts';
import { CoinOrder } from './entities/coin-order.entity.ts';

/** How many ledger rows one page holds. */
const PAGE = 50;

/** How long after a daily claim the next one opens: a rolling day per account. */
const DAILY_WAIT_MS = 24 * 60 * 60_000;

const refuse = (word: CoinRefusal, message: string) => new HttpError(COIN_REFUSALS[word], message, { code: word });

/**
 * The coins' rows: the balances, the ledger, and the Myket orders. Every move of a balance is a
 * conditional write under that balance's row lock, in the same transaction as its ledger row, so
 * two moves at once queue behind each other and a balance never goes below zero; a move with an
 * idempotency key writes its ledger row once and a second try finds it already there.
 */
export function createCoinService(db: DataSource)
{
    const balances = (runner: DataSource | EntityManager) => runner.getRepository(CoinBalance);
    const ledger = (runner: DataSource | EntityManager) => runner.getRepository(CoinLedger);
    const orders = () => db.getRepository(CoinOrder);
    const discounts = createDiscountService(db);

    /** Makes the balance row when there is none, with the starting coins and their ledger row, once. */
    const ensure = async (runner: EntityManager, userId: string) =>
    {
        await balances(runner).createQueryBuilder()
            .insert().values({ userId, balance: COIN_START, dailyStreak: 0 }).orIgnore().execute();
        await ledger(runner).createQueryBuilder()
            .insert().values({
                userId,
                amount: COIN_START,
                balanceAfter: COIN_START,
                reason: 'signup' as const,
                refId: null,
                idempotencyKey: `signup:${ userId }`
            }).orIgnore().execute();
    };

    /** The balance row, made when missing and held for the transaction when asked. */
    const row = async (runner: EntityManager, userId: string, lock: boolean) =>
    {
        await ensure(runner, userId);

        const found = lock
            ? await balances(runner).findOne({ where: { userId }, lock: { mode: 'pessimistic_write' } })
            : await balances(runner).findOneBy({ userId });

        if (found === null)
        {
            throw new Error('a balance row that was just made is not there');
        }

        return found;
    };

    const moved = async (where: Parameters<ReturnType<typeof orders>['update']>[0], to: Parameters<ReturnType<typeof orders>['update']>[1]) =>
        ((await orders().update(where, to)).affected ?? 0) > 0;

    return {
        /**
         * Grants the starting coins to an account that has none yet: makes its balance row, with
         * the starting coins and their ledger row, once. Idempotent — a second call finds the row
         * already there. Sign-up calls this so the balance is there the moment the home page loads.
         */
        async ensure(userId: string)
        {
            await db.transaction(async (tx) => ensure(tx, userId));
        },

        /** The coins an account holds, making its row (with the starting coins) the first time. */
        async balanceOf(userId: string)
        {
            const held = await db.transaction(async (tx) => row(tx, userId, false));

            return {
                coins: held.balance,
                streak: held.dailyStreak,
                ...(held.lastDailyAt === null ? {} : { lastDaily: dayOf(held.lastDailyAt) }),
                ...(held.lastDailyAt === null ? {} : { nextDailyAt: new Date(held.lastDailyAt.getTime() + DAILY_WAIT_MS).toISOString() })
            };
        },

        /**
         * Moves `amount` coins for `userId` inside the caller's transaction: locks the balance row,
         * writes the ledger row first (a key already there means the move already happened), then
         * the balance. Answers whether the move was made, and the balance it leaves. A move that
         * would take the balance below zero is refused and nothing is written.
         */
        async apply(runner: EntityManager, userId: string, amount: number, reason: LedgerReason, refId: string | null = null, key: string | null = null)
        {
            const held = await row(runner, userId, true);
            const after = held.balance + amount;

            if (key !== null)
            {
                const written = await ledger(runner).createQueryBuilder()
                    .insert().values({ userId, amount, balanceAfter: after, reason, refId, idempotencyKey: key })
                    .orIgnore().execute();

                if ((written.raw as unknown[]).length === 0)
                {
                    return { applied: false, balance: held.balance };
                }
            }
            else
            {
                await ledger(runner).insert({ userId, amount, balanceAfter: after, reason, refId, idempotencyKey: null });
            }

            if (after < 0)
            {
                throw refuse('coins-funds', 'That costs more coins than this account holds.');
            }

            await balances(runner).update({ userId }, { balance: after });

            return { applied: true, balance: after };
        },

        /**
         * The daily claim: a flat 200 coins, once per rolling 24 hours per account. The
         * ledger key is the claim's own timestamp, so a claim retried after a crash is
         * still one claim; the next claim opens 24 hours after this one, and the answer
         * carries that time so the page can count down to it.
         */
        async claimDaily(userId: string, now: Date = new Date())
        {
            return await db.transaction(async (tx) =>
            {
                const held = await row(tx, userId, true);
                const last = held.lastDailyAt;

                if (last !== null && now.getTime() - last.getTime() < DAILY_WAIT_MS)
                {
                    throw refuse('coins-daily', 'The daily coins were already claimed. Come back when the timer runs out.');
                }

                const claimed = dailyFor(1);
                const moved = await this.apply(tx, userId, claimed, 'daily', null, `daily:${ userId }:${ now.toISOString() }`);

                if (!moved.applied)
                {
                    throw refuse('coins-daily', 'The daily coins were already claimed.');
                }

                await balances(tx).update({ userId }, { lastDailyAt: now });

                return { coins: moved.balance, claimed, streak: held.dailyStreak, nextDailyAt: new Date(now.getTime() + DAILY_WAIT_MS).toISOString() };
            });
        },

        /** The ledger, newest first, fifty a page. */
        async history(userId: string, cursor: string | null)
        {
            const after = keysetAfter(cursor);
            const query = ledger(db).createQueryBuilder('l')
                .select('l.id', 'id')
                .addSelect('l.amount', 'amount')
                .addSelect('l.balance_after', 'balance_after')
                .addSelect('l.reason', 'reason')
                .addSelect('l.ref_id', 'ref_id')
                .addSelect('l.created_at', 'created_at')
                .addSelect(keyOf('l.created_at'), 'at_key')
                .where('l.user_id = :userId', { userId });

            if (after !== null)
            {
                query.andWhere(olderThan('l.created_at', 'l.id'), after);
            }

            const rows = await query.orderBy('l.created_at', 'DESC').addOrderBy('l.id', 'DESC')
                .limit(PAGE + 1).getRawMany<{ id: string; amount: number; balance_after: number; reason: string; ref_id: string | null; created_at: Date; at_key: string }>();

            return {
                entries: rows.slice(0, PAGE).map((entry) => ({
                    id: entry.id,
                    amount: entry.amount,
                    balance: entry.balance_after,
                    reason: entry.reason as LedgerReason,
                    at: new Date(entry.created_at).toISOString(),
                    ...(entry.ref_id === null ? {} : { ref: entry.ref_id })
                })),
                ...cursorOf(rows, PAGE)
            };
        },

        /** A coin order, written before the store is asked. */
        async openOrder(buyerId: string, order: { sku: string; store: string; coins: number; bonus: number; price: number })
        {
            const created = orders().create({ buyerId, ...order, state: 'open', purchaseToken: null, code: null });

            return (await orders().save(created)).id;
        },

        /**
         * What a code does to a pack: the percent, the extra coins it adds, the coins the pack
         * gives in all, and whether the pack is free. Takes no use: the preview only reads.
         */
        async previewPack(pack: CoinPack, code: string | undefined, now: Date = new Date())
        {
            if (code === undefined || code.trim() === '')
            {
                return { percent: 0, bonus: 0, total: totalOf(pack.coins), free: false };
            }

            const row = await db.transaction(async (tx) => discounts.checkIn(tx, code, now));
            const extra = discountBonusOf(pack.coins, row.percent);

            return { percent: row.percent, bonus: extra, total: totalOf(pack.coins) + extra, free: row.percent === 100 };
        },

        /**
         * A coin order with a code, written before the store is asked: the code's use is taken
         * in the same transaction as the order, so a code is never spent without an order to
         * show for it, and the order carries the code so its use is given back if the purchase
         * fails. The bonus folds the code's extra coins in with the pack's own 5%.
         */
        async openDiscountedOrder(buyerId: string, order: { sku: string; store: string; coins: number; bonus: number; price: number }, code: string, now: Date = new Date())
        {
            return await db.transaction(async (tx) =>
            {
                const redeemed = await discounts.redeemIn(tx, code, now);
                const created = tx.getRepository(CoinOrder).create({
                    buyerId, ...order, state: 'open', purchaseToken: null, code: redeemed.code
                });

                return (await tx.getRepository(CoinOrder).save(created)).id;
            });
        },

        /**
         * A free pack — a 100% code — with no store payment at all: the code's use is taken,
         * the order is written already paid and credited, and the coins move in the same
         * transaction, so a free pack is never half-given. The order still carries the pack's
         * list price: the table's check needs a price above zero, and it is what the pack
         * would have cost.
         */
        async grantFreePack(buyerId: string, order: { sku: string; store: string; coins: number; bonus: number; price: number }, code: string, now: Date = new Date())
        {
            return await db.transaction(async (tx) =>
            {
                const redeemed = await discounts.redeemIn(tx, code, now);

                if (redeemed.percent !== 100)
                {
                    throw new Error('a code below 100% reached the free pack grant');
                }

                const created = tx.getRepository(CoinOrder).create({
                    buyerId, ...order, state: 'credited', purchaseToken: null, code: redeemed.code,
                    paidAt: now, creditedAt: now
                });
                const saved = await tx.getRepository(CoinOrder).save(created);

                await this.apply(tx, buyerId, order.coins + order.bonus, 'pack', saved.id, `pack:free:${ saved.id }`);

                return saved.id;
            });
        },

        /** Myket verified the purchase: a late word for an order already given up on still counts, the money is real. */
        async paid(id: string, token: string)
        {
            const at = new Date();

            return await moved({ id, state: 'open' }, { state: 'paid', purchaseToken: token.slice(0, 64), paidAt: at })
                || await moved({ id, state: 'failed', failure: 'expired' }, { state: 'paid', purchaseToken: token.slice(0, 64), paidAt: at, failure: null });
        },

        /**
         * The payment did not happen: the buyer cancelled, Myket refused, or it ran out of
         * time. An order that took a code's use gives it back when it fails, so a failed
         * purchase never spends a code.
         */
        async failed(id: string, why: string)
        {
            const order = await orders().findOneBy({ id });
            const flipped = await moved({ id, state: 'open' }, { state: 'failed', failure: why.slice(0, 48) });

            if (flipped && order !== null && order.code !== null)
            {
                await db.transaction(async (tx) => discounts.releaseIn(tx, order.code as string));
            }

            return flipped;
        },

        find: (id: string) => orders().findOneBy({ id }),

        /** Open orders a buyer may still be paying, oldest first. */
        waiting: (limit: number) => orders().find({ where: { state: 'open' }, order: { createdAt: 'ASC' }, take: limit }),

        /** Paid orders owed their coins, oldest first. */
        owed: (limit: number) => orders().find({ where: { state: 'paid' }, order: { paidAt: 'ASC' }, take: limit }),

        /** Credited orders Myket has not accepted the consume of yet, oldest first. */
        owedConsume: (limit: number) =>
            orders().createQueryBuilder().where(`state = 'credited' and consumed_at is null`)
                .orderBy('credited_at', 'ASC').limit(limit).getMany(),

        /** Marks a credited order consumed; false when another pass already did. */
        consumed: (id: string) =>
            moved({ id, state: 'credited', consumedAt: IsNull() }, { consumedAt: new Date() }),

        /**
         * Credits a paid order once: under the order's lock, the coins move with the purchase
         * token as their key, and the order moves to credited in the same transaction. An order
         * already credited answers so without moving anything again.
         */
        async creditOnce(id: string)
        {
            return await db.transaction(async (tx) =>
            {
                const order = await tx.getRepository(CoinOrder)
                    .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

                if (order === null || order.state === 'failed')
                {
                    return 'not-paid' as const;
                }

                if (order.state === 'credited')
                {
                    return 'already' as const;
                }

                if (order.state !== 'paid' || order.purchaseToken === null)
                {
                    return 'not-paid' as const;
                }

                await this.apply(tx, order.buyerId, order.coins + order.bonus, 'pack', order.id, `pack:${ order.purchaseToken }`);
                await tx.getRepository(CoinOrder).update(order.id, { state: 'credited', creditedAt: new Date() });

                return 'credited' as const;
            });
        },

        /**
         * Gives up on orders open too long: a purchase is made in minutes or not at all. At most
         * one pass's rows each time, and each one goes through `failed`, so a code's use is
         * given back with the order that took it; the sweep runs again for the rest.
         */
        async expireOpen(now: number)
        {
            const due = await orders().find({
                where: { state: 'open', createdAt: LessThan(new Date(now - OPEN_FOR_MS)) },
                order: { createdAt: 'ASC' },
                take: PASS_ROWS
            });

            let expired = 0;

            for (const row of due)
            {
                if (await this.failed(row.id, 'expired'))
                {
                    expired += 1;
                }
            }

            return expired;
        },

        /** How many orders one pass looks at, at most. */
        passRows: PASS_ROWS
    };
}

export type CoinService = ReturnType<typeof createCoinService>;
