import { array, boolean, enumOf, number, object } from '@azerothjs/schema';

import { string } from '../../core/lib/wire.ts';
import { COIN_ORDER_STATES, COIN_STORES, LEDGER_REASONS } from './coins.policy.ts';

/** One pack on sale: its Myket SKU, the coins it holds, the free coins on top, and its price in toman. */
const coinPack = object({
    sku: string({ max: 32 }),
    coins: number({ int: true, min: 1 }),
    bonus: number({ int: true, min: 0 }),
    total: number({ int: true, min: 1 }),
    price: number({ int: true, min: 1 })
});

/** What the coins page opens with: the packs, the table entries, the entry and the prize, the daily claim, and which stores are set up here. */
export const coinOffer = object({
    packs: array(coinPack),
    entries: array(number({ int: true, min: 0 })),
    entry: number({ int: true, min: 0 }),
    prizePerPlayer: number({ int: true, min: 0 }),
    daily: number({ int: true, min: 0 }),
    start: number({ int: true, min: 0 }),
    myket: boolean(),
    bazaar: boolean(),
    googleplay: boolean()
});

/** A balance as its owner sees it: the coins, the daily streak, the last day claimed, and when the next daily claim opens (a rolling 24 hours after the last one). */
export const coinBalance = object({
    coins: number({ int: true, min: 0 }),
    streak: number({ int: true, min: 0 }),
    lastDaily: string().optional(),
    nextDailyAt: string().optional()
});

/** What a daily claim gave: the coins now held, the claim itself, the streak it leaves, and when the next claim opens. */
export const coinDaily = object({
    coins: number({ int: true, min: 0 }),
    claimed: number({ int: true, min: 0 }),
    streak: number({ int: true, min: 0 }),
    nextDailyAt: string()
});

/** A pack to buy, by its SKU, and through which store. */
export const coinBuyInput = object({ sku: string({ max: 32 }), store: enumOf(COIN_STORES) });

/** What the device hands the server after a Bazaar purchase: the order this server opened, and Bazaar's token for it. */
export const bazaarVerifyInput = object({ order: string(), purchaseToken: string({ max: 256 }) });

/** What the device hands the server after a Google Play purchase: the order this server opened, and Play's token for it. */
export const googleplayVerifyInput = object({ order: string(), purchaseToken: string({ max: 512 }) });

/**
 * Where the buyer goes next. Myket answers with its own payment page; Bazaar has none, so the
 * answer carries no URL and the device buys through the Bazaar app instead.
 */
export const coinPayment = object({ order: string(), url: string().optional() });

/** An order as its buyer sees it: where it stands, and why it stopped when it did. */
export const coinOrderView = object({
    id: string(),
    sku: string({ max: 32 }),
    store: enumOf(COIN_STORES),
    coins: number({ int: true, min: 1 }),
    bonus: number({ int: true, min: 0 }),
    price: number({ int: true, min: 1 }),
    state: enumOf(COIN_ORDER_STATES),
    failure: string().optional()
});

/** One line of the ledger: what moved, what it left, why, and when. */
const coinLedgerEntry = object({
    id: string(),
    amount: number({ int: true }),
    balance: number({ int: true, min: 0 }),
    reason: enumOf(LEDGER_REASONS),
    at: string(),
    ref: string().optional()
});

/** The ledger, newest first, fifty a page. */
export const coinHistory = object({ entries: array(coinLedgerEntry), cursor: string().optional() });

export const coinHistoryQuery = object({ cursor: string({ max: 80 }).optional() });
