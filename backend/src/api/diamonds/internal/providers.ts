/**
 * The payment providers: each asked to open a payment and answering the page the buyer is sent to,
 * and asked again whether that payment arrived. Server-only: they hold the keys and talk to the network.
 */

/** What a provider is asked to open: the order's id, its price in the provider's unit, and where to send the buyer back. */
export interface Opening
{
    order: string;
    amount: bigint;
    description: string;
    returnUrl: string;
}

export interface Opened
{
    ref: string;
    url: string;
}

export type Fetch = typeof fetch;

/** What a provider says about a payment it was asked to confirm. */
export type Verdict = { paid: true; ref: string } | { paid: false; why: string };

/** A gateway: opens a payment, and later says whether it was paid, which also settles it there. */
export interface Gateway
{
    open(opening: Opening): Promise<Opened>;
    verify(ref: string, amount: bigint): Promise<Verdict>;
}

const AUTHORITY = /^[A-Za-z0-9]{10,64}$/;

/** A provider that answered something other than a payment page. */
export class ProviderError extends Error
{
}

/** How long a provider has to answer before the buyer is told it could not be reached. */
const ANSWER_MS = 15_000;

async function askJson(fetchFn: Fetch, url: string, headers: Record<string, string>, body: unknown, refusalsRead = false)
{
    let response: Response;

    try
    {
        response = await fetchFn(url, {
            method: 'POST',
            headers: { 'accept': 'application/json', 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(ANSWER_MS)
        });
    }
    catch (error)
    {
        throw new ProviderError(`could not reach ${ new URL(url).host }`, { cause: error });
    }

    const answer = await response.json().catch(() => null) as unknown;

    if (answer === null || typeof answer !== 'object' || (!response.ok && !(refusalsRead && response.status >= 400 && response.status < 500)))
    {
        throw new ProviderError(`${ new URL(url).host } answered ${ response.status }`);
    }

    return answer as Record<string, unknown>;
}

/**
 * Shaparak, through Zarinpal's v4 gateway, in rials. Development uses Zarinpal's sandbox, so no
 * real card is charged while the app is being built.
 */
export function zarinpal(merchantId: string, sandbox: boolean, fetchFn: Fetch): Gateway
{
    const host = sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';

    return {
        async open(opening: Opening): Promise<Opened>
        {
            const answer = await askJson(fetchFn, `${ host }/pg/v4/payment/request.json`, {}, {
                merchant_id: merchantId,
                amount: Number(opening.amount),
                currency: 'IRR',
                description: opening.description,
                callback_url: opening.returnUrl,
                metadata: { order_id: opening.order }
            });
            const data = answer.data as { code?: unknown; authority?: unknown } | undefined;

            if (data === undefined || data.code !== 100 || typeof data.authority !== 'string' || !AUTHORITY.test(data.authority))
            {
                throw new ProviderError('zarinpal gave no authority');
            }

            return { ref: data.authority, url: `${ host }/pg/StartPay/${ data.authority }` };
        },

        /**
         * Whether the money for an authority arrived, which also settles it at Zarinpal: one it is
         * never asked about is given back to the buyer. 100 is the first yes, 101 every yes after;
         * a refusal (a negative code) is a no, and anything else is not knowing yet.
         */
        async verify(authority: string, amount: bigint): Promise<Verdict>
        {
            const answer = await askJson(fetchFn, `${ host }/pg/v4/payment/verify.json`, {}, {
                merchant_id: merchantId,
                amount: Number(amount),
                authority
            }, true);
            const data = answer.data as { code?: unknown; ref_id?: unknown } | undefined;

            if (data !== undefined && (data.code === 100 || data.code === 101))
            {
                return { paid: true, ref: String(data.ref_id ?? authority) };
            }

            const refused = (answer.errors as { code?: unknown } | undefined)?.code;

            if (typeof refused === 'number' && refused < 0)
            {
                return { paid: false, why: `zarinpal ${ refused }` };
            }

            throw new ProviderError('zarinpal gave no verdict');
        }
    };
}

const TRACK_ID = /^[0-9]{1,20}$/;

/**
 * Shaparak, through Zibal's gateway, in rials. Outside production the merchant is Zibal's own test
 * merchant, `zibal`, whatever is configured, so no real card is charged while the app is being built.
 */
export function zibal(merchantId: string, sandbox: boolean, fetchFn: Fetch): Gateway
{
    const host = 'https://gateway.zibal.ir';
    const merchant = sandbox ? 'zibal' : merchantId;

    return {
        async open(opening: Opening): Promise<Opened>
        {
            const answer = await askJson(fetchFn, `${ host }/v1/request`, {}, {
                merchant,
                amount: Number(opening.amount),
                callbackUrl: opening.returnUrl,
                description: opening.description,
                orderId: opening.order
            });
            const trackId = String(answer.trackId ?? '');

            if (answer.result !== 100 || !TRACK_ID.test(trackId))
            {
                throw new ProviderError('zibal gave no trackId');
            }

            return { ref: trackId, url: `${ host }/start/${ trackId }` };
        },

        /**
         * Whether the money for a trackId arrived, which also settles it at Zibal. 100 is the first
         * yes, 201 every yes after, and either counts only at the amount the order was opened at:
         * Zibal's verify is not told the amount, so this is where it is checked. 202 (not paid, or
         * failed) is a no; anything else (a merchant problem, a request already being processed) is
         * not knowing yet.
         */
        async verify(trackId: string, amount: bigint): Promise<Verdict>
        {
            const answer = await askJson(fetchFn, `${ host }/v1/verify`, {}, { merchant, trackId: Number(trackId) }, true);

            if (answer.result === 100 || answer.result === 201)
            {
                if (String(answer.amount) !== String(amount))
                {
                    return { paid: false, why: `zibal paid ${ String(answer.amount) }` };
                }

                return { paid: true, ref: String(answer.refNumber ?? trackId) };
            }

            if (answer.result === 202)
            {
                return { paid: false, why: 'zibal 202' };
            }

            throw new ProviderError(`zibal answered ${ String(answer.result) }`);
        }
    };
}
