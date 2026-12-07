import { createSign } from 'node:crypto';

/**
 * Google Play's Developer API v3, server to server.
 *
 * Play has no web purchase page: the purchase happens on the device, through the Play Billing
 * Library (see the `StoreBilling` Capacitor plugin), and the device hands this server the
 * purchase token. Everything the server believes about the purchase comes from this file: the
 * token is checked against Play, and the purchase is consumed here — never by the client, and
 * never on a token the client merely claims is paid.
 *
 * Authentication is a service account: a JSON key made in Google Cloud, granted access to the
 * app in Play Console (Setup → API access), with the `androidpublisher` scope. This file signs
 * its own JWTs with the key (RS256) and exchanges them for access tokens — no `googleapis`
 * dependency, the same shape as `myket.ts` and `bazaar.ts`. The key is a secret: it lives in
 * env vars, never in the repo, never in the app.
 *
 * Play's states, as the API documents them — note the sense is the OPPOSITE of Bazaar's:
 * `purchaseState` 0 purchased, 1 canceled; `consumptionState` 0 yet to be consumed, 1 consumed.
 * Consuming a purchase also acknowledges it, so a consumable never needs a separate acknowledge
 * call — and an unacknowledged purchase is refunded after three days, which is why the consume
 * must not be left to the client alone.
 */

export interface GooglePlayConfig
{
    /** The service account's email (`client_email` in the JSON key). */
    clientEmail: string;
    /** The service account's private key (`private_key` in the JSON key, with its newlines). */
    privateKey: string;
    packageName: string;
}

export interface GooglePlayPurchase
{
    purchaseState: number;
    consumptionState: number;
    orderId: string;
    purchaseTimeMillis: number;
    regionCode: string;
}

export class GooglePlayError extends Error
{
    readonly retryable: boolean;

    constructor(message: string, retryable = true)
    {
        super(message);
        this.retryable = retryable;
    }
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const API_URL = 'https://androidpublisher.googleapis.com/androidpublisher/v3';

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

const TIMEOUT_MS = 15_000;

/** The JWT is good for an hour; keep five minutes of margin so it never dies mid-call. */
const TOKEN_LIVES_MS = 55 * 60 * 1000;

const base64url = (bytes: Buffer | string) => Buffer.from(bytes).toString('base64url');

export function createGooglePlay(config: GooglePlayConfig)
{
    const configured = config.clientEmail !== '' && config.privateKey !== '' && config.packageName !== '';

    let access: { token: string; until: number } | null = null;

    let inFlight: Promise<string> | null = null;

    /** An access token, minted from a signed JWT. One mint at a time: concurrent verifications share it. */
    const token = async (): Promise<string> =>
    {
        if (access !== null && Date.now() < access.until)
        {
            return access.token;
        }

        if (inFlight !== null)
        {
            return inFlight;
        }

        inFlight = (async () =>
        {
            const issued = Math.floor(Date.now() / 1000);
            const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
            const claims = base64url(JSON.stringify({
                iss: config.clientEmail,
                scope: SCOPE,
                aud: TOKEN_URL,
                exp: issued + 3600,
                iat: issued
            }));

            // Env vars often hold the key with literal `\n` sequences instead of newlines; both spellings must sign.
            const key = config.privateKey.includes('\\n') ? config.privateKey.replace(/\\n/g, '\n') : config.privateKey;
            const signature = createSign('RSA-SHA256').update(`${ header }.${ claims }`).sign(key, 'base64url');
            const assertion = `${ header }.${ claims }.${ signature }`;

            const body = new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion
            });

            const response = await fetch(TOKEN_URL, {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body,
                signal: AbortSignal.timeout(TIMEOUT_MS)
            });

            if (!response.ok)
            {
                throw new GooglePlayError(`Google would not mint an access token (HTTP ${ response.status }).`, false);
            }

            const data = await response.json() as { access_token?: string; expires_in?: number };

            if (typeof data.access_token !== 'string' || data.access_token === '')
            {
                throw new GooglePlayError('Google answered a token request without a token.', false);
            }

            access = { token: data.access_token, until: Date.now() + TOKEN_LIVES_MS };

            return access.token;
        })();

        try
        {
            return await inFlight;
        }
        finally
        {
            inFlight = null;
        }
    };

    const call = async (path: string, init: RequestInit): Promise<Response> =>
    {
        const attempt = async (): Promise<Response> =>
        {
            const bearer = await token();
            return fetch(`${ API_URL }${ path }`, {
                ...init,
                headers: { authorization: `Bearer ${ bearer }`, ...(init.headers ?? {}) },
                signal: AbortSignal.timeout(TIMEOUT_MS)
            });
        };

        const first = await attempt();

        if (first.status !== 401)
        {
            return first;
        }

        // The token may have died between the cache check and the call: forget it and try once more.
        access = null;

        return attempt();
    };

    return {
        configured,

        get packageName()
        {
            return config.packageName;
        },

        /**
         * What Play says about a purchase token: paid or canceled, consumed or not, whose order
         * it is and when it was paid. A token Play has never seen answers 404, which is `null`
         * here rather than an error: it is a bad token, not a broken connection, and the sweep
         * must not retry it forever.
         */
        async verify(productId: string, purchaseToken: string): Promise<GooglePlayPurchase | null>
        {
            if (!configured)
            {
                throw new GooglePlayError('Google Play is not configured.', false);
            }

            let response: Response;

            try
            {
                response = await call(`/applications/${ config.packageName }/purchases/products/${ productId }/tokens/${ encodeURIComponent(purchaseToken) }`, { method: 'GET' });
            }
            catch
            {
                throw new GooglePlayError('Google Play could not be reached.');
            }

            if (response.status === 404)
            {
                return null;
            }

            if (!response.ok)
            {
                throw new GooglePlayError(`Google Play would not verify the purchase (HTTP ${ response.status }).`);
            }

            const data = await response.json() as {
                purchaseState?: number;
                consumptionState?: number;
                orderId?: string;
                purchaseTimeMillis?: string;
                regionCode?: string;
            };

            return {
                purchaseState: data.purchaseState ?? 1,
                consumptionState: data.consumptionState ?? 0,
                orderId: data.orderId ?? '',
                purchaseTimeMillis: Number(data.purchaseTimeMillis ?? 0),
                regionCode: data.regionCode ?? ''
            };
        },

        /**
         * Consumes a purchase, so the same product can be bought again. Consuming also
         * acknowledges it. Returns `consumed` when Play accepted it, `already` when it was
         * consumed before (Play answers 410 for a purchase that is gone), and `missing` when
         * Play has no such purchase.
         */
        async consume(productId: string, purchaseToken: string): Promise<'consumed' | 'already' | 'missing'>
        {
            if (!configured)
            {
                throw new GooglePlayError('Google Play is not configured.', false);
            }

            let response: Response;

            try
            {
                response = await call(`/applications/${ config.packageName }/purchases/products/${ productId }/tokens/${ encodeURIComponent(purchaseToken) }:consume`, { method: 'POST' });
            }
            catch
            {
                throw new GooglePlayError('Google Play could not be reached.');
            }

            if (response.status === 404)
            {
                return 'missing';
            }

            if (response.status === 410)
            {
                return 'already';
            }

            if (!response.ok)
            {
                throw new GooglePlayError(`Google Play would not consume the purchase (HTTP ${ response.status }).`);
            }

            return 'consumed';
        }
    };
}

export type GooglePlay = ReturnType<typeof createGooglePlay>;
