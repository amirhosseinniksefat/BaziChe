import type { DataSource } from 'typeorm';

import { DiamondOrder } from './entities/diamond-order.entity.ts';
import type { PayCurrency, PayMethod } from './diamonds.policy.ts';

/** One credit is in flight per treasury: every server takes this lock before it signs for it. */
const CREDIT_LOCK = 0x44_49_41_4d;

/** A signed transfer, as the order keeps it. */
export interface KeptCredit
{
    hash: string;
    raw: string;
    nonce: number;
}

/**
 * The orders' rows. Every move is a conditional update on the state it leaves, so a return, a
 * provider's call and a sweep that reach one order together move it once, and the one that lost
 * the race is told so by `false`.
 */
export function createDiamondService(db: DataSource)
{
    const orders = () => db.getRepository(DiamondOrder);

    const moved = async (where: Parameters<ReturnType<typeof orders>['update']>[0], to: Parameters<ReturnType<typeof orders>['update']>[1]) =>
        ((await orders().update(where, to)).affected ?? 0) > 0;

    return {
        async open(buyerId: string, order: { diamonds: number; bonus: number; method: PayMethod; amount: bigint; currency: PayCurrency; buyerAddress: string })
        {
            const row = orders().create({ buyerId, ...order, amount: order.amount.toString(), state: 'open', providerRef: null });

            return (await orders().save(row)).id;
        },

        async opened(id: string, providerRef: string)
        {
            await orders().update({ id }, { providerRef });
        },

        /** The payment did not happen: the provider refused to open it, the buyer cancelled, or it ran out of time. */
        failed: (id: string, why: string) => moved({ id, state: 'open' }, { state: 'failed', failure: why.slice(0, 48) }),

        /** The provider says the money arrived. A late word for an order already given up on still counts: the money is real. */
        async paid(id: string, ref: string)
        {
            const at = new Date();

            return await moved({ id, state: 'open' }, { state: 'paid', paidRef: ref.slice(0, 64), paidAt: at })
                || await moved({ id, state: 'failed', failure: 'expired' }, { state: 'paid', paidRef: ref.slice(0, 64), paidAt: at, failure: null });
        },

        find: (id: string) => orders().findOneBy({ id }),

        /** Open orders a provider may still be paying, oldest first. */
        waiting: (method: PayMethod, limit: number) => orders().find({ where: { state: 'open', method }, order: { createdAt: 'ASC' }, take: limit }),

        /** Paid orders owed their Diamonds, those already holding a signed transfer first, so a nonce is never signed twice. */
        async owed(limit: number)
        {
            const rows = await orders().find({ where: { state: 'paid' }, order: { paidAt: 'ASC' }, take: limit });

            return [...rows.filter((row) => row.txHash !== null), ...rows.filter((row) => row.txHash === null)];
        },

        /** Keeps a signed transfer on its order before it is sent; false when another pass already signed one. */
        signed: (id: string, credit: KeptCredit) =>
            db.getRepository(DiamondOrder).createQueryBuilder().update()
                .set({ txHash: credit.hash, txRaw: credit.raw, txNonce: credit.nonce })
                .where('id = :id and state = :state and tx_hash is null', { id, state: 'paid' })
                .execute().then((result) => (result.affected ?? 0) > 0),

        /** Forgets a transfer whose nonce another transfer took, so the order is signed again. */
        unsigned: (id: string, hash: string) => moved({ id, state: 'paid', txHash: hash }, { txHash: null, txRaw: null, txNonce: null }),

        credited: (id: string, hash: string) => moved({ id, state: 'paid', txHash: hash }, { state: 'credited', creditedAt: new Date() }),

        /** The transfer reverted: the staff look at it, rather than the sweep paying gas on it forever. */
        reverted: (id: string, hash: string) => moved({ id, state: 'paid', txHash: hash }, { state: 'failed', failure: 'credit-reverted' }),

        /**
         * Runs `work` only while this process holds the treasury's lock, on one connection held for
         * the whole of it; answers null when another server holds it.
         */
        async exclusively<T>(work: () => Promise<T>): Promise<T | null>
        {
            const runner = db.createQueryRunner();

            await runner.connect();

            try
            {
                const [held] = await runner.query('select pg_try_advisory_lock($1) as held', [CREDIT_LOCK]) as { held: boolean }[];

                if (!held.held)
                {
                    return null;
                }

                try
                {
                    return await work();
                }
                finally
                {
                    await runner.query('select pg_advisory_unlock($1)', [CREDIT_LOCK]);
                }
            }
            finally
            {
                await runner.release();
            }
        },

        /** The wallet an account's Diamonds go to: the one it used last. */
        async walletOf(userId: string): Promise<string | null>
        {
            const rows = await db.query(
                'select w.address from wallets w where w.user_id = $1 order by w.last_used_at desc nulls last limit 1',
                [userId]
            ) as { address: string }[];

            return rows[0]?.address ?? null;
        }
    };
}

export type DiamondService = ReturnType<typeof createDiamondService>;
