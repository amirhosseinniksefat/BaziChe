/**
 * The Diamond packs on sale and how each is priced. Pure: the browser draws the packs and their
 * prices from these same numbers, so what a page shows is what the server charges.
 */

/** The packs, smallest first: how many Diamonds each one is bought for. */
export const DIAMOND_PACKS = [200, 500, 1200, 1400, 2500, 2800, 3800, 6500] as const;

export type DiamondPack = typeof DIAMOND_PACKS[number];

/** Every pack gives this much more, in percent, on top of what is paid for. */
export const PACK_BONUS_PERCENT = 5;

/** The ways a pack is paid for: an Iranian bank card, through Zarinpal's gateway or Zibal's. */
export const PAY_METHODS = ['zarinpal', 'zibal'] as const;

export type PayMethod = typeof PAY_METHODS[number];

/** The money each method charges in. Both take rials today; `packPrice` also prices in cents, for a method that takes dollars. */
export const METHOD_CURRENCY = { zarinpal: 'IRR', zibal: 'IRR' } as const satisfies Record<PayMethod, string>;

export type PayCurrency = typeof METHOD_CURRENCY[PayMethod];

/** A pack's states: opened at the provider, paid, credited to the wallet, or given up. */
export const ORDER_STATES = ['open', 'paid', 'credited', 'failed'] as const;

export type DiamondOrderState = typeof ORDER_STATES[number];

export const isPack = (value: number): value is DiamondPack => (DIAMOND_PACKS as readonly number[]).includes(value);

/** The free Diamonds a pack adds, rounded down so a pack never gives more than it says. */
export const bonusOf = (diamonds: number) => Math.floor(diamonds * PACK_BONUS_PERCENT / 100);

/** Every Diamond a pack puts in the wallet: what is paid for and the bonus. */
export const totalOf = (diamonds: number) => diamonds + bonusOf(diamonds);

/** A price per Diamond as written in the config: a positive decimal, at most six places after the point. */
export const UNIT_PRICE = /^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/;

const MICRO = 1_000_000n;

/** A price per Diamond in millionths of the currency's unit, or null when it is not a usable price. */
export function microsOf(text: string)
{
    if (!UNIT_PRICE.test(text))
    {
        return null;
    }

    const [whole, part = ''] = text.split('.');
    const micros = BigInt(whole) * MICRO + BigInt(part.padEnd(6, '0'));

    return micros > 0n ? micros : null;
}

/**
 * What a pack costs, in the smallest unit the provider takes: whole rials, or cents for
 * a method that takes dollars. Rounded up, so a price is never shaved under what the config says. Only the Diamonds
 * paid for are priced; the bonus is free.
 */
export function packPrice(diamonds: number, unitPrice: string, currency: PayCurrency)
{
    const micros = microsOf(unitPrice);

    if (micros === null)
    {
        return null;
    }

    const step = currency === 'IRR' ? MICRO : MICRO / 100n;
    const whole = BigInt(diamonds) * micros;

    return (whole + step - 1n) / step;
}
