import { createStore, type Getter } from 'azerothjs';

import { client, type Account } from '../../../shared/api/api.ts';

import type { Person } from '../../../shared/data/person.ts';
import { useSession } from './session.store.ts';

/**
 * The account, as the same `Person` shape every other screen renders.
 *
 * `id` is the HANDLE, not the account uuid. The wire keys people by handle everywhere - a
 * conversation's members, a message's author, a seat - so an account that identified itself by
 * uuid was an account that did not match itself in any list it appeared in. The version this
 * replaces only got that right for demo personas, by looking them up in a fixture.
 */
export function personFor(account: Account | null): Person | null
{
    if (account === null)
    {
        return null;
    }

    // A password account has no wallet address to fall back on: an account with no display
    // name yet is named after its handle.
    const displayName = account.displayName === '' ? account.handle : account.displayName;

    return {
        id: account.handle,
        handle: account.handle,
        displayName,
        bio: account.bio,
        ...(account.avatar === undefined ? {} : { avatar: account.avatar }),
        hue: account.hue,
        isMinor: account.isMinor,
        ...(account.deco === undefined ? {} : { deco: account.deco }),
        ...(account.nameplate === undefined ? {} : { nameplate: account.nameplate })
    };
}

export interface AccountApi
{
    user: Getter<Person | null>;

    /**
     * Writes the display name and the bio, and adopts what the server answers with.
     *
     * The ANSWER is adopted rather than the input: the server trims and bounds both fields, and a
     * store that kept what was typed would disagree with every other surface the moment it did.
     */
    setProfile(input: { displayName: string; bio: string; avatar?: string }): Promise<void>;

    uploadAvatar(data: string): Promise<string>;

    /**
     * Claims a different @handle, separately, because this one can be REFUSED.
     *
     * A taken handle throws, and the caller says so. Folding it into `setProfile` would make one
     * request that half-succeeds, with nothing on the screen able to say which half.
     */
    claimHandle(handle: string): Promise<void>;
}

export const useAccount = createStore((): AccountApi =>
{
    const session = useSession();

    return {
        user: () => personFor(session.account()),

        async setProfile(input)
        {
            session.establish(await client.auth.profile({ input }));
        },

        async uploadAvatar(data)
        {
            return (await client.auth.avatar({ input: { data } })).url;
        },

        async claimHandle(handle)
        {
            const claimed = await client.auth.claimHandle({ input: { handle } });
            const current = session.account();
            if (current !== null)
            {
                session.establish({ ...current, handle: claimed.handle });
            }
        }
    };
});
