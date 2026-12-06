import { feature } from '@azerothjs/http/api';

import type { SessionGuard } from '../../core/http/auth.ts';
import { onlyAdmin } from '../../core/http/found.ts';
import { diamondOffer, diamondOrderView, diamondPayInput, diamondPayment, diamondReturn } from './diamonds.schema.ts';
import type { DiamondPort } from './diamonds.types.ts';

/**
 * Buying Diamonds: the packs and the ways to pay, a payment opened for the one picked, and what
 * became of it.
 */
export function diamondsRoutes(ports: { diamonds: DiamondPort }, session: SessionGuard)
{
    return {
        diamonds: feature('/diamonds', [session], (routes) => ({
            offer: routes.get('/', { output: diamondOffer }, () => ports.diamonds.offer()),
            pay: routes.post('/payments', { input: diamondPayInput, output: diamondPayment },
                (ctx) => ports.diamonds.pay(ctx.principal.userId, ctx.principal.isMinor, ctx.input)),
            order: routes.get('/payments/:id', { output: diamondOrderView },
                async (ctx) => onlyAdmin(await ports.diamonds.order(ctx.principal.userId, ctx.params.id))),
            settle: routes.post('/payments/:id/return', { input: diamondReturn, output: diamondOrderView },
                async (ctx) => onlyAdmin(await ports.diamonds.settle(ctx.principal.userId, ctx.params.id, ctx.input)))
        }))
    };
}
