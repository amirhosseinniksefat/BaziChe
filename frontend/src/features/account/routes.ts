import type { PageRoute } from '@azerothjs/kit';
import { redirect, type GuardContext, type GuardVerdict } from 'azerothjs';

import { chunk } from '../../shared/lib/chunks.ts';
import { defineMeta } from '../../shared/lib/route-meta.ts';
import { requireAnonymous, safeNext, toOnboarding } from './lib/guards.ts';

/**
 * The register form is open to two readers: somebody with no account, and a signed-in guest
 * completing registration — the same POST upgrades the guest account in place. A registered
 * account is one whose email is verified, and it goes on to the app instead; a guest who
 * converted but has not verified the email yet goes to the verify page.
 */
async function requireGuestOrAnonymous(context: GuardContext): Promise<GuardVerdict>
{
    const { useSession } = await import('./stores/session.store.ts');
    const session = useSession();
    await session.ready();
    const account = session.account();

    if (account === null || account.email === undefined)
    {
        return true;
    }

    if (account.emailVerified)
    {
        return redirect(safeNext(context.query.next));
    }

    return redirect(`/verify-email?email=${ encodeURIComponent(account.email) }`);
}

/** The verify page is open to anybody whose email is not verified yet — anonymous, a guest, or a converted account waiting on its code. A verified account goes on to the app. */
async function requireUnverifiedOrAnonymous(context: GuardContext): Promise<GuardVerdict>
{
    const { useSession } = await import('./stores/session.store.ts');
    const session = useSession();
    await session.ready();
    const account = session.account();

    if (account !== null && account.emailVerified)
    {
        return redirect(safeNext(context.query.next));
    }

    return true;
}

/** `/` is the onboarding, which is also the way back into an account; a signed-in reader goes on to Home. */
export const accountRoutes: PageRoute[] = [
    {
        path: '/',
        lazy: chunk(() => import('./pages/onboarding.page.ts')),
        render: 'client',
        guard: requireAnonymous
    },
    {
        path: '/onboarding',
        lazy: chunk(() => import('./pages/onboarding.page.ts')),
        render: 'client',
        guard: toOnboarding
    },
    {
        path: '/register',
        lazy: chunk(() => import('./pages/register.page.ts')),
        render: 'client',
        guard: requireGuestOrAnonymous
    },
    {
        path: '/verify-email',
        lazy: chunk(() => import('./pages/verify-email.page.ts')),
        render: 'client',
        guard: requireUnverifiedOrAnonymous
    },
    {
        path: '/sign-in',
        lazy: chunk(() => import('./pages/login.page.ts')),
        render: 'client',
        guard: requireAnonymous
    }
];

/** The reader's own profile, settings and devices, under /app. */
export const accountAppRoutes: PageRoute[] = [
    { path: 'me', lazy: chunk(() => import('./pages/me.page.ts')), meta: defineMeta({ title: 'app.nav.profile', tab: 'me' }) },
    { path: 'me/settings', lazy: chunk(() => import('./pages/settings.page.ts')), meta: defineMeta({ title: 'app.nav.settings', tab: 'settings', parent: '/app/me' }) },
    { path: 'me/devices', lazy: chunk(() => import('./pages/devices.page.ts')), meta: defineMeta({ title: 'devices.title', tab: 'settings', parent: '/app/me/settings' }) }
];
