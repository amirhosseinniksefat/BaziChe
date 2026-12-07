import { HttpError } from '@azerothjs/http';
import { In, type DataSource, type EntityManager } from 'typeorm';

import { Friendship } from '../friends/index.ts';
import { EquippedItem } from './entities/equipped-item.entity.ts';
import { OwnedItem } from './entities/owned-item.entity.ts';
import { ShopCollection } from './entities/shop-collection.entity.ts';
import { ShopItem } from './entities/shop-item.entity.ts';
import { ShopOrder } from './entities/shop-order.entity.ts';
import { User } from '../auth/index.ts';
import type { CoinService } from '../coins/coins.service.ts';
import { cursorOf, keyOf, keysetAfter, olderThan } from '../../core/lib/keyset.ts';
import type { ShopOrderView, ShopPurchase, ShopState } from './shop.types.ts';
import { FEATURED_FIRST, SHOP_COLLECTIONS, bundleOf, bundlePriceFor, isItemId } from './shop.catalogue.ts';
import type { OrderState, ShopItemStatus, ShopMay } from './shop.policy.ts';
import { shopRefusal } from './shop.service.ts';
import { notSystem } from '../system/system.contract.ts';

const PAGE = 50;

/** The most orders one pass of the worker looks at. */
const SWEEP_MOST = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A paid order the owner asked to refund in the last day, by its id's column: the order worker
 * looks at it at every pass, so the refund is seen the moment the staff ask for it.
 */
export const refundAsked = (order: string) =>
    `exists (select 1 from staff_actions a where a.kind = 'shop-refund' and a.details ->> 'order' = ${ order }::text and a.created_at > now() - interval '1 day')`;

export interface OrderHooks
{
    /** Whose orders or looks changed: the buyer, and the friend a gift was for. */
    changed(userIds: readonly string[]): void;

    /** A gift has given its recipient a look they lacked; told once, after the delivery commits. */
    gifted(gift: { order: string; buyer: string; recipient: string; item: string }): Promise<void>;

    /** A refund took a look off somebody's profile; told after it commits. */
    unworn(userId: string): Promise<void>;
}

export interface ShopSweep
{
    paid: number;
    refunded: number;
    failed: number;
    expired: number;
    faults: { order: string; error: string }[];
}

interface OrderRow
{
    id: string;
    buyer_id: string;
    recipient_id: string;
    recipient: string;
    item_id: string;
    price: number;
    state: OrderState;
    failure: string | null;
    delivered: boolean | null;
    created_at: Date;
    paid_at: Date | null;
    at_key: string;
}

const orderQuery = (from: DataSource | EntityManager) => from.getRepository(ShopOrder)
    .createQueryBuilder('o')
    .innerJoin('users', 'r', 'r.id = o.recipient_id')
    .select('o.id', 'id')
    .addSelect('o.buyer_id', 'buyer_id')
    .addSelect('o.recipient_id', 'recipient_id')
    .addSelect('r.handle::text', 'recipient')
    .addSelect('o.item_id', 'item_id')
    .addSelect('o.price', 'price')
    .addSelect('o.state', 'state')
    .addSelect('o.failure', 'failure')
    .addSelect('o.delivered', 'delivered')
    .addSelect('o.created_at', 'created_at')
    .addSelect('o.paid_at', 'paid_at')
    .addSelect(keyOf('o.created_at'), 'at_key');

const asOrder = (row: OrderRow): ShopOrderView => ({
    id: row.id,
    item: row.item_id,
    ...(row.recipient_id === row.buyer_id ? {} : { for: row.recipient }),
    price: row.price,
    state: row.state,
    ...(row.failure === null ? {} : { failure: row.failure }),
    ...(row.delivered === null ? {} : { delivered: row.delivered }),
    at: new Date(row.created_at).toISOString(),
    ...(row.paid_at === null ? {} : { paidAt: new Date(row.paid_at).toISOString() })
});

const noItem = () => shopRefusal('shop-item', 'Nothing by that name is for sale.');
const ownedAlready = () => shopRefusal('shop-owned', 'That look is already theirs.');
const noFriend = () => shopRefusal('shop-friend', 'You can give a look only to a friend.');
const noOrder = () => shopRefusal('shop-order', 'No order of yours by that name.');
const noFunds = () => shopRefusal('shop-funds', 'That costs more coins than this account holds.');

/**
 * Orders: a look or a bundle priced in coins for a buyer and a recipient (the buyer, or a
 * friend), paid for at once from the buyer's coin balance and delivered in the same transaction.
 * There is no quote, no wallet, no chain and no waiting: the debit, the order row and the
 * delivery either all commit together or none of them does, so a purchase can never take coins
 * without giving the look, or give the look without taking the coins.
 */
/** `owners` are the user ids that take any look for nothing: the owner the server's `.env` names.
 * Async because a user id is a uuid while the `.env` names wallet addresses: resolving one to the
 * other reads the wallets table (see `core/compose/money.ts`). */
export function createOrderService(db: DataSource, coins: CoinService, hooks: OrderHooks, owners: () => Promise<readonly string[]>)
{
    const freeFor = async (userId: string) => (await owners()).includes(userId);

    const buyerOf = async (me: string) =>
    {
        const row = await db.getRepository(User)
            .createQueryBuilder('u')
            .select('u.is_minor', 'is_minor')
            .where('u.id = :me', { me })
            .getRawOne<{ is_minor: boolean }>();
        const may: ShopMay = row === undefined || row.is_minor ? 'shop-minor' : 'yes';

        return { may };
    };

    const mustBuy = async (me: string) =>
    {
        const buyer = await buyerOf(me);

        if (buyer.may === 'shop-minor')
        {
            throw shopRefusal('shop-minor', 'Buying looks is for adults only.');
        }
    };

    /**
     * A friend of the buyer by handle. Nobody, somebody suspended, a system player and somebody who
     * is not a friend are one answer: a gift to a system player is money spent on nobody.
     */
    const friendOf = async (me: string, handle: string) =>
    {
        const found = await db.getRepository(User)
            .createQueryBuilder('u')
            .innerJoin(Friendship, 'f', 'f.friend_id = u.id and f.user_id = :me', { me })
            .select('u.id', 'id')
            .where('u.handle = :handle', { handle: handle.trim().replace(/^@/, '') })
            .andWhere('u.is_suspended = false')
            .andWhere(notSystem('u.id'))
            .getRawOne<{ id: string }>();

        if (found === undefined)
        {
            throw noFriend();
        }

        return found.id;
    };

    /** What `item` costs the recipient now: its price or its sale's, a bundle priced down for the looks of it they own. */
    const priceFor = async (runner: EntityManager, item: string, recipientId: string) =>
    {
        const bundle = bundleOf(item);
        const looks = bundle?.looks ?? [item];
        const rows = await runner.getRepository(ShopItem)
            .createQueryBuilder('s')
            .select('s.id', 'id')
            .addSelect('s.status', 'status')
            .addSelect('(case when s.sale_until > now() then s.sale_price else s.price end)', 'price')
            .where('s.id in (:...ids)', { ids: bundle === undefined ? [item] : [item, ...looks] })
            .getRawMany<{ id: string; status: ShopItemStatus; price: number }>();
        const byId = new Map(rows.map((row) => [row.id, row]));
        const asked = byId.get(item);

        if (asked === undefined || asked.status !== 'on-sale')
        {
            throw noItem();
        }

        const lookIds: string[] = [...looks];
        const owned = new Set((await runner.getRepository(OwnedItem).find({ select: { itemId: true }, where: { userId: recipientId, itemId: In(lookIds) } })).map((one) => one.itemId));
        const price = bundle === undefined
            ? asked.price
            : bundlePriceFor(asked.price, looks.map((look) => ({ price: byId.get(look)?.price ?? 0, owned: owned.has(look) })));

        if (looks.every((look) => owned.has(look)) || price <= 0)
        {
            throw ownedAlready();
        }

        return price;
    };

    /**
     * The looks an item stands for: a look itself, or every look of a bundle.
     */
    const looksIn = (item: string): readonly string[] => bundleOf(item)?.looks ?? [item];

    /**
     * Buys a look or a bundle for the recipient, in one transaction: the order row, the debit
     * from the buyer's coins, and the delivery. One recipient's buys are written one at a time
     * under an advisory lock, so two buys at once cannot sell the same look twice or spend the
     * same coins twice. Buying what is already paid for answers with that order instead of
     * charging again: a retry after a lost answer is still one purchase.
     */
    const buy = async (me: string, item: string, recipientId: string): Promise<ShopPurchase> => await db.transaction(async (tx) =>
    {
        // No repository can take an advisory lock.
        await tx.query(`select pg_advisory_xact_lock(hashtext('shop:recipient'), hashtext($1))`, [recipientId]);

        const again = await orderQuery(tx)
            .where('o.recipient_id = :recipientId', { recipientId })
            .andWhere('o.buyer_id = :me', { me })
            .andWhere('o.item_id = :item', { item })
            .andWhere(`o.state = 'paid'`)
            .orderBy('o.created_at', 'DESC')
            .getRawOne<OrderRow>();

        if (again !== undefined)
        {
            return { order: asOrder(again) };
        }

        const price = await priceFor(tx, item, recipientId);
        const held = await coins.balanceOf(me);

        if (held.coins < price)
        {
            throw noFunds();
        }

        const order = tx.getRepository(ShopOrder).create({
            buyerId: me,
            recipientId,
            itemId: item,
            price,
            state: 'paid' as const,
            paidAt: new Date(),
            // `false` until the looks are actually given below: the table's
            // `shop_orders_delivered_when` check requires `delivered` to be non-null
            // for a paid order, so inserting `null` fails the whole purchase.
            delivered: false
        });
        const saved = await tx.getRepository(ShopOrder).save(order);

        try
        {
            await coins.apply(tx, me, -price, 'shop', saved.id, `shop-order:${ saved.id }`);
        }
        catch (error)
        {
            // The pre-check above is only the friendly error: the debit itself is the guard, and
            // a balance that moved between the two still answers as not enough coins, not as a coin error.
            if (error instanceof HttpError && error.code === 'coins-funds')
            {
                throw noFunds();
            }

            throw error;
        }

        const gift = me !== recipientId;
        const added = await tx.getRepository(OwnedItem)
            .createQueryBuilder()
            .insert()
            .values(looksIn(item).map((itemId) => ({
                userId: recipientId,
                itemId,
                via: gift ? 'gift' as const : 'purchase' as const,
                orderId: saved.id,
                giverId: gift ? me : null
            })))
            .orIgnore()
            .returning(['itemId'])
            .execute();

        const delivered = (added.raw as unknown[]).length > 0;

        await tx.getRepository(ShopOrder).update(saved.id, { delivered });

        const row = await orderQuery(tx).where('o.id = :id', { id: saved.id }).getRawOne<OrderRow>();

        hooks.changed([...new Set([me, recipientId])]);

        if (delivered && gift)
        {
            await hooks.gifted({ order: saved.id, buyer: me, recipient: recipientId, item });
        }

        return { order: asOrder(row!) };
    });

    /**
     * A look given to the free buyer, or every look of a bundle they lack, under the lock their
     * buys are placed under; refused as a purchase is when it is not for sale or already theirs.
     */
    const giveFree = async (me: string, item: string) =>
    {
        await db.transaction(async (tx) =>
        {
            // No repository can take an advisory lock.
            await tx.query(`select pg_advisory_xact_lock(hashtext('shop:recipient'), hashtext($1))`, [me]);

            await priceFor(tx, item, me);
            await tx.getRepository(OwnedItem)
                .createQueryBuilder()
                .insert()
                .values(looksIn(item).map((itemId) => ({ userId: me, itemId, via: 'grant' as const, orderId: null, giverId: null })))
                .orIgnore()
                .execute();
        });

        hooks.changed([me]);
    };

    const one = async (me: string, id: string) =>
    {
        const row = UUID.test(id)
            ? await orderQuery(db).where('o.id = :id and o.buyer_id = :me', { id, me }).getRawOne<OrderRow>()
            : undefined;

        if (row === undefined)
        {
            throw noOrder();
        }

        return asOrder(row);
    };

    /** What a paid order delivered, taken back from its recipient and off every slot it was worn in: whether one of them was a profile's. */
    const takeBack = async (tx: EntityManager, order: ShopOrder) =>
    {
        const given = (await tx.getRepository(OwnedItem).findBy({ orderId: order.id, userId: order.recipientId })).map((one) => one.itemId);

        if (given.length === 0)
        {
            return false;
        }

        const worn = await tx.getRepository(EquippedItem).findBy({ userId: order.recipientId, itemId: In(given) });

        await tx.getRepository(OwnedItem).delete({ userId: order.recipientId, itemId: In(given) });

        return worn.some((one) => one.slot.startsWith('profile.'));
    };

    /**
     * Refunds a paid order the staff asked to refund: the looks go back, the coins go back to the
     * buyer, and the order is marked refunded — all in one transaction, so a refund can never
     * take the looks without returning the coins.
     */
    const refund = async (row: OrderRow) =>
    {
        const done = await db.transaction(async (tx) =>
        {
            const order = await tx.getRepository(ShopOrder).findOne({ where: { id: row.id }, lock: { mode: 'pessimistic_write' } });

            if (order === null || order.state !== 'paid')
            {
                return null;
            }

            const unworn = await takeBack(tx, order);

            await coins.apply(tx, order.buyerId, order.price, 'shop-refund', order.id, `shop-refund:${ order.id }`);
            await tx.getRepository(ShopOrder).update(order.id, { state: 'refunded', refundedAt: () => 'now()' });

            return { unworn };
        });

        if (done === null)
        {
            return null;
        }

        hooks.changed([...new Set([row.buyer_id, row.recipient_id])]);

        if (done.unworn)
        {
            await hooks.unworn(row.recipient_id);
        }

        return 'refunded' as const;
    };

    return {
        async state(me: string): Promise<ShopState>
        {
            const [items, featured, buyer] = await Promise.all([
                db.getRepository(ShopItem)
                    .createQueryBuilder('s')
                    .select('s.id', 'id')
                    .addSelect('s.price', 'price')
                    .addSelect('s.sale_price', 'sale_price')
                    .addSelect('s.sale_until', 'sale_until')
                    .addSelect('s.sale_until > now()', 'on_sale')
                    .where(`s.status = 'on-sale'`)
                    .orderBy('s.id')
                    .getRawMany<{ id: string; price: number; sale_price: number | null; sale_until: Date | null; on_sale: boolean | null }>(),
                db.getRepository(ShopCollection)
                    .createQueryBuilder('c')
                    .select('c.id', 'id')
                    .where('c.featured_at is not null')
                    .orderBy('c.featured_at', 'DESC')
                    .limit(1)
                    .getRawOne<{ id: string }>(),
                buyerOf(me)
            ]);

            return {
                open: true as const,
                items: items.map((row) => ({
                    id: row.id,
                    price: row.price,
                    ...(row.on_sale === true && row.sale_price !== null && row.sale_until !== null
                        ? { sale: { price: row.sale_price, until: new Date(row.sale_until).toISOString() } }
                        : {})
                })),
                featured: SHOP_COLLECTIONS.find((collection) => collection === featured?.id) ?? FEATURED_FIRST,
                may: buyer.may,
                ...(buyer.may === 'yes' && await freeFor(me) ? { free: true as const } : {})
            };
        },

        /** The coins in the reader's balance. */
        async balance(me: string)
        {
            const held = await coins.balanceOf(me);

            return { coins: held.coins };
        },

        /** What Buy does: the free buyer's own look given at once, anybody else's purchase paid for in coins at once. */
        async purchase(me: string, item: string, recipient: string | undefined): Promise<ShopPurchase>
        {
            await mustBuy(me);

            if (!isItemId(item))
            {
                throw noItem();
            }

            if (recipient === undefined && await freeFor(me))
            {
                await giveFree(me, item);

                return { given: true };
            }

            const recipientId = recipient === undefined ? me : await friendOf(me, recipient);

            return await buy(me, item, recipientId);
        },

        async orders(me: string, cursor: string | null)
        {
            const after = keysetAfter(cursor);
            const query = orderQuery(db).where('o.buyer_id = :me', { me });

            if (after !== null)
            {
                query.andWhere(olderThan('o.created_at', 'o.id'), after);
            }

            const rows = await query.orderBy('o.created_at', 'DESC').addOrderBy('o.id', 'DESC').limit(PAGE + 1).getRawMany<OrderRow>();

            return { orders: rows.slice(0, PAGE).map(asOrder), ...cursorOf(rows, PAGE) };
        },

        one,

        /**
         * One pass over the paid orders the staff asked to refund: each is refunded — looks back,
         * coins back. Nothing else is owed here any more: a purchase pays and delivers in the same
         * transaction it is made in, so there is no order left waiting to be settled.
         */
        async sweep(budgetMs: number): Promise<ShopSweep>
        {
            const tally: ShopSweep = { paid: 0, refunded: 0, failed: 0, expired: 0, faults: [] };
            const began = performance.now();
            const rows = await orderQuery(db)
                .where(`o.state = 'paid' and ${ refundAsked('o.id') }`)
                .orderBy('o.created_at', 'ASC')
                .limit(SWEEP_MOST)
                .getRawMany<OrderRow>();

            for (const row of rows)
            {
                if (performance.now() - began > budgetMs)
                {
                    break;
                }

                try
                {
                    const step = await refund(row);

                    if (step !== null)
                    {
                        tally[step] += 1;
                    }
                }
                catch (error)
                {
                    tally.faults.push({ order: row.id, error: error instanceof Error ? error.message : String(error) });
                }
            }

            return tally;
        }
    };
}
