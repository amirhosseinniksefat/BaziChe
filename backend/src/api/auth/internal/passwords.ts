import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Passwords, email addresses and Iranian phone numbers, for the username-and-password sign-in.
 *
 * A password is never stored: `scrypt` with a fresh 16-byte salt per password, parameters fixed
 * here so a stored hash names everything needed to check it. The stored form is
 * `scrypt$<salt hex>$<hash hex>`; there is no pepper and no separate secret to lose.
 */

const SALT_BYTES = 16;

const KEY_BYTES = 32;

/** At least 8 characters, and at least one letter and one digit: enough to stop the laziest guesses. */
export function passwordRefusal(password: string): string | null
{
    if (password.length < 8)
    {
        return 'A password is at least 8 characters.';
    }

    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password))
    {
        return 'A password has at least one letter and one digit.';
    }

    return null;
}

export function hashPassword(password: string): string
{
    const salt = randomBytes(SALT_BYTES);
    const hash = scryptSync(password, salt, KEY_BYTES);

    return `scrypt$${ salt.toString('hex') }$${ hash.toString('hex') }`;
}

export function checkPassword(password: string, stored: string): boolean
{
    const parts = stored.split('$');

    if (parts.length !== 3 || parts[0] !== 'scrypt')
    {
        return false;
    }

    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');

    if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES)
    {
        return false;
    }

    const hash = scryptSync(password, salt, KEY_BYTES);

    return timingSafeEqual(hash, expected);
}

/**
 * An Iranian mobile number, in the one form the database holds: `+98` and the 10 digits after
 * it. What the player typed may be `09123456789`, `+989123456789`, `989123456789` or spaced and
 * dashed; anything else is refused. Only mobiles (`9` then `0`, `1`, `2`, `3` or `9`) count: a
 * landline cannot receive the verification code.
 */
export function normalizePhone(raw: string): string | null
{
    const digits = raw.replace(/[\s\-()]/g, '');

    const national = digits.startsWith('+98') ? `0${ digits.slice(3) }` : digits.startsWith('98') ? `0${ digits.slice(2) }` : digits;

    if (!/^09[01239]\d{8}$/.test(national))
    {
        return null;
    }

    return `+98${ national.slice(1) }`;
}

/** The last two digits only, for showing a number back without showing the number. */
export function maskPhone(phone: string): string
{
    return `+98 ••• ••• ••${ phone.slice(-2) }`;
}

/**
 * An email address, in the one form the database holds: trimmed and lower case. Shape only —
 * whether the address is real is proven by the activation code, not by this check.
 */
export function normalizeEmail(raw: string): string | null
{
    const email = raw.trim().toLowerCase();

    return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email) ? email : null;
}

/** The refusal for an address `normalizeEmail` would not take, or null when it takes it. */
export function emailRefusal(raw: string): string | null
{
    return normalizeEmail(raw) === null ? 'That is not an email address.' : null;
}

/** All but the first character of the local part, for showing an address back without showing it. */
export function maskEmail(email: string): string
{
    const at = email.indexOf('@');

    if (at <= 1)
    {
        return email;
    }

    return `${ email[0] }•••${ email.slice(at) }`;
}
