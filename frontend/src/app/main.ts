import { render } from 'azerothjs';

import App from './App.ts';
import { watchChunks } from '../shared/lib/chunks.ts';
import { setRuntime } from '../shared/lib/runtime.ts';
import { isAndroid } from '../shared/lib/webkit.ts';
import { isLocale, loadCatalogue } from '../shared/i18n/locale.store.ts';

if (import.meta.env.DEV)
{
    const seed = Number(new URLSearchParams(window.location.search).get('seed'));
    if (Number.isFinite(seed) && seed > 0)
    {
        setRuntime({ seed });
    }

    try
    {
        const { installDevtools } = await import('@azerothjs/devtools');
        installDevtools();
    }
    catch (error)
    {
        console.warn('[dev] devtools unavailable; continuing without the panel.', error);
    }
}

watchChunks();

if (isAndroid())
{
    document.documentElement.dataset.os = 'android';
}

const lang = document.documentElement.lang;

if (isLocale(lang) && lang !== 'en')
{
    await loadCatalogue(lang);
}

const root = document.getElementById('root');

if (root === null)
{
    throw new Error('index.html has no #root to mount the app into.');
}

// A client-only app: the server sends index.html as built, never rendered markup, so there is
// nothing to hydrate.
render(() => App({}), root);
