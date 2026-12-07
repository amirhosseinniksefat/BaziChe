/** What coins answer when they will not do something: one word each, with its status. The browser reads the same list. */
export const COIN_REFUSALS = {
    'coins-pack': 422,
    'coins-unavailable': 409,
    'coins-minor': 409,
    'coins-myket': 502,
    /** A store that could not be reached (Bazaar or Google Play): the purchase is left open to retry, nothing was charged here. */
    'coins-store': 502,
    'coins-order': 404,
    'coins-daily': 409,
    'coins-funds': 409
} as const satisfies Record<string, 404 | 409 | 422 | 502>;

export type CoinRefusal = keyof typeof COIN_REFUSALS;

export const isCoinRefusal = (value: string): value is CoinRefusal => Object.hasOwn(COIN_REFUSALS, value);
