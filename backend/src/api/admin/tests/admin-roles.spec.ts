import { describe, expect, it } from 'vitest';

import { ABILITIES, GRANTED_ROLES, OWNER_WALLET, STAFF_ROLES, may, ownersOf, outranks, shownOwnersOf, type Ability, type StaffRole } from '../admin.roles.ts';
import { STAFF_REFUSALS, isStaffRefusal } from '../admin.refusals.ts';

const ROLES: (StaffRole | null)[] = [null, ...STAFF_ROLES];

describe('who on the staff may do what', () =>
{
    it('lets each role reach exactly the sections its rank opens', () =>
    {
        const reach = (role: StaffRole | null) => (Object.keys(ABILITIES) as Ability[]).filter((ability) => may(role, ability)).sort();

        expect(reach(null)).toEqual([]);
        expect(reach('moderator')).toEqual(['live', 'overview', 'people', 'reports', 'support']);
        expect(reach('admin')).toEqual(['health', 'live', 'log', 'money', 'notice', 'overview', 'people', 'play', 'reports', 'seasons', 'shop', 'staff', 'support', 'system']);
        expect(reach('co-owner'), 'a co-owner signs for no contract').toEqual(reach('admin'));
        expect(reach('owner')).toEqual(['health', 'live', 'log', 'money', 'notice', 'overview', 'people', 'play', 'reports', 'seasons', 'shop', 'staff', 'support', 'system', 'wallet']);
    });

    it('tells everyone who may open the people pages which accounts are system players, and keeps the system pages and their changes apart', () =>
    {
        // The mark on a person rides on `people` alone; a moderator can tell from the missing wallet anyway.
        expect(STAFF_ROLES.filter((role) => may(role, 'people'))).toEqual(['moderator', 'admin', 'co-owner', 'owner']);
        expect(STAFF_ROLES.filter((role) => may(role, 'system'))).toEqual(['admin', 'co-owner', 'owner']);
        expect(STAFF_ROLES.filter((role) => may(role, 'wallet'))).toEqual(['owner']);
    });

    it('puts the owner above a co-owner, a co-owner above an admin, an admin above a moderator, and every role above somebody who is none', () =>
    {
        const above = ROLES.map((actor) => ROLES.filter((other) => outranks(actor, other)));

        expect(above).toEqual([
            [],
            [null],
            [null, 'moderator'],
            [null, 'moderator', 'admin'],
            [null, 'moderator', 'admin', 'co-owner']
        ]);
    });

    it('never puts a role above itself', () =>
    {
        for (const role of ROLES)
        {
            expect(outranks(role, role), String(role)).toBe(false);
        }
    });

    it('grants in the page only the roles below the owner, whom the server names, and a co-owner only by the owner', () =>
    {
        expect([...GRANTED_ROLES]).toEqual(['moderator', 'admin', 'co-owner']);
        expect(GRANTED_ROLES.every((role) => outranks('owner', role))).toBe(true);
        expect(GRANTED_ROLES.filter((role) => outranks('co-owner', role))).toEqual(['moderator', 'admin']);
    });
});

describe('who the owners are', () =>
{
    const NAMED = '0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc';

    it('is the wallet written into the server, and beside it the one .env names, lowercase and once each', () =>
    {
        expect(ownersOf('')).toEqual([OWNER_WALLET]);
        expect(ownersOf('   ')).toEqual([OWNER_WALLET]);
        expect(ownersOf(` ${ NAMED.toUpperCase().replace('0X', '0x') } `)).toEqual([OWNER_WALLET, NAMED]);
        expect(ownersOf(OWNER_WALLET.toUpperCase().replace('0X', '0x'))).toEqual([OWNER_WALLET]);
    });

    it('shows the staff the one .env names alone, lowercase, and nobody when it names nobody', () =>
    {
        expect(shownOwnersOf('')).toEqual([]);
        expect(shownOwnersOf('   ')).toEqual([]);
        expect(shownOwnersOf(` ${ NAMED.toUpperCase().replace('0X', '0x') } `)).toEqual([NAMED]);
        expect(shownOwnersOf(OWNER_WALLET.toUpperCase().replace('0X', '0x'))).toEqual([OWNER_WALLET]);
    });

    it('writes the server\'s own owner as an address, lowercase', () =>
    {
        expect(OWNER_WALLET).toMatch(/^0x[0-9a-f]{40}$/);
    });
});

describe('what the staff are refused in words', () =>
{
    it('lists each word once with its status, and answers a word it does not have as none', () =>
    {
        expect(STAFF_REFUSALS).toEqual({ 'staff-nobody': 404, 'staff-owner': 409, 'staff-self': 409, 'staff-rank': 409, 'staff-not-suspended': 409, 'staff-match-over': 409, 'staff-in-game': 409, 'staff-seated': 409, 'staff-table-closed': 409, 'staff-table-playing': 409, 'staff-no-notice': 409, 'staff-season-running': 409, 'staff-check-closed': 409, 'staff-shop-one': 422, 'staff-shop-sale': 409, 'staff-look-kept': 409, 'staff-shop-off': 409, 'staff-order-unpaid': 409, 'staff-shop-address': 422, 'staff-shop-amount': 422, 'staff-shop-role': 409, 'staff-shop-paused': 409, 'staff-shop-running': 409, 'staff-shop-revenue': 409, 'staff-shop-refunded': 409, 'staff-shop-refused': 409, 'staff-shop-percent': 422, 'staff-markets-off': 409, 'staff-markets-address': 422, 'staff-markets-role': 409, 'staff-markets-refused': 409, 'staff-rate': 422, 'staff-coins-self': 409, 'staff-coins-amount': 422, 'staff-coins-funds': 409, 'staff-code-taken': 409, 'staff-code-date': 422, 'staff-code-format': 422, 'staff-system-game': 422, 'staff-system-settings': 422 });
        expect(isStaffRefusal('staff-rank')).toBe(true);
        expect(isStaffRefusal('toString')).toBe(false);
        expect(isStaffRefusal('not-found')).toBe(false);
    });
});
