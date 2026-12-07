import type { PageRoute } from '@azerothjs/kit';

import { chunk } from '../../shared/lib/chunks.ts';
import { defineMeta } from '../../shared/lib/route-meta.ts';
import { coinsAppRoutes } from '../coins/routes.ts';

/** A match's fairness check, and buying Coins, under /app. */
export const walletAppRoutes: PageRoute[] = [
    ...coinsAppRoutes,
    { path: 'me/wallet/check/:id', lazy: chunk(() => import('./pages/check.page.ts')), meta: defineMeta({ title: 'fair.title', tab: 'me', parent: '/app/me' }) }
];
