import { feature } from '@azerothjs/http/api';
import type { SessionGuard } from '../../core/http/auth.ts';
import {
    shopBalance,
    shopChooseInput,
    shopCollection, shopOrder,
    shopOrderInput,
    shopOrders,
    shopOrdersQuery,
    shopPurchase,
    shopState
} from './shop.schema.ts';
import type { ShopPort } from './shop.types.ts';

/** Shop: looks for sale, orders and what people own and wear: the routes. */
export function shopRoutes(ports: { shop: ShopPort }, session: SessionGuard)
{
    return {
        shop: feature('/shop', [session], (routes) => ({
            state: routes.get('/', { output: shopState }, (context) => ports.shop.state(context.principal.userId)),

            balance: routes.get('/balance', { output: shopBalance }, (context) => ports.shop.balance(context.principal.userId)),

            collection: routes.get('/collection', { output: shopCollection }, (context) => ports.shop.collection(context.principal.userId)),

            choose: routes.post('/chosen', { input: shopChooseInput, output: shopCollection },
                (context) => ports.shop.choose(context.principal.userId, context.input.slot, context.input.item ?? null)),

            /**
             * The paid order, delivered in the same transaction the coins were taken in. The one
             * wallet whose own looks are free is given the look in the answer, and pays nothing.
             */
            order: routes.post('/orders', { input: shopOrderInput, output: shopPurchase }, (context) => ports.shop.purchase(context.principal.userId, context.input.item, context.input.for)),

            orders: routes.get('/orders', { query: shopOrdersQuery, output: shopOrders },
                (context) => ports.shop.orders(context.principal.userId, context.query.cursor ?? null)),

            one: routes.get('/orders/:id', { output: shopOrder }, (context) => ports.shop.one(context.principal.userId, context.params.id))
        }))
    };
}
