/** What the auth module answers when it will not do something: one word each, with its status. The browser reads the same list and branches on the word. */
export const AUTH_REFUSALS = {
    'auth-name': 422,
    'auth-handle': 409,
    'auth-phone': 422,
    'auth-phone-taken': 409,
    'auth-email': 422,
    'auth-email-taken': 409,
    'auth-password': 422,
    'auth-password-mismatch': 422,
    'auth-age': 422,
    'auth-registered': 409,
    'auth-credentials': 401,
    'auth-locked': 403,
    'auth-email-unverified': 403,
    'auth-phone-mismatch': 422,
    'auth-code-soon': 429,
    'auth-code': 422
} as const satisfies Record<string, 401 | 403 | 409 | 422 | 429>;

export type AuthRefusal = keyof typeof AUTH_REFUSALS;

export const isAuthRefusal = (value: string): value is AuthRefusal => Object.hasOwn(AUTH_REFUSALS, value);
