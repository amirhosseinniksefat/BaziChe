import tailwindcss from '@tailwindcss/vite';
import { isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

import { DEV_PORT } from '../backend/src/dev/dev-origin.ts';

process.env.VITE_USER_NODE_ENV ??= '';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const apiPort = (mode: string) =>
{
    const port = loadEnv(mode, ROOT, '').PORT ?? '';

    if (!/^\d+$/.test(port))
    {
        throw new Error('PORT is required and missing: the dev server proxies to the api on it. Set it in the root .env: .env.example says what it is.');
    }

    return port;
};

const shareOrigin = (): Plugin =>
{
    let origin = '';

    return {
        name: 'nura-share-origin',
        configResolved: (config) =>
        {
            origin = String(loadEnv(config.mode, ROOT, '').PUBLIC_ORIGIN ?? '').replace(/\/+$/, '');
        },
        transformIndexHtml: (html) =>
            origin === '' ? html : html.replaceAll('content="/share.jpg"', `content="${ origin }/share.jpg"`)
    };
};

const chunkModules = (): Plugin =>
{
    let root = '';

    return {
        name: 'nura-chunk-modules',
        apply: 'build',
        configResolved: (config) =>
        {
            root = config.root;
        },
        generateBundle(_options, bundle)
        {
            const chunks = Object.fromEntries(Object.values(bundle)
                .filter((output) => output.type === 'chunk')
                .map((chunk) => [chunk.fileName, Object.entries(chunk.modules)
                    .filter(([, module]) => module.renderedLength > 0)
                    .map(([id]) => id.replace(/\?.*$/, ''))
                    .map((id) => isAbsolute(id) ? relative(root, id).replaceAll('\\', '/') : id)]));

            this.emitFile({ type: 'asset', fileName: '.vite/chunks.json', source: JSON.stringify(chunks) });
        }
    };
};

export default defineConfig(({ command, mode }) =>
{
    const api = command === 'serve' && mode !== 'test' ? `127.0.0.1:${ apiPort(mode) }` : '';

    return {
        // Components are plain TypeScript, so vite needs no compiler of its own. No spec imports a
        // stylesheet, so Tailwind is left out of the tests.
        plugins: [...(mode === 'test' ? [] : [tailwindcss()]), shareOrigin(), chunkModules()],

        cacheDir: '../node_modules/.vite',

        envDir: '..',

        resolve:
        {
            // THE failure this prevents is silent. Every component imports `azerothjs`, whose signal
            // graph, owner stack and scheduler are module-level singletons; two copies in one bundle means two independent reactive graphs, so
            // effects never fire and onCleanup never runs - and nothing throws. dedupe pins one.
            //
            // It survives the framework moving from a `file:` junction to a registry pin: npm already
            // installs one hoisted copy, and this is what keeps that true if a second ever appears.
            dedupe: ['azerothjs', '@azerothjs/schema']
        },

        optimizeDeps:
        {
            // This used to restate what vite did anyway, because a junction's realpath lay outside
            // the project and was never pre-bundled. From the registry it is inside `node_modules` like
            // anything else, so the exclusion is now a DECISION: the runtime's module-level signal
            // graph is exactly what `dedupe` above exists to keep single, and a pre-bundle is another
            // copy of a module for the two to disagree about.
            exclude: ['azerothjs', '@azerothjs/kit', '@azerothjs/devtools']
        },

        build:
        {
            // `tools/budgets.mjs` is the real gate and measures what a visitor pays: gzip, per chunk,
            // with the first load's initial set resolved from index.html. It FAILS the build rather
            // than warning - every board renderer has to sit in a lazy chunk of its own under a 16 KB
            // gzip ceiling.
            outDir: '../.dist-frontend',
            emptyOutDir: true,

            assetsInlineLimit: (file: string) => file.endsWith('.cues') || file.endsWith('.bed') ? false : undefined,

            rolldownOptions: {
                output: {
                    codeSplitting: {
                        groups: [{ name: 'boot', tags: ['$initial'] }]
                    }
                }
            }
        },

        server:
        {
            // Declared rather than inherited: 3100 keeps this app clear of Explorer (3001) and its
            // api (3000) when both dev servers are up. Strict, because the api takes this address
            // as the browser's origin in development: on a port vite stepped on to, every sign-in
            // message would name another site.
            port: DEV_PORT,
            strictPort: true,
            host: '127.0.0.1',
            cors: false,

            // In dev the two halves are two processes, so the api has to be reachable on this
            // origin or every cookie would be cross-site. In production one server answers both
            // and these paths are mounted directly, which is why they are listed rather than
            // proxied by prefix guesswork. `ws: true` is what carries the realtime upgrade.
            proxy:
            {
                '/api': { target: `http://${ api }`, changeOrigin: false },
                '/ws': { target: `ws://${ api }`, ws: true },
                '/avatars': { target: `http://${ api }`, changeOrigin: false }
            },
            fs:
            {
                // `node_modules` is hoisted to the workspace ROOT, which is the parent of this
                // package - so without this the dev server answers 403 for every hoisted dependency.
                // It used to also name an absolute path to a sibling checkout, which is what a
                // `file:` junction's realpath needed and what made this config machine-specific.
                allow: ['..']
            }
        },

        test:
        {
            environment: 'happy-dom',

            // Every core, where the default leaves one idle. Files stay isolated: these specs share
            // stores, and sharing a process between them fails differently from run to run.
            maxWorkers: '100%',

            // No unit test may reach the network. src/shared/api/api.ts fetches the route manifest at module
            // load, so importing any store from a spec would otherwise open a real socket to a port
            // nothing is listening on - and bury a genuine failure in connection noise.
            setupFiles: ['./tests/setup.ts']
        }
    };
});
