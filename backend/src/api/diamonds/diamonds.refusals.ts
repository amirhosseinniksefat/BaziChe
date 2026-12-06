/** What buying Diamonds answers when it will not: one word each, with its status. The browser reads the same list. */
export const DIAMOND_REFUSALS = {
    'diamonds-pack': 422,
    'diamonds-unavailable': 409,
    'diamonds-minor': 409,
    'diamonds-wallet': 409,
    'diamonds-provider': 502
} as const satisfies Record<string, 409 | 422 | 502>;

export type DiamondRefusal = keyof typeof DIAMOND_REFUSALS;

export const isDiamondRefusal = (value: string): value is DiamondRefusal => Object.hasOwn(DIAMOND_REFUSALS, value);
