import { HttpError } from '@azerothjs/http';

import type { Note } from '../../core/logger.ts';
import { COIN_PACKS, COIN_START, DAILY_BASE, ENTRY_LADDER, TABLE_ENTRY_FEE, TABLE_PRIZE_PER_PLAYER, bonusOf, isCoinStore, isPackSku, packOf, totalOf } from './coins.policy.ts';
import { COIN_REFUSALS, type CoinRefusal } from './coins.refusals.ts';
import type { CoinService } from './coins.service.ts';
import type { BazaarVerifyInput, CoinBalance, CoinBuyInput, CoinDaily, CoinHistory, CoinOffer, CoinOrderView, CoinPayment, CoinPreview, CoinPreviewInput, GooglePlayVerifyInput } from './coins.types.ts';
import type { CoinOrder } from './entities/coin-order.entity.ts';
import { BazaarError, type Bazaar } from './internal/bazaar.ts';
import { GooglePlayError, type GooglePlay } from './internal/googleplay.ts';
import { MyketError, type Myket } from './internal/myket.ts';

/** An order id as the table keeps it; anything else is no order at all, and never reaches the database. */
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CoinsDeps
{
    coins: CoinService;
    myket: Myket;
    bazaar: Bazaar;
    googleplay: GooglePlay;
    /** The origin the buyer comes back to. */
    origin: string;
    note?: Note;
    now?: () => number;
}

export interface CoinSweep
{
    expired: number;
    credited: number;
    consumed: number;
    faults: { order: string; error: string }[];
}

const refuse = (word: CoinRefusal, message: string) => new HttpError(COIN_REFUSALS[word], message, { code: word });

const viewOf = (row: CoinOrder): CoinOrderView => ({
    id: row.id,
    sku: row.sku,
    store: isCoinStore(row.store) ? row.store : 'myket',
    coins: row.coins,
    bonus: row.bonus,
    price: row.price,
    state: row.state,
    ...(row.failure === null ? {} : { failure: row.failure }),
    ...(row.code === null ? {} : { code: row.code })
});

const said = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);

/**
 * Buying coins from end to end, through Myket, Cafe Bazaar or Google Play — in that order.
 *
 * The shape is the same on all three stores, and the difference is only where the payment
 * happens. Myket pays on the web: this server opens the purchase and the buyer is sent to
 * Myket's payment page, which posts back here. Bazaar and Google Play pay in their apps: this
 * server opens the order, the device buys through the store's app with the order id as its
 * payload (Bazaar) or plain (Play carries no payload), and the device then hands the purchase
 * token back here to be verified.
 *
 * Whose coins they are is decided exactly once, when the order is opened: the buyer id comes
 * from the session, never from anything the client sends, and every later step — the Myket
 * callback, the Bazaar and Play verifications, the sweep — credits the order's own buyer, nobody
 * else. There is no request in this module that takes a user id from the caller, so there is no
 * path where a payment lands on a different account: a buyer who signed in as someone else buys
 * for that someone else, and the shop shows whose account that is before the money moves.
 *
 * A pack is offered only when everything after it is set up too: the store's credentials. Taking
 * money the server could not turn into coins is the one failure this module is built to make
 * impossible. A callback or a token is never believed on its own: the purchase is always verified
 * with the store server to server, and only a purchase the store itself calls paid is credited, once.
 */
export function createCoins(deps: CoinsDeps)
{
    const now = deps.now ?? Date.now;

    const offer: CoinOffer = {
        packs: COIN_PACKS.map((pack) => ({ sku: pack.sku, coins: pack.coins, bonus: bonusOf(pack.coins), total: totalOf(pack.coins), price: pack.price })),
        entries: [...ENTRY_LADDER],
        entry: TABLE_ENTRY_FEE,
        prizePerPlayer: TABLE_PRIZE_PER_PLAYER,
        daily: DAILY_BASE,
        start: COIN_START,
        myket: deps.myket.configured,
        bazaar: deps.bazaar.configured,
        googleplay: deps.googleplay.configured
    };

    /** Consumes a credited purchase at the store that sold it, so the pack may be bought again. */
    const consumeAt = async (row: CoinOrder): Promise<'consumed' | 'already' | 'missing'> =>
    {
        if (row.purchaseToken === null)
        {
            return 'missing';
        }

        if (row.store === 'bazaar')
        {
            return deps.bazaar.consume(row.sku, row.purchaseToken);
        }

        if (row.store === 'googleplay')
        {
            return deps.googleplay.consume(row.sku, row.purchaseToken);
        }

        return deps.myket.consume(row.sku, row.purchaseToken);
    };

    /** Credits a paid order once, then consumes it at its store so it may be bought again. */
    const creditAndConsume = async (row: CoinOrder): Promise<'credited' | 'already' | 'not-paid'> =>
    {
        const done = await deps.coins.creditOnce(row.id);

        if (done !== 'credited' && done !== 'already')
        {
            return done;
        }

        if (row.purchaseToken !== null)
        {
            try
            {
                const consumed = await consumeAt(row);

                if (consumed === 'consumed' || consumed === 'already')
                {
                    await deps.coins.consumed(row.id);
                }
            }
            catch (error)
            {
                // The coins are in; the consume is retried by the sweep. Never un-credit a paid order.
                deps.note?.('a purchase could not be consumed at its store yet', { order: row.id, store: row.store, reason: said(error) }, 'warn');
            }
        }

        return done;
    };

    /** Verifies a token with the store that sold the order, and credits it when the store calls it paid. */
    const settle = async (row: CoinOrder, token: string): Promise<'credited' | 'already' | 'not-paid'> =>
    {
        const verdict = row.store === 'bazaar'
            ? await deps.bazaar.validate(row.sku, token)
            : row.store === 'googleplay'
                ? await deps.googleplay.verify(row.sku, token)
                : await deps.myket.verify(row.sku, token);

        if (verdict === null)
        {
            await deps.coins.failed(row.id, 'no-token');

            return 'not-paid';
        }

        if (verdict.purchaseState !== 0)
        {
            await deps.coins.failed(row.id, 'not-paid');

            return 'not-paid';
        }

        // Already paid — the sweep's case: the callback or the verification marked it, and only
        // the credit is still owed. Marking it paid again would move nothing and report failure.
        if (row.state === 'paid')
        {
            return creditAndConsume(row);
        }

        if (!await deps.coins.paid(row.id, token))
        {
            const fresh = await deps.coins.find(row.id);

            return fresh !== null && fresh.state === 'credited' ? 'already' : 'not-paid';
        }

        return creditAndConsume({ ...row, state: 'paid' as const, purchaseToken: token });
    };

    return {
        offer: () => offer,

        balance: (me: string): Promise<CoinBalance> => deps.coins.balanceOf(me),

        claimDaily: (me: string): Promise<CoinDaily> => deps.coins.claimDaily(me),

        history: (me: string, cursor: string | null): Promise<CoinHistory> => deps.coins.history(me, cursor),

        /**
         * Opens a purchase. The order is written first, under the caller's own id, and the store
         * is then asked: Myket answers with its payment page to send the buyer to; Bazaar and
         * Google Play have no page, so the answer carries no URL and the device buys through the
         * store's app — with `order=<id>` as the payload on Bazaar — then calls the matching
         * verify route with the token.
         *
         * With a code, the discount is paid in coins, not in toman: a store charges its fixed
         * panel price for a SKU and takes no price from this server, so the code's percent adds
         * extra coins to the order on top of the pack's own 5% bonus. At 100% there is no store
         * payment at all: the pack is granted at once and the answer carries no URL.
         */
        async buy(me: string, minor: boolean, input: CoinBuyInput): Promise<CoinPayment>
        {
            const pack = packOf(input.sku);

            if (pack === undefined || !isPackSku(input.sku) || !isCoinStore(input.store))
            {
                throw refuse('coins-pack', 'That is not a pack on sale.');
            }

            if (minor)
            {
                throw refuse('coins-minor', 'Coins are not sold to an account under age.');
            }

            const code = input.code === undefined || input.code.trim() === '' ? undefined : input.code;
            const shown = code === undefined
                ? { percent: 0, bonus: 0, total: totalOf(pack.coins), free: false }
                : await deps.coins.previewPack(pack, code);

            if (shown.free)
            {
                const order = await deps.coins.grantFreePack(me,
                    { sku: pack.sku, store: input.store, coins: pack.coins, bonus: bonusOf(pack.coins) + shown.bonus, price: pack.price }, code as string);

                return { order };
            }

            const storeReady = input.store === 'bazaar'
                ? deps.bazaar.configured
                : input.store === 'googleplay'
                    ? deps.googleplay.configured
                    : deps.myket.configured;

            if (!storeReady)
            {
                throw refuse('coins-unavailable', 'Buying coins is not open on this server yet.');
            }

            const order = code === undefined
                ? await deps.coins.openOrder(me, { sku: pack.sku, store: input.store, coins: pack.coins, bonus: bonusOf(pack.coins), price: pack.price })
                : await deps.coins.openDiscountedOrder(me,
                    { sku: pack.sku, store: input.store, coins: pack.coins, bonus: bonusOf(pack.coins) + shown.bonus, price: pack.price }, code);

            if (input.store !== 'myket')
            {
                return { order };
            }

            try
            {
                const url = await deps.myket.start(pack.sku, order);

                return { order, url };
            }
            catch (error)
            {
                await deps.coins.failed(order, 'not-opened');

                if (error instanceof MyketError)
                {
                    deps.note?.('myket would not open a purchase', { sku: pack.sku, order, reason: error.message }, 'warn');
                    throw refuse('coins-myket', 'Myket could not be reached. Nothing was charged.');
                }

                throw error;
            }
        },

        /**
         * What a code does to a pack, before anything is bought and no use taken: the percent,
         * the extra coins, the coins the pack gives in all, and whether the pack is free.
         */
        async preview(_me: string, input: CoinPreviewInput): Promise<CoinPreview>
        {
            const pack = packOf(input.sku);

            if (pack === undefined || !isPackSku(input.sku))
            {
                throw refuse('coins-pack', 'That is not a pack on sale.');
            }

            return await deps.coins.previewPack(pack, input.code);
        },

        /** An order, to its buyer only. */
        async order(me: string, id: string)
        {
            const row = ORDER_ID.test(id) ? await deps.coins.find(id) : null;

            return row === null || row.buyerId !== me ? null : viewOf(row);
        },

        /**
         * The device's word that a Bazaar purchase was made: the order id and Bazaar's token.
         * The order must be the caller's own, through Bazaar, and still open; Bazaar is then
         * asked, the payload is checked against the order, and only a purchase Bazaar calls paid
         * is credited — to the order's buyer, who is the caller by the check above. A token for
         * somebody else's order, or a payload naming another order, credits nothing.
         */
        async verifyBazaar(me: string, input: BazaarVerifyInput): Promise<CoinOrderView>
        {
            const row = ORDER_ID.test(input.order) ? await deps.coins.find(input.order) : null;

            if (row === null || row.buyerId !== me)
            {
                throw refuse('coins-order', 'That purchase is not yours.');
            }

            if (row.store !== 'bazaar')
            {
                throw refuse('coins-pack', 'That purchase was not made through Bazaar.');
            }

            if (row.state === 'credited')
            {
                return viewOf(row);
            }

            if (row.state === 'failed')
            {
                return viewOf(row);
            }

            try
            {
                const found = await deps.bazaar.validate(row.sku, input.purchaseToken);

                if (found === null)
                {
                    await deps.coins.failed(row.id, 'no-token');

                    return viewOf({ ...row, state: 'failed' as const, failure: 'no-token' });
                }

                if (found.developerPayload !== `order=${ row.id }`)
                {
                    deps.note?.('a bazaar purchase named another order', { order: row.id }, 'warn');
                    await deps.coins.failed(row.id, 'mismatch');

                    return viewOf({ ...row, state: 'failed' as const, failure: 'mismatch' });
                }

                await settle(row, input.purchaseToken);

                const fresh = await deps.coins.find(row.id);

                return viewOf(fresh ?? row);
            }
            catch (error)
            {
                if (error instanceof BazaarError && !error.retryable)
                {
                    throw refuse('coins-store', 'Bazaar could not be reached. Nothing was charged.');
                }

                // Bazaar could not be asked: the order stays open for the sweep, which asks again.
                deps.note?.('bazaar could not be asked about a purchase', { order: row.id, reason: said(error) }, 'warn');

                return viewOf(row);
            }
        },

        /**
         * The device's word that a Google Play purchase was made: the order id and Play's token.
         * The order must be the caller's own, through Google Play, and still open; Play is then
         * asked, and only a purchase Play calls paid is credited — to the order's buyer, who is
         * the caller by the check above. Play carries no developer payload, so there is no
         * payload to match: the binding is the order's buyer and the token's uniqueness (the
         * purchase-token index refuses a token a second order), and the client never names the
         * account the coins go to.
         */
        async verifyGooglePlay(me: string, input: GooglePlayVerifyInput): Promise<CoinOrderView>
        {
            const row = ORDER_ID.test(input.order) ? await deps.coins.find(input.order) : null;

            if (row === null || row.buyerId !== me)
            {
                throw refuse('coins-order', 'That purchase is not yours.');
            }

            if (row.store !== 'googleplay')
            {
                throw refuse('coins-pack', 'That purchase was not made through Google Play.');
            }

            if (row.state === 'credited')
            {
                return viewOf(row);
            }

            if (row.state === 'failed')
            {
                return viewOf(row);
            }

            try
            {
                await settle(row, input.purchaseToken);

                const fresh = await deps.coins.find(row.id);

                return viewOf(fresh ?? row);
            }
            catch (error)
            {
                if (error instanceof GooglePlayError && !error.retryable)
                {
                    throw refuse('coins-store', 'Google Play could not be reached. Nothing was charged.');
                }

                // Play could not be asked: the order stays open for the sweep, which asks again.
                deps.note?.('google play could not be asked about a purchase', { order: row.id, reason: said(error) }, 'warn');

                return viewOf(row);
            }
        },

        /**
         * Myket's callback, posted by the buyer's browser as a form: `status`, the raw `invoice`
         * string, and its `signature`. The signature is checked on the raw string exactly as it
         * arrived; then the purchase is verified with Myket server to server, and only a purchase
         * Myket itself calls paid is credited, once, to the order's buyer. A failed purchase, a
         * bad signature, a foreign package or an unknown order ends the order without a coin moving.
         */
        async handleCallback(form: { status?: string; invoice?: string; signature?: string })
        {
            const raw = form.invoice ?? '';
            let invoice: { orderId?: unknown; packageName?: unknown; productId?: unknown; purchaseToken?: unknown; purchaseState?: unknown; developerPayload?: unknown } = {};

            try
            {
                invoice = raw === '' ? {} : JSON.parse(raw) as typeof invoice;
            }
            catch
            {
                return { order: null, result: 'failed' as const, reason: 'bad-invoice' };
            }

            const payload = typeof invoice.developerPayload === 'string' ? invoice.developerPayload : '';
            const orderId = /^order=([0-9a-f-]{36})$/i.exec(payload)?.[1] ?? null;
            const row = orderId === null ? null : await deps.coins.find(orderId);

            if (row === null)
            {
                return { order: orderId, result: 'failed' as const, reason: 'no-order' };
            }

            if (form.status !== 'Successful')
            {
                await deps.coins.failed(row.id, 'cancelled');

                return { order: row.id, result: 'failed' as const, reason: 'not-paid' };
            }

            if (form.signature === undefined || !deps.myket.verifySignature(raw, form.signature))
            {
                deps.note?.('a coin callback had a bad signature', { order: row.id }, 'warn');
                await deps.coins.failed(row.id, 'bad-signature');

                return { order: row.id, result: 'failed' as const, reason: 'bad-signature' };
            }

            if (invoice.packageName !== deps.myket.packageName || invoice.productId !== row.sku)
            {
                await deps.coins.failed(row.id, 'mismatch');

                return { order: row.id, result: 'failed' as const, reason: 'mismatch' };
            }

            const token = typeof invoice.purchaseToken === 'string' ? invoice.purchaseToken : '';

            if (token === '')
            {
                await deps.coins.failed(row.id, 'no-token');

                return { order: row.id, result: 'failed' as const, reason: 'no-token' };
            }

            try
            {
                const verdict = await deps.myket.verify(row.sku, token);

                if (verdict.purchaseState !== 0)
                {
                    await deps.coins.failed(row.id, 'not-paid');

                    return { order: row.id, result: 'failed' as const, reason: 'not-paid' };
                }

                if (!await deps.coins.paid(row.id, token))
                {
                    const fresh = await deps.coins.find(row.id);

                    if (fresh !== null && fresh.state === 'credited')
                    {
                        return { order: row.id, result: 'already' as const };
                    }

                    return { order: row.id, result: 'failed' as const, reason: 'not-paid' };
                }

                const credited = await creditAndConsume({ ...row, state: 'paid' as const, purchaseToken: token });

                return { order: row.id, result: credited === 'not-paid' ? 'failed' as const : credited, reason: credited === 'not-paid' ? 'not-paid' : undefined };
            }
            catch (error)
            {
                // Myket could not be asked: the order stays open for the sweep, which asks again.
                deps.note?.('myket could not be asked about a purchase', { order: row.id, reason: said(error) }, 'warn');

                return { order: row.id, result: 'failed' as const, reason: 'unreached' };
            }
        },

        /**
         * One pass: gives up on purchases open too long, credits paid orders a callback or a
         * verification never finished, and consumes credited purchases the store has not accepted
         * the consume of yet. The coins are never credited twice: `creditOnce` and the ledger's
         * key see to that. A Bazaar order with no token yet — the device bought but never called
         * back — has nothing to verify, so the sweep leaves it; the device's verify call is what
         * finishes it.
         */
        async sweep(forMs: number): Promise<CoinSweep>
        {
            const until = now() + forMs;
            const tally: CoinSweep = { expired: 0, credited: 0, consumed: 0, faults: [] };

            try
            {
                tally.expired = await deps.coins.expireOpen(now());
            }
            catch (error)
            {
                tally.faults.push({ order: '-', error: said(error) });
            }

            for (const row of await deps.coins.owed(deps.coins.passRows))
            {
                if (now() > until)
                {
                    break;
                }

                try
                {
                    // A paid order with no token came from a callback that died mid-way; only the
                    // callback's own verify may credit it, so the sweep leaves it to be asked again.
                    if (row.purchaseToken === null)
                    {
                        continue;
                    }

                    const done = await settle(row, row.purchaseToken);

                    if (done === 'credited')
                    {
                        tally.credited += 1;
                    }
                }
                catch (error)
                {
                    tally.faults.push({ order: row.id, error: said(error) });
                }
            }

            for (const row of await deps.coins.owedConsume(deps.coins.passRows))
            {
                if (now() > until)
                {
                    break;
                }

                try
                {
                    if (row.purchaseToken === null)
                    {
                        continue;
                    }

                    const consumed = await consumeAt(row);

                    if (consumed === 'consumed' || consumed === 'already')
                    {
                        if (await deps.coins.consumed(row.id))
                        {
                            tally.consumed += 1;
                        }
                    }
                }
                catch (error)
                {
                    tally.faults.push({ order: row.id, error: said(error) });
                }
            }

            return tally;
        }
    };
}

export type Coins = ReturnType<typeof createCoins>;
