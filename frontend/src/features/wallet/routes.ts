import type { PageRoute } from '@azerothjs/kit';

import { chunk } from '../../shared/lib/chunks.ts';
import { defineMeta } from '../../shared/lib/route-meta.ts';

/** A match's fairness check, and buying Diamonds, under /app. */
export const walletAppRoutes: PageRoute[] = [
    { path: 'diamonds', lazy: chunk(() => import('./pages/diamonds.page.ts')), meta: defineMeta({ title: 'diamonds.title', tab: 'me', parent: '/app/me' }) },
    { path: 'diamonds/:pack', lazy: chunk(() => import('./pages/diamond-pay.page.ts')), meta: defineMeta({ title: 'diamonds.payTitle', tab: 'me', parent: '/app/diamonds' }) },
    { path: 'me/wallet/check/:id', lazy: chunk(() => import('./pages/check.page.ts')), meta: defineMeta({ title: 'fair.title', tab: 'me', parent: '/app/me' }) }
];
