import { object, enumOf, number, union, literal, array, boolean, record } from '@azerothjs/schema';
import { said, SAYS_SOMETHING, string } from '../../core/lib/wire.ts';
import { ESCROW_STATES } from '../vault/vault.contract.ts';
import { GRANTED_ROLES, ACTION_KINDS, STAFF_ROLES, PEOPLE_LISTS, SUSPEND_DAYS, SUSPEND_CATEGORIES, REPORT_STATUSES, CLEAR_PARTS, REPORT_OUTCOMES, REPORT_LISTS, NOTICE_MAX, NOTICE_HOURS, SEASON_NAME_MOST, STUCK_KINDS, MATCH_LISTS, SALE_HOURS } from './admin.roles.ts';
import { reportCategory } from '../friends/friends.contract.ts';
import { ORDER_STATES, OWNED_VIA, SHOP_ITEM_STATUSES } from '../shop/shop.contract.ts';
import { gameStatus } from '../games/games.contract.ts';
import { CHECK_LISTS } from '../reconcile/reconcile.contract.ts';
import { POOL_MOST, POOL_LEAST, WAIT_MOST, WAIT_LEAST } from '../system/system.contract.ts';
import { QUEUES, WORKERS } from '../../core/ops/measures.ts';
import { SKILLS } from '../../engines/ai/skills.ts';
import { SHOP_COLLECTIONS } from '../shop/shop.contract.ts';
import { ALERT_KINDS, ALERT_LEVELS, FAMILIES } from '../../core/ops/measures.ts';
import { matchHistoryEntry } from '../profile/profile.contract.ts';
import { vaultGame } from '../vault/vault.contract.ts';
import { CHECK_FAMILIES, CHECK_KINDS, CHECK_RESOLUTIONS } from '../reconcile/reconcile.contract.ts';
import { tableMode, tablePrivacy } from '../tables/tables.contract.ts';

const adminEscrow = object({
    id: string(),
    game: string(),
    state: enumOf(ESCROW_STATES),
    amount: string(),
    seats: number(),
    since: string(),
    table: string(),
    match: string().optional(),
    error: string().optional(),
    openTx: string().optional(),
    closeTx: string().optional()
});

export const adminVault = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        vault: string(),
        chainId: number(),
        fee: number(),
        minFee: number(),
        maxFee: number(),

        /** Every game with the fee it is played at, and whether that is a fee of its own. */
        games: array(object({ game: string(), fee: number(), own: boolean() })),
        maxStake: string(),
        reclaimAfter: number(),
        paused: boolean(),
        held: string(),
        free: string(),
        locked: string(),
        fees: string(),
        solvent: boolean(),
        referee: object({
            address: string(),
            gas: string(),
            games: string().optional(),
            low: boolean(),
            allowed: boolean(),

            /** Who the vault names as its referee, which is this server's key only while `allowed`. */
            named: string()
        }),
        roles: object({ admin: boolean(), pauser: boolean() }),
        playing: number(),
        states: array(object({ state: enumOf(ESCROW_STATES), count: number() })),
        stuck: array(adminEscrow)
    })
]);

export const adminFeeInput = object({ bps: number({ int: true, min: 0, max: 10_000 }) });

export const adminGameFeeInput = object({ game: string({ min: 1, max: 32 }), bps: number({ int: true, min: 0, max: 10_000 }) });

export const adminRefereeInput = object({ address: string({ max: 64 }) });

export const staffMember = object({
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    role: enumOf(STAFF_ROLES),
    grantedBy: string().optional(),
    grantedAt: string().optional()
});

export const staffList = object({ owners: array(staffMember), members: array(staffMember) });

export const staffInput = object({
    handle: string({ min: 1, max: 42 }),
    role: enumOf([...GRANTED_ROLES, 'none']),
    reason: said()
});

export const staffLogQuery = object({
    cursor: string({ max: 80 }).optional(),
    staff: string({ max: 32 }).optional(),
    person: string({ max: 32 }).optional(),
    kind: enumOf(ACTION_KINDS).optional()
});

export const staffLogRow = object({
    id: string(),
    at: string(),
    staff: string().optional(),
    staffRole: enumOf(STAFF_ROLES).optional(),
    kind: enumOf(ACTION_KINDS),
    person: string().optional(),
    reason: string(),
    details: record(string())
});

export const staffLog = object({ rows: array(staffLogRow), cursor: string().optional() });

export const adminPauseInput = object({ paused: boolean() });

/** The shop's money as the reader's wallet holds its roles: the contract's books, this server's seller, and what waits for a person. */
export const adminShopMoney = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        shop: string(),
        chainId: number(),
        revenue: string(),
        owed: string(),
        held: string(),
        solvent: boolean(),
        paused: boolean(),

        /** This server's quote key, whether it holds the seller role, and the seller the contract names. */
        seller: object({ address: string(), allowed: boolean(), named: string() }),
        roles: object({ owner: boolean(), pauser: boolean() }),
        undelivered: number(),
        refunding: number()
    })
]);

/** Who operates the markets: this server's key, whether it holds the operator's role, the operator the contract names, and whether the reader's wallet owns the contract. */
export const adminMarkets = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        markets: string(),
        chainId: number(),
        operator: object({ address: string(), allowed: boolean(), named: string() }),
        owner: boolean()
    })
]);

export const adminShopRefundInput = object({ reason: said() });

export const adminPeopleQuery = object({
    q: string({ max: 80 }).optional(),
    list: enumOf(PEOPLE_LISTS).optional(),
    cursor: string({ max: 80 }).optional()
});

export const adminFace = {
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    address: string().optional(),
    createdAt: string(),
    minor: boolean(),
    suspended: boolean(),
    staff: enumOf(STAFF_ROLES).optional(),
    reports: number(),
    /** A system player, said only to a viewer holding `system`. */
    system: literal(true).optional()
};

export const adminPeople = object({ rows: array(object(adminFace)), cursor: string().optional() });

/** A look the person owns, as the staff read it: how it came, from whom when a friend gave it, when, and whether they wear it. */
export const adminLook = object({ item: string(), via: enumOf(OWNED_VIA), from: string().optional(), at: string(), worn: boolean() });

export const adminNoteInput = object({ text: said() });

export const adminSuspendInput = object({
    days: union(SUSPEND_DAYS.map((days) => literal(days))).optional(),
    category: enumOf(SUSPEND_CATEGORIES),
    reason: said()
});

export const adminLiftInput = object({ reason: said() });

export const adminClearInput = object({ part: enumOf(CLEAR_PARTS), reason: said() });

export const adminSignOutInput = object({ reason: said() });

export const adminGiveInput = object({ item: string({ max: 40 }), reason: said() });

export const adminTakeInput = object({ reason: said() });

export const adminMinorInput = object({ minor: boolean(), reason: said() });

export const adminHistoryQuery = object({ cursor: string({ max: 80 }).optional() });

/** A person as the staff's lists draw one: the face, and their role on the staff while they hold one. */
const staffFaceFields = { handle: string(), displayName: string(), hue: number(), avatar: string().optional(), staff: enumOf(STAFF_ROLES).optional() };

export const staffFace = object(staffFaceFields);

export const adminReportFields = {
    id: string(),
    category: reportCategory,
    status: enumOf(REPORT_STATUSES),
    at: string(),
    disclosed: boolean(),
    by: staffFace,
    about: staffFace
};

export const adminReportRow = object(adminReportFields);

export const adminReports = object({ rows: array(adminReportRow), cursor: string().optional(), waiting: number() });

export const adminReport = object({
    ...adminReportFields,
    message: string().optional(),
    /** What the reporter wrote in their own words, when they wrote anything. */
    details: string().optional(),
    together: array(object({ id: string(), game: string(), at: string(), live: boolean(), by: string().optional(), about: string().optional() })),
    history: array(staffLogRow)
});

export const adminReportsQuery = object({ status: enumOf(REPORT_LISTS).optional(), cursor: string({ max: 80 }).optional() });

export const adminReviewInput = object({ outcome: enumOf(REPORT_OUTCOMES), reason: said() });

export const reportsWaiting = object({ count: number() });

export const adminGameRow = object({ game: string(), status: gameStatus, matches: number(), tables: number() });

export const adminPlay = object({
    games: array(adminGameRow),
    stuck: number()
});

/** An alert standing, named to a role that opens its section (`ops/measures.ts`): what crossed, about what, its value, its limit and since when. */
const standingAlert = object({
    alert: enumOf(ALERT_KINDS),
    about: string().optional(),
    level: enumOf(ALERT_LEVELS),
    value: number(),
    limit: number(),
    since: string()
});

/** How many wait, and the seconds the oldest has waited; no age for nothing waiting. */
const waitingFor = { count: number(), oldest: number().optional() };

/** The server's own measures over the last hour, and what the latest sample of the database read. */
const serverWatch = object({
    opened: number(),
    closed: record(number()),
    refused: record(number()),
    deepest: number(),
    waiting: number(),
    delivery: object({ frames: number(), p50: number(), p95: number(), p99: number() }).optional(),
    families: array(object({ family: enumOf(FAMILIES), requests: number(), failed: number() })),
    queues: array(object({ queue: enumOf(QUEUES), ...waitingFor })),
    moves: record(number()),
    sampledAt: string().optional()
});

/** The money on its way, as the monitor holds it; what this server does not run is absent. */
const payoutsWatch = object({
    stuck: number().optional(),
    markets: object(waitingFor).optional(),
    failedLocks: number(),
    failing: array(object({ worker: enumOf(WORKERS), count: number(), oldest: number() })),
    reachable: boolean(),
    checks: object({ open: number(), oldest: number().optional() }).optional()
});

export const adminOverview = object({
    at: string(),
    people: object({ total: number(), day: number(), week: number(), active: number(), suspended: number(), minors: number() }),
    online: number(),
    games: array(adminGameRow),
    stuck: number(),
    reports: number(),
    money: object({ playing: number(), inPlay: string(), stuck: number() }).optional(),

    /** What paid orders not refunded came to, in wei, over the last day, the week and in all, and how many delivered nothing, for a role that opens Money where the shop runs. */
    shop: object({ day: string(), week: string(), all: string(), undelivered: number() }).optional(),

    /** The disagreements with NuraChain still open, for a role that opens Money where this server checks any. */
    checks: number().optional(),

    /** The alerts standing that the reader's role opens: the server's to `health`, the money's to `money`. */
    alerts: array(standingAlert),
    health: object({
        uptime: number(),
        rss: number(),
        heap: number(),
        loop: object({ busy: number(), stall: number() }),
        pool: object({ total: number(), idle: number(), waiting: number() }),
        sockets: number(),
        requests: number(),
        failed: number(),
        failures: array(object({ at: string(), method: string(), path: string(), status: number() })),
        watch: serverWatch.optional()
    }).optional(),
    payouts: payoutsWatch.optional()
});

export const adminPerson = object({
    ...adminFace,
    bio: string(),
    lastSeenAt: string().optional(),
    strangers: boolean(),
    shown: boolean(),
    wallets: array(string()),
    filed: number(),
    sessions: array(object({
        browser: string().optional(),
        system: string().optional(),
        openedAt: string(),
        usedAt: string().optional(),
        device: boolean()
    })),
    devices: array(object({
        label: string(),
        browser: string().optional(),
        system: string().optional(),
        attested: string(),
        createdAt: string(),
        seenAt: string().optional(),
        revoked: boolean()
    })),
    reportsAbout: array(object({
        id: string(),
        against: boolean(),
        other: string(),
        category: string(),
        status: enumOf(REPORT_STATUSES),
        at: string()
    })),
    paid: object({ acceptedAt: string().optional(), breakUntil: string().optional() }),
    suspension: object({ category: enumOf(SUSPEND_CATEGORIES), until: string().optional(), since: string() }).optional(),
    history: array(staffLogRow),
    historyCursor: string().optional(),
    games: array(matchHistoryEntry),
    paidGames: array(vaultGame),
    looks: array(adminLook)
});

export const adminChecksQuery = object({ list: enumOf(CHECK_LISTS).optional(), cursor: string({ max: 80 }).optional() });

/**
 * One disagreement between a money record and what NuraChain holds for it. `db` and `chain` are
 * what each side said when it was last seen, `about` what the page says about the record, each a
 * few words the admin translates (`api/reconcile/`).
 */
export const adminCheck = object({
    id: string(),
    family: enumOf(CHECK_FAMILIES),
    record: string(),
    kind: enumOf(CHECK_KINDS),
    db: record(string()),
    chain: record(string()),
    about: record(string()),
    firstSeen: string(),
    lastSeen: string(),
    resolvedAt: string().optional(),
    resolution: enumOf(CHECK_RESOLUTIONS).optional(),
    staff: string().optional(),
    reason: string().optional()
});

export const adminChecks = object({
    rows: array(adminCheck),
    cursor: string().optional(),
    open: number(),

    /** The families this server checks: the ones whose contract it keeps. */
    watching: array(enumOf(CHECK_FAMILIES)),

    /** When this server last finished a pass, while it has finished one. */
    checkedAt: string().optional()
});

export const adminCheckClose = object({ reason: said() });

export const adminCheckClosed = object({ check: adminCheck, open: number() });

export const adminGameInput = object({ on: boolean(), reason: said() });

export const adminVoidInput = object({ reason: said() });

export const adminCloseInput = object({ reason: said() });

/** NURA per dollar in wei; with no `usd` the shortcuts are turned off. */
export const adminRateInput = object({ usd: string({ max: 40 }).optional(), reason: said() });

export const adminRate = object({ usd: string().optional() });

/** Coins moved for a person by hand: who, how many either way, and why. */
export const adminCoinsAdjustInput = object({
    handle: string({ trim: true, max: 40 }),
    amount: number({ int: true, min: -1_000_000, max: 1_000_000 }),
    reason: said()
});

/** What an adjustment leaves: the person and the coins they hold now. */
export const adminCoinsAdjust = object({ handle: string(), coins: number({ int: true, min: 0 }) });

/** One discount code as the staff read it: its percent, its limits, how often it was used, and whether it works. */
export const adminDiscountCode = object({
    id: string(),
    code: string({ max: 32 }),
    percent: number({ int: true, min: 1, max: 100 }),
    maxUses: number({ int: true, min: 1 }).optional(),
    used: number({ int: true, min: 0 }),
    expiresAt: string().optional(),
    active: boolean(),
    createdAt: string()
});

/** The codes, newest first. */
export const adminDiscountCodes = object({ codes: array(adminDiscountCode) });

/** A code to make: its name, its percent, and its limits. No expiry and no limit mean it works until switched off. */
export const adminDiscountCodeInput = object({
    code: string({ trim: true, max: 32 }),
    percent: number({ int: true, min: 1, max: 100 }),
    maxUses: number({ int: true, min: 1 }).optional(),
    expiresAt: string({ max: 64 }).optional(),
    reason: said()
});

/** Switching a code on or off. */
export const adminDiscountCodeSetInput = object({ active: boolean(), reason: said() });

export const noticeLine = () => string({ trim: true, min: 3, max: NOTICE_MAX, pattern: SAYS_SOMETHING });

export const adminNotice = object({
    notice: object({ id: string(), en: string(), fa: string(), until: string(), at: string(), by: string().optional() }).optional()
});

export const adminNoticeInput = object({
    en: noticeLine(),
    fa: noticeLine(),
    hours: union(NOTICE_HOURS.map((hours) => literal(hours))),
    reason: said()
});

export const adminNoticeEnd = object({ id: string({ max: 36 }), reason: said() });

/** One season as the staff read it: its number, name and window, who started it and how many ratings it pulled back. */
export const seasonView = object({
    number: number(),
    name: string(),
    startedAt: string(),
    endsAt: string(),
    ratingsReset: number(),
    by: string().optional()
});

/** Every season, newest first, with the running one beside them when there is one, and how long one lasts. */
export const adminSeasons = object({
    days: number(),
    current: seasonView.optional(),
    seasons: array(seasonView)
});

export const adminSeasonStart = object({ name: string({ trim: true, max: SEASON_NAME_MOST }), reason: said() });

export const systemSkill = enumOf(SKILLS);

/** System players as the staff run them: the setting, per game what they are doing now, the pool, and what the AI runtime counted since the start. */
export const adminSystem = object({
    on: boolean(),
    wait: number(),
    skill: systemSkill,
    most: number(),
    games: array(object({
        game: string(),
        on: boolean(),
        seated: number(),
        playing: number(),
        live: number(),
        today: number(),

        /** The strategy live for the game: its agent, its version, and whether it plays from the whole state or from its seat's view. Absent when no agent plays it. */
        strategy: object({ agent: string(), version: number(), sees: enumOf(['open', 'hidden']) }).optional()
    })),
    pool: object({ size: number(), retired: number() }),
    ai: object({
        decisions: number(),
        averageMs: number(),
        worstMs: number(),
        fallbacks: number(),
        errors: array(object({ at: string(), game: string(), matchId: string(), message: string() }))
    })
});

export const adminSystemSwitch = object({ on: boolean(), reason: said() });

/** Games switched on or off by id; a game left out keeps what it had. */
export const adminSystemGames = object({ games: record(boolean()), reason: said() });

export const adminSystemSettings = object({
    wait: number({ int: true, min: WAIT_LEAST, max: WAIT_MOST }),
    skill: systemSkill,
    most: number({ int: true, min: POOL_LEAST, max: POOL_MOST }),
    reason: said()
});

export const adminSystemPlayersQuery = object({ cursor: string({ max: 80 }).optional() });

export const adminSystemRetire = object({ reason: said() });

/** One system player: who it is, how it plays, its games, where it sits or plays now, and whether it is retired. */
export const adminSystemPlayer = object({
    handle: string(),
    displayName: string(),
    hue: number(),
    skill: systemSkill,
    style: number(),
    played: number(),
    at: object({ table: string(), game: string(), playing: boolean() }).optional(),
    retired: boolean(),
    retiredAt: string().optional(),
    createdAt: string()
});

export const adminSystemPlayers = object({ rows: array(adminSystemPlayer), cursor: string().optional() });

export const playFace = object({ handle: string(), displayName: string(), hue: number(), avatar: string().optional() });

export const playSeat = object({ seat: number(), handle: string(), displayName: string(), hue: number(), avatar: string().optional(), staff: enumOf(STAFF_ROLES).optional() });

export const adminMatchRow = object({
    id: string(),
    game: string(),
    code: string(),
    mode: tableMode,
    startedAt: string(),
    deadline: string().optional(),
    stake: string().optional(),
    players: array(playSeat),
    stuck: object({ since: string(), kind: enumOf(STUCK_KINDS) }).optional()
});

export const adminMatches = object({ rows: array(adminMatchRow), cursor: string().optional() });

export const adminMatchesQuery = object({ list: enumOf(MATCH_LISTS).optional(), game: string({ max: 32 }).optional(), cursor: string({ max: 80 }).optional() });

export const adminTableRow = object({
    id: string(),
    code: string(),
    game: string(),
    mode: tableMode,
    privacy: tablePrivacy,
    seats: number(),
    taken: number(),
    host: playFace.optional(),
    people: array(playSeat),
    at: string(),
    quick: boolean(),
    stake: string().optional()
});

export const adminTables = object({ rows: array(adminTableRow), cursor: string().optional() });

export const adminTablesQuery = object({ game: string({ max: 32 }).optional(), cursor: string({ max: 80 }).optional() });

/** A look or a bundle as the staff run it: its price and the catalogue's own, its sale while one runs, its status and how many were sold. */
const adminShopItem = object({
    id: string(),
    price: number({ int: true, min: 1 }),
    listed: number({ int: true, min: 1 }),
    sale: object({ price: number({ int: true, min: 1 }), until: string() }).optional(),
    status: enumOf(SHOP_ITEM_STATUSES),
    sold: number()
});

/** The shop as the staff run it: the featured collection, and every look and bundle in the catalogue's order. */
export const adminShop = object({ featured: enumOf(SHOP_COLLECTIONS), items: array(adminShopItem) });

/** One change to a look or a bundle, with its reason: its price, a sale for a time or none, or its status. */
export const adminShopItemInput = object({
    price: number({ int: true, min: 1 }).optional(),
    sale: union([object({ price: number({ int: true, min: 1 }), hours: union(SALE_HOURS.map((hours) => literal(hours))) }), literal(false)]).optional(),
    status: enumOf(SHOP_ITEM_STATUSES).optional(),
    reason: said()
});

export const adminShopFeatureInput = object({ collection: enumOf(SHOP_COLLECTIONS), reason: said() });

/** Every price moved by one whole percentage, up or down, with the reason (`api/shop/shop.reprice.ts`). */
export const adminShopRepriceInput = object({ percent: number({ int: true }), reason: said() });

export const adminShopOrdersQuery = object({
    state: enumOf(ORDER_STATES).optional(),

    /** `no` keeps the paid orders that delivered nothing. */
    delivered: enumOf(['no']).optional(),
    item: string({ max: 40 }).optional(),
    person: string({ max: 40 }).optional(),
    cursor: string({ max: 80 }).optional()
});

/** An order as the staff read it: what, who paid, for whom when it was a gift, its price in coins, and where it stands. */
const adminShopOrder = object({
    id: string(),
    item: string(),
    price: number({ int: true, min: 1 }),
    state: enumOf(ORDER_STATES),
    buyer: playFace,
    for: playFace.optional(),
    at: string(),
    paidAt: string().optional(),
    delivered: boolean().optional(),
    failure: string().optional(),

    /** When the owner last asked to refund it, while the order worker still watches for the refund. */
    refundAsked: string().optional()
});

/** The orders a page at a time. */
export const adminShopOrders = object({ rows: array(adminShopOrder), cursor: string().optional() });

export const adminLiveRow = object({
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    staff: enumOf(STAFF_ROLES).optional(),
    state: enumOf(['online', 'away']),
    since: string(),
    tables: array(object({ code: string(), game: string(), mode: tableMode, playing: boolean() })),
    call: object({ code: string(), game: string() }).optional()
});

export const adminLive = object({ total: number(), rows: array(adminLiveRow), cursor: string().optional() });

export const adminLiveQuery = object({ cursor: string({ max: 80 }).optional() });
