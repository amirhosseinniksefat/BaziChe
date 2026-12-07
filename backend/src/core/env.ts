import { loadConfig, num, oneOf, str, type ConfigVar } from '@azerothjs/http';

import { DEV_ORIGIN } from '../dev/dev-origin.ts';

/**
 * A feature's key: the name must be written, and written empty it turns the feature off. The
 * framework reads an empty value as an absent one, so the empty string here is what lets `NAME=`
 * through; that the name is written at all is asked by `unwritten`.
 */
const optional = (name: string, options: { secret?: boolean } = {}): ConfigVar<string> =>
    ({ name, parse: (raw) => raw, defaultValue: '', ...(options.secret === true ? { secret: true } : {}) });

const unwritten = (shape: Record<string, ConfigVar<unknown>>) =>
    Object.values(shape)
        .filter((variable) => variable.defaultValue === '' && process.env[variable.name] === undefined)
        .map((variable) => `  - ${ variable.name } is required and missing (write it empty to leave its feature off)`);

export const SECRET_LEAST = 32;

const MODES = ['development', 'production', 'test'] as const;

const THIS_MACHINE = new Set(['localhost', '127.0.0.1', '[::1]']);

const originOf = (text: string) =>
{
    try
    {
        return new URL(text);
    }
    catch
    {
        return null;
    }
};

/** What is wrong with the metrics token, in any mode: written, it is at least as long as a session secret, because it is one. */
export const metricsRefused = (token: string) =>
    (token === '' || token.length >= SECRET_LEAST
        ? []
        : [`METRICS_TOKEN is ${ token.length } characters long, and needs at least ${ SECRET_LEAST }, such as the output of 'openssl rand -hex 32', or written empty to leave /api/metrics off.`]);

export function unsafeForProduction(secret: string, origin: string)
{
    const refused: string[] = [];
    const parsed = originOf(origin);

    if (secret.length < SECRET_LEAST)
    {
        refused.push(`SESSION_SECRET is ${ secret.length } characters long, and production needs at least ${ SECRET_LEAST }, such as the output of 'openssl rand -hex 32'.`);
    }

    if (parsed === null || parsed.origin !== origin)
    {
        refused.push('PUBLIC_ORIGIN has to be an origin and nothing more, such as https://play.example.com, with no path and no slash at the end.');
    }
    else if (parsed.protocol !== 'https:' && !THIS_MACHINE.has(parsed.hostname))
    {
        refused.push('PUBLIC_ORIGIN has to be https in production: over http the session cookie cannot be marked Secure.');
    }

    return refused;
}

/**
 * What this process is configured with: every name in `.env.example`, each written, none with a
 * value in the code. A feature's keys may be written empty, which turns the feature off. The mode
 * is the command's: `azeroth dev` says development, vitest says test, and anything else is
 * production. What differs between development and production follows from it.
 */
export function loadServerConfig()
{
    const env = loadConfig({ env: oneOf('NODE_ENV', MODES, { default: 'production' }) }).env;

    const shape = {
            /**
             * The address the server binds. A server on the machine nginx runs on listens on
             * 127.0.0.1, so nothing reaches it past the proxy; a container's 127.0.0.1 is its own,
             * so the image binds 0.0.0.0 and the port is published to the proxy alone.
             */
            host: str('HOST'),
            port: num('PORT'),

            databaseUrl: str('DATABASE_URL', { secret: true }),
            databasePoolMax: num('DATABASE_POOL_MAX'),

            /**
             * Signs session cookies and realtime tickets. `serializeCookie` has no `signed` option
             * and the framework ships no keyring, so this is ours to hold. A deployment that does
             * not set it must fail to boot: a default would be a published secret.
             */
            secret: str('SESSION_SECRET', { secret: true }),

            /**
             * The origin the browser actually uses. It is the WebSocket origin check and the
             * cookie's site. It is NOT derived from a request header - a header is
             * attacker-controlled and this value decides what a session means. In development the
             * browser is on the dev server, so it is `DEV_ORIGIN` whatever is written here.
             */
            origin: str('PUBLIC_ORIGIN'),

            /** The chain, DECIMAL EIP-155: what a wallet row records and what a contract wallet is checked on. */
            chainId: optional('NURA_CHAIN_ID'),

            /**
             * A JSON-RPC url, for the ERC-1271 call that verifies a smart-contract wallet. Without
             * one, only key-holding wallets can sign in - which is most of them, but not a Safe.
             */
            rpcUrl: optional('NURA_RPC_URL'),

            vaultAddress: optional('NURA_VAULT_ADDRESS'),
            refereeKey: optional('NURA_REFEREE_KEY', { secret: true }),

            /** `ArcadeShop`, where looks are paid for; its seller is the key above. */
            shopAddress: optional('NURA_SHOP_ADDRESS'),

            /** `ArcadeTips`, through which a watcher gives NURA to a player; no key of this server's is needed. */
            tipsAddress: optional('NURA_TIPS_ADDRESS'),

            /** `ArcadeMarkets`, where positions on games are held; its operator is the key above. */
            marketsAddress: optional('NURA_MARKETS_ADDRESS'),

            adminWallet: optional('ADMIN_WALLET_ADDRESS'),

            /**
             * The one user id that may open /admin, without a wallet: the owner is found by the
             * account id now that sign-in is username and password, not by a wallet address.
             * Set it to the owner's registered account id after registering. The wallet address
             * above still counts during the transition, for accounts that signed in with one.
             */
            adminUserId: optional('ADMIN_USER_ID'),

            /**
             * Sending the activation code through the KataBump relay: a tiny API on a
             * KataBump server that sends the code through Gmail SMTP. KATABUMP_MAIL_URL
             * is the relay's public URL (no trailing slash needed) and KATABUMP_MAIL_KEY
             * the shared secret it checks — it must match RELAY_KEY in the relay's
             * app.py. Written empty, Resend below is tried instead.
             */
            katabumpUrl: optional('KATABUMP_MAIL_URL'),
            katabumpKey: optional('KATABUMP_MAIL_KEY', { secret: true }),

            /**
             * Sending the activation code over HTTPS instead of SMTP: Resend's API key.
             * Railway blocks outbound SMTP outright, so this is the sender that works
             * there; the free tier allows 3,000 emails a month and 100 a day, no card.
             * The Resend account must be created with the same email that receives the
             * codes, and RESEND_FROM falls back to `onboarding@resend.dev` when empty —
             * without a verified domain that test sender only delivers to the Resend
             * account's own email. Verifying a domain unlocks any recipient.
             */
            resendApiKey: optional('RESEND_API_KEY', { secret: true }),
            resendFrom: optional('RESEND_FROM'),

            /**
             * Sending the activation code to a real email: the SMTP account that sends it.
             * SMTP_HOST and SMTP_PORT fall back to Gmail's when left empty; SMTP_USER is the
             * Gmail address that sends, SMTP_PASS its app password (2-Step Verification on,
             * then an app password for Mail). Written empty, the test sender stays in place
             * and the code is written to the server log instead. Only used when no Resend
             * key is written, and only from a network that allows outbound SMTP — Railway
             * does not, so SMTP stays as the sender for a future permanent server.
             */
            smtpHost: optional('SMTP_HOST'),
            smtpPort: optional('SMTP_PORT'),
            smtpUser: optional('SMTP_USER'),
            smtpPass: optional('SMTP_PASS', { secret: true }),

            /**
             * Coins bought with money, one block per store: a store is offered only with its
             * values written, and empty means that store is off.
             *
             * Myket (direct web purchase): MYKET_ACCESS_TOKEN is the token Myket issues for the
             * app, MYKET_PUBLIC_KEY the RSA public key its invoices are signed with,
             * MYKET_PACKAGE_NAME the app's package, and MYKET_CALLBACK_URL the URL Myket posts
             * the invoice back to — the same URL exempted from the same-site write check in
             * `app.ts`.
             */
            myketAccessToken: optional('MYKET_ACCESS_TOKEN', { secret: true }),
            myketPublicKey: optional('MYKET_PUBLIC_KEY'),
            myketPackageName: optional('MYKET_PACKAGE_NAME'),
            myketCallbackUrl: optional('MYKET_CALLBACK_URL'),

            /** Cafe Bazaar (native, via Poolakey): the OAuth client and its refresh token, and the package. */
            bazaarClientId: optional('BAZAAR_CLIENT_ID'),
            bazaarClientSecret: optional('BAZAAR_CLIENT_SECRET', { secret: true }),
            bazaarRefreshToken: optional('BAZAAR_REFRESH_TOKEN', { secret: true }),
            bazaarPackageName: optional('BAZAAR_PACKAGE_NAME'),

            /** Google Play (native Billing): the service account that verifies and consumes purchases. */
            googleplayClientEmail: optional('GOOGLEPLAY_CLIENT_EMAIL'),
            googleplayPrivateKey: optional('GOOGLEPLAY_PRIVATE_KEY', { secret: true }),
            googleplayPackageName: optional('GOOGLEPLAY_PACKAGE_NAME'),

            /**
             * The proxy's ceiling on `/api` and `/ws`, in requests per minute per address. The proxy
             * meters those; this server reads the number only for the two sign-in routes, which get a
             * twentieth of it (`signInLimit`) and never fewer than ten. A load run raises it
             * deliberately, at the proxy and here together.
             */
            apiRateMax: num('API_RATE_MAX'),

            /**
             * The bearer token a monitor outside sends for `GET /api/metrics`. Written empty, the
             * endpoint is off, and nobody can tell it from an address nothing is served at.
             */
            metricsToken: optional('METRICS_TOKEN', { secret: true })
    };

    const missing = unwritten(shape);
    let config;

    try
    {
        config = loadConfig(shape);
    }
    catch (error)
    {
        const said = [error instanceof Error ? error.message : String(error), ...missing].join('\n');

        throw new Error(`${ said }\nSet them in the root .env: .env.example says what each one is.`, { cause: error });
    }

    if (missing.length > 0)
    {
        throw new Error(`Configuration is invalid:\n${ missing.join('\n') }\nSet them in the root .env: .env.example says what each one is.`);
    }

    const invalid = metricsRefused(config.metricsToken);

    if (invalid.length > 0)
    {
        throw new Error(`Configuration is invalid: ${ invalid.join(' ') }`);
    }

    if (env === 'production')
    {
        const refused = unsafeForProduction(config.secret, config.origin);

        if (refused.length > 0)
        {
            throw new Error(`The root .env is not safe to run in production. ${ refused.join(' ') }`);
        }
    }

    return Object.assign(config, {
        env,
        servePages: env === 'production',

        /**
         * Whether the reverse proxy's forwarded headers are believed: the client address it appends
         * to `X-Forwarded-For` and the `X-Request-Id` it sends. Production always runs behind one
         * proxy that owns the edge (TLS, compression, security headers, per-address limits), and
         * this server's port is published to it alone; development has no proxy, so nothing a
         * request says about itself is believed there.
         */
        trustProxy: env === 'production',
        ...(env === 'development' ? { origin: DEV_ORIGIN } : {})
    });
}

export type ServerConfig = ReturnType<typeof loadServerConfig>;
