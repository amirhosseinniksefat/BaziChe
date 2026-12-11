/**
 * Lowest first. The owner is never granted or taken in the page. A co-owner is granted by the owner
 * alone and does everything the server does that an owner may, over admins too, but signs for no
 * contract: every `wallet` ability is the owner's.
 */
export const STAFF_ROLES = ['moderator', 'admin', 'co-owner', 'owner'] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const OWNER_WALLET = '0x6c1bd367efcc5f57f2812b404d83480c2af77987';

export function ownersOf(named: string)
{
    const also = named.trim().toLowerCase();

    return also === '' || also === OWNER_WALLET ? [OWNER_WALLET] : [OWNER_WALLET, also];
}

export function shownOwnersOf(named: string)
{
    const also = named.trim().toLowerCase();

    return also === '' ? [] : [also];
}

export const GRANTED_ROLES = ['moderator', 'admin', 'co-owner'] as const;

export type GrantedRole = (typeof GRANTED_ROLES)[number];

/** Every kind of staff log row. */
export const ACTION_KINDS = ['grant', 'change', 'revoke', 'note', 'suspend', 'lift', 'expire', 'clear', 'sign-out', 'report', 'game', 'void', 'close', 'minor', 'notice', 'check', 'shop-item', 'shop-feature', 'shop-grant', 'shop-revoke', 'shop-refund', 'season', 'rate', 'system-players', 'support', 'coins-adjust', 'discount-code'] as const;

export type ActionKind = (typeof ACTION_KINDS)[number];

export const LOG_PAGE = 50;

export const SUSPEND_CATEGORIES = ['harassment', 'spam', 'cheating', 'inappropriate', 'other'] as const;

export type SuspendCategory = (typeof SUSPEND_CATEGORIES)[number];

export const SUSPEND_DAYS = [1, 7, 30] as const;

export type SuspendDays = (typeof SUSPEND_DAYS)[number];

export const CLEAR_PARTS = ['picture', 'name', 'bio'] as const;

export type ClearPart = (typeof CLEAR_PARTS)[number];

export const PEOPLE_LISTS = ['newest', 'suspended', 'minors', 'staff', 'reported'] as const;

export type PeopleList = (typeof PEOPLE_LISTS)[number];

export const PEOPLE_PAGE = 50;

export const REPORT_STATUSES = ['received', 'reviewed', 'actioned'] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_OUTCOMES = ['reviewed', 'actioned'] as const;

export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export const REPORT_LISTS = ['received', 'reviewed', 'actioned', 'all'] as const;

export type ReportList = (typeof REPORT_LISTS)[number];

export const REPORTS_PAGE = 50;

export const STUCK_KINDS = ['no-engine', 'no-turn', 'no-autoplay', 'refused', 'threw'] as const;

export type StuckKind = (typeof STUCK_KINDS)[number];

export const MATCH_LISTS = ['all', 'stuck'] as const;

export type MatchList = (typeof MATCH_LISTS)[number];

export const PLAY_PAGE = 50;

export const NOTICE_HOURS = [1, 6, 24, 72, 168] as const;

export type NoticeHours = (typeof NOTICE_HOURS)[number];

export const NOTICE_MAX = 200;

/** How long a sale the staff put on a look runs: an hour to thirty days. */
export const SALE_HOURS = [1, 6, 24, 72, 168, 336, 720] as const;

export type SaleHours = (typeof SALE_HOURS)[number];

export const SHOP_ORDERS_PAGE = 50;

export const ABILITIES = {
    overview: 'moderator',
    live: 'moderator',
    people: 'moderator',
    reports: 'moderator',
    support: 'moderator',
    play: 'admin',
    shop: 'admin',
    notice: 'admin',
    seasons: 'admin',
    money: 'admin',
    staff: 'admin',
    log: 'admin',
    health: 'admin',
    system: 'admin',
    wallet: 'owner'
} as const satisfies Record<string, StaffRole>;

export const LIVE_PAGE = 50;

export type Ability = keyof typeof ABILITIES;

const rankOf = (role: StaffRole | null) => (role === null ? -1 : STAFF_ROLES.indexOf(role));

export const may = (role: StaffRole | null, ability: Ability) => rankOf(role) >= rankOf(ABILITIES[ability]);

export const outranks = (actor: StaffRole | null, other: StaffRole | null) => actor !== null && rankOf(actor) > rankOf(other);

/** How long a season runs, from the moment the staff start it. */
export const SEASON_DAYS = 45;

/** Where every rating begins, and where a new season pulls them back toward. */
export const RATING_HOME = 1200;

/**
 * How much of the distance from `RATING_HOME` a rating keeps when a season starts: half. A 1800
 * becomes 1500 and an 1000 becomes 1100, so the order of the board survives and its spread shrinks.
 */
export const SEASON_KEEPS = 0.5;

export const SEASON_NAME_MOST = 60;

/** Someone on the staff, as a check that let them through answers them. */
export interface StaffActor
{
    id: string;
    handle: string;
    role: StaffRole;
    address: `0x${ string }` | null;
}

/** Who `me` is on the staff when they may do `ability`; null when they are not on it or may not. */
export type AbleTo = (me: string, ability: Ability) => Promise<StaffActor | null>;
