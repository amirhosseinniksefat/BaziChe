import { describe, expect, it } from 'vitest';

import {
    BREAK_DAYS,
    ELIGIBILITIES,
    LADDER_COINS,
    MAX_STAKE_COINS,
    MIN_TABLE_STAKE,
    STAKE_LADDER,
    TABLE_ENTRY_FEE,
    TABLE_PRIZE_MIN,
    TABLE_PRIZE_PER_PLAYER,
    coinOf,
    eligibilityOf,
    houseOf,
    maskOf,
    onLadder,
    fitsVault,
    potOf,
    prizeFor,
    prizeOf,
    prizeShareOf,
    prizeTotalOf,
    seatsOfMask,
    type Standing,
    winnerShareOf
} from '../vault.policy.ts';
import { TABLE_REFUSALS } from '../../tables/tables.refusals.ts';

const adult: Standing = { address: null, minor: false, accepted: true, onBreak: false };

describe('who may play for coins', () =>
{
    it('is an adult who accepted the terms and is not on a break: no wallet is asked for', () =>
    {
        expect(eligibilityOf(adult, { wallet: false })).toBe('yes');
    });

    it('asks the questions in order: age, then the terms, then a break', () =>
    {
        expect(eligibilityOf({ ...adult, minor: true, accepted: false, onBreak: true }, { wallet: false })).toBe('paid-minor');
        expect(eligibilityOf({ ...adult, accepted: false, onBreak: true }, { wallet: false })).toBe('paid-terms');
        expect(eligibilityOf({ ...adult, onBreak: true }, { wallet: false })).toBe('paid-break');
    });

    it('still asks for a wallet where one is the way in, before anything else', () =>
    {
        expect(eligibilityOf({ address: null, minor: true, accepted: false, onBreak: true })).toBe('paid-wallet');
        expect(eligibilityOf({ ...adult, address: '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266' })).toBe('yes');
    });

    it('answers every no with a word the table refuses with', () =>
    {
        for (const word of ELIGIBILITIES.filter((may) => may !== 'yes'))
        {
            expect(Object.hasOwn(TABLE_REFUSALS, word), word).toBe(true);
        }
    });
});

describe('an amount of coins', () =>
{
    it('is a whole number of coins, above nothing, in at most ten digits', () =>
    {
        expect(coinOf('1')).toBe(1);
        expect(coinOf('10000')).toBe(10_000);
        expect(coinOf('9'.repeat(10))).toBe(9_999_999_999);
    });

    it('is nothing for anything else', () =>
    {
        for (const text of ['', '0', '00', '-1', '+1', '1.5', '1e6', '0x10', ' 1', '1 ', 'abc', '9'.repeat(11), '١'])
        {
            expect(coinOf(text), JSON.stringify(text)).toBeNull();
        }
    });
});

describe('the stakes a table may be played for', () =>
{
    it('are the ladder, in coins', () =>
    {
        expect(LADDER_COINS).toEqual([100, 500, 2_000, 10_000, 50_000]);
        expect(STAKE_LADDER).toEqual(['100', '500', '2000', '10000', '50000']);
        expect(MAX_STAKE_COINS).toBe(1_000_000);
        expect(MIN_TABLE_STAKE).toBe(100);
    });

    it('a table is opened with may be any amount from 100 to 1,000,000 coins the vault holds', () =>
    {
        const ceiling = 500_000;

        expect(fitsVault('2500', ceiling), 'off the ladder').toBe(true);
        expect(fitsVault('100', ceiling), 'the least').toBe(true);
        expect(fitsVault('99', ceiling), 'under the least').toBe(false);
        expect(fitsVault('500000', ceiling), 'the ceiling itself').toBe(true);
        expect(fitsVault('500001', ceiling), 'past the vault').toBe(false);
        expect(fitsVault('0', ceiling)).toBe(false);
        expect(fitsVault('-1', ceiling)).toBe(false);
        expect(fitsVault('1.5', ceiling)).toBe(false);
        expect(fitsVault(MAX_STAKE_COINS.toString(), MAX_STAKE_COINS * 4), 'the app\'s most').toBe(true);
        expect(fitsVault((MAX_STAKE_COINS + 1).toString(), MAX_STAKE_COINS * 4), 'past the app\'s most').toBe(false);
    });

    it('are only the ladder, and only up to the vault\'s ceiling', () =>
    {
        const ceiling = 1_000_000;

        expect(onLadder(STAKE_LADDER[0], ceiling)).toBe(true);
        expect(onLadder(STAKE_LADDER[2], ceiling)).toBe(true);
        expect(onLadder(STAKE_LADDER[3], ceiling)).toBe(true);
        expect(onLadder('2000000', ceiling)).toBe(false);
        expect(onLadder('50001', ceiling)).toBe(false);
        expect(onLadder('0500', ceiling)).toBe(false);
        expect(onLadder((MAX_STAKE_COINS + 1).toString(), MAX_STAKE_COINS * 2)).toBe(false);
        expect(onLadder(STAKE_LADDER[3], MAX_STAKE_COINS * 2)).toBe(true);
        expect(onLadder(MAX_STAKE_COINS.toString(), MAX_STAKE_COINS * 2), 'the most is no rung').toBe(false);
    });
});

describe('the pot and what a winner is paid', () =>
{
    it('is the entry times the chairs, half the pot to the winner, the other half to the app (Ludo, 4 players)', () =>
    {
        const entry = TABLE_ENTRY_FEE;
        const pot = potOf(entry, 4);

        expect(entry).toBe(100);
        expect(pot).toBe(400);
        expect(prizeOf(4, TABLE_PRIZE_PER_PLAYER)).toBe(200);
        expect(houseOf(entry, 4, TABLE_PRIZE_PER_PLAYER)).toBe(200);
        expect(prizeShareOf(200, 1)).toBe(200);
        expect(prizeShareOf(200, 2)).toBe(100);
    });

    it('credits the winner 150 on a 100 entry at a 3-player table: 1000 - 100 + 150 = 1050, net +50', () =>
    {
        const entry = 100;
        const seats = 3;
        const balance = 1_000;

        expect(potOf(entry, seats)).toBe(300);
        expect(prizeOf(seats, TABLE_PRIZE_PER_PLAYER)).toBe(150);
        expect(houseOf(entry, seats, TABLE_PRIZE_PER_PLAYER)).toBe(150);
        expect(balance - entry + prizeShareOf(150, 1)).toBe(1_050);
    });

    it('floors the prize at 150, so a 2-player winner still profits (chess and backgammon are always 2 players)', () =>
    {
        const entry = TABLE_ENTRY_FEE;
        const seats = 2;
        const balance = 1_000;

        expect(TABLE_PRIZE_MIN).toBe(150);
        expect(potOf(entry, seats)).toBe(200);
        // Half the pot would be 100 — the floor lifts it to 150; the app keeps 50.
        expect(prizeOf(seats, TABLE_PRIZE_PER_PLAYER)).toBe(150);
        expect(houseOf(entry, seats, TABLE_PRIZE_PER_PLAYER)).toBe(50);
        expect(balance - entry + prizeShareOf(150, 1)).toBe(1_050);
    });

    it('floors each winner at 150 in a 2v2 team win: team prize 300, app keeps 100', () =>
    {
        const entry = TABLE_ENTRY_FEE;
        const seats = 4;
        const winners = 2;
        const balance = 1_000;

        expect(potOf(entry, seats)).toBe(400);
        // The solo prize would be 200; split evenly that is 100 each — the per-winner floor lifts it.
        expect(prizeOf(seats, TABLE_PRIZE_PER_PLAYER)).toBe(200);
        expect(winnerShareOf(seats, winners, TABLE_PRIZE_PER_PLAYER)).toBe(150);
        expect(prizeTotalOf(seats, winners, TABLE_PRIZE_PER_PLAYER)).toBe(300);
        expect(houseOf(entry, seats, TABLE_PRIZE_PER_PLAYER, winners)).toBe(100);
        expect(balance - entry + winnerShareOf(seats, winners, TABLE_PRIZE_PER_PLAYER)).toBe(1_050);
    });

    it('pays the prize per player of the table\'s game, or the table\'s own when one is set', () =>
    {
        expect(TABLE_PRIZE_PER_PLAYER).toBe(50);
        expect(prizeFor('ludo')).toBe(50);
        expect(prizeFor('chess')).toBe(50);
        expect(prizeFor('ludo', 75)).toBe(75);
        expect(prizeFor('unknown-game')).toBe(50);
    });

    it('rounds a share down, so the dust stays with the app and nothing is paid that was not staked', () =>
    {
        expect(prizeShareOf(101, 2)).toBe(50);
        expect(prizeShareOf(101, 2) * 2).toBeLessThanOrEqual(101);
        expect(prizeShareOf(150, 0)).toBe(0);
    });

    it('names its winners by seat in a mask the vault reads', () =>
    {
        expect(maskOf([0])).toBe(1);
        expect(maskOf([1, 3])).toBe(10);
        expect(maskOf([8])).toBe(256);
        expect(seatsOfMask(10)).toEqual([1, 3]);
        expect(seatsOfMask(maskOf([0, 2, 8]))).toEqual([0, 2, 8]);
        expect(seatsOfMask(0)).toEqual([]);
    });
});

describe('the rest of the rules', () =>
{
    it('offers a break of a day, a week or a month', () =>
    {
        expect(BREAK_DAYS).toEqual([1, 7, 30]);
    });
});
