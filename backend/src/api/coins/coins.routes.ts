import { feature } from '@azerothjs/http/api';

import type { SessionGuard } from '../../core/http/auth.ts';
import { onlyAdmin } from '../../core/http/found.ts';
import { coinBalance, coinBuyInput, coinDaily, coinHistory, coinHistoryQuery, coinOffer, coinOrderView, coinPayment, coinPreview, coinPreviewInput, bazaarVerifyInput, googleplayVerifyInput } from './coins.schema.ts';
import type { CoinPort } from './coins.types.ts';

/**
 * Coins: the packs and the ways to pay, a balance, a daily claim, the ledger, and what became of
 * a purchase. The Myket callback is not here: it is a form posted by the buyer's browser, so it
 * is a raw route in `app.ts` (`coins.callback.ts`).
 */
export function coinsRoutes(ports: { coins: CoinPort }, session: SessionGuard)
{
    return {
        coins: feature('/coins', [session], (routes) => ({
            offer: routes.get('/', { output: coinOffer }, () => ports.coins.offer()),
            balance: routes.get('/balance', { output: coinBalance },
                (ctx) => ports.coins.balance(ctx.principal.userId)),
            daily: routes.post('/daily', { output: coinDaily },
                (ctx) => ports.coins.claimDaily(ctx.principal.userId)),
            history: routes.get('/history', { query: coinHistoryQuery, output: coinHistory },
                (ctx) => ports.coins.history(ctx.principal.userId, ctx.query.cursor ?? null)),
            buy: routes.post('/packs', { input: coinBuyInput, output: coinPayment },
                (ctx) => ports.coins.buy(ctx.principal.userId, ctx.principal.isMinor, ctx.input)),
            /**
             * What a code does to a pack, before anything is bought: the percent, the extra
             * coins, the coins the pack gives in all, and whether the pack is free. No use taken.
             */
            preview: routes.post('/packs/preview', { input: coinPreviewInput, output: coinPreview },
                (ctx) => ports.coins.preview(ctx.principal.userId, ctx.input)),
            /**
             * The device's word that a Bazaar purchase was made: the order id and Bazaar's token.
             * The server asks Bazaar itself before a coin moves, and the order must be the
             * caller's own — a token handed in for somebody else's order credits nothing.
             */
            verifyBazaar: routes.post('/bazaar/verify', { input: bazaarVerifyInput, output: coinOrderView },
                (ctx) => ports.coins.verifyBazaar(ctx.principal.userId, ctx.input)),
            /**
             * The device's word that a Google Play purchase was made: the order id and Play's
             * token. Same rule as Bazaar: the server asks Play itself, and the order must be the
             * caller's own.
             */
            verifyGooglePlay: routes.post('/googleplay/verify', { input: googleplayVerifyInput, output: coinOrderView },
                (ctx) => ports.coins.verifyGooglePlay(ctx.principal.userId, ctx.input)),
            order: routes.get('/orders/:id', { output: coinOrderView },
                async (ctx) => onlyAdmin(await ports.coins.order(ctx.principal.userId, ctx.params.id)))
        }))
    };
}
