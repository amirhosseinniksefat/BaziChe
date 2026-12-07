import { leaveReach } from '../../notifications/lib/push.ts';
import { useSession } from '../stores/session.store.ts';
import { useWallet } from '../../wallet/stores/wallet.store.ts';

/** Why the app sent the reader back to the onboarding, said on that page (`pages/onboarding.page`); a sign-out of their own says nothing. */
export type SignedOutWhy = 'ended';

const onboardingFor = (next: string | null, why?: SignedOutWhy) =>
{
    const query = new URLSearchParams();

    if (next !== null)
    {
        query.set('next', next);
    }

    if (why !== undefined)
    {
        query.set('why', why);
    }

    const said = query.toString();

    return said === '' ? '/' : `/?${ said }`;
};

const here = () => `${ window.location.pathname }${ window.location.search }`;

export async function signOut(next: string | null = null, why?: SignedOutWhy)
{
    useWallet().disconnect();
    await leaveReach();
    await useSession().signOut();
    window.location.replace(onboardingFor(next, why));
    return true;
}

export function watchSignedOut()
{
    let leaving = false;

    const ended = async () =>
    {
        if (leaving)
        {
            return;
        }

        leaving = true;
        useWallet().disconnect();
        await leaveReach();
        window.location.replace(onboardingFor(here(), 'ended'));
    };

    const stops = [useSession().onEnded(() => void ended())];

    return () =>
    {
        for (const stop of stops)
        {
            stop();
        }
    };
}
