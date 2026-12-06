import type { Infer } from '@azerothjs/schema';

import type { diamondOffer, diamondOrderView, diamondPayInput, diamondPayment, diamondReturn } from './diamonds.schema.ts';

export type DiamondOffer = Infer<typeof diamondOffer>;
export type DiamondPayInput = Infer<typeof diamondPayInput>;
export type DiamondPayment = Infer<typeof diamondPayment>;
export type DiamondReturn = Infer<typeof diamondReturn>;
export type DiamondOrderView = Infer<typeof diamondOrderView>;

/** Buying Diamonds with money: the packs on sale, a payment opened for one, and what became of it. */
export interface DiamondPort
{
    offer(): DiamondOffer;
    pay(me: string, minor: boolean, input: DiamondPayInput): Promise<DiamondPayment>;
    /** `null` when the order is not there, or not the caller's. */
    order(me: string, id: string): Promise<DiamondOrderView | null>;
    settle(me: string, id: string, input: DiamondReturn): Promise<DiamondOrderView | null>;
}
