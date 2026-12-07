import { ApiError, type ShopState } from '../../../shared/api/api.ts';
import { BUNDLES, COLLECTION_NAMES, GAME_SLOTS, LOOKS, PROFILE_SLOTS, SHOP_COLLECTIONS, SHOP_KINDS, SHOP_SLOTS, CELEBRATION_SLOT, bundleOf, lookOf, type LookId, type ShopCollection, type ShopGame, type ShopKind, type ShopSlot } from '../../../../../backend/src/contract.ts';
import type { OrderState } from '../../../../../backend/src/contract.ts';
import { isShopRefusal } from '../../../../../backend/src/contract.ts';
import type { Tone } from '../../../shared/ui/variants.ts';
import type { MessageKey } from '../../../locales/en.ts';
import type { LocaleApi } from '../../../shared/i18n/locale.store.ts';
import { whyFailed } from '../../../shared/lib/failure.ts';

/** One colour for an order's state wherever it is drawn: to whoever paid and to the staff. */
export const ORDER_TONES: Record<OrderState, Tone> = {
    paid: 'live',
    failed: 'danger',
    refunded: 'neutral'
};

export const SHOP_FILTERS = ['all', 'profile', 'ludo', 'hokm', 'poker', 'backgammon', 'chess'] as const;

export type ShopFilter = (typeof SHOP_FILTERS)[number];

export const isShopFilter = (value: string): value is ShopFilter => (SHOP_FILTERS as readonly string[]).includes(value);

const kindsIn = (slots: readonly ShopSlot[]) => [...new Set(slots.map((slot) => SHOP_SLOTS[slot]))];

/** The kinds a filter keeps, in the catalogue's order. */
export function kindsFor(filter: ShopFilter): readonly ShopKind[]
{
    if (filter === 'all')
    {
        return SHOP_KINDS;
    }

    const wanted = kindsIn(filter === 'profile' ? PROFILE_SLOTS : [...GAME_SLOTS[filter], CELEBRATION_SLOT]);

    return SHOP_KINDS.filter((kind) => wanted.includes(kind));
}

/** The kind an item id names (`dice` in `dice.glow`), or null for a bundle, which belongs to no one kind. */
export const kindOfItem = (id: string): ShopKind | null =>
{
    const [kind] = id.split('.');

    return (SHOP_KINDS as readonly string[]).includes(kind) ? kind as ShopKind : null;
};

export const GAME_LOOKS = 4;

/**
 * What a game's page offers of the shop: the featured collection's looks for that game, its
 * table's and then its celebration, filled with the game's first kind from the other collections.
 */
export function looksForGame(game: ShopGame, featured: ShopCollection)
{
    const kinds = kindsIn([...GAME_SLOTS[game], CELEBRATION_SLOT]);
    const others = SHOP_COLLECTIONS.filter((collection) => collection !== featured);
    const looks: LookId[] = [...kinds.map((kind) => `${ kind }.${ featured }` as const), ...others.map((collection) => `${ kinds[0] }.${ collection }` as const)];

    return looks.slice(0, GAME_LOOKS);
}

/** Every slot a look of `kind` may be chosen for: a card back is chosen at Hokm and at poker. */
export const slotsFor = (kind: ShopKind) => (Object.keys(SHOP_SLOTS) as ShopSlot[]).filter((slot) => SHOP_SLOTS[slot] === kind);

/** The game a slot belongs to, or null for the profile's and the celebration every table plays. */
export function gameOfSlot(slot: ShopSlot)
{
    const [area] = slot.split('.');

    return Object.hasOwn(GAME_SLOTS, area) ? area as ShopGame : null;
}

export const collectionName = (collection: ShopCollection, locale: Pick<LocaleApi, 'text'>) => locale.text(COLLECTION_NAMES[collection]);

/** A look named by its kind alone, "Dice", where its collection is chosen beside it: a whole name repeats the collection and a phone cuts the kind off. */
export function kindLabel(kind: ShopKind, locale: Pick<LocaleApi, 't' | 'tag'>)
{
    const word = locale.t(`shop.kind.${ kind }`);

    return word.charAt(0).toLocaleUpperCase(locale.tag()) + word.slice(1);
}

/** A look's name, "Shiraz Garden dice", or a bundle's, in the reader's words. */
export function itemName(id: string, locale: Pick<LocaleApi, 't' | 'text'>)
{
    const look = lookOf(id);

    if (look !== undefined)
    {
        return locale.t('shop.look.name', { collection: collectionName(look.collection, locale), kind: locale.t(`shop.kind.${ look.kind }`) });
    }

    const bundle = bundleOf(id);

    return bundle === undefined ? id : locale.t('shop.bundle.name', { collection: collectionName(bundle.collection, locale) });
}

export interface Price
{
    /** What it costs, in whole Coins. */
    price: number;

    /** What it cost before a sale that is running, and when the sale ends. */
    was?: number;
    until?: string;
}

/** What the shop asks for an item now, or null for one it does not sell. */
export function priceOf(state: ShopState | null, id: string): Price | null
{
    if (state === null)
    {
        return null;
    }

    const item = state.items.find((one) => one.id === id);

    if (item === undefined)
    {
        return null;
    }

    return item.sale === undefined
        ? { price: Number(item.price) }
        : { price: Number(item.sale.price), was: Number(item.price), until: item.sale.until };
}

/** What a bundle saves on its looks bought one by one, as a share. */
export function bundleSaving(state: ShopState | null, id: string)
{
    const bundle = BUNDLES.find((one) => one.id === id);
    const asked = priceOf(state, id);

    if (bundle === undefined || asked === null)
    {
        return 0;
    }

    const whole = bundle.looks.reduce((sum, look) => sum + (priceOf(state, look)?.price ?? 0), 0);

    return whole === 0 || asked.price >= whole ? 0 : (whole - asked.price) / whole;
}

export const looksOf = (kind: ShopKind) => LOOKS.filter((look) => look.kind === kind);

/** What a refused request is said as: the shop's own word, what went wrong on the way, or `otherwise`. */
export function whyShop(error: unknown, otherwise: MessageKey = 'common.actionFailed'): MessageKey
{
    if (!(error instanceof ApiError))
    {
        return whyFailed(error, otherwise);
    }

    return isShopRefusal(error.code) ? `shop.refused.${ error.code }` : whyFailed(error, otherwise);
}
