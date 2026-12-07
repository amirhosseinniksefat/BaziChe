import { createHash, randomInt } from 'node:crypto';

import { BadRequestError, ConflictError, ForbiddenError, HttpError, UnauthorizedError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';

import type { CoinService } from '../../api/coins/index.ts';
import type { Principal } from '../../core/http/auth.ts';
import type { GrantedRole } from '../admin/admin.contract.ts';
import { hashToken, mintToken } from '../../core/lib/crypto.ts';
import { firstRow, rowsOf } from '../../core/lib/rows.ts';
import { Avatar } from '../profile/index.ts';
import { EmailCode } from './entities/email-code.entity.ts';
import { PhoneCode } from './entities/phone-code.entity.ts';
import { User } from './entities/user.entity.ts';
import { AVATAR_MAX_BYTES, avatarHashOf, avatarUrl, sniffAvatar } from '../profile/profile.contract.ts';
import { candidatesFor, checkHandle, normalizeHandle } from '../profile/profile.contract.ts';
import { AUTH_REFUSALS, type AuthRefusal } from './auth.refusals.ts';
import { checkPassword, hashPassword, maskEmail, maskPhone, normalizeEmail, normalizePhone, passwordRefusal } from './internal/passwords.ts';
import { noopMail, type MailPort } from './internal/mail.ts';
import { noopSms, type SmsPort } from './internal/sms.ts';
import { PROFILE_LOOKS, chosenIn, type ProfileLooks } from '../shop/shop.contract.ts';
import { systemRefusal, type Held } from '../system/system.contract.ts';
import { isSystem } from '../system/system.contract.ts';

/** Ten minutes. A code older than this is refused however right it is. */
const CODE_TTL_MS = 10 * 60 * 1000;

/** A code asked for again within a minute of the last one is refused: the last one still works. */
const CODE_RESEND_MS = 60 * 1000;

/** Five wrong passwords lock that login out for fifteen minutes. */
const SIGNIN_FAILS = 5;
const SIGNIN_LOCK_MS = 15 * 60 * 1000;

/** A guest's display name: 3 to 20 characters, the same bounds the onboarding enforces. */
const NAME_LEAST = 3;
const NAME_MOST = 20;


/** How many suffixed handles to try before giving up and telling the caller to pick another. */
const HANDLE_ATTEMPTS = 8;

export interface IdentityConfig
{
    /** The origin the browser is really on: avatar URLs are built on it. Configuration, never a request header. */
    origin: string;
    sessionTtlSeconds: number;
}

/**
 * What the identity service is given beside the database and the config: the coin service that
 * grants the starting coins, and the senders for the verification codes. All optional — tests
 * pass nothing, and the grants and the sends are skipped or no-ops then.
 */
export interface IdentityDeps
{
    coins?: CoinService;
    sms?: SmsPort;
    mail?: MailPort;
}

interface UserRow
{
    id: string;
    handle: string;
    display_name: string;
    bio: string;
    hue: number;
    is_minor: boolean;
    is_suspended: boolean;
}

export interface ProfileRow extends UserRow, ProfileLooks
{
    avatar: string | null;

    created_at: Date;

    /** The email address, null for a guest. */
    email: string | null;

    /** When the address was proven by the activation code. */
    email_verified_at: Date | null;

    /** The Iranian mobile number, null for a guest. */
    phone: string | null;

    /** When the number was proven by a code. */
    phone_verified_at: Date | null;

    staff_role: GrantedRole | null;
}

export interface SignedIn
{
    token: string;
    principal: Principal;
}


export function createIdentityService(db: DataSource, config: IdentityConfig, deps: IdentityDeps = {})
{
    const coins = deps.coins;
    const sms = deps.sms ?? noopSms;
    const mail = deps.mail ?? noopMail;

    /** The refusal word with its status, thrown by the caller so the browser can branch on the word. */
    const refuse = (word: AuthRefusal, message: string) => new HttpError(AUTH_REFUSALS[word], message, { code: word });

    /** A failed sign-in counted per login, and when that login locks out until. */
    const locked = new Map<string, { fails: number; until: number }>();

    /**
     * Inserts a user under the first handle that is free.
     *
     * The loop is the whole point. `select` to see if a handle is taken and then `insert` is a
     * race with a window: two requests can both see it free. Instead every attempt INSERTs and
     * lets the unique index decide, and only a genuine unique violation (23505) moves to the next
     * candidate. Anything else is a real error and is rethrown rather than being retried away.
     */
    const insertUser = async (
        wanted: string,
        displayName: string,
        hue: number
    ): Promise<UserRow> =>
    {
        for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt += 1)
        {
            const candidate = candidatesFor(wanted, attempt, Math.random);
            try
            {
                const inserted = await db.query(
                    `insert into users (handle, display_name, hue)
                     values ($1, $2, $3)
                     returning id, handle, display_name, bio, hue, is_minor, is_suspended`,
                    [candidate, displayName, hue]
                );
                return rowsOf<UserRow>(inserted)[0];
            }
            catch (error)
            {
                if ((error as { code?: string }).code !== '23505')
                {
                    throw error;
                }
            }
        }
        throw new ConflictError('That name is taken. Try another.');
    };

    const principalOf = (row: UserRow, sessionId: string): Principal => ({
        userId: row.id,
        handle: row.handle,
        isMinor: row.is_minor,
        sessionId
    });

    /** A system player is never given a session or a wallet; nothing should ask, and this refuses if something does. */
    const refuseSystem = async (userId: string, held: Held) =>
    {
        const found = firstRow<{ system: boolean }>(await db.query(`select ${ isSystem('$1::uuid') } as system`, [userId]));
        const refused = systemRefusal(found?.system === true, held);

        if (refused !== null)
        {
            throw new ForbiddenError(refused);
        }
    };

    /** Mints a session row and returns the bearer token, which is never stored anywhere. */
    const openSession = async (userId: string, userAgent: string): Promise<{ token: string; sessionId: string }> =>
    {
        await refuseSystem(userId, 'session');

        const token = mintToken();
        const inserted = await db.query(
            `insert into sessions (user_id, token_hash, expires_at, user_agent)
             values ($1, $2, now() + ($3 || ' seconds')::interval, $4)
             returning id`,
            [userId, hashToken(token), String(config.sessionTtlSeconds), userAgent.slice(0, 256)]
        );
        return { token, sessionId: rowsOf<{ id: string }>(inserted)[0].id };
    };

    /**
     * Writes a fresh six-digit code for an email and sends it. A send that fails is swallowed:
     * the code row is stored, and the verify page's resend is the recovery — failing the
     * registration over a send would leave the account created and the name claimed, with no
     * way back in. With the test sender the code is in the server log.
     */
    const issueEmailCode = async (email: string): Promise<{ sentTo: string; expiresAt: string }> =>
    {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const expiresAt = new Date(Date.now() + CODE_TTL_MS);
        await db.getRepository(EmailCode).insert({
            email,
            codeHash: createHash('sha256').update(code).digest('hex'),
            expiresAt
        });
        await mail.sendCode(email, code).catch(() => undefined);
        return { sentTo: maskEmail(email), expiresAt: expiresAt.toISOString() };
    };

    /** The same, for a phone number and the SMS sender. */
    const issuePhoneCode = async (phone: string): Promise<{ sentTo: string; expiresAt: string }> =>
    {
        const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
        const expiresAt = new Date(Date.now() + CODE_TTL_MS);
        await db.getRepository(PhoneCode).insert({
            phone,
            codeHash: createHash('sha256').update(code).digest('hex'),
            expiresAt
        });
        await sms.sendCode(phone, code).catch(() => undefined);
        return { sentTo: maskPhone(phone), expiresAt: expiresAt.toISOString() };
    };

    return {
        /**
         * Resolves the caller from a bearer token.
         *
         * One query, and every condition is in it: the session must exist, not be revoked, not
         * have expired, and its user must not be suspended. Checking those in JavaScript instead
         * means four ways to forget one.
         *
         * A session in use slides: at most once an hour, the same write that notes it was used
         * moves its end to a whole lifetime from now. Thirty days is how long somebody may stay
         * AWAY, not how long they may play; a fixed end signed a daily player out mid-game once a
         * month, and the browser they came back on had forgotten their chat keys.
         */
        async principalFor(token: string): Promise<Principal | null>
        {
            const rows = await db.query(
                `with found as (
                     select u.id, u.handle, u.display_name, u.bio, u.hue, u.is_minor,
                            u.is_suspended, s.id as session_id
                     from sessions s
                     join users u on u.id = s.user_id
                     where s.token_hash = $1
                       and s.revoked_at is null
                       and s.expires_at > now()
                       and u.is_suspended = false
                 ),
                 touched as (
                     update sessions
                        set last_used_at = now(),
                            expires_at = greatest(expires_at, now() + ($2 || ' seconds')::interval)
                      where id = (select session_id from found)
                        and (last_used_at is null or last_used_at < now() - interval '1 hour')
                 )
                 select id, handle, display_name, bio, hue, is_minor, is_suspended, session_id from found`,
                [hashToken(token), String(config.sessionTtlSeconds)]
            );

            const found = firstRow<UserRow & { session_id: string }>(rows);
            if (found === null)
            {
                return null;
            }

            return principalOf(found, found.session_id);
        },

        /**
         * Enters as a guest: a display name, and the account is created on this device, signed in
         * at once, with the starting coins.
         *
         * The handle is the name itself, normalized; a name that normalizes to nothing becomes
         * `guest`, and a taken handle takes the next suffixed candidate — the same arbitration
         * `insertUser` always uses, so two guests racing for one name never collide.
         */
        async signUpAsGuest(input: { name: string; userAgent: string }): Promise<SignedIn>
        {
            const displayName = input.name.trim();
            if (displayName.length < NAME_LEAST || displayName.length > NAME_MOST)
            {
                throw refuse('auth-name', 'A name is 3-20 characters.');
            }

            const wanted = normalizeHandle(displayName);
            const user = await insertUser(wanted === '' ? 'guest' : wanted, displayName, Math.floor(Math.random() * 360));
            await refuseSystem(user.id, 'session');
            await coins?.ensure(user.id);

            const { token, sessionId } = await openSession(user.id, input.userAgent);
            return { token, principal: principalOf(user, sessionId) };
        },

        /**
         * Registers a username, a password, an Iranian mobile number and an email address, and
         * sends the activation code to the email.
         *
         * The account signs in only when the code is verified (`verifyEmail`), so this returns
         * the account and where the code went, and no session. A guest converting keeps the
         * session it already has; the account it returns to is the same one, with the email
         * still to verify.
         */
        async signUpWithPassword(input: {
            handle: string;
            password: string;
            passwordConfirm: string;
            email: string;
            phone: string;
            adult: boolean;
            userAgent: string;
            me?: string;
        }): Promise<{ account: ProfileRow; email: { sentTo: string; expiresAt: string } }>
        {
            const refusal = checkHandle(input.handle);
            if (refusal !== null)
            {
                throw refuse('auth-handle', refusal === 'reserved'
                    ? 'That name is reserved. Try another.'
                    : 'A name is 2-32 letters or digits, and may contain . _ - inside.');
            }

            const passwordRefused = passwordRefusal(input.password);
            if (passwordRefused !== null)
            {
                throw refuse('auth-password', passwordRefused);
            }

            if (input.password !== input.passwordConfirm)
            {
                throw refuse('auth-password-mismatch', 'The two passwords do not match.');
            }

            const email = normalizeEmail(input.email);
            if (email === null)
            {
                throw refuse('auth-email', 'That is not an email address.');
            }

            if (input.adult !== true)
            {
                throw refuse('auth-age', 'You must be 18 or older to play.');
            }

            const phone = normalizePhone(input.phone);
            if (phone === null)
            {
                throw refuse('auth-phone', 'That is not an Iranian mobile number.');
            }

            const handle = normalizeHandle(input.handle);
            const hash = hashPassword(input.password);

            // Which of the three unique claims a 23505 was about: the row itself is re-read by
            // each, so the refusal names the field to fix. A converting guest's own row is
            // excluded, or its own handle would read as taken.
            const taken = async (excludeId?: string): Promise<AuthRefusal | null> =>
            {
                const byHandle = await db.query(
                    'select 1 from users where handle = $1 and ($2::uuid is null or id <> $2) limit 1',
                    [handle, excludeId ?? null]
                );
                if (rowsOf(byHandle).length > 0)
                {
                    return 'auth-handle';
                }
                const byPhone = await db.query(
                    'select 1 from users where phone = $1 and ($2::uuid is null or id <> $2) limit 1',
                    [phone, excludeId ?? null]
                );
                if (rowsOf(byPhone).length > 0)
                {
                    return 'auth-phone-taken';
                }
                const byEmail = await db.query(
                    'select 1 from users where email = $1 and ($2::uuid is null or id <> $2) limit 1',
                    [email, excludeId ?? null]
                );
                if (rowsOf(byEmail).length > 0)
                {
                    return 'auth-email-taken';
                }
                return null;
            };

            let userId: string;

            if (input.me !== undefined)
            {
                const found = firstRow<{ id: string; password_hash: string | null }>(await db.query(
                    'select id, password_hash from users where id = $1',
                    [input.me]
                ));
                if (found === null)
                {
                    throw new UnauthorizedError('Sign in to continue.');
                }
                if (found.password_hash !== null)
                {
                    throw refuse('auth-registered', 'This account is already registered.');
                }

                try
                {
                    await db.query(
                        `update users
                         set handle = $1, password_hash = $2, phone = $3, email = $4,
                             adult_confirmed_at = now(), updated_at = now()
                         where id = $5`,
                        [handle, hash, phone, email, input.me]
                    );
                }
                catch (error)
                {
                    if ((error as { code?: string }).code === '23505')
                    {
                        const word = await taken(input.me);
                        refuse(word ?? 'auth-handle', 'That name, number or email is already taken.');
                    }
                    throw error;
                }

                userId = input.me;
            }
            else
            {
                try
                {
                    const inserted = await db.query(
                        `insert into users (handle, display_name, hue, password_hash, phone, email, adult_confirmed_at)
                         values ($1, $1, $2, $3, $4, $5, now())
                         returning id`,
                        [handle, Math.floor(Math.random() * 360), hash, phone, email]
                    );
                    userId = rowsOf<{ id: string }>(inserted)[0].id;
                }
                catch (error)
                {
                    if ((error as { code?: string }).code === '23505')
                    {
                        const word = await taken();
                        refuse(word ?? 'auth-handle', 'That name, number or email is already taken.');
                    }
                    throw error;
                }

                await coins?.ensure(userId);
            }

            const sent = await issueEmailCode(email);
            const account = await this.profileFor(userId);
            if (account === null)
            {
                throw new UnauthorizedError('Sign in to continue.');
            }
            return { account, email: sent };
        },

        /**
         * Signs in with a username (or phone number) and a password.
         *
         * One refusal for every failure here on purpose: no such user, no password set, and a
         * wrong password are all "those do not match", and telling them apart only helps someone
         * probing which names exist. An account whose email was never verified is refused apart:
         * the password was right, and the way forward is the code in its email.
         */
        async signInWithPassword(input: { login: string; password: string; userAgent: string }): Promise<SignedIn>
        {
            const key = input.login.trim().toLowerCase();
            const lockedUntil = locked.get(key);
            if (lockedUntil !== undefined && lockedUntil.until > Date.now())
            {
                throw refuse('auth-locked', 'Too many wrong passwords. Try again in a few minutes.');
            }

            const phone = normalizePhone(input.login);
            const rows = await db.query(
                phone === null
                    ? 'select id, password_hash, email_verified_at from users where handle = $1'
                    : 'select id, password_hash, email_verified_at from users where handle = $1 or phone = $2',
                phone === null ? [input.login.trim()] : [input.login.trim(), phone]
            );
            const found = firstRow<{ id: string; password_hash: string | null; email_verified_at: Date | null }>(rows);

            if (found === null || found.password_hash === null || !checkPassword(input.password, found.password_hash))
            {
                // Counted here, not in a helper: a `throw` narrows what follows, and a helper
                // call would not — the failure after this line is unreachable either way.
                const held = locked.get(key) ?? { fails: 0, until: 0 };
                held.fails += 1;
                if (held.fails >= SIGNIN_FAILS)
                {
                    held.until = Date.now() + SIGNIN_LOCK_MS;
                    held.fails = 0;
                }
                locked.set(key, held);
                throw refuse('auth-credentials', 'That username or password does not match an account.');
            }

            if (found.email_verified_at === null)
            {
                throw refuse('auth-email-unverified', 'That account is not activated yet. The code went to its email.');
            }

            locked.delete(key);
            const { token, sessionId } = await openSession(found.id, input.userAgent);
            const row = await db.query(
                'select id, handle, display_name, bio, hue, is_minor, is_suspended from users where id = $1',
                [found.id]
            );
            const user = rowsOf<UserRow>(row)[0];
            return { token, principal: principalOf(user, sessionId) };
        },

        /**
         * Sends (again) the activation code to an email that holds an unverified account.
         * Unguarded — the caller has no session yet — and it answers the same shape whether a
         * code was sent or not, so the answer never says whether an email holds an account.
         */
        async requestEmailCode(email: string): Promise<{ sentTo: string; expiresAt: string }>
        {
            const normalized = normalizeEmail(email);
            const shown = maskEmail(normalized ?? email.trim().toLowerCase());
            const generic = { sentTo: shown, expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString() };

            if (normalized === null)
            {
                return generic;
            }

            const found = firstRow<{ id: string }>(await db.query(
                'select id from users where email = $1 and email_verified_at is null',
                [normalized]
            ));
            if (found === null)
            {
                return generic;
            }

            const recent = firstRow<{ issued_at: Date }>(await db.query(
                `select issued_at from email_codes
                 where email = $1 and consumed_at is null and expires_at > now()
                 order by issued_at desc limit 1`,
                [normalized]
            ));
            if (recent !== null && Date.now() - new Date(recent.issued_at).getTime() < CODE_RESEND_MS)
            {
                throw refuse('auth-code-soon', 'A code was just sent. Wait a minute before asking again.');
            }

            return issueEmailCode(normalized);
        },

        /**
         * Checks an activation code, marks the email verified, and signs the account in. This is
         * the step that activates a registered account.
         *
         * The code is burned FIRST, then the account is verified: burning is a conditional UPDATE
         * that only matches an unconsumed, unexpired row, so two requests replaying one code race
         * in the database and exactly one wins.
         */
        async verifyEmail(input: { email: string; code: string; userAgent: string }): Promise<SignedIn>
        {
            const normalized = normalizeEmail(input.email);
            if (normalized === null)
            {
                throw refuse('auth-code', 'That code does not match. Check the email and try again.');
            }

            const burned = await db.query(
                `update email_codes
                 set consumed_at = now()
                 where email = $1 and code_hash = $2 and consumed_at is null and expires_at > now()
                 returning id`,
                [normalized, createHash('sha256').update(input.code.trim()).digest('hex')]
            );
            if (rowsOf(burned).length === 0)
            {
                throw refuse('auth-code', 'That code does not match. Check the email and try again.');
            }

            const found = firstRow<{ id: string }>(await db.query(
                'select id from users where email = $1',
                [normalized]
            ));
            if (found === null)
            {
                throw refuse('auth-code', 'That code does not match. Check the email and try again.');
            }

            await db.query(
                'update users set email_verified_at = now(), updated_at = now() where id = $1',
                [found.id]
            );

            const { token, sessionId } = await openSession(found.id, input.userAgent);
            const row = await db.query(
                'select id, handle, display_name, bio, hue, is_minor, is_suspended from users where id = $1',
                [found.id]
            );
            const user = rowsOf<UserRow>(row)[0];
            return { token, principal: principalOf(user, sessionId) };
        },

        /**
         * Sends a six-digit code to a number. The number must belong to the caller's account.
         * SMS verification is optional and post-registration — the signup code goes to the email
         * instead — so this is the step a registered player takes later, from the profile.
         */
        async requestPhoneCode(userId: string, phone: string): Promise<{ sentTo: string; expiresAt: string }>
        {
            const held = firstRow<{ phone: string | null }>(await db.query(
                'select phone from users where id = $1',
                [userId]
            ));
            const normalized = normalizePhone(phone);
            if (held === null || held.phone === null || normalized === null || held.phone !== normalized)
            {
                throw refuse('auth-phone-mismatch', 'That number is not the one on this account.');
            }

            const recent = firstRow<{ issued_at: Date }>(await db.query(
                `select issued_at from phone_codes
                 where phone = $1 and consumed_at is null and expires_at > now()
                 order by issued_at desc limit 1`,
                [normalized]
            ));
            if (recent !== null && Date.now() - new Date(recent.issued_at).getTime() < CODE_RESEND_MS)
            {
                throw refuse('auth-code-soon', 'A code was just sent. Wait a minute before asking again.');
            }

            return issuePhoneCode(normalized);
        },

        /** Checks a code, and marks the number verified when it matches. */
        async verifyPhone(userId: string, phone: string, code: string): Promise<boolean>
        {
            const normalized = normalizePhone(phone);
            if (normalized === null)
            {
                throw refuse('auth-code', 'That code does not match. Check the number and try again.');
            }

            const burned = await db.query(
                `update phone_codes
                 set consumed_at = now()
                 where phone = $1 and code_hash = $2 and consumed_at is null and expires_at > now()
                 returning id`,
                [normalized, createHash('sha256').update(code.trim()).digest('hex')]
            );
            if (rowsOf(burned).length === 0)
            {
                throw refuse('auth-code', 'That code does not match. Check the number and try again.');
            }

            await db.query(
                'update users set phone_verified_at = now(), updated_at = now() where id = $1 and phone = $2',
                [userId, normalized]
            );
            return true;
        },

        /** Every live session id for an account, so the gateway can close each one by code. */
        /**
         * Which of these sessions are still usable, in ONE query.
         *
         * The realtime sweep asks about every bound connection at once. A per-connection check
         * would be a query per socket per sweep, which is how a presence system becomes the
         * database's busiest reader for an answer that is almost always "yes".
         */
        async aliveSessions(sessionIds: readonly string[]): Promise<Set<string>>
        {
            if (sessionIds.length === 0)
            {
                return new Set();
            }
            const rows = await db.query(
                `select s.id
                 from sessions s
                 join users u on u.id = s.user_id
                 where s.id = any($1::uuid[])
                   and s.revoked_at is null
                   and s.expires_at > now()
                   and u.is_suspended = false`,
                [[...sessionIds]]
            );
            return new Set(rowsOf<{ id: string }>(rows).map((row) => row.id));
        },

        /**
         * Whether a token names a session that was ENDED - signed out everywhere, its device revoked,
         * the staff signing the person out - rather than one that ran out or never was. The browser
         * holding it throws its chat keys away on this answer alone, so a session that only expired
         * says nothing, and the same person signing back in reads what they read before.
         */
        async endedFor(token: string): Promise<'revoked' | null>
        {
            const rows = await db.query('select 1 from sessions where token_hash = $1 and revoked_at is not null limit 1', [hashToken(token)]);

            return rowsOf(rows).length > 0 ? 'revoked' : null;
        },

        /** Ends this session only. Other devices stay signed in. */
        async signOut(sessionId: string)
        {
            await db.query('update sessions set revoked_at = now() where id = $1 and revoked_at is null', [sessionId]);
        },

        /**
         * Ends every session for this account, including the one making the request, and answers
         * with the ids it ended.
         *
         * It used to answer with a COUNT and throw the ids away, so the caller asked `sessionsOf`
         * for them afterwards - and `sessionsOf` filters `revoked_at is null`, which this statement
         * had just made false for every one of them. It therefore returned an empty array, every
         * time, and `sessionsRevoked([])` closed no sockets at all. Signing out everywhere revoked
         * the rows and left every browser connected, which is the feature not working.
         *
         * The ids come from the same statement that revokes them, so there is no window in which a
         * new session could appear between the write and the read.
         */
        async signOutEverywhere(userId: string): Promise<string[]>
        {
            const rows = await db.query(
                'update sessions set revoked_at = now() where user_id = $1 and revoked_at is null returning id',
                [userId]
            );
            return rowsOf<{ id: string }>(rows).map((row) => row.id);
        },

        /**
         * The account behind a principal, for `GET /api/auth/me`.
         *
         * The email comes along because the UI shows it - whether it is verified, on the profile
         * and in settings - and a second round trip for two columns that are already on the row
         * is a round trip spent on nothing.
         */
        async profileFor(userId: string)
        {
            const row = await db.getRepository(User).createQueryBuilder('u')
                .select('u.id', 'id')
                .addSelect('u.handle', 'handle')
                .addSelect('u.display_name', 'display_name')
                .addSelect('u.bio', 'bio')
                .addSelect('u.avatar', 'avatar')
                .addSelect('u.hue', 'hue')
                .addSelect('u.is_minor', 'is_minor')
                .addSelect('u.is_suspended', 'is_suspended')
                .addSelect('u.created_at', 'created_at')
                .addSelect('u.email', 'email')
                .addSelect('u.email_verified_at', 'email_verified_at')
                .addSelect('u.phone', 'phone')
                .addSelect('u.phone_verified_at', 'phone_verified_at')
                .addSelect('(select m.role from staff_members m where m.user_id = u.id)', 'staff_role')
                .addSelect(chosenIn('u', PROFILE_LOOKS.deco), 'deco')
                .addSelect(chosenIn('u', PROFILE_LOOKS.nameplate), 'nameplate')
                .addSelect(chosenIn('u', PROFILE_LOOKS.theme), 'theme')
                .addSelect(chosenIn('u', PROFILE_LOOKS.effect), 'effect')
                .where('u.id = :userId', { userId })
                .getRawOne<ProfileRow>();
            return row ?? null;
        },

        async uploadAvatar(data: string)
        {
            const bytes = Buffer.from(data, 'base64');
            if (bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES)
            {
                throw new BadRequestError('A picture is at most 64 KB.');
            }

            const type = sniffAvatar(bytes);
            if (type === null)
            {
                throw new BadRequestError('A picture is a WebP, JPEG or PNG image.');
            }

            const hash = createHash('sha256').update(bytes).digest('hex');
            await db.getRepository(Avatar).createQueryBuilder()
                .insert()
                .into(Avatar)
                .values({ hash, type, bytes })
                .orIgnore()
                .execute();

            return avatarUrl(config.origin, hash, type);
        },

        async avatar(hash: string): Promise<{ type: string; bytes: Uint8Array } | null>
        {
            return db.getRepository(Avatar).findOne({ select: { type: true, bytes: true }, where: { hash } });
        },

        /**
         * Writes the display name and the bio.
         *
         * `update` then re-READ through `profileFor` rather than `returning *`: that is the one
         * query that shapes the account the browser sees, and a second composition here would be
         * a second chance to disagree with it.
         */
        async setProfile(userId: string, input: { displayName: string; bio: string; avatar?: string | undefined })
        {
            let avatar: string | null | undefined;
            if (input.avatar !== undefined && input.avatar !== '')
            {
                const hash = avatarHashOf(config.origin, input.avatar);
                if (hash === null || !(await db.getRepository(Avatar).existsBy({ hash })))
                {
                    throw new BadRequestError('That picture was not uploaded here.');
                }
                avatar = input.avatar;
            }
            else if (input.avatar === '')
            {
                avatar = null;
            }

            await db.getRepository(User).update(
                { id: userId },
                { displayName: input.displayName, bio: input.bio, ...(avatar === undefined ? {} : { avatar }), updatedAt: new Date() }
            );

            const row = await this.profileFor(userId);
            if (row === null)
            {
                throw new UnauthorizedError('Sign in to continue.');
            }
            return row;
        },

        /** Renames an account. The unique index arbitrates, exactly as it does at creation. */
        async claimHandle(userId: string, wanted: string)
        {
            const refusal = checkHandle(wanted);
            if (refusal !== null)
            {
                throw new BadRequestError(
                    refusal === 'reserved'
                        ? 'That name is reserved. Try another.'
                        : 'A name is 2-32 letters or digits, and may contain . _ - inside.'
                );
            }

            const handle = normalizeHandle(wanted);
            try
            {
                const rows = await db.query(
                    'update users set handle = $1, updated_at = now() where id = $2 returning handle',
                    [handle, userId]
                );

                const renamed = firstRow<{ handle: string }>(rows);
                if (renamed === null)
                {
                    throw new UnauthorizedError('Sign in to continue.');
                }
                return renamed.handle;
            }
            catch (error)
            {
                if ((error as { code?: string }).code === '23505')
                {
                    throw new ConflictError('That name is taken.');
                }
                throw error;
            }
        }
    };
}
