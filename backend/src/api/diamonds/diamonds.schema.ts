import { array, boolean, enumOf, number, object } from '@azerothjs/schema';

import { string } from '../../core/lib/wire.ts';
import { ORDER_STATES, PAY_METHODS } from './diamonds.policy.ts';

const pack = object({ diamonds: number(), bonus: number(), total: number() });

/**
 * One way to pay. `unitPrice` is what a Diamond costs in `currency`, written as the config has it;
 * it is absent, and `ready` false, while the method is not set up on this server.
 */
const method = object({
    id: enumOf(PAY_METHODS),
    ready: boolean(),
    currency: enumOf(['IRR', 'USD']),
    unitPrice: string().optional()
});

export const diamondOffer = object({ packs: array(pack), methods: array(method) });

export const diamondPayInput = object({ diamonds: number({ int: true, min: 1 }), method: enumOf(PAY_METHODS) });

/**
 * What the provider put in the address the buyer came back on, said the same way for both: `ref`
 * is Zarinpal's `Authority` or Zibal's `trackId`, and `ok` whether it called the payment a success
 * (`Status=OK`, `success=1`). Neither is believed: `ok` only decides whether the provider is asked.
 */
export const diamondReturn = object({
    ref: string({ max: 64 }).optional(),
    ok: boolean().optional()
});

/** An order as its buyer sees it: where it stands, and the transfer that credited it once there is one. */
export const diamondOrderView = object({
    id: string(),
    diamonds: number(),
    bonus: number(),
    method: enumOf(PAY_METHODS),
    state: enumOf(ORDER_STATES),
    failure: string().optional(),
    hash: string().optional()
});

/** Where the browser goes next: the provider's own payment page. */
export const diamondPayment = object({ order: string(), url: string() });
