import { describe, expect, it } from 'vitest';

import { BUNDLES, LOOKS } from '../shop.catalogue.ts';
import { isRepricePercent, movedBy, repriced, type Priced } from '../shop.reprice.ts';

/**
 * Every price in the shop moved by one percentage: each look to a whole coin and never under one,
 * each bundle priced again from its looks, a running sale moved with its look, and two changes in a
 * row compounding as the owner would see them.
 */

const shop = () => new Map<string, Priced>([...LOOKS, ...BUNDLES].map((item) => [item.id, { price: item.price, sale: null }]));

describe('every price moved at once', () =>
{
    it('moves a look by the percentage, to the nearest whole coin, never under one', () =>
    {
        expect(movedBy(5, 20)).toBe(6);
        expect(movedBy(12, 20)).toBe(14);
        expect(movedBy(25, -10)).toBe(23);
        expect(movedBy(5, -90)).toBe(1);
        expect(movedBy(100, 500)).toBe(600);
    });

    it('prices every bundle again from its looks\' new prices, 30% under their sum, in whole coins', () =>
    {
        const next = repriced(shop(), 20);

        for (const bundle of BUNDLES)
        {
            const whole = bundle.looks.reduce((sum, look) => sum + next.get(look)!.price, 0);

            expect(next.get(bundle.id)!.price, bundle.id).toBe(Math.floor(whole * 7_000 / 10_000));
        }
        expect(next.size).toBe(LOOKS.length + BUNDLES.length);
    });

    it('compounds two changes as the owner sees them: up a fifth then down a tenth is up about 8%', () =>
    {
        const once = repriced(shop(), 20);
        const twice = repriced(once, -10);

        expect(twice.get('dice.shiraz')!.price).toBe(movedBy(movedBy(LOOKS.find((look) => look.id === 'dice.shiraz')!.price, 20), -10));
    });

    it('moves a running sale with its look, and ends one rounding left no cheaper than the look', () =>
    {
        const items = new Map<string, Priced>([['dice.shiraz', { price: 25, sale: 20 }], ['back.neon', { price: 2, sale: 1 }]]);
        const next = repriced(items, 20);

        expect(next.get('dice.shiraz')).toEqual({ price: 30, sale: 24 });
        expect(repriced(new Map([['back.neon', { price: 1, sale: 0 }]]), -50).get('back.neon'), 'a sale no cheaper than its look').toEqual({ price: 1, sale: null });
    });

    it('takes a whole percentage from -90 to +500 that moves something', () =>
    {
        expect([20, -10, -90, 500].every(isRepricePercent)).toBe(true);
        expect([0, -91, 501, 2.5, Number.NaN].some(isRepricePercent)).toBe(false);
    });
});
