import { HttpError } from '@azerothjs/http';
import { getAddress, type Address, type Hex } from 'viem';

import type { DiamondsChain } from '../../core/chain/diamonds.ts';
import type { Note } from '../../core/logger.ts';
import { bonusOf, DIAMOND_PACKS, isPack, METHOD_CURRENCY, microsOf, packPrice, PAY_METHODS, totalOf, type PayMethod } from './diamonds.policy.ts';
import { DIAMOND_REFUSALS, type DiamondRefusal } from './diamonds.refusals.ts';
import type { DiamondService } from './diamonds.service.ts';
import type { DiamondOffer, DiamondOrderView, DiamondPayInput, DiamondPayment, DiamondReturn } from './diamonds.types.ts';
import type { DiamondOrder } from './entities/diamond-order.entity.ts';
import { ProviderError, zarinpal, zibal, type Fetch, type Gateway } from './internal/providers.ts';

/** One Diamond in the token's smallest unit: `ArcadeDiamonds` has 18 decimals. */
const UNIT = 10n ** 18n;

/** A payment the buyer has not come back from is asked about by the sweep after this long, so the return asks first. */
const ASK_AFTER_MS = 60_000;

/** And no longer than this: a card payment not made in twenty minutes is not being made. */
const ASK_UNTIL_MS = 20 * 60_000;

/** How long a payment may stay open before it is given up on: a card payment is made in minutes or not at all. */
const OPEN_FOR_MS = 60 * 60_000;

/** How many orders one pass looks at, at most, of each kind. */
const PASS_ROWS = 20;

export interface DiamondsDeps
{
    orders: DiamondService;
    chain: DiamondsChain;
    /** The origin the buyer comes back to. */
    origin: string;
    /** The gateways' test modes in place of real payments: true outside production. */
    sandbox: boolean;
    zarinpalMerchant: string;
    zibalMerchant: string;
    rialPerDiamond: string;
    fetchFn?: Fetch;
    note?: Note;
    now?: () => number;
}

export interface DiamondSweep
{
    paid: number;
    expired: number;
    credited: number;
    reverted: number;
    faults: { order: string; error: string }[];
}

const refuse = (word: DiamondRefusal, message: string) => new HttpError(DIAMOND_REFUSALS[word], message, { code: word });

const viewOf = (row: DiamondOrder): DiamondOrderView => ({
    id: row.id,
    diamonds: row.diamonds,
    bonus: row.bonus,
    method: row.method,
    state: row.state,
    ...(row.failure === null ? {} : { failure: row.failure }),
    ...(row.txHash === null ? {} : { hash: row.txHash })
});

/** An order id as the table keeps it; anything else is no order at all, and never reaches the database. */
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const said = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);

/**
 * Buying Diamonds from end to end: opening a payment at the provider, learning that it was paid
 * (verified with the gateway when the buyer comes back, and by the sweep for a buyer who does not),
 * and sending the Diamonds from the treasury once it was.
 *
 * A way to pay is offered only when everything after it is set up too: the gateway's merchant id,
 * the price, and the token and treasury that credit the order. Taking money the server could not turn
 * into Diamonds is the one failure this module is built to make impossible.
 */
export function createDiamonds(deps: DiamondsDeps)
{
    const fetchFn = deps.fetchFn ?? fetch;
    const now = deps.now ?? Date.now;
    const priceOf: Record<PayMethod, string> = { zarinpal: deps.rialPerDiamond, zibal: deps.rialPerDiamond };
    const gateways: Record<PayMethod, Gateway | null> = {
        zarinpal: deps.zarinpalMerchant === '' ? null : zarinpal(deps.zarinpalMerchant, deps.sandbox, fetchFn),
        zibal: deps.zibalMerchant === '' ? null : zibal(deps.zibalMerchant, deps.sandbox, fetchFn)
    };
    const ready = Object.fromEntries(PAY_METHODS.map((id) =>
        [id, gateways[id] !== null && microsOf(priceOf[id]) !== null && deps.chain.configured])) as Record<PayMethod, boolean>;

    const offer: DiamondOffer = {
        packs: DIAMOND_PACKS.map((diamonds) => ({ diamonds, bonus: bonusOf(diamonds), total: totalOf(diamonds) })),
        methods: PAY_METHODS.map((id) => ({
            id,
            ready: ready[id],
            currency: METHOD_CURRENCY[id],
            ...(ready[id] ? { unitPrice: priceOf[id] } : {})
        }))
    };

    /** Asks the order's gateway about it; a no is only believed when the buyer is back, never while they may still be paying. */
    const verifyCard = async (row: DiamondOrder, final: boolean) =>
    {
        const gateway = gateways[row.method];

        if (gateway === null || row.providerRef === null)
        {
            return false;
        }

        const verdict = await gateway.verify(row.providerRef, BigInt(row.amount));

        if (verdict.paid)
        {
            return deps.orders.paid(row.id, verdict.ref);
        }

        if (final)
        {
            await deps.orders.failed(row.id, verdict.why);
        }

        return false;
    };

    /** Sends one order its Diamonds, or carries on the transfer already signed for it. Answers whether it was credited. */
    const credit = async (row: DiamondOrder): Promise<'credited' | 'reverted' | 'waiting' | 'short'> =>
    {
        if (row.txHash !== null && row.txRaw !== null && row.txNonce !== null)
        {
            const hash = row.txHash as Hex;
            const mined = await deps.chain.mined(hash);

            if (mined === 'success')
            {
                return await deps.orders.credited(row.id, hash) ? 'credited' : 'waiting';
            }

            if (mined === 'reverted')
            {
                await deps.orders.reverted(row.id, hash);
                return 'reverted';
            }

            // Not mined. When the chain has already used its nonce for another transfer, this one can
            // never be mined: asked once more so a receipt that landed in between is not missed, it is
            // forgotten and signed again. Otherwise it is sent again, which the network takes as a no-op.
            if (await deps.chain.minedNonce() > row.txNonce && await deps.chain.mined(hash) === 'pending')
            {
                await deps.orders.unsigned(row.id, hash);
                return 'waiting';
            }

            await deps.chain.broadcast(row.txRaw as Hex);
            return 'waiting';
        }

        if (row.buyerAddress === null)
        {
            throw new Error('the order has no wallet to credit');
        }

        const to: Address = getAddress(row.buyerAddress);
        const amount = BigInt(row.diamonds + row.bonus) * UNIT;

        if (!await deps.chain.sendable(to, amount))
        {
            return 'short';
        }

        const signed = await deps.chain.sign(to, amount, await deps.chain.nextNonce());

        if (await deps.orders.signed(row.id, signed))
        {
            await deps.chain.broadcast(signed.raw);
        }

        return 'waiting';
    };

    return {
        offer: () => offer,

        async pay(me: string, minor: boolean, input: DiamondPayInput): Promise<DiamondPayment>
        {
            if (!isPack(input.diamonds))
            {
                throw refuse('diamonds-pack', 'That is not a pack on sale.');
            }

            if (minor)
            {
                throw refuse('diamonds-minor', 'Diamonds are not sold to an account under age.');
            }

            const currency = METHOD_CURRENCY[input.method];
            const amount = packPrice(input.diamonds, priceOf[input.method], currency);
            const gateway = gateways[input.method];

            if (!ready[input.method] || gateway === null || amount === null)
            {
                throw refuse('diamonds-unavailable', 'That way to pay is not open on this server.');
            }

            const wallet = await deps.orders.walletOf(me);

            if (wallet === null)
            {
                throw refuse('diamonds-wallet', 'This account has no wallet to send Diamonds to.');
            }

            const order = await deps.orders.open(me, { diamonds: input.diamonds, bonus: bonusOf(input.diamonds), method: input.method, amount, currency, buyerAddress: wallet.toLowerCase() });

            try
            {
                const opened = await gateway.open({
                    order,
                    amount,
                    description: `${ totalOf(input.diamonds) } Diamonds, Baziche`,
                    returnUrl: `${ deps.origin }/app/diamonds?order=${ order }`
                });

                await deps.orders.opened(order, opened.ref);

                return { order, url: opened.url };
            }
            catch (error)
            {
                await deps.orders.failed(order, 'not-opened');

                if (error instanceof ProviderError)
                {
                    deps.note?.('a payment provider would not open a payment', { method: input.method, order, reason: error.message }, 'warn');
                    throw refuse('diamonds-provider', 'The payment provider could not be reached. Nothing was charged.');
                }

                throw error;
            }
        },

        /** An order, to its buyer only. */
        async order(me: string, id: string)
        {
            const row = ORDER_ID.test(id) ? await deps.orders.find(id) : null;

            return row === null || row.buyerId !== me ? null : viewOf(row);
        },

        /**
         * The buyer is back from the gateway's page, which is when the payment is verified; that also
         * settles it at the gateway (one never verified is given back). A cancel or a refusal ends the
         * order, a yes pays it, and a gateway that cannot be reached leaves it open for the sweep.
         */
        async settle(me: string, id: string, input: DiamondReturn)
        {
            const row = ORDER_ID.test(id) ? await deps.orders.find(id) : null;

            if (row === null || row.buyerId !== me)
            {
                return null;
            }

            if (row.state === 'open' && input.ref !== undefined && input.ref === row.providerRef)
            {
                if (input.ok !== true)
                {
                    await deps.orders.failed(row.id, 'cancelled');
                }
                else
                {
                    try
                    {
                        await verifyCard(row, true);
                    }
                    catch (error)
                    {
                        deps.note?.('a gateway could not be asked about a payment', { method: row.method, order: row.id, reason: said(error) }, 'warn');
                    }
                }
            }

            return viewOf((await deps.orders.find(id)) ?? row);
        },

        /**
         * One pass: asks the gateways about payments nobody came back from, gives up on payments
         * open too long, and sends the Diamonds for paid orders, one at a time under the treasury's
         * lock so its transfers never share a nonce. A treasury out of stock stops the credits until
         * it is topped up, without paying gas for transfers that would revert.
         */
        async sweep(forMs: number): Promise<DiamondSweep>
        {
            const until = now() + forMs;
            const tally: DiamondSweep = { paid: 0, expired: 0, credited: 0, reverted: 0, faults: [] };

            for (const method of PAY_METHODS)
            {
                for (const row of await deps.orders.waiting(method, PASS_ROWS))
                {
                    if (now() > until)
                    {
                        break;
                    }

                    const age = now() - row.createdAt.getTime();

                    try
                    {
                        if (age > ASK_AFTER_MS && age < ASK_UNTIL_MS && await verifyCard(row, false))
                        {
                            tally.paid += 1;
                        }
                        else if (age > OPEN_FOR_MS && await deps.orders.failed(row.id, 'expired'))
                        {
                            tally.expired += 1;
                        }
                    }
                    catch (error)
                    {
                        tally.faults.push({ order: row.id, error: said(error) });
                    }
                }
            }

            if (!deps.chain.configured)
            {
                return tally;
            }

            await deps.orders.exclusively(async () =>
            {
                for (const row of await deps.orders.owed(PASS_ROWS))
                {
                    if (now() > until)
                    {
                        break;
                    }

                    try
                    {
                        const done = await credit(row);

                        if (done === 'credited')
                        {
                            tally.credited += 1;
                        }
                        else if (done === 'reverted')
                        {
                            tally.reverted += 1;
                        }
                        else if (done === 'short')
                        {
                            tally.faults.push({ order: row.id, error: 'the treasury holds too few Diamonds' });
                            break;
                        }
                    }
                    catch (error)
                    {
                        tally.faults.push({ order: row.id, error: said(error) });
                    }
                }
            });

            return tally;
        }
    };
}

export type Diamonds = ReturnType<typeof createDiamonds>;
