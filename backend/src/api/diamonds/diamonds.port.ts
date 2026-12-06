import type { Diamonds } from './diamonds.payments.ts';
import type { DiamondPort } from './diamonds.types.ts';

/** What createDiamondPort is given by the composition root: the one `createDiamonds` the jobs sweep too. */
export interface DiamondPortDeps
{
    diamonds: Diamonds;
}

/** Buying Diamonds, as the API sees it: the work itself is `diamonds.payments.ts`. */
export function createDiamondPort({ diamonds }: DiamondPortDeps): DiamondPort
{
    return {
        offer: () => diamonds.offer(),
        pay: (me, minor, input) => diamonds.pay(me, minor, input),
        order: (me, id) => diamonds.order(me, id),
        settle: (me, id, input) => diamonds.settle(me, id, input)
    };
}
