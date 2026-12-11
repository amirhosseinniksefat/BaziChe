import { isDiscountCode, normalizeCode } from '../../coins/coins.policy.ts';
import type { DiscountCodeView } from '../../coins/discounts.ts';
import { DiscountCode } from '../../coins/entities/discount-code.entity.ts';
import type { AdminDiscountCodes } from '../admin.types.ts';
import type { AdminPort } from '../admin.types.ts';
import type { AdminKit } from '../admin.port.ts';
import { record, staffRefusal } from '../staff/staff.service.ts';

/** The coins' view as the staff wire reads it: no limit and no end are absent, not null. */
const adminViewOf = (row: DiscountCodeView) => ({
    id: row.id,
    code: row.code,
    percent: row.percent,
    ...(row.maxUses === null ? {} : { maxUses: row.maxUses }),
    used: row.used,
    ...(row.expiresAt === null ? {} : { expiresAt: row.expiresAt }),
    active: row.active,
    createdAt: row.createdAt
});

/** The admin port's part for coins moved by hand and the discount codes for the packs. */
export function createAdminMoneyPort({ ableTo, db, discounts, moneyAdmin }: AdminKit): Pick<AdminPort, 'adjustCoins' | 'discountCodes' | 'createDiscountCode' | 'setDiscountCode'>
{
    const listed = async (): Promise<AdminDiscountCodes> => ({ codes: (await discounts.list()).map(adminViewOf) });
    return {
        async adjustCoins(me, input)
        {
            const actor = await ableTo(me, 'money');

            if (actor === null)
            {
                return null;
            }

            return await moneyAdmin.adjust(actor, input.handle, input.amount, input.reason);
        },

        async discountCodes(me)
        {
            if (await ableTo(me, 'money') === null)
            {
                return null;
            }

            return await listed();
        },

        async createDiscountCode(me, input)
        {
            const actor = await ableTo(me, 'money');

            if (actor === null)
            {
                return null;
            }

            const code = normalizeCode(input.code);

            if (!isDiscountCode(code))
            {
                throw staffRefusal('staff-code-format', 'A code is upper-case letters, digits and dashes, 3 to 32 long.');
            }

            const at = input.expiresAt === undefined ? null : new Date(input.expiresAt);

            if (at !== null && (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()))
            {
                throw staffRefusal('staff-code-date', 'A code ends on a date ahead, or never ends.');
            }

            if (await db.getRepository(DiscountCode).existsBy({ code }))
            {
                throw staffRefusal('staff-code-taken', 'A code by that name already exists.');
            }

            await db.transaction(async (tx) =>
            {
                try
                {
                    await discounts.createIn(tx, {
                        code,
                        percent: input.percent,
                        ...(input.maxUses === undefined ? {} : { maxUses: input.maxUses }),
                        ...(at === null ? {} : { expiresAt: at.toISOString() })
                    });
                }
                catch (error)
                {
                    // Two admins making the same code at once: the unique index decides.
                    if ((error as { code?: unknown }).code === '23505')
                    {
                        throw staffRefusal('staff-code-taken', 'A code by that name already exists.');
                    }

                    throw error;
                }

                await record(tx, actor, {
                    kind: 'discount-code',
                    reason: input.reason,
                    details: {
                        code,
                        percent: String(input.percent),
                        ...(input.maxUses === undefined ? {} : { maxUses: String(input.maxUses) }),
                        ...(at === null ? {} : { expiresAt: at.toISOString() })
                    }
                });
            });

            return await listed();
        },

        async setDiscountCode(me, id, input)
        {
            const actor = await ableTo(me, 'money');

            if (actor === null)
            {
                return null;
            }

            const changed = await db.transaction(async (tx) =>
            {
                const row = await discounts.setActiveIn(tx, id, input.active);

                if (row === undefined)
                {
                    return undefined;
                }

                await record(tx, actor, {
                    kind: 'discount-code',
                    reason: input.reason,
                    details: { code: row.code, active: String(input.active) }
                });

                return row;
            });

            if (changed === undefined)
            {
                return null;
            }

            return await listed();
        }
    };
}
