import type { Infer } from '@azerothjs/schema';

import type { coinBalance, coinDaily, coinHistory, coinOffer, coinBuyInput, coinOrderView, coinPayment, coinPreview, coinPreviewInput, bazaarVerifyInput, googleplayVerifyInput } from './coins.schema.ts';

export type CoinOffer = Infer<typeof coinOffer>;
export type CoinBalance = Infer<typeof coinBalance>;
export type CoinDaily = Infer<typeof coinDaily>;
export type CoinBuyInput = Infer<typeof coinBuyInput>;
export type CoinPayment = Infer<typeof coinPayment>;
export type CoinPreviewInput = Infer<typeof coinPreviewInput>;
export type CoinPreview = Infer<typeof coinPreview>;
export type BazaarVerifyInput = Infer<typeof bazaarVerifyInput>;
export type GooglePlayVerifyInput = Infer<typeof googleplayVerifyInput>;
export type CoinOrderView = Infer<typeof coinOrderView>;
export type CoinHistory = Infer<typeof coinHistory>;

/** Buying coins with money, and the free coins: the packs on sale, a balance, a daily claim, and what became of a purchase. */
export interface CoinPort
{
    offer(): CoinOffer;
    balance(me: string): Promise<CoinBalance>;
    claimDaily(me: string): Promise<CoinDaily>;
    history(me: string, cursor: string | null): Promise<CoinHistory>;
    buy(me: string, minor: boolean, input: CoinBuyInput): Promise<CoinPayment>;
    /** What a code does to a pack, before anything is bought and no use taken. */
    preview(me: string, input: CoinPreviewInput): Promise<CoinPreview>;
    /** `null` when the order is not there, or not the caller's. */
    order(me: string, id: string): Promise<CoinOrderView | null>;
    /**
     * Verifies a Bazaar purchase the buyer's device just made, and credits it to the buyer.
     * The order must be the caller's own; a token for somebody else's order credits nothing.
     */
    verifyBazaar(me: string, input: BazaarVerifyInput): Promise<CoinOrderView>;
    /**
     * Verifies a Google Play purchase the buyer's device just made, and credits it to the buyer.
     * Play carries no developer payload, so the binding rests on the order being the caller's own
     * and the token being unique: one token can credit exactly one order.
     */
    verifyGooglePlay(me: string, input: GooglePlayVerifyInput): Promise<CoinOrderView>;

    /**
     * Handles Myket's callback form after a web purchase: verifies the signed invoice with
     * Myket before a coin moves. No session — the browser comes from Myket's page, so the
     * raw route in `app.ts` calls this through the port.
     */
    handleCallback(form: { status?: string; invoice?: string; signature?: string }): Promise<{ order: string | null; result: string }>;
}
