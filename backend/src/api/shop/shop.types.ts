import type { Infer } from '@azerothjs/schema';
import type { shopCollection, shopState, shopOrder, shopPurchase, shopOrders, shopBalance } from './shop.schema.ts';
import type { ShopSlot } from './shop.catalogue.ts';

export type ShopCollectionView = Infer<typeof shopCollection>;

export type ShopState = Infer<typeof shopState>;

export type ShopOrderView = Infer<typeof shopOrder>;

export type ShopPurchase = Infer<typeof shopPurchase>;

export type ShopOrders = Infer<typeof shopOrders>;

export type ShopBalance = Infer<typeof shopBalance>;

export interface ShopPort
{
    /** Everything the reader owns and what they chose for each slot. */
    collection(me: string): Promise<ShopCollectionView>;

    /** Chooses an owned look for a slot, or Classic with no look; answers the collection as it now stands. */
    choose(me: string, slot: ShopSlot, item: string | null): Promise<ShopCollectionView>;

    /** Whether the shop is open here, what is on sale at what price, the featured collection and whether the reader may buy. */
    state(me: string): Promise<ShopState>;

    /** The coins in the reader's balance. */
    balance(me: string): Promise<Infer<typeof shopBalance>>;

    /** What Buy does: the free buyer's own look given at once, anybody else's purchase paid for in coins at once, and the paid order back. */
    purchase(me: string, item: string, recipient: string | undefined): Promise<ShopPurchase>;

    /** The reader's orders, newest first, fifty a page. */
    orders(me: string, cursor: string | null): Promise<Infer<typeof shopOrders>>;

    /** One of the reader's orders; anything else is `shop-order`. */
    one(me: string, id: string): Promise<ShopOrderView>;
}
