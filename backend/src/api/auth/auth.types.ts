import type { Infer } from '@azerothjs/schema';
import type { account, challenge, sessionState } from './auth.schema.ts';
import type { Principal } from '../../core/http/auth.ts';

export type Account = Infer<typeof account>;

export type SessionState = Infer<typeof sessionState>;

/** A challenge, as the devices module asks for it. */
export type Challenge = Infer<typeof challenge>;

/** What a sign-in hands back: the account, and the bearer token the cookie will carry. */
export interface Established
{
    token: string;
    account: Account;
}

/**
 * What registration hands back: the account, and where the activation code went.
 *
 * No session yet — the account activates when the email code is verified (`verifyEmail`), so a
 * registration that never verifies never signs in. A converting guest keeps the session it
 * already has; the account it returns to is the same one, with the email still to verify.
 */
export interface Registered
{
    account: Account;
    email: { sentTo: string; expiresAt: string };
}

export interface IdentityPort
{
    /** Resolves the caller from a request's cookie. Null when signed out - not an error. */
    principal(request: Request): Promise<Principal | null>;

    /** Whether the cookie a request carries names a session that was ended rather than one that ran out. */
    ended(request: Request): Promise<'revoked' | null>;

    me(userId: string): Promise<Account | null>;

    /**
     * Enters as a guest: a display name, and the account is created on this device, signed in
     * at once, with the starting coins. No password, no phone, no email yet — registration
     * (`signUpWithPassword`) upgrades this same account in place when the player wants it.
     */
    signUpAsGuest(input: { name: string; userAgent: string }): Promise<Established>;

    /**
     * Registers a username, a password, an Iranian mobile number and an email address, and sends
     * the activation code to the email. The username, the phone and the email are each claimed
     * against their unique index, so two requests racing for the same name, number or address
     * arbitrate in the database, not in a `select`.
     *
     * The password is typed twice (`passwordConfirm`) and the player confirms they are 18 or
     * older (`adult`) — the confirmation is stored, because the stores require it for a
     * casino-style app.
     *
     * `me` is the session's user id when the caller is already signed in as a guest: then the
     * guest account itself is upgraded in place (same user id — coins, looks, tables and friends
     * all stay) instead of a new account being created. A guest is an account with no
     * password_hash; `me` naming a registered account is refused, never merged.
     *
     * The phone is collected, never verified by SMS at signup: the activation code goes to the
     * email instead. SMS verification of the number is a later, optional step.
     */
    signUpWithPassword(input: { handle: string; password: string; passwordConfirm: string; email: string; phone: string; adult: boolean; userAgent: string; me?: string | undefined }): Promise<Registered>;

    /** Signs in with a username (or phone number) and a password. */
    signInWithPassword(input: { login: string; password: string; userAgent: string }): Promise<Established>;

    /** Sends an activation code to an email that holds an unverified account. */
    requestEmailCode(email: string): Promise<{ sentTo: string; expiresAt: string }>;

    /** Checks an activation code, marks the email verified, and signs the account in. */
    verifyEmail(input: { email: string; code: string; userAgent: string }): Promise<Established>;

    /** Sends a six-digit code to a number. The number must belong to the caller's account. */
    requestPhoneCode(userId: string, phone: string): Promise<{ sentTo: string; expiresAt: string }>;

    /** Checks a code, and marks the number verified when it matches. */
    verifyPhone(userId: string, phone: string, code: string): Promise<boolean>;

    signOut(sessionId: string): Promise<void>;
    signOutEverywhere(userId: string): Promise<number>;
    claimHandle(userId: string, handle: string): Promise<string>;

    /**
     * Writes the part of a profile somebody writes for themselves.
     *
     * Separate from `claimHandle` because a handle can be REFUSED - it is claimed against a unique
     * index - and one request that half-succeeds leaves somebody unable to tell which half did.
     */
    setProfile(userId: string, input: { displayName: string; bio: string; avatar?: string | undefined }): Promise<Account>;

    uploadAvatar(data: string): Promise<{ url: string }>;

    avatar(hash: string): Promise<{ type: string; bytes: Uint8Array } | null>;

    /** Whether cookies must carry Secure. Decided by configuration, never from a header a caller controls. */
    readonly secureCookies: boolean;
}
