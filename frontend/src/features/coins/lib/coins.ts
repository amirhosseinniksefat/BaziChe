import type { LocaleApi } from '../../../shared/i18n/locale.store.ts';

/** A coin amount in the reader's words: `12,500 Coins`. */
export function coinText(amount: number, locale: Pick<LocaleApi, 'n' | 'plural'>)
{
    return `${ locale.n(amount) } ${ locale.plural('wallet.unit', amount) }`;
}

/**
 * A pack's price in toman: `19,000 Toman`. The price is in toman, not rials, so it is never
 * formatted as a currency.
 */
export function priceText(price: number, locale: Pick<LocaleApi, 'n' | 't'>)
{
    return locale.t('coins.price', { price: locale.n(price) });
}
