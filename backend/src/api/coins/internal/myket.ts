import { createVerify } from 'node:crypto';

/**
 * Myket's direct-purchase API, server to server: the access token never leaves this file's
 * callers, and the browser never calls it. The flow is Myket's own
 * (https://myket.ir/docs/en/technical/iab/web-application/): start a purchase and get a payment
 * URL, the buyer's browser posts a signed invoice back to the callback, the server verifies the
 * purchase with Myket before it grants anything, and a consumable is consumed after delivery.
 */

export type Fetch = typeof fetch;

/** Myket would not answer, or answered something that is not a purchase. */
export class MyketError extends Error
{
}

export interface MyketConfig
{
    /** The app's verification token from the Developer Panel. Empty while unset: the shop is off. */
    accessToken: string;
    /** The app's public key, Base64-DER, from the in-app products page. Empty while unset. */
    publicKey: string;
    /** The package name registered with Myket, e.g. `com.amirsefat.baziche`. */
    packageName: string;
    /** Where the buyer's browser posts the callback form. */
    callbackUrl: string;
    fetchFn?: Fetch;
}

/** What Myket's verify says about a purchase token. */
export interface MyketVerdict
{
    /** 0 for a successful purchase, 1 for an unsuccessful one. */
    purchaseState: number;
    /** 0 for the default state, 1 for a consumable that has been consumed. */
    consumptionState: number;
    developerPayload: string;
}

export type MyketConsume = 'consumed' | 'already' | 'missing';

/** How long Myket has to answer before the buyer is told it could not be reached. */
const ANSWER_MS = 15_000;

const host = 'https://developer.myket.ir';

export interface Myket
{
    /** True when the token, the key and the package are all written: the shop may sell packs. */
    configured: boolean;
    /** The package name the purchases belong to, for matching a callback's invoice. */
    packageName: string;
    /** Opens a purchase at Myket and answers the payment URL the buyer's browser goes to. */
    start(sku: string, orderId: string): Promise<string>;
    /** Whether the signature on a callback's raw invoice string is Myket's. */
    verifySignature(rawInvoice: string, signature: string): boolean;
    /** Asks Myket whether a purchase token is a paid purchase. */
    verify(sku: string, token: string): Promise<MyketVerdict>;
    /** Consumes a delivered consumable, so it may be bought again. */
    consume(sku: string, token: string): Promise<MyketConsume>;
}

export function createMyket(config: MyketConfig): Myket
{
    const fetchFn = config.fetchFn ?? fetch;
    const base = `${ host }/api/partners/applications/${ encodeURIComponent(config.packageName) }/purchases`;
    const headers = { 'accept': 'application/json', 'content-type': 'application/json', 'X-Access-Token': config.accessToken };

    const ask = async (url: string, method: 'POST' | 'PUT', body: unknown): Promise<{ status: number; answer: Record<string, unknown> }> =>
    {
        let response: Response;

        try
        {
            response = await fetchFn(url, {
                method,
                headers,
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(ANSWER_MS)
            });
        }
        catch (error)
        {
            throw new MyketError(`could not reach ${ new URL(url).host }`, { cause: error });
        }

        const answer = await response.json().catch(() => null) as unknown;

        if (answer === null || typeof answer !== 'object')
        {
            throw new MyketError(`${ new URL(url).host } answered ${ response.status } with no JSON`);
        }

        return { status: response.status, answer: answer as Record<string, unknown> };
    };

    return {
        configured: config.accessToken !== '' && config.publicKey !== '' && config.packageName !== '',
        packageName: config.packageName,

        async start(sku: string, orderId: string)
        {
            const { status, answer } = await ask(`${ base }/iap/start`, 'POST', {
                skuId: sku,
                callbackUrl: config.callbackUrl,
                developerPayload: `order=${ orderId }`
            });

            if (status !== 200 || typeof answer.url !== 'string' || answer.url === '')
            {
                throw new MyketError(`myket would not start a purchase (${ status })`);
            }

            return answer.url;
        },

        verifySignature(rawInvoice: string, signature: string)
        {
            if (config.publicKey === '' || signature === '')
            {
                return false;
            }

            try
            {
                const key = `-----BEGIN PUBLIC KEY-----\n${ config.publicKey }\n-----END PUBLIC KEY-----`;
                const check = createVerify('SHA1');

                check.update(rawInvoice, 'utf8');

                return check.verify(key, Buffer.from(signature, 'base64'));
            }
            catch
            {
                return false;
            }
        },

        async verify(sku: string, token: string)
        {
            const { status, answer } = await ask(
                `${ base }/products/${ encodeURIComponent(sku) }/verify`, 'POST', { tokenId: token });

            if (status !== 200 || typeof answer.purchaseState !== 'number')
            {
                throw new MyketError(`myket would not verify a purchase (${ status })`);
            }

            return {
                purchaseState: answer.purchaseState,
                consumptionState: typeof answer.consumptionState === 'number' ? answer.consumptionState : 0,
                developerPayload: typeof answer.developerPayload === 'string' ? answer.developerPayload : ''
            };
        },

        async consume(sku: string, token: string)
        {
            const { status, answer } = await ask(
                `${ base }/products/${ encodeURIComponent(sku) }/tokens/${ encodeURIComponent(token) }/consume`, 'PUT', {});

            if (status === 200)
            {
                return 'consumed';
            }

            if (status === 400 && answer.messageCode === 'SkuAlreadyConsumed')
            {
                return 'already';
            }

            if (status === 404)
            {
                return 'missing';
            }

            throw new MyketError(`myket would not consume a purchase (${ status })`);
        }
    };
}
