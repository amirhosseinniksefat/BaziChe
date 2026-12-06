import { createResource, createSignal, onCleanup } from 'azerothjs';

import { isDiamondRefusal, packPrice, type DiamondOffer, type DiamondOrderView, type PayCurrency } from '../../../../../backend/src/contract.ts';
import { ApiError, client } from '../../../shared/api/api.ts';
import type { MessageKey } from '../../../locales/en.ts';

type Method = DiamondOffer['methods'][number];

/** The packs and the ways to pay, as the server offers them; both Diamond pages read it. */
export const diamondOffer = () => createResource(() => client.diamonds.offer(), { name: 'diamonds.offer' });

/**
 * What a pack costs through a method, written in that method's money (rials, dollars), from the
 * same price rule the server charges by. Null while the method is not open.
 */
export function priceText(diamonds: number, method: Method, n: (value: number, options?: Intl.NumberFormatOptions) => string)
{
    const amount = method.unitPrice === undefined ? null : packPrice(diamonds, method.unitPrice, method.currency as PayCurrency);

    if (amount === null)
    {
        return null;
    }

    return method.currency === 'IRR'
        ? n(Number(amount), { style: 'currency', currency: 'IRR', maximumFractionDigits: 0 })
        : n(Number(amount) / 100, { style: 'currency', currency: 'USD' });
}

/** The sentence for a payment that did not open. */
export const whyNotPaid = (error: unknown): MessageKey =>
    (error instanceof ApiError && isDiamondRefusal(error.code) ? `diamonds.refused.${ error.code }` : 'diamonds.refused.other');

/** How often an order on its way is asked about again, and for how long: a card's credit lands in seconds, crypto's in minutes. */
const FOLLOW_MS = 5_000;
const FOLLOW_TIMES = 60;

type Returned = { ref: string; ok: boolean };

/**
 * What the gateway added to the address it sent the buyer back on, said the one way the server
 * takes it: Zarinpal adds `Authority` and `Status=OK`, Zibal `trackId` and `success=1`. Null when
 * the buyer came back some other way, such as a reload after the first ask.
 */
export function returnOf(query: Record<string, unknown>): Returned | null
{
    if (typeof query.Authority === 'string')
    {
        return { ref: query.Authority, ok: query.Status === 'OK' };
    }

    if (typeof query.trackId === 'string')
    {
        return { ref: query.trackId, ok: query.success === '1' };
    }

    return null;
}

/**
 * An order the buyer came back for, kept fresh until it settles. Its first ask hands over what the
 * gateway sent back, which is when the server verifies the payment; every ask after only reads. It
 * stops at `credited` or `failed`, or after five minutes.
 */
export function followOrder(id: string, returned: Returned | null)
{
    const [order, setOrder] = createSignal<DiamondOrderView | null>(null);
    const [lost, setLost] = createSignal(false);
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = async () =>
    {
        try
        {
            const view = asked === 0 && returned !== null
                ? await client.diamonds.settle({ params: { id }, input: returned })
                : await client.diamonds.order({ params: { id } });

            asked += 1;
            setOrder.set(view);

            if ((view.state === 'open' || view.state === 'paid') && asked < FOLLOW_TIMES)
            {
                timer = setTimeout(() => void ask(), FOLLOW_MS);
            }
        }
        catch
        {
            setLost.set(true);
        }
    };

    void ask();
    onCleanup(() => clearTimeout(timer));

    return { order, lost };
}

/** What the page says about an order, by where it stands. */
export function orderLine(view: DiamondOrderView): { key: MessageKey; tone: 'accent' | 'live' | 'danger' }
{
    switch (view.state)
    {
        case 'open': return { key: 'diamonds.order.open', tone: 'accent' };
        case 'paid': return { key: 'diamonds.order.paid', tone: 'accent' };
        case 'credited': return { key: 'diamonds.order.credited', tone: 'live' };
        default: return { key: view.failure === 'credit-reverted' ? 'diamonds.order.stuck' : 'diamonds.order.failed', tone: 'danger' };
    }
}
