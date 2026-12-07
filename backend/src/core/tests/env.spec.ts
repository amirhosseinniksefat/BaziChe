import { afterEach, describe, expect, it } from 'vitest';

import { DEV_ORIGIN } from '../../dev/dev-origin.ts';
import { adopt } from '../env-file.ts';
import { loadServerConfig } from '../env.ts';

const NAMES = [
    'NODE_ENV', 'HOST', 'PORT', 'DATABASE_URL', 'DATABASE_POOL_MAX', 'SESSION_SECRET', 'PUBLIC_ORIGIN', 'NURA_CHAIN_ID',
    'NURA_RPC_URL', 'ADMIN_WALLET_ADDRESS', 'ADMIN_USER_ID',
    'API_RATE_MAX',
    'NURA_VAULT_ADDRESS', 'NURA_REFEREE_KEY', 'NURA_SHOP_ADDRESS', 'NURA_TIPS_ADDRESS',
    'NURA_MARKETS_ADDRESS', 'METRICS_TOKEN',
    'MYKET_ACCESS_TOKEN', 'MYKET_PUBLIC_KEY', 'MYKET_PACKAGE_NAME', 'MYKET_CALLBACK_URL',
    'BAZAAR_CLIENT_ID', 'BAZAAR_CLIENT_SECRET', 'BAZAAR_REFRESH_TOKEN', 'BAZAAR_PACKAGE_NAME',
    'GOOGLEPLAY_CLIENT_EMAIL', 'GOOGLEPLAY_PRIVATE_KEY', 'GOOGLEPLAY_PACKAGE_NAME'
];

const NEEDED: Record<string, string> = {
    ...Object.fromEntries(NAMES.filter((name) => name !== 'NODE_ENV').map((name) => [name, ''])),
    HOST: '127.0.0.1',
    PORT: '4900',
    API_RATE_MAX: '600',
    DATABASE_POOL_MAX: '10',
    DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none',
    SESSION_SECRET: 'a'.repeat(64),
    PUBLIC_ORIGIN: 'https://play.example.com'
};

const without = (name: string) => Object.fromEntries(Object.entries(NEEDED).filter(([key]) => key !== name));

const saved = { ...process.env };

const use = (env: Record<string, string>) =>
{
    for (const key of NAMES)
    {
        delete process.env[key];
    }
    Object.assign(process.env, env);
};

const refusal = () =>
{
    try
    {
        loadServerConfig();
    }
    catch (error)
    {
        return String(error);
    }

    return '';
};

afterEach(() =>
{
    for (const key of Object.keys(process.env))
    {
        if (!(key in saved))
        {
            delete process.env[key];
        }
    }
    Object.assign(process.env, saved);
});

describe('the environment the server boots from', () =>
{
    it('boots in production from every name written, the features written empty', () =>
    {
        use(NEEDED);
        const config = loadServerConfig();

        expect(config.env).toBe('production');
        expect(config.origin).toBe('https://play.example.com');
        expect([config.port, config.apiRateMax, config.databasePoolMax]).toEqual([4900, 600, 10]);
        expect(config.servePages).toBe(true);
        expect([config.chainId, config.adminWallet]).toEqual(['', '']);
    });

    it('takes development from the command: no pages, and a short secret allowed', () =>
    {
        use({ ...NEEDED, NODE_ENV: 'development', SESSION_SECRET: 'short', PUBLIC_ORIGIN: 'http://localhost:3100' });
        const config = loadServerConfig();

        expect(config.env).toBe('development');
        expect(config.servePages).toBe(false);
        expect(config.secret).toBe('short');
    });

    it('takes development\'s origin from the dev server whatever is written, so one .env serves npm run dev and npm start', () =>
    {
        use({ ...NEEDED, NODE_ENV: 'development', PUBLIC_ORIGIN: 'http://localhost:4900' });
        expect(loadServerConfig().origin).toBe(DEV_ORIGIN);

        use({ ...NEEDED, PUBLIC_ORIGIN: 'http://localhost:4900' });
        expect(loadServerConfig().origin, 'production').toBe('http://localhost:4900');
    });

    it('refuses to boot with any name missing, in either mode, naming every one', () =>
    {
        for (const mode of ['production', 'development'])
        {
            use({ NODE_ENV: mode });
            const said = refusal();

            for (const name of NAMES.filter((one) => one !== 'NODE_ENV'))
            {
                expect(said, `${ mode }: ${ name }`).toMatch(new RegExp(`${ name } is required and missing`));
            }
            expect(said).toMatch(/\.env\.example says what each one is/);
        }
    });

    it('has a value of its own for no name', () =>
    {
        for (const name of NAMES.filter((one) => one !== 'NODE_ENV'))
        {
            use(without(name));

            expect(refusal(), name).toMatch(new RegExp(`${ name } is required and missing`));
        }
    });

    it('takes the numbers the operator wrote', () =>
    {
        use({ ...NEEDED, PORT: '5300', API_RATE_MAX: '20000', DATABASE_POOL_MAX: '4' });
        const config = loadServerConfig();

        expect([config.port, config.apiRateMax, config.databasePoolMax]).toEqual([5300, 20000, 4]);
    });

    it('turns an optional feature on when its keys are written, and leaves it off when they are empty', () =>
    {
        use({ ...NEEDED, METRICS_TOKEN: 'a-token-for-the-monitor-outside-0123456789', ADMIN_WALLET_ADDRESS: '' });
        const config = loadServerConfig();

        expect(config.metricsToken).toBe('a-token-for-the-monitor-outside-0123456789');
        expect(config.adminWallet).toBe('');
    });

    it('refuses a mode it does not know', () =>
    {
        use({ ...NEEDED, NODE_ENV: 'staging' });

        expect(refusal()).toMatch(/NODE_ENV: expected one of development \| production \| test/);
    });

    it('refuses to run in production with a short secret or an origin a cookie cannot be secure on, naming each and never the secret', () =>
    {
        const secret = 'short-secret';
        use({ ...NEEDED, SESSION_SECRET: secret, PUBLIC_ORIGIN: 'http://play.example.com' });
        const said = refusal();

        expect(said).toMatch(/SESSION_SECRET is 12 characters long/);
        expect(said).toMatch(/PUBLIC_ORIGIN has to be https/);
        expect(said, 'the refusal printed the secret').not.toContain(secret);

        for (const origin of ['https://play.example.com/', 'https://play.example.com/games', 'play.example.com'])
        {
            use({ ...NEEDED, PUBLIC_ORIGIN: origin });

            expect(refusal(), origin).toMatch(/PUBLIC_ORIGIN has to be an origin and nothing more/);
        }
    });

    it('runs in production on https, or on this machine over http', () =>
    {
        for (const origin of ['https://play.example.com', 'http://localhost:5300', 'http://127.0.0.1:5300', 'http://[::1]:5300'])
        {
            use({ ...NEEDED, PUBLIC_ORIGIN: origin });

            expect(loadServerConfig().origin, origin).toBe(origin);
        }
    });

    it('refuses an empty value where one is needed', () =>
    {
        use({ ...NEEDED, SESSION_SECRET: '' });

        expect(refusal()).toMatch(/SESSION_SECRET is required/);
    });

    it('serves the metrics only behind a token as long as a session secret, written empty to leave them off, in either mode', () =>
    {
        use({ ...NEEDED, METRICS_TOKEN: 't'.repeat(32) });
        expect(loadServerConfig().metricsToken).toBe('t'.repeat(32));

        use(NEEDED);
        expect(loadServerConfig().metricsToken, 'written empty, the endpoint is off').toBe('');

        for (const mode of ['production', 'development'])
        {
            use({ ...NEEDED, METRICS_TOKEN: 'short-token-of-31-characters-xx', NODE_ENV: mode, PUBLIC_ORIGIN: 'http://localhost:4900' });

            const said = refusal();

            expect(said, mode).toMatch(/METRICS_TOKEN is 31 characters long, and needs at least 32/);
            expect(said, 'the token itself is never said').not.toContain('short-token');
        }
    });
});

describe('the root .env', () =>
{
    it('is taken in for every name but the mode, which is the command\'s', () =>
    {
        const into: NodeJS.ProcessEnv = {};

        adopt('NODE_ENV=development\nDATABASE_URL=postgres://a@b/c\nPORT=4000\n', into);

        expect(into).toEqual({ DATABASE_URL: 'postgres://a@b/c', PORT: '4000' });
    });

    it('never overrides what the process was started with', () =>
    {
        const into: NodeJS.ProcessEnv = { PORT: '5300' };

        adopt('PORT=4900\nAPI_RATE_MAX=600\n', into);

        expect(into).toEqual({ PORT: '5300', API_RATE_MAX: '600' });
    });
});
