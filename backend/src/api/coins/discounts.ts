import { HttpError } from '@azerothjs/http';
import type { DataSource, EntityManager } from 'typeorm';

import { DiscountCode } from './entities/discount-code.entity.ts';
import { normalizeCode } from './coins.policy.ts';
import { COIN_REFUSALS, type CoinRefusal } from './coins.refusals.ts';

const refuse = (word: CoinRefusal, message: string) => new HttpError(COIN_REFUSALS[word], message, { code: word });

/** What an admin gives when making a code: the code itself, its percent, and its limits. */
export interface DiscountCodeInput
{
    code: string;
    percent: number;
    maxUses?: number | null;
    expiresAt?: string | null;
}

/** A code as the buyer and the admin see it: no database row, only what either side needs. */
export interface DiscountCodeView
{
    id: string;
    code: string;
    percent: number;
    maxUses: number | null;
    used: number;
    expiresAt: string | null;
    active: boolean;
    createdAt: string;
}

const viewOf = (row: DiscountCode): DiscountCodeView => ({
    id: row.id,
    code: row.code,
    percent: row.percent,
    maxUses: row.maxUses,
    used: row.usedCount,
    expiresAt: row.expiresAt === null ? null : row.expiresAt.toISOString(),
    active: row.active,
    createdAt: row.createdAt.toISOString()
});

/**
 * The discount codes, owned by the coins module so the pack purchase can redeem one in its own
 * transaction. The admin layer calls these inside its transactions and writes the staff log beside
 * them; the coins service calls `redeemIn` and `releaseIn` inside the purchase's transaction, so
 * a use is taken exactly when an order opens and given back exactly when that order fails.
 */
export interface DiscountService
{
    list(): Promise<DiscountCodeView[]>;
    createIn(tx: EntityManager, input: DiscountCodeInput): Promise<DiscountCodeView>;
    setActiveIn(tx: EntityManager, id: string, active: boolean): Promise<DiscountCodeView | undefined>;
    /** The code's row, checked usable right now — without taking a use. The purchase preview reads this; the purchase itself takes the use through `redeemIn`. */
    checkIn(tx: EntityManager, code: string, now?: Date): Promise<DiscountCode>;
    redeemIn(tx: EntityManager, code: string, now?: Date): Promise<{ id: string; code: string; percent: number }>;
    /** Gives back one use of the code an order took, when that order failed or expired. Never below zero. */
    releaseIn(tx: EntityManager, code: string): Promise<void>;
}

export const createDiscountService = (db: DataSource): DiscountService =>
{
    const codes = (tx: EntityManager) => tx.getRepository(DiscountCode);

    /** Whether a code may be used right now: switched on, not past its end, with a use left. */
    const usable = (row: DiscountCode, now: Date) =>
    {
        if (row.active !== true)
        {
            throw refuse('coins-code', 'That code is switched off.');
        }

        if (row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime())
        {
            throw refuse('coins-code-expired', 'That code has expired.');
        }

        if (row.maxUses !== null && row.usedCount >= row.maxUses)
        {
            throw refuse('coins-code-used', 'That code has no uses left.');
        }
    };

    /** The code's row, held for the transaction and checked usable — without taking a use. */
    const check = async (tx: EntityManager, code: string, now: Date) =>
    {
        const row = await codes(tx).findOne({
            where: { code: normalizeCode(code) },
            lock: { mode: 'pessimistic_write' }
        });

        if (row === null)
        {
            throw refuse('coins-code', 'No code by that name.');
        }

        usable(row, now);
        return row;
    };

    return {
        list: async () =>
        {
            const rows = await db.getRepository(DiscountCode).find({ order: { createdAt: 'DESC' } });
            return rows.map(viewOf);
        },

        createIn: async (tx, input) =>
        {
            const row = await codes(tx).save(codes(tx).create({
                code: normalizeCode(input.code),
                percent: input.percent,
                maxUses: input.maxUses ?? null,
                usedCount: 0,
                expiresAt: input.expiresAt === null || input.expiresAt === undefined ? null : new Date(input.expiresAt),
                active: true
            }));

            return viewOf(row);
        },

        setActiveIn: async (tx, id, active) =>
        {
            const row = await codes(tx).findOneBy({ id });

            if (row === null)
            {
                return undefined;
            }

            row.active = active;
            return viewOf(await codes(tx).save(row));
        },

        checkIn: async (tx, code, now = new Date()) => check(tx, code, now),

        redeemIn: async (tx, code, now = new Date()) =>
        {
            const row = await check(tx, code, now);
            row.usedCount += 1;
            await codes(tx).save(row);

            return { id: row.id, code: row.code, percent: row.percent };
        },

        releaseIn: async (tx, code) =>
        {
            const row = await codes(tx).findOne({
                where: { code: normalizeCode(code) },
                lock: { mode: 'pessimistic_write' }
            });

            if (row === null || row.usedCount === 0)
            {
                return;
            }

            row.usedCount -= 1;
            await codes(tx).save(row);
        }
    };
};
