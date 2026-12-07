/** Whether the shop offers a look or a bundle: on sale, kept off the shelves for now, or for good. */
export const SHOP_ITEM_STATUSES = ['on-sale', 'hidden', 'retired'] as const;

export type ShopItemStatus = (typeof SHOP_ITEM_STATUSES)[number];

/**
 * Where an order is: paid for in coins and delivered, refused, or given back by the owner (the
 * coins returned with the looks). A purchase pays and delivers in the same transaction, so no
 * order is ever left waiting to be paid.
 */
export const ORDER_STATES = ['paid', 'failed', 'refunded'] as const;

export type OrderState = (typeof ORDER_STATES)[number];

/** Whether the reader may buy: yes, or the refusal a purchase would meet. No wallet is needed any more. */
export const SHOP_MAY = ['yes', 'shop-minor'] as const;

export type ShopMay = (typeof SHOP_MAY)[number];

/** How somebody came to own a look. */
export const OWNED_VIA = ['purchase', 'gift', 'grant', 'reward'] as const;

export type OwnedVia = (typeof OWNED_VIA)[number];
