import { feature, reply } from '@azerothjs/http/api';
import { clearSessionCookie, readSessionToken, sessionCookie, type SessionGuard } from '../../core/http/auth.ts';
import { avatarInput, avatarResult, handleInput, handleResult, profileInput } from '../profile/profile.contract.ts';
import { account, emailCodeInput, emailCodeResult, emailVerifyInput, guestInput, passwordSignIn, phoneCodeInput, phoneCodeResult, phoneVerifyInput, phoneVerifyResult, registerInput, registerResult, sessionState, signOutResult } from './auth.schema.ts';
import type { IdentityPort } from './auth.types.ts';

export function authRoutes(ports: { identity: IdentityPort }, session: SessionGuard)
{
    return {
        /**
         * Signing in. The feature carries NO guard - it is the way in - so each route says for
         * itself whether it needs one. `routes.with(session)` is the greppable inventory of the
         * ones that do.
         */
        auth: feature('/auth', (routes) => ({
            /**
             * Who is signed in, if anyone.
             *
             * Answers 200 with an absent account rather than 401, because "signed out" is a
             * normal state for this route and the client asks it on every boot. A 401 here would
             * make a perfectly healthy first visit look like a failure in the console.
             */
            me: routes.get('/me', { output: sessionState }, async (context) =>
            {
                const principal = await ports.identity.principal(context.request);
                if (principal === null)
                {
                    const ended = await ports.identity.ended(context.request);
                    return ended === null ? {} : { ended };
                }
                const found = await ports.identity.me(principal.userId);
                if (found === null)
                {
                    return {};
                }
                const account = found;

                // The cookie is sent again, a whole lifetime from now, as the session row slides:
                // a cookie that ran out on day thirty would sign a daily player out all the same.
                const token = readSessionToken(context.request, ports.identity.secureCookies);
                return token === null
                    ? { account }
                    : reply(200, { account }, { 'set-cookie': sessionCookie(token, ports.identity.secureCookies) });
            }),

            /**
             * Entering as a guest: a display name, and the account is created on this device and
             * signed in at once, with the starting coins. No password, no phone, no email yet.
             * The guest converts to a registered account later, on `/register`, keeping the same
             * user id — coins, looks, tables and friends all stay.
             */
            guest: routes.post(
                '/guest',
                { input: guestInput, output: sessionState },
                async (context) =>
                {
                    const established = await ports.identity.signUpAsGuest({
                        name: context.input.name,
                        userAgent: context.request.headers.get('user-agent') ?? ''
                    });

                    return reply(200, { account: established.account }, {
                        'set-cookie': sessionCookie(established.token, ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Registration: a username, a password typed twice, an email address, an Iranian
             * mobile number, and the 18-or-older confirmation. Creates the account and sends the
             * activation code to the email — the account signs in only when the code is verified
             * (`/email/verify`), so this route sets NO cookie.
             *
             * A guest converts here too: when the caller is already signed in as a guest, the
             * same request upgrades that guest account in place (same user id — coins, looks,
             * tables and friends all stay) instead of creating a second account. The route stays
             * unguarded; `principal` is null for a signed-out caller, and the service only
             * converts a guest (no password_hash) — a registered account is never overwritten.
             */
            register: routes.post(
                '/register',
                { input: registerInput, output: registerResult },
                async (context) =>
                {
                    const principal = await ports.identity.principal(context.request);
                    const registered = await ports.identity.signUpWithPassword({
                        handle: context.input.handle,
                        password: context.input.password,
                        passwordConfirm: context.input.passwordConfirm,
                        email: context.input.email,
                        phone: context.input.phone,
                        adult: context.input.adult,
                        userAgent: context.request.headers.get('user-agent') ?? '',
                        me: principal?.userId
                    });

                    return { account: registered.account, email: registered.email };
                }
            ),

            /** Signs in with a username (or phone number) and a password. */
            signIn: routes.post(
                '/sign-in',
                { input: passwordSignIn, output: sessionState },
                async (context) =>
                {
                    const established = await ports.identity.signInWithPassword({
                        login: context.input.login,
                        password: context.input.password,
                        userAgent: context.request.headers.get('user-agent') ?? ''
                    });

                    return reply(200, { account: established.account }, {
                        'set-cookie': sessionCookie(established.token, ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Sends (again) the activation code to an email that holds an unverified account.
             * Unguarded — the caller has no session yet — and it answers the same shape whether
             * a code was sent or not, so the answer never says whether an email holds an account.
             */
            emailCode: routes.post(
                '/email/code',
                { input: emailCodeInput, output: emailCodeResult },
                (context) => ports.identity.requestEmailCode(context.input.email)
            ),

            /**
             * Checks the activation code, marks the email verified, and signs the account in.
             * This is the step that activates a registered account.
             */
            emailVerify: routes.post(
                '/email/verify',
                { input: emailVerifyInput, output: sessionState },
                async (context) =>
                {
                    const established = await ports.identity.verifyEmail({
                        email: context.input.email,
                        code: context.input.code,
                        userAgent: context.request.headers.get('user-agent') ?? ''
                    });

                    return reply(200, { account: established.account }, {
                        'set-cookie': sessionCookie(established.token, ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Sends a verification code to the caller's number. Guarded: a code is only ever
             * sent for the account that is signed in, and only to the number that account holds.
             * SMS verification is optional and post-registration — the signup code goes to the
             * email instead.
             */
            phoneCode: routes.with(session).post(
                '/phone/code',
                { input: phoneCodeInput, output: phoneCodeResult },
                (context) => ports.identity.requestPhoneCode(context.principal.userId, context.input.phone)
            ),

            /** Checks the code, and marks the number verified when it matches. */
            phoneVerify: routes.with(session).post(
                '/phone/verify',
                { input: phoneVerifyInput, output: phoneVerifyResult },
                async (context) =>
                {
                    const verified = await ports.identity.verifyPhone(context.principal.userId, context.input.phone, context.input.code);
                    return { verified };
                }
            ),

            signOut: routes.with(session).post(
                '/sign-out',
                { output: signOutResult },
                async (context) =>
                {
                    await ports.identity.signOut(context.principal.sessionId);
                    return reply(200, { ended: 1 }, {
                        'set-cookie': clearSessionCookie(ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Ends every session for this account, this one included. What a person reaches for
             * after losing a laptop, so it must not leave the current device signed in.
             */
            signOutEverywhere: routes.with(session).post(
                '/sign-out-everywhere',
                { output: signOutResult },
                async (context) =>
                {
                    const ended = await ports.identity.signOutEverywhere(context.principal.userId);
                    return reply(200, { ended }, {
                        'set-cookie': clearSessionCookie(ports.identity.secureCookies)
                    });
                }
            ),

            claimHandle: routes.with(session).post(
                '/handle',
                { input: handleInput, output: handleResult },
                async (context) =>
                {
                    const handle = await ports.identity.claimHandle(context.principal.userId, context.input.handle);
                    return { handle };
                }
            ),

            /**
             * The display name and the bio, which are the account's to write.
             *
             * Separate from `/handle` because a handle is CLAIMED and can be refused, and one
             * request that half-succeeds leaves somebody unable to tell which half did.
             */
            profile: routes.with(session).post(
                '/profile',
                { input: profileInput, output: account },
                (context) => ports.identity.setProfile(context.principal.userId, context.input)
            ),

            avatar: routes.with(session).post(
                '/avatar',
                { input: avatarInput, output: avatarResult },
                (context) => ports.identity.uploadAvatar(context.input.data)
            )
        }))
    };
}
