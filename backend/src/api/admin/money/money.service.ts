import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';

import { User } from '../../auth/index.ts';
import type { CoinService } from '../../coins/coins.service.ts';
import { record, staffRefusal } from '../staff/staff.service.ts';
import type { StaffActor } from '../admin.roles.ts';

/** The most coins one adjustment moves either way: the wire already bounds it, this is the same bound read twice. */
const AMOUNT_MOST = 1_000_000;

/**
 * Coins moved for a person by hand. The ledger row and the staff log entry are written in one
 * transaction with the balance move, so an adjustment never lands without its reason and its
 * author beside it. A deduction that would take the balance below zero is refused and nothing
 * is written.
 */
export function createMoneyAdmin(db: DataSource, coins: CoinService)
{
    return {
        async adjust(actor: StaffActor, handle: string, amount: number, reason: string)
        {
            const named = handle.trim().replace(/^@/, '').toLowerCase();

            if (named === '' || amount === 0 || !Number.isInteger(amount) || Math.abs(amount) > AMOUNT_MOST)
            {
                throw staffRefusal('staff-coins-amount', 'An adjustment moves whole coins, and never nothing.');
            }

            const target = await db.getRepository(User).createQueryBuilder('u')
                .select('u.id', 'id')
                .addSelect('u.handle', 'handle')
                .where('lower(u.handle) = :handle', { handle: named })
                .getRawOne<{ id: string; handle: string }>() ?? null;

            if (target === null)
            {
                throw staffRefusal('staff-nobody', 'No one by that name.');
            }

            if (target.id === actor.id && actor.role !== 'owner')
            {
                throw staffRefusal('staff-coins-self', 'Nobody adjusts their own coins.');
            }

            return await db.transaction(async (tx) =>
            {
                let moved: { applied: boolean; balance: number };

                try
                {
                    moved = await coins.apply(tx, target.id, amount, 'admin', null, `admin:${ randomUUID() }`);
                }
                catch (error)
                {
                    if ((error as { code?: unknown }).code === 'coins-funds')
                    {
                        throw staffRefusal('staff-coins-funds', 'That takes more coins than this account holds.');
                    }

                    throw error;
                }

                if (!moved.applied)
                {
                    throw staffRefusal('staff-coins-funds', 'That takes more coins than this account holds.');
                }

                await record(tx, actor, {
                    kind: 'coins-adjust',
                    person: { id: target.id, handle: target.handle },
                    reason,
                    details: { amount: String(amount), coins: String(moved.balance) }
                });

                return { handle: target.handle, coins: moved.balance };
            });
        }
    };
}

export type MoneyAdmin = ReturnType<typeof createMoneyAdmin>;
