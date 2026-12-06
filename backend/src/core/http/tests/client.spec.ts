import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { App, json } from '@azerothjs/http';

import { mountClient } from '../client.ts';

let root = '';

const SHELL = '<!doctype html><html><head><title>Baziche</title></head><body><div id="root"></div></body></html>';

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), 'nura-client-'));
    mkdirSync(join(root, 'assets'));
    mkdirSync(join(root, '.vite'));
    writeFileSync(join(root, 'index.html'), SHELL);
    writeFileSync(join(root, 'favicon.ico'), 'icon');
    writeFileSync(join(root, 'assets', 'main-abc.js'), 'let a = 1;');
    writeFileSync(join(root, '.vite', 'built.json'), '{"id":"x"}');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

function server()
{
    const app = new App();
    app.get('/api/healthz', () => json({ status: 'ok' }));
    mountClient(app, root, { 'social.shown': { method: 'GET', path: '/social/:handle' } } as never);
    return app;
}

const PAGE = { accept: 'text/html,application/xhtml+xml' };

const get = (path: string, headers: Record<string, string> = {}) =>
    server().handle(new Request(`http://local${ path }`, { headers }));

describe('the built client, served with no server render', () =>
{
    it('answers every navigation with the shell at 200, the manifest spliced in', async () =>
    {
        for (const path of ['/', '/app/games', '/people/sara.k', '/nowhere/at/all'])
        {
            const response = await get(path, PAGE);
            const html = await response.text();
            expect(response.status, path).toBe(200);
            expect(response.headers.get('content-type')).toContain('text/html');
            expect(response.headers.get('cache-control')).toBe('no-cache');
            expect(html).toContain('<div id="root"></div>');
            expect(html).toContain('social.shown');
        }
    });

    it('serves a file the build holds as it is, and hashed assets for a year', async () =>
    {
        const icon = await get('/favicon.ico', PAGE);
        expect(await icon.text()).toBe('icon');

        const asset = await get('/assets/main-abc.js');
        expect(asset.status).toBe(200);
        expect(asset.headers.get('cache-control')).toContain('immutable');
    });

    it('keeps a missing file a 404 for anything but a navigation', async () =>
    {
        expect((await get('/missing.png', { accept: 'image/avif,image/*' })).status).toBe(404);
        expect((await get('/assets/gone-123.js')).status).toBe(404);
    });

    it('never serves the build marker, and leaves the api its own routes', async () =>
    {
        expect(await (await get('/.vite/built.json', PAGE)).text()).not.toContain('"id"');
        expect(await (await get('/api/healthz')).json()).toEqual({ status: 'ok' });
    });
});
