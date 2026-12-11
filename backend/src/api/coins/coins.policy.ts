/**
 * The coin packs on sale, the free coins, and the table stakes. Pure: the browser draws the packs
 * and their prices from these same numbers, so what a page shows is what the server charges.
 *
 * A coin is one whole coin in the database. There is no smaller unit, no token, and no chain:
 * the ledger in `coins.service.ts` is the whole of the money.
 */

/**
 * THE pack prices — the single place they live. PLACEHOLDERS: the user gives the final prices at
 * the end, and changing them is one edit here (plus the same four product prices in each store's
 * panel: Myket, Bazaar, Play). Nothing else in the code holds a pack price — the shop page, the
 * offer endpoint and the purchase flow all read this table, so a price change needs no app update.
 * The packs, smallest first: the SKU every store sells, how many coins it holds, and its price in toman.
 */
export const COIN_PACKS = [
    { sku: 'coins_10000', coins: 10_000, price: 19_000 },
    { sku: 'coins_30000', coins: 30_000, price: 49_000 },
    { sku: 'coins_80000', coins: 80_000, price: 119_000 },
    { sku: 'coins_200000', coins: 200_000, price: 269_000 }
] as const;

export type CoinPackSku = (typeof COIN_PACKS)[number]['sku'];

export type CoinPack = (typeof COIN_PACKS)[number];

/** The stores a pack is sold through, in the order they ship: Myket first, Bazaar second, Google Play third. The SKU is the same on all three: the product id is created once in each panel. */
export const COIN_STORES = ['myket', 'bazaar', 'googleplay'] as const;

export type CoinStore = (typeof COIN_STORES)[number];

export const isCoinStore = (value: string): value is CoinStore => (COIN_STORES as readonly string[]).includes(value);

/** The pack a SKU names, or undefined for a SKU the shop never sold. */
export const packOf = (sku: string): CoinPack | undefined => COIN_PACKS.find((pack) => pack.sku === sku);

export const isPackSku = (value: string): value is CoinPackSku => packOf(value) !== undefined;

/** Every pack gives this much more, in percent, on top of what is paid for. */
export const PACK_BONUS_PERCENT = 5;

/** The free coins a pack adds, rounded down so a pack never gives more than it says. */
export const bonusOf = (coins: number) => Math.floor(coins * PACK_BONUS_PERCENT / 100);

/** Every coin a pack puts in the wallet: what is paid for and the bonus. */
export const totalOf = (coins: number) => coins + bonusOf(coins);

/**
 * A discount code as typed or printed: upper case, letters, digits and dashes, 3 to 32 long.
 * Codes are stored upper-cased and looked up that way, so a code typed in lower case still works.
 */
export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9-]{3,32}$/;

/** A code as the buyer typed it, trimmed and upper-cased: what the server stores and looks up. */
export const normalizeCode = (code: string) => code.trim().toUpperCase();

/** Whether a code as typed could be a real one: the server checks it again before it is used. */
export const isDiscountCode = (code: string) => DISCOUNT_CODE_PATTERN.test(normalizeCode(code));

/**
 * The extra coins a percent adds to a pack. A store charges its fixed panel price for a SKU and
 * takes no price from the server, so the discount is paid in coins, not in toman: the buyer pays
 * the same price and gets this many coins more, on top of the pack's own 5% bonus. At 100% the
 * pack is free instead — no store payment at all — and this is not used.
 */
export const discountBonusOf = (coins: number, percent: number) => Math.floor(coins * percent / 100);

/** The coins a fresh account starts with: enough for a few low tables, and the free tables are always there. */
export const COIN_START = 10_000;

/** The free coins a day's claim gives: flat 200, every claim, no streak — per the user's 2026-12-10 order. The claim itself is gated on a rolling 24 hours in `coins.service.ts`, not on the calendar day. */
export const DAILY_BASE = 200;

/** What each day in a row adds to the claim: nothing — the daily claim is flat. */
export const DAILY_STEP = 0;

/** The most a day's claim gives: the flat 200, reached on the first claim already. */
export const DAILY_MAX = 200;

/** A streak past this many days pays the cap and stays there. */
export const STREAK_DAYS = 7;

/** What a claim on the `streak`th day in a row gives. */
export const dailyFor = (streak: number) => Math.min(DAILY_BASE + DAILY_STEP * Math.max(0, streak - 1), DAILY_MAX);

/** The table entries, in coins: the single paid rung — flat 100, per the user's 2026-12-10 order (free tables removed entirely; every table costs 100). */
export const ENTRY_LADDER = [100] as const;

export const isEntry = (value: number): boolean => (ENTRY_LADDER as readonly number[]).includes(value);

/**
 * The table economy — PLACEHOLDERS: the user gives the final numbers at the end. One edit here
 * changes every table; a game's own row in GAME_PRIZE_PER_PLAYER changes one game; a table's own
 * entry is its stake, set when the table is opened.
 *
 * Every player pays the entry to sit down; the winner's prize is half the pot, with a floor:
 * the prize per player times the seats, but never less than TABLE_PRIZE_MIN. The other half
 * stays with the app. Worked examples (entry 100): 2 players → pot 200 → winner 150, app 50;
 * 3 players → pot 300 → winner 150, app 150 (balance 1000 − 100 + 150 = 1050, net +50);
 * 4 players (Ludo) → pot 400 → winner 200, app 200.
 *
 * SETTLED by the user 2026-12-07 ~11:24 (half the pot, minimum 150): this replaces the open
 * prize-scaling question — the prize is NOT always 150 and NOT bare 50 × players; it is
 * max(150, 50 × players). The floor is what keeps the 2-player games (chess, backgammon, which
 * are always 2 players) worth playing for coins: without it the 2-player winner would break even.
 *
 * This REPLACES the earlier 5%-fee idea (2026-12-07 ~11:17): there is no percentage fee any more.
 *
 * TEAM GAMES — SETTLED by the user 2026-12-07 ~11:25: the floor applies PER WINNER, not per
 * prize. In a 2v2 (Hokm, Ludo 2v2 — 4 players) the solo prize would be 200 and splitting it
 * evenly would pay each winner 100 — net zero, the same break-even the floor was added to
 * avoid. So each winner's share is floored at 150: team prize 300 total (150 per winner,
 * net +50 each), app keeps 100 (pot 400 − 300). `winnerShareOf` / `prizeTotalOf` below carry
 * this; `settle` pays the share to each winner.
 */
export const TABLE_ENTRY_FEE = 100;

/** The prize each player at a table contributes to the winner's prize: half the entry. */
export const TABLE_PRIZE_PER_PLAYER = 50;

/** The least a winner is ever paid: the floor under the prize, so a 2-player winner still profits. */
export const TABLE_PRIZE_MIN = 150;

/** The prize per player each game pays, until the staff set another: uniform now, one row per game. */
export const GAME_PRIZE_PER_PLAYER: Record<string, number> = {
    ludo: 50,
    hokm: 50,
    poker: 50,
    backgammon: 50,
    chess: 50
};

/** The prize per player a table of `game` pays: the table's own, else the game's, else the table's. */
export function prizeFor(game: string, override?: number)
{
    return override ?? GAME_PRIZE_PER_PLAYER[game] ?? TABLE_PRIZE_PER_PLAYER;
}

/** A pot: every seat's entry, added up. */
export const potOf = (entry: number, seats: number) => entry * seats;

/** The winner's prize at a table of `seats` with ONE winner: the prize per player, times the seats — but never less than the floor, so a 2-player winner still profits. */
export const prizeOf = (seats: number, prizePerPlayer: number = TABLE_PRIZE_PER_PLAYER) =>
    Math.max(TABLE_PRIZE_MIN, prizePerPlayer * seats);

/** What stays with the app: the pot less the prize. It reaches no account. `winners` is 1 for a solo win; a team win keeps less (see `prizeTotalOf`). */
export const houseOf = (entry: number, seats: number, prizePerPlayer: number = TABLE_PRIZE_PER_PLAYER, winners: number = 1) =>
    potOf(entry, seats) - prizeTotalOf(seats, winners, prizePerPlayer);

/** What each winner is paid of a prize, shared evenly and rounded down; the dust stays with the app. */
export const prizeShareOf = (prize: number, winners: number) =>
    winners > 0 ? Math.floor(prize / winners) : 0;

/**
 * Each winner's share at a table of `seats` with `winners` winners: the solo prize split
 * evenly — but never less than the floor per winner, so a team winner still profits. Solo: the
 * whole prize. Team (2 winners, 4 players): 200 split is 100 each → floored to 150 each.
 */
export const winnerShareOf = (seats: number, winners: number, prizePerPlayer: number = TABLE_PRIZE_PER_PLAYER) =>
    winners > 0 ? Math.max(TABLE_PRIZE_MIN, prizeShareOf(prizeOf(seats, prizePerPlayer), winners)) : 0;

/** The total prize paid out: each winner's share, times the winners. Solo it is the prize; a 2v2 team win pays 300. */
export const prizeTotalOf = (seats: number, winners: number, prizePerPlayer: number = TABLE_PRIZE_PER_PLAYER) =>
    winnerShareOf(seats, winners, prizePerPlayer) * Math.max(0, winners);

/** A coin order's states: opened at Myket, paid, credited to the balance, or given up. */
export const COIN_ORDER_STATES = ['open', 'paid', 'credited', 'failed'] as const;

export type CoinOrderState = (typeof COIN_ORDER_STATES)[number];

/** Why a ledger row moved coins: the only words a row may carry. */
export const LEDGER_REASONS = ['signup', 'daily', 'pack', 'table-entry', 'table-win', 'table-refund', 'shop', 'shop-refund', 'gift', 'grant', 'admin'] as const;

export type LedgerReason = (typeof LEDGER_REASONS)[number];

/** An order a buyer has not come back from is given up on after this long. */
export const OPEN_FOR_MS = 60 * 60_000;

/** How many orders one pass looks at, at most, of each kind. */
export const PASS_ROWS = 20;

/** The calendar the daily claim keeps: one claim per day in Tehran. */
const TEHRAN = 'Asia/Tehran';

/** The day `date` falls on in Tehran, as `YYYY-MM-DD`. */
export const dayOf = (date: Date): string =>
    new Intl.DateTimeFormat('en-CA', { timeZone: TEHRAN, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

/** The day before `day` (`YYYY-MM-DD`): through noon UTC, so Tehran never borrows the wrong day. */
export const previousDay = (day: string): string =>
{
    const [year, month, date] = day.split('-').map(Number);
    const at = new Date(Date.UTC(year, month - 1, date, 12));

    at.setUTCDate(at.getUTCDate() - 1);

    return dayOf(at);
};
