import type { WriteListener } from '../../core/realtime/live.ts';
import type { createOrderService } from './shop.orders.ts';
import type { createShopService } from './shop.service.ts';
import type { ShopPort } from './shop.types.ts';

/** What createShopPort is given by the composition root. */
export interface ShopPortDeps
{
    shop: ReturnType<typeof createShopService>;
    live?: WriteListener;
    courtesy: (what: string, run: () => Promise<void>) => Promise<void>;
    ringProfile: (userId: string) => Promise<void>;
    orders: ReturnType<typeof createOrderService>;
}

/** Shop: looks for sale, orders and what people own and wear: the port the routes call. */
export function createShopPort({ shop, live, courtesy, ringProfile, orders }: ShopPortDeps): ShopPort
{
    return {
        collection: (me) => shop.collection(me),

        async choose(me, slot, item)
        {
            const chosen = await shop.choose(me, slot, item);

            live?.selfChanged(me, 'shop');

            // A look on the profile is drawn wherever the person is, so everybody who draws them hears of it.
            if (slot.startsWith('profile.'))
            {
                await courtesy('profile look', () => ringProfile(me));
            }

            return chosen;
        },

        state: (me) => orders.state(me),
        balance: (me) => orders.balance(me),
        purchase: (me, item, recipient) => orders.purchase(me, item, recipient),
        orders: (me, cursor) => orders.orders(me, cursor),
        one: (me, id) => orders.one(me, id)
    };
}
