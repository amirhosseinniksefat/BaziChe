import { object, number, boolean, enumOf } from '@azerothjs/schema';
import { STAFF_ROLES } from '../admin/admin.contract.ts';
import { string } from '../../core/lib/wire.ts';

/**
 * The signed-in account, as the browser sees it.
 *
 * An account signs in with a username and password, or enters as a guest: which way it was
 * created is not the browser's business, and the account it sees is the same either way. There
 * is no wallet sign-in any more — the wallet login was removed, and an account made with one
 * cannot sign in (it re-registers as a username-and-password account).
 */
export const account = object({
    id: string(),
    handle: string(),
    displayName: string(),
    bio: string(),
    avatar: string().optional(),
    hue: number(),
    isMinor: boolean(),
    joinedAt: string().optional(),

    /** The email address, as registered. Absent for a guest, who has not registered yet. */
    email: string().optional(),

    /** Whether the email was proven by the activation code. A registered account is false until it is. */
    emailVerified: boolean(),

    staff: enumOf(STAFF_ROLES).optional(),

    /** The Iranian mobile number, as the player typed it at registration. Absent until one is set. */
    phone: string().optional(),

    /** Whether the number was proven by a code. The shop shows it, so a purchase is never made on an unverified number by mistake. */
    phoneVerified: boolean(),

    /** Present while the shop is open here, so every door to it is drawn without asking. */

    /** The reader's own profile looks, as everybody else is shown them; absent for Classic. */
    deco: string().optional(),
    nameplate: string().optional(),
    theme: string().optional(),
    effect: string().optional()
});

/** The current session, or nothing. A signed-out browser is not an error. */
export const sessionState = object({
    account: account.optional(),

    /**
     * Said only when the cookie the browser sent named a session that was ENDED, rather than one
     * that ran out: signed out everywhere, its device revoked, or the staff signing the person out.
     * The browser throws its chat keys away on this alone. A session that ran out says nothing, and
     * the same person signing back in reads what they read before.
     */
    ended: enumOf(['revoked']).optional()
});

/** Entering as a guest: the display name the account is created under. */
export const guestInput = object({ name: string() });

/**
 * A challenge: a nonce and the exact bytes to sign. No sign-in route uses this any more — the
 * wallet login is gone — but the devices module does: enrolling a device signs this challenge,
 * so the shape stays here and devices import it.
 */
export const challenge = object({
    nonce: string(),
    message: string(),
    expiresAt: string()
});

/**
 * Registration: a username, a password typed twice, an email address, an Iranian mobile number,
 * and the 18-or-older confirmation.
 *
 * The username is the handle, claimed against the unique index exactly as `/handle` claims one;
 * the phone is normalized server-side (`0912…` and `+98912…` are the same number) and must be
 * free; the email is normalized to lower case and must be free too. Length and shape are checked
 * in the service, where the refusal can say which field failed.
 */
export const registerInput = object({
    handle: string(),
    password: string(),
    passwordConfirm: string(),
    email: string(),
    phone: string(),
    adult: boolean()
});

/** What registration answers: the account, and where the activation code went. No session yet. */
export const emailCodeResult = object({ sentTo: string(), expiresAt: string() });

export const registerResult = object({ account, email: emailCodeResult });

/** A password sign-in: the username, or the phone number, and the password. */
export const passwordSignIn = object({
    login: string(),
    password: string()
});

/** Asking for an activation code for an email. */
export const emailCodeInput = object({ email: string() });

/** Answering it: the email and the six digits. */
export const emailVerifyInput = object({ email: string(), code: string() });

/** Asking for a verification code for a number. */
export const phoneCodeInput = object({ phone: string() });

/** Answering it: the number and the six digits. */
export const phoneVerifyInput = object({ phone: string(), code: string() });

export const phoneCodeResult = object({ sentTo: string(), expiresAt: string() });

export const phoneVerifyResult = object({ verified: boolean() });

export const signOutResult = object({ ended: number() });
