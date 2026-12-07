import type { ServerConfig } from '../../core/env.ts';
import { readSessionToken } from '../../core/http/auth.ts';
import type { WriteListener } from '../../core/realtime/live.ts';
import type { GrantedRole, StaffRole } from '../admin/admin.contract.ts';
import type { createNotifyService } from '../notifications/index.ts';
import { worn, type ProfileLooks } from '../shop/shop.contract.ts';
import type { createIdentityService } from './auth.service.ts';
import type { Account, IdentityPort } from './auth.types.ts';

/** What createIdentityPort is given by the composition root. */
export interface IdentityPortDeps
{
    identity: ReturnType<typeof createIdentityService>;
    live?: WriteListener;
    courtesy: (what: string, run: () => Promise<void>) => Promise<void>;
    notify: ReturnType<typeof createNotifyService>;
    ringProfile: (userId: string) => Promise<void>;
    config: ServerConfig;
    roleOf: (row: { id: string; address?: string | null; staff_role: GrantedRole | null }) => StaffRole | null;
}

/** The identity port: signing in and out, the session's account, and changing one's own profile. */
export function createIdentityPort({ identity, live, courtesy, notify, ringProfile, config, roleOf }: IdentityPortDeps): IdentityPort
{
    // Secure cookies require TLS, and the browser silently drops a Secure cookie on plain http -
    // which in development is every request. Decided from configuration, never from a header a
    // caller controls.
    const secureCookies = config.origin.startsWith('https://');
    const present = (row: {
        id: string;
        handle: string;
        display_name: string;
        bio: string;
        avatar: string | null;
        hue: number;
        is_minor: boolean;
        email: string | null;
        email_verified_at: Date | null;
        phone: string | null;
        phone_verified_at: Date | null;
        created_at: Date;
        staff_role: GrantedRole | null;
    } & ProfileLooks): Account =>
    {
        const role = roleOf(row);

        return {
            id: row.id,
            handle: row.handle,
            displayName: row.display_name,
            bio: row.bio,
            ...(row.avatar === null ? {} : { avatar: row.avatar }),
            hue: row.hue,
            isMinor: row.is_minor,
            joinedAt: row.created_at.toISOString(),
            ...(row.email === null ? {} : { email: row.email }),
            emailVerified: row.email_verified_at !== null,
            ...(row.phone === null ? {} : { phone: row.phone }),
            phoneVerified: row.phone_verified_at !== null,
            ...(role === null ? {} : { staff: role }),
            ...worn('deco', row.deco),
            ...worn('nameplate', row.nameplate),
            ...worn('theme', row.theme),
            ...worn('effect', row.effect)
        };
    };

    return {
        secureCookies,

        async principal(request)
        {
            const token = readSessionToken(request, secureCookies);
            const who = token === null ? null : await identity.principalFor(token);

            if (who !== null)
            {
                live?.seen(who.userId);
            }

            return who;
        },

        async ended(request)
        {
            const token = readSessionToken(request, secureCookies);

            return token === null ? null : await identity.endedFor(token);
        },

        async me(userId)
        {
            const row = await identity.profileFor(userId);
            return row === null ? null : present(row);
        },

        async signUpAsGuest(input)
        {
            const result = await identity.signUpAsGuest(input);
            const row = await identity.profileFor(result.principal.userId);
            return { token: result.token, account: present(row!) };
        },

        async signUpWithPassword(input)
        {
            const registered = await identity.signUpWithPassword(input);
            return { account: present(registered.account), email: registered.email };
        },

        async signInWithPassword(input)
        {
            const result = await identity.signInWithPassword(input);
            const row = await identity.profileFor(result.principal.userId);
            return { token: result.token, account: present(row!) };
        },

        async requestEmailCode(email)
        {
            return identity.requestEmailCode(email);
        },

        async verifyEmail(input)
        {
            const result = await identity.verifyEmail(input);
            const row = await identity.profileFor(result.principal.userId);
            return { token: result.token, account: present(row!) };
        },

        async requestPhoneCode(userId, phone)
        {
            return identity.requestPhoneCode(userId, phone);
        },

        async verifyPhone(userId, phone, code)
        {
            return identity.verifyPhone(userId, phone, code);
        },

        async signOut(sessionId)
        {
            await identity.signOut(sessionId);
            live?.sessionsRevoked([sessionId]);
        },

        async signOutEverywhere(userId)
        {
            const ended = await identity.signOutEverywhere(userId);

            await courtesy('letting go of push subscriptions', () => notify.forgetReach(userId));
            live?.sessionsRevoked(ended);
            return ended.length;
        },
        async claimHandle(userId, handle)
        {
            const claimed = await identity.claimHandle(userId, handle);
            live?.edgesChanged(userId);
            await ringProfile(userId);
            return claimed;
        },

        async setProfile(userId, input)
        {
            const row = await identity.setProfile(userId, input);
            await ringProfile(userId);
            return present(row);
        },

        async uploadAvatar(data)
        {
            return { url: await identity.uploadAvatar(data) };
        },

        avatar: (hash) => identity.avatar(hash)
    };
}
