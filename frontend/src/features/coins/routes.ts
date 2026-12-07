import type { PageRoute } from '@azerothjs/kit';

import { chunk } from '../../shared/lib/chunks.ts';
import { defineMeta } from '../../shared/lib/route-meta.ts';

/** Buying Coins, the daily claim and the ledger, under /app. */
export const coinsAppRoutes: PageRoute[] = [
    { path: 'coins', lazy: chunk(() => import('./pages/coins.page.ts')), meta: defineMeta({ title: 'coins.page.title', tab: 'me', parent: '/app/me' }) }
];
