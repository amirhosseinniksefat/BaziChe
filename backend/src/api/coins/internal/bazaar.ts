/**
 * Cafe Bazaar's developer API v2, server to server.
 *
 * Bazaar has no web purchase page like Myket's: the purchase happens on the device, through the
 * Bazaar app (see the `StoreBilling` Capacitor plugin), and the device hands this server the
 * purchase token. Everything the server believes about the purchase comes from this file: the
 * token is validated against Bazaar, the developer payload is checked against the order this
 * server opened, and the purchase is consumed here — never by the client, and never on a token
 * the client merely claims is paid.
 *
 * Authentication is OAuth2. A client is created once in the Pishkhan panel (client id, secret
 * and redirect URI); a one-time browser visit to the authorize URL returns a code, exchanged
 * once for a refresh token, which is the secret this file runs on (`BAZAAR_REFRESH_TOKEN`).
 * Access tokens live only in memory and are refreshed from it; when Bazaar rotates the refresh
 * token, the new one is kept in memory and the server log says to save it, because a restart
 * would otherwise lose it and the integration would stop until somebody re-authorizes.
 *
 * Two details are NOT confirmed from Bazaar's own docs and must be checked in the panel before
 * the first real purchase: the consume path (written here to mirror the validate path) and the
 * sense of `consumptionState` (written here as the Go client library reads it: 0 consumed,
 * 1 not consumed — the opposite of Google Play).
 */

export interface BazaarConfig
{
    clientId: string;
    clientSecret: string;
    refreshToken: string;
    packageName: string;
}

export interface BazaarPurchase
{
    purchaseState: number;
    consumptionState: number;
    orderId: string;
    developerPayload: string;
    purchaseTimeMillis: number;
}

export class BazaarError extends Error
{
    readonly retryable: boolean;

    constructor(message: string, retryable = true)
    {
        super(message);
        this.retryable = retryable;
    }
}

const TOKEN_URL = 'https://pardakht.cafebazaar.ir/devapi/v2/auth/token/';

const API_URL = 'https://pardakht.cafebazaar.ir/devapi/v2/api';

const TIMEOUT_MS = 15_000;

export function createBazaar(config: BazaarConfig)
{
    const configured = config.clientId !== '' && config.clientSecret !== '' && config.refreshToken !== '' && config.packageName !== '';

    let access: { token: string; until: number } | null = null;

    let refreshToken = config.refreshToken;

    /** Refreshes the access token. Retried once on a 401 by the caller, never in a loop. */
    const token = async (): Promise<string> =>
    {
        if (access !== null && Date.now() < access.until)
        {
            return access.token;
        }

        const body = new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: config.clientId,
            client_secret: config.clientSecret,
            refresh_token: refreshToken
        });

        const response = await fetch(TOKEN_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body,
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });

        if (!response.ok)
        {
            throw new BazaarError(`Bazaar would not refresh its token (HTTP ${ response.status }).`, false);
        }

        const data = await response.json() as { access_token?: string; expires_in?: number; refresh_token?: string };

        if (typeof data.access_token !== 'string' || data.access_token === '')
        {
            throw new BazaarError('Bazaar answered a token request without a token.', false);
        }

        // Bazaar answers in seconds; keep a minute of margin so a token never dies mid-call.
        const livesFor = typeof data.expires_in === 'number' ? data.expires_in : 3600;
        access = { token: data.access_token, until: Date.now() + Math.max(60, livesFor - 60) * 1000 };

        if (typeof data.refresh_token === 'string' && data.refresh_token !== '' && data.refresh_token !== refreshToken)
        {
            refreshToken = data.refresh_token;
            // eslint-disable-next-line no-console
            console.warn('[bazaar] Bazaar rotated the refresh token. Save it as BAZAAR_REFRESH_TOKEN before the next restart, or purchases will stop verifying.');
        }

        return access.token;
    };

    const call = async (path: string, init: RequestInit): Promise<Response> =>
    {
        const attempt = async (): Promise<Response> =>
        {
            const bearer = await token();
            const url = `${ API_URL }${ path }?access_token=${ encodeURIComponent(bearer) }`;
            return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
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

        /** Whether this store is wired up at all. With no credentials every Bazaar call refuses. */
        get packageName()
        {
            return config.packageName;
        },

        /**
         * What Bazaar says about a purchase token: paid or cancelled, consumed or not, whose
         * order it is and what payload the device attached. A token Bazaar has never seen
         * answers 404, which is `null` here rather than an error: it is a bad token, not a
         * broken connection, and the sweep must not retry it forever.
         */
        async validate(productId: string, purchaseToken: string): Promise<BazaarPurchase | null>
        {
            if (!configured)
            {
                throw new BazaarError('Cafe Bazaar is not configured.', false);
            }

            let response: Response;

            try
            {
                response = await call(`/validate/${ config.packageName }/inapp/${ productId }/purchases/${ encodeURIComponent(purchaseToken) }/`, { method: 'GET' });
            }
            catch
            {
                throw new BazaarError('Cafe Bazaar could not be reached.');
            }

            if (response.status === 404)
            {
                return null;
            }

            if (!response.ok)
            {
                throw new BazaarError(`Bazaar would not validate the purchase (HTTP ${ response.status }).`);
            }

            const data = await response.json() as {
                purchaseState?: number;
                consumptionState?: number;
                orderId?: string;
                developerPayload?: string;
                purchaseTimeMillis?: number;
            };

            return {
                purchaseState: data.purchaseState ?? 1,
                consumptionState: data.consumptionState ?? 1,
                orderId: data.orderId ?? '',
                developerPayload: data.developerPayload ?? '',
                purchaseTimeMillis: data.purchaseTimeMillis ?? 0
            };
        },

        /**
         * Consumes a purchase, so the same product can be bought again. Returns `consumed` when
         * Bazaar accepted it, `already` when it was consumed before, and `missing` when Bazaar
         * has no such purchase. The consume path mirrors the validate path; confirm it against
         * Bazaar's own docs before the first real purchase.
         */
        async consume(productId: string, purchaseToken: string): Promise<'consumed' | 'already' | 'missing'>
        {
            if (!configured)
            {
                throw new BazaarError('Cafe Bazaar is not configured.', false);
            }

            let response: Response;

            try
            {
                response = await call(`/consume/${ config.packageName }/inapp/${ productId }/purchases/${ encodeURIComponent(purchaseToken) }/`, { method: 'POST' });
            }
            catch
            {
                throw new BazaarError('Cafe Bazaar could not be reached.');
            }

            if (response.status === 404)
            {
                return 'missing';
            }

            if (response.status === 400)
            {
                return 'already';
            }

            if (!response.ok)
            {
                throw new BazaarError(`Bazaar would not consume the purchase (HTTP ${ response.status }).`);
            }

            return 'consumed';
        }
    };
}

export type Bazaar = ReturnType<typeof createBazaar>;
