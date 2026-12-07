import type { DataSource, EntityManager } from 'typeorm';

import { User } from '../../auth/index.ts';
import { EquippedItem } from '../../shop/index.ts';
import { OwnedItem } from '../../shop/index.ts';
import { ShopCollection } from '../../shop/index.ts';
import { ShopItem } from '../../shop/index.ts';
import { ShopOrder } from '../../shop/index.ts';
import { cursorOf, keyOf, keysetAfter, olderThan, type Keyed } from '../../../core/lib/keyset.ts';
import type { AdminShop, AdminShopOrders } from '../admin.types.ts';
import { FEATURED_FIRST, LOOKS, SHOP_COLLECTIONS, bundleOf, lookOf, type ShopCollection as Collection } from '../../shop/shop.contract.ts';
import { refundAsked } from '../../shop/index.ts';
import { isRepricePercent, repriced, type Priced } from '../../shop/shop.contract.ts';
import type { OrderState, OwnedVia, ShopItemStatus } from '../../shop/shop.contract.ts';
import { SHOP_ORDERS_PAGE, type SaleHours } from '../admin.roles.ts';
import { record, staffRefusal, type Actor } from '../staff/staff.service.ts';

/** Every look and bundle in the order the shop shows them: each collection's looks, then its bundle. */
const ORDERED = SHOP_COLLECTIONS.flatMap((collection) => [...LOOKS.filter((look) => look.collection === collection).map((look) => look.id), `bundle.${ collection }`]);

/** One change the staff make to a look or a bundle: its price, a sale for a time or the end of one (`false`), or its status. */
export interface ShopChange
{
    price?: number;
    sale?: { price: number; hours: SaleHours } | false;
    status?: ShopItemStatus;
}

export interface OrderFilters
{
    state?: OrderState;
    delivered?: 'no';
    item?: string;
    person?: string;
    cursor?: string;
}

interface ItemRow
{
    id: string;
    price: number;
    sale_price: number | null;
    sale_until: Date | null;
    status: ShopItemStatus;
    sold: number;
}

interface HeldRow
{
    price: number;
    sale_price: number | null;
    running: boolean;
    status: ShopItemStatus;
}

interface LookRow
{
    item: string;
    via: OwnedVia;
    from: string | null;
    at: Date;
    worn: boolean;
}

/** Whom a look is given to or taken back from. */
export interface Owner
{
    id: string;
    handle: string;
}

interface OrderRow extends Keyed
{
    item_id: string;
    price: number;
    state: OrderState;
    created_at: Date;
    paid_at: Date | null;
    delivered: boolean | null;
    failure: string | null;
    refund_asked: Date | null;
    buyer_handle: string;
    buyer_name: string;
    buyer_hue: number;
    buyer_avatar: string | null;
    gift: boolean;
    for_handle: string;
    for_name: string;
    for_hue: number;
    for_avatar: string | null;
}

const face = (handle: string, displayName: string, hue: number, avatar: string | null) => ({
    handle,
    displayName,
    hue,
    ...(avatar === null ? {} : { avatar })
});

const listedOf = (id: string) => (lookOf(id) ?? bundleOf(id))?.price ?? 0;

const below = (one: number, other: number) => one < other;

/** Admin › Shop: the catalogue as the staff run it, each change to it written to the log, the featured collection, and the orders. */
export function createShopAdmin(db: DataSource)
{
    const featuredIn = async (manager: EntityManager) =>
    {
        const newest = await manager.getRepository(ShopCollection).createQueryBuilder('c')
            .select('c.id', 'id')
            .where('c.featured_at is not null')
            .orderBy('c.featured_at', 'DESC')
            .limit(1)
            .getRawOne<{ id: string }>();

        return SHOP_COLLECTIONS.find((one) => one === newest?.id) ?? FEATURED_FIRST;
    };

    /** A sale that has run out is no sale, so it is never shown and never stands in the way of a price. */
    const setSale = async (tx: EntityManager, id: string, sale: { price: number; hours: SaleHours } | null) =>
    {
        await tx.createQueryBuilder()
            .update(ShopItem)
            .set(sale === null
                ? { salePrice: null, saleUntil: null }
                : { salePrice: sale.price, saleUntil: () => `now() + cast(:hours as int) * interval '1 hour'` })
            .where('id = :id', { id, ...(sale === null ? {} : { hours: sale.hours }) })
            .execute();
    };

    return {
        async read(): Promise<AdminShop>
        {
            const rows = await db.getRepository(ShopItem).createQueryBuilder('i')
                .select('i.id', 'id')
                .addSelect('i.price', 'price')
                .addSelect('case when i.sale_until > now() then i.sale_price end', 'sale_price')
                .addSelect('case when i.sale_until > now() then i.sale_until end', 'sale_until')
                .addSelect('i.status', 'status')
                .addSelect(`(select count(*) from shop_orders o where o.item_id = i.id and o.state = 'paid')::int`, 'sold')
                .getRawMany<ItemRow>();
            const byId = new Map(rows.map((row) => [row.id, row]));

            return {
                featured: await featuredIn(db.manager),
                items: ORDERED.flatMap((id) =>
                {
                    const row = byId.get(id);

                    return row === undefined
                        ? []
                        : [{
                            id,
                            price: row.price,
                            listed: listedOf(id),
                            ...(row.sale_price === null || row.sale_until === null ? {} : { sale: { price: row.sale_price, until: row.sale_until.toISOString() } }),
                            status: row.status,
                            sold: row.sold
                        }];
                })
            };
        },

        /** One change to a look or a bundle under its row's lock, written to the log with the reason: `false` when it changes nothing, `null` for an id the shop does not hold. */
        async change(actor: Actor, id: string, change: ShopChange, reason: string)
        {
            if ([change.price, change.sale, change.status].filter((one) => one !== undefined).length !== 1)
            {
                throw staffRefusal('staff-shop-one', 'Change one thing at a time: the price, the sale or whether it is offered.');
            }

            return await db.transaction(async (tx) =>
            {
                const held = await tx.getRepository(ShopItem).createQueryBuilder('i')
                    .select('i.price', 'price')
                    .addSelect('i.sale_price', 'sale_price')
                    .addSelect('coalesce(i.sale_until > now(), false)', 'running')
                    .addSelect('i.status', 'status')
                    .where('i.id = :id', { id })
                    .setLock('pessimistic_write')
                    .getRawOne<HeldRow>();

                if (held === undefined)
                {
                    return null;
                }

                const running = held.running ? held.sale_price : null;
                const log = (details: Record<string, string>) => record(tx, actor, { kind: 'shop-item', reason, details: { item: id, ...details } });

                if (change.price !== undefined)
                {
                    if (change.price === held.price)
                    {
                        return false;
                    }

                    if (running !== null && !below(running, change.price))
                    {
                        throw staffRefusal('staff-shop-sale', 'A look on sale has to cost more than its sale. End the sale first.');
                    }

                    if (running === null && held.sale_price !== null)
                    {
                        await setSale(tx, id, null);
                    }

                    await tx.getRepository(ShopItem).update({ id }, { price: change.price });
                    await log({ field: 'price', from: String(held.price), to: String(change.price) });

                    return true;
                }

                if (change.sale === false)
                {
                    if (running === null)
                    {
                        return false;
                    }

                    await setSale(tx, id, null);
                    await log({ field: 'sale', from: String(running) });

                    return true;
                }

                if (change.sale !== undefined)
                {
                    if (!below(change.sale.price, held.price))
                    {
                        throw staffRefusal('staff-shop-sale', 'A sale has to cost less than the look.');
                    }

                    await setSale(tx, id, change.sale);
                    await log({ field: 'sale', ...(running === null ? {} : { from: String(running) }), to: String(change.sale.price), hours: String(change.sale.hours) });

                    return true;
                }

                if (change.status === undefined || change.status === held.status)
                {
                    return false;
                }

                await tx.getRepository(ShopItem).update({ id }, { status: change.status });
                await log({ field: 'status', from: held.status, to: change.status });

                return true;
            });
        },

        /**
         * Every price in the shop moved by one percentage, under every row's lock, written to the log
         * once with the reason (`repriced` says how: looks to whole coins, bundles from their looks,
         * running sales with them). Answers how many items it changed.
         */
        async reprice(actor: Actor, percent: number, reason: string)
        {
            if (!isRepricePercent(percent))
            {
                throw staffRefusal('staff-shop-percent', 'Move every price by a whole percentage from -90 to +500, and not by nothing.');
            }

            return await db.transaction(async (tx) =>
            {
                const rows = await tx.query(
                    `select id, price, case when sale_until > now() then sale_price end as sale
                       from shop_items order by id for update`
                ) as { id: string; price: number; sale: number | null }[];
                const held = new Map<string, Priced>(rows.map((row) => [row.id, { price: row.price, sale: row.sale }]));
                const next = repriced(held, percent);
                const moved = [...next].filter(([id, item]) => item.price !== held.get(id)?.price || item.sale !== held.get(id)?.sale);

                if (moved.length > 0)
                {
                    await tx.query(
                        `update shop_items i
                            set price = n.price,
                                sale_price = case when i.sale_until > now() then n.sale end,
                                sale_until = case when i.sale_until > now() and n.sale is not null then i.sale_until end
                           from unnest($1::text[], $2::int[], $3::int[]) as n(id, price, sale)
                          where i.id = n.id`,
                        [moved.map(([id]) => id), moved.map(([, item]) => item.price.toString()), moved.map(([, item]) => item.sale?.toString() ?? null)]
                    );
                }

                await record(tx, actor, { kind: 'shop-item', reason, details: { item: '*', field: 'every', percent: String(percent), items: String(moved.length) } });

                return moved.length;
            });
        },

        /** The collection on top of the shop, chosen with a reason; every collection's row is locked, so two choices made at once go one after the other. */
        async feature(actor: Actor, collection: Collection, reason: string)
        {
            return await db.transaction(async (tx) =>
            {
                await tx.getRepository(ShopCollection).createQueryBuilder('c').setLock('pessimistic_write').orderBy('c.id').getMany();

                const from = await featuredIn(tx);

                if (from === collection)
                {
                    return false;
                }

                // A choice that waited for the lock began before the one it waited for, and its own now() is the earlier.
                await tx.createQueryBuilder()
                    .update(ShopCollection)
                    .set({ featuredAt: () => `greatest(now(), (select max(featured_at) from shop_collections) + interval '1 microsecond')` })
                    .where('id = :id', { id: collection })
                    .execute();
                await record(tx, actor, { kind: 'shop-feature', reason, details: { from, to: collection } });

                return true;
            });
        },

        /** What somebody owns, newest first: how each look came, who gave it when a friend did, and whether they wear it. */
        async looksOf(userId: string)
        {
            const rows = await db.getRepository(OwnedItem).createQueryBuilder('o')
                .leftJoin(User, 'g', 'g.id = o.giver_id')
                .select('o.item_id', 'item')
                .addSelect('o.via', 'via')
                .addSelect('g.handle', 'from')
                .addSelect('o.acquired_at', 'at')
                .addSelect('exists (select 1 from equipped_items e where e.user_id = o.user_id and e.item_id = o.item_id)', 'worn')
                .where('o.user_id = :userId', { userId })
                .orderBy('o.acquired_at', 'DESC')
                .addOrderBy('o.item_id')
                .getRawMany<LookRow>();

            return rows.map((row) => ({ item: row.item, via: row.via, ...(row.from === null ? {} : { from: row.from }), at: row.at.toISOString(), worn: row.worn }));
        },

        /** A look of the catalogue given, written as `shop-grant`: `false` when it is theirs already, `null` for no look by that id. */
        async give(actor: Actor, person: Owner, item: string, reason: string)
        {
            if (lookOf(item) === undefined)
            {
                return null;
            }

            return await db.transaction(async (tx) =>
            {
                // A delivery's insert takes the foreign key's share lock on this row, so it and this wait for each other.
                await tx.getRepository(User).createQueryBuilder('u').setLock('pessimistic_write').where('u.id = :id', { id: person.id }).getOne();

                if (await tx.getRepository(OwnedItem).existsBy({ userId: person.id, itemId: item }))
                {
                    return false;
                }

                await tx.getRepository(OwnedItem).insert({ userId: person.id, itemId: item, via: 'grant', orderId: null, giverId: null });
                await record(tx, actor, { kind: 'shop-grant', person, reason, details: { item } });

                return true;
            });
        },

        /**
         * A look the staff gave taken back, written as `shop-revoke`, and off every place it was worn (the
         * foreign key): a look bought or given by a friend is its owner's for good (`staff-look-kept`).
         */
        async take(actor: Actor, person: Owner, item: string, reason: string)
        {
            return await db.transaction(async (tx) =>
            {
                const held = await tx.getRepository(OwnedItem).createQueryBuilder('o')
                    .setLock('pessimistic_write')
                    .where('o.user_id = :id and o.item_id = :item', { id: person.id, item })
                    .getOne();

                if (held === null)
                {
                    return { taken: false, worn: [] };
                }

                if (held.via !== 'grant')
                {
                    throw staffRefusal('staff-look-kept', 'A look somebody bought, or was given by a friend, is theirs for good.');
                }

                const worn = (await tx.getRepository(EquippedItem).findBy({ userId: person.id, itemId: item })).map((one) => one.slot);

                await tx.getRepository(OwnedItem).delete({ userId: person.id, itemId: item });
                await record(tx, actor, { kind: 'shop-revoke', person, reason, details: { item } });

                return { taken: true, worn };
            });
        },

        /** The orders newest first, fifty a page by keyset over when each was placed, by state, look, and the person who paid or was given it. */
        async orders(filters: OrderFilters): Promise<AdminShopOrders>
        {
            const after = keysetAfter(filters.cursor);
            const query = db.getRepository(ShopOrder).createQueryBuilder('o')
                .innerJoin(User, 'b', 'b.id = o.buyer_id')
                .innerJoin(User, 'r', 'r.id = o.recipient_id')
                .select('o.id', 'id')
                .addSelect(keyOf('o.created_at'), 'at_key')
                .addSelect('o.item_id', 'item_id')
                .addSelect('o.price', 'price')
                .addSelect('o.state', 'state')
                .addSelect('o.created_at', 'created_at')
                .addSelect('o.paid_at', 'paid_at')
                .addSelect('o.delivered', 'delivered')
                .addSelect('o.failure', 'failure')
                .addSelect(`case when o.state = 'paid' and ${ refundAsked('o.id') } then (select max(a.created_at) from staff_actions a where a.kind = 'shop-refund' and a.details ->> 'order' = o.id::text) end`, 'refund_asked')
                .addSelect('b.handle', 'buyer_handle')
                .addSelect('b.display_name', 'buyer_name')
                .addSelect('b.hue', 'buyer_hue')
                .addSelect('b.avatar', 'buyer_avatar')
                .addSelect('o.recipient_id <> o.buyer_id', 'gift')
                .addSelect('r.handle', 'for_handle')
                .addSelect('r.display_name', 'for_name')
                .addSelect('r.hue', 'for_hue')
                .addSelect('r.avatar', 'for_avatar');

            if (filters.state !== undefined)
            {
                query.andWhere('o.state = :state', { state: filters.state });
            }

            if (filters.delivered === 'no')
            {
                query.andWhere(`o.state = 'paid' and o.delivered = false`);
            }

            if (filters.item !== undefined && filters.item !== '')
            {
                query.andWhere('o.item_id = :item', { item: filters.item });
            }

            if (filters.person !== undefined && filters.person.replace(/^@/, '') !== '')
            {
                query.andWhere('(b.handle = :person or r.handle = :person)', { person: filters.person.replace(/^@/, '') });
            }

            if (after !== null)
            {
                query.andWhere(olderThan('o.created_at', 'o.id'), after);
            }

            const rows = await query
                .orderBy('o.created_at', 'DESC')
                .addOrderBy('o.id', 'DESC')
                .limit(SHOP_ORDERS_PAGE + 1)
                .getRawMany<OrderRow>();

            return {
                rows: rows.slice(0, SHOP_ORDERS_PAGE).map((row) => ({
                    id: row.id,
                    item: row.item_id,
                    price: row.price,
                    state: row.state,
                    buyer: face(row.buyer_handle, row.buyer_name, row.buyer_hue, row.buyer_avatar),
                    ...(row.gift ? { for: face(row.for_handle, row.for_name, row.for_hue, row.for_avatar) } : {}),
                    at: row.created_at.toISOString(),
                    ...(row.paid_at === null ? {} : { paidAt: row.paid_at.toISOString() }),
                    ...(row.delivered === null ? {} : { delivered: row.delivered }),
                    ...(row.failure === null ? {} : { failure: row.failure }),
                    ...(row.refund_asked === null ? {} : { refundAsked: row.refund_asked.toISOString() })
                })),
                ...cursorOf(rows, SHOP_ORDERS_PAGE)
            };
        }
    };
}
