import 'reflect-metadata';

import { getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';

import '../../../core/db/entities.ts';
import { COIN_PACKS, discountBonusOf, isDiscountCode, normalizeCode, packOf, totalOf } from '../coins.policy.ts';

const expressionOf = (name: string) => getMetadataArgsStorage().checks.find((one) => one.name === name)?.expression ?? '';

describe('discount codes', () =>
{
    it('stores a code upper-cased and trimmed, whatever the buyer typed', () =>
    {
        expect(normalizeCode('  summer-20 ')).toBe('SUMMER-20');
        expect(normalizeCode('free100')).toBe('FREE100');
        expect(normalizeCode('WELCOME')).toBe('WELCOME');
    });

    it('only takes upper-case letters, digits and dashes, 3 to 32 long', () =>
    {
        expect(isDiscountCode('SUMMER-20')).toBe(true);
        expect(isDiscountCode('summer-20')).toBe(true);
        expect(isDiscountCode('A1-')).toBe(true);
        expect(isDiscountCode('AB')).toBe(false);
        expect(isDiscountCode('')).toBe(false);
        expect(isDiscountCode('SUMMER 20')).toBe(false);
        expect(isDiscountCode('SUMMER_20')).toBe(false);
        expect(isDiscountCode('x'.repeat(33))).toBe(false);
        expect(isDiscountCode('x'.repeat(32))).toBe(true);
    });

    it('pays the discount in coins, on top of the pack’s own bonus', () =>
    {
        const pack = packOf('coins_10000')!;

        expect(discountBonusOf(pack.coins, 20)).toBe(2_000);
        expect(totalOf(pack.coins) + discountBonusOf(pack.coins, 20)).toBe(12_500);
        expect(discountBonusOf(pack.coins, 100)).toBe(10_000);
        expect(totalOf(pack.coins) + discountBonusOf(pack.coins, 100)).toBe(20_500);
        expect(discountBonusOf(pack.coins, 1)).toBe(100);
    });

    it('rounds the extra coins down, so a pack never gives more than it says', () =>
    {
        expect(discountBonusOf(10, 15)).toBe(1);
        expect(discountBonusOf(199, 50)).toBe(99);
    });

    it('gives every pack the same percent, in coins', () =>
    {
        for (const pack of COIN_PACKS)
        {
            expect(discountBonusOf(pack.coins, 50)).toBe(pack.coins / 2);
        }
    });

    it('keeps the code table honest: percent 1 to 100, uses never below zero or above the limit', () =>
    {
        expect(expressionOf('discount_codes_percent_range')).toContain('percent between 1 and 100');
        expect(expressionOf('discount_codes_uses_known')).toContain('used_count >= 0');
        expect(expressionOf('discount_codes_uses_known')).toContain('used_count <= max_uses');
    });
});
