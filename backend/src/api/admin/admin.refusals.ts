export const STAFF_REFUSALS = {
    'staff-nobody': 404,
    'staff-owner': 409,
    'staff-self': 409,
    'staff-rank': 409,
    'staff-not-suspended': 409,
    'staff-match-over': 409,
    'staff-in-game': 409,
    'staff-seated': 409,
    'staff-table-closed': 409,
    'staff-table-playing': 409,
    'staff-no-notice': 409,
    'staff-season-running': 409,
    'staff-check-closed': 409,
    'staff-shop-one': 422,
    'staff-shop-sale': 409,
    'staff-look-kept': 409,
    'staff-shop-off': 409,
    'staff-order-unpaid': 409,
    'staff-shop-address': 422,
    'staff-shop-amount': 422,
    'staff-shop-role': 409,
    'staff-shop-paused': 409,
    'staff-shop-running': 409,
    'staff-shop-revenue': 409,
    'staff-shop-refunded': 409,
    'staff-shop-refused': 409,
    'staff-shop-percent': 422,
    'staff-markets-off': 409,
    'staff-markets-address': 422,
    'staff-markets-role': 409,
    'staff-markets-refused': 409,
    'staff-rate': 422,
    'staff-system-game': 422,
    'staff-system-settings': 422,
    /** Nobody adjusts their own coins — except the owner, who answers to nobody. */
    'staff-coins-self': 409,
    /** An adjustment moves whole coins, and never nothing: at most a million either way. */
    'staff-coins-amount': 422,
    /** Taking more coins than the account holds would leave it below zero. */
    'staff-coins-funds': 409,
    /** A code by that name already exists: codes are unique. */
    'staff-code-taken': 409,
    /** A code's expiry is not a date ahead: a code that already ended never works. */
    'staff-code-date': 422,
    /** A code is upper-case letters, digits and dashes, 3 to 32 long. */
    'staff-code-format': 422
} as const satisfies Record<string, 404 | 409 | 422>;

export type StaffRefusal = keyof typeof STAFF_REFUSALS;

export const isStaffRefusal = (value: string): value is StaffRefusal => Object.hasOwn(STAFF_REFUSALS, value);
