import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NotFoundError, type App, type RequestContext } from '@azerothjs/http';
import { manifestScript, type Manifest } from '@azerothjs/http/api';
import { staticFiles } from '@azerothjs/http/node';

/** What a hashed build file earns: its name changes whenever its bytes do. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

const navigation = (request: Request) => (request.headers.get('accept') ?? '').includes('text/html');

/**
 * Serves the built client: a client-only app, so nothing here renders a page.
 *
 * A file the build holds is served as it is. Any other navigation gets `index.html` at 200 and the
 * client router decides what it shows, its own not-found page included, so no list of the app's
 * paths has to live on this side and drift from `frontend/src/app/routes.ts`. A missing file asked
 * for by anything but a navigation (an image, a fetch) stays a 404 its caller can read.
 *
 * The api manifest is spliced into the shell once, so the typed client boots without a round trip
 * to `/api/_manifest`; a copy of the app served from anywhere else still fetches it.
 *
 * Registered LAST: its catch-all would otherwise shadow every route above it.
 */
export function mountClient(app: App, dir: string, manifest: Manifest)
{
    const shell = readFile(join(dir, 'index.html'), 'utf8')
        .then((html) => html.replace('</head>', () => `${ manifestScript(manifest) }</head>`));

    const page = async () => new Response(await shell, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }
    });

    const files = staticFiles(dir);

    app.get('/assets/*path', staticFiles(join(dir, 'assets'), { cacheControl: IMMUTABLE }));

    // Before the files: `/` resolves to the directory, whose index.html carries no manifest.
    app.get('/', page);

    app.get('/*path', async (context: RequestContext) =>
    {
        try
        {
            return await files(context);
        }
        catch (error)
        {
            if (!(error instanceof NotFoundError) || !navigation(context.request))
            {
                throw error;
            }
        }

        return page();
    });
}
