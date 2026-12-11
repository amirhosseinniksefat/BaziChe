import { ApiError } from '../../../shared/api/api.ts';
import { isStaffRefusal } from '../../../../../backend/src/contract.ts';
import { STAFF_ROLES, type ReportStatus, type StaffRole } from '../../../../../backend/src/contract.ts';
import { SHOP_COLLECTIONS } from '../../../../../backend/src/contract.ts';
import { isSkill, type Skill } from '../../../../../backend/src/contract.ts';
import { normalizeName } from '../../../../../backend/src/contract.ts';
import type { StaffLog } from '../../../../../backend/src/contract.ts';
import { GAMES } from '../../../shared/data/games.ts';
import type { MessageKey } from '../../../locales/en.ts';
import type { LocaleApi } from '../../../shared/i18n/locale.store.ts';
import { handleParts } from '../../social/lib/handle-parts.ts';
import { nuraOf } from '../../wallet/lib/nura.ts';
import { collectionName, itemName } from '../../shop/lib/shop.ts';

export type LogRow = StaffLog['rows'][number];

export const ROLE_WORDS: Record<StaffRole, MessageKey> = {
    owner: 'admin.role.owner',
    'co-owner': 'admin.role.co-owner',
    admin: 'admin.role.admin',
    moderator: 'admin.role.moderator'
};

export const SKILL_WORDS: Record<Skill, MessageKey> = {
    casual: 'admin.systemPage.skill.casual',
    intermediate: 'admin.systemPage.skill.intermediate',
    advanced: 'admin.systemPage.skill.advanced',
    'semi-pro': 'admin.systemPage.skill.semi-pro'
};

export const ROLE_IN: Record<StaffRole, MessageKey> = {
    owner: 'admin.role.in.owner',
    'co-owner': 'admin.role.in.co-owner',
    admin: 'admin.role.in.admin',
    moderator: 'admin.role.in.moderator'
};

export const CATEGORY_WORDS: Readonly<Record<string, MessageKey>> = {
    harassment: 'report.category.harassment',
    spam: 'report.category.spam',
    cheating: 'report.category.cheating',
    inappropriate: 'report.category.inappropriate',
    other: 'report.category.other'
};

export const STATUS_WORDS: Record<ReportStatus, MessageKey> = {
    received: 'admin.person.report.status.received',
    reviewed: 'admin.person.report.status.reviewed',
    actioned: 'admin.person.report.status.actioned'
};

export const TERM_WORDS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.suspend.term.1',
    7: 'admin.suspend.term.7',
    30: 'admin.suspend.term.30'
};

export const NOTICE_TERMS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.notice.term.1',
    6: 'admin.notice.term.6',
    24: 'admin.notice.term.24',
    72: 'admin.notice.term.72',
    168: 'admin.notice.term.168'
};

const CLEAR_LINES: Readonly<Record<string, MessageKey>> = {
    picture: 'admin.log.line.clear.picture',
    name: 'admin.log.line.clear.name',
    bio: 'admin.log.line.clear.bio'
};

const CHECK_LINES: Readonly<Record<string, MessageKey>> = {
    escrow: 'admin.log.line.check.escrow',
    order: 'admin.log.line.check.order',
    donation: 'admin.log.line.check.donation',
    market: 'admin.log.line.check.market',
    position: 'admin.log.line.check.position',
    contract: 'admin.log.line.check.contract'
};

const SALE_TERMS: Readonly<Record<string, MessageKey>> = {
    1: 'admin.shop.term.1',
    6: 'admin.shop.term.6',
    24: 'admin.shop.term.24',
    72: 'admin.shop.term.72',
    168: 'admin.shop.term.168',
    336: 'admin.shop.term.336',
    720: 'admin.shop.term.720'
};

const SHELF_LINES: Readonly<Record<string, MessageKey>> = {
    'on-sale': 'admin.log.line.shop.on-sale',
    hidden: 'admin.log.line.shop.hidden',
    retired: 'admin.log.line.shop.retired'
};

const isRole = (value: string | undefined): value is StaffRole => STAFF_ROLES.some((role) => role === value);

export const foldHandle = (typed: string) => normalizeName(typed.trim().replace(/^@/, ''));

export const whyStaffRefused = (error: unknown) => (error instanceof ApiError && isStaffRefusal(error.code) ? `admin.refused.${ error.code }` as const : 'common.actionFailed');

export { handleParts };

const nuraIn = (wei: string | undefined, locale: LocaleApi) => (wei !== undefined && /^\d+$/.test(wei) ? locale.n(nuraOf(wei), { maximumFractionDigits: 4 }) : '');

/** A game id as the log keeps it, in the reader's words. */
const gameIn = (game: string, locale: LocaleApi) =>
{
    const known = GAMES.find((one) => one.id === game);

    return known === undefined ? game : locale.t(known.nameKey);
};

/** The settings as the server logs them, `wait 20s, skill intermediate, most 40`, or null when they do not read. */
export const systemSettingsIn = (logged: string | undefined) =>
{
    const read = /^wait (\d+)s, skill ([a-z-]+), most (\d+)$/.exec(logged ?? '');

    return read === null || !isSkill(read[2]) ? null : { wait: Number(read[1]), skill: read[2], most: Number(read[3]) };
};

/**
 * A change to system players. The server logs the switch as `on`/`off`, the games as the ones
 * left off (`all on` or `off: hokm, poker`), and the settings as one line of text.
 */
const systemLine = (row: LogRow, locale: LocaleApi, slots: Record<string, string>) =>
{
    const { part, to } = row.details;

    if (part === 'retire')
    {
        return locale.t('admin.log.line.system.retire', slots);
    }

    if (part === 'switch' && (to === 'on' || to === 'off'))
    {
        return locale.t(to === 'on' ? 'admin.log.line.system.on' : 'admin.log.line.system.off', slots);
    }

    if (part === 'games' && to === 'all on')
    {
        return locale.t('admin.log.line.system.gamesAll', slots);
    }

    if (part === 'games' && to !== undefined && to.startsWith('off: '))
    {
        return locale.t('admin.log.line.system.games', { ...slots, games: locale.list(to.slice(5).split(', ').map((game) => gameIn(game, locale))) });
    }

    const settings = part === 'settings' ? systemSettingsIn(to) : null;

    return settings === null
        ? locale.t('admin.log.line.system.change', slots)
        : locale.t('admin.log.line.system.settings', { ...slots, wait: settings.wait, skill: locale.t(SKILL_WORDS[settings.skill]), most: settings.most });
};

const said = (row: LogRow, locale: LocaleApi) =>
{
    const named = (role: string | undefined) => (isRole(role) ? locale.t(ROLE_IN[role]) : role ?? '');
    const slots = { staff: '{staff}', person: '{person}' };

    if (row.kind === 'grant')
    {
        return locale.t('admin.log.line.grant', { ...slots, role: named(row.details.to) });
    }

    if (row.kind === 'change')
    {
        return locale.t('admin.log.line.change', { ...slots, from: named(row.details.from), to: named(row.details.to) });
    }

    if (row.kind === 'note')
    {
        return locale.t('admin.log.line.note', slots);
    }

    if (row.kind === 'suspend')
    {
        return locale.t('admin.log.line.suspend', {
            ...slots,
            term: locale.t(TERM_WORDS[row.details.days ?? ''] ?? 'admin.suspend.term.good'),
            category: locale.t(CATEGORY_WORDS[row.details.category ?? ''] ?? 'report.category.other')
        });
    }

    if (row.kind === 'lift')
    {
        return locale.t('admin.log.line.lift', slots);
    }

    if (row.kind === 'expire')
    {
        return locale.t('admin.log.line.expire', slots);
    }

    if (row.kind === 'clear')
    {
        return locale.t(CLEAR_LINES[row.details.part ?? ''] ?? 'admin.log.line.clear.picture', slots);
    }

    if (row.kind === 'sign-out')
    {
        return locale.t('admin.log.line.sign-out', slots);
    }

    if (row.kind === 'report')
    {
        return locale.t(row.details.outcome === 'actioned' ? 'admin.log.line.report.actioned' : 'admin.log.line.report.reviewed', { ...slots, reporter: '{reporter}' });
    }

    if (row.kind === 'game')
    {
        const game = GAMES.find((one) => one.id === row.details.game);

        return locale.t(row.details.to === 'available' ? 'admin.log.line.game.on' : 'admin.log.line.game.off', { ...slots, game: game === undefined ? row.details.game ?? '' : locale.t(game.nameKey) });
    }

    if (row.kind === 'minor')
    {
        return locale.t(row.details.to === 'adult' ? 'admin.log.line.adult' : 'admin.log.line.minor', slots);
    }

    if (row.kind === 'notice')
    {
        return row.details.to === 'down'
            ? locale.t('admin.log.line.notice.down', slots)
            : locale.t('admin.log.line.notice.up', { ...slots, term: locale.t(NOTICE_TERMS[row.details.hours ?? ''] ?? 'admin.notice.term.6') });
    }

    if (row.kind === 'check')
    {
        return locale.t(CHECK_LINES[row.details.family ?? ''] ?? 'admin.log.line.check.contract', slots);
    }

    if (row.kind === 'shop-item' && row.details.field === 'every')
    {
        const percent = Number(row.details.percent ?? '0');

        return locale.t('admin.log.line.shop.every', { ...slots, percent: `${ percent > 0 ? '+' : '' }${ locale.n(percent) }%` });
    }

    if (row.kind === 'shop-item')
    {
        const look = itemName(row.details.item ?? '', locale);
        if (row.details.field === 'price')
        {
            return locale.t('admin.log.line.shop.price', { ...slots, look, from: nuraIn(row.details.from, locale), to: nuraIn(row.details.to, locale) });
        }

        if (row.details.field === 'sale')
        {
            return row.details.to === undefined
                ? locale.t('admin.log.line.shop.end', { ...slots, look })
                : locale.t('admin.log.line.shop.sale', { ...slots, look, to: nuraIn(row.details.to, locale), term: locale.t(SALE_TERMS[row.details.hours ?? ''] ?? 'admin.shop.term.24') });
        }

        return locale.t(SHELF_LINES[row.details.to ?? ''] ?? 'admin.log.line.shop.on-sale', { ...slots, look });
    }

    if (row.kind === 'shop-grant' || row.kind === 'shop-revoke')
    {
        return locale.t(row.kind === 'shop-grant' ? 'admin.log.line.shop.grant' : 'admin.log.line.shop.revoke', { ...slots, look: itemName(row.details.item ?? '', locale) });
    }

    if (row.kind === 'shop-refund')
    {
        return locale.t('admin.log.line.shop.refund', { ...slots, look: itemName(row.details.item ?? '', locale), amount: nuraIn(row.details.price, locale) });
    }

    if (row.kind === 'shop-feature')
    {
        const collection = SHOP_COLLECTIONS.find((one) => one === row.details.to);

        return locale.t('admin.log.line.shop.feature', { ...slots, collection: collection === undefined ? row.details.to ?? '' : collectionName(collection, locale) });
    }

    if (row.kind === 'season')
    {
        const name = row.details.name ?? '';

        return locale.t(name === '' ? 'admin.log.line.season' : 'admin.log.line.seasonNamed', { ...slots, number: locale.n(Number(row.details.number ?? '0')), name });
    }

    if (row.kind === 'support')
    {
        return locale.t(row.details.action === 'close' ? 'support.logClosed' : 'support.logReply', slots);
    }

    if (row.kind === 'system-players')
    {
        return systemLine(row, locale, slots);
    }

    if (row.kind === 'rate')
    {
        return row.details.to === undefined
            ? locale.t('admin.log.line.rateOff', slots)
            : locale.t('admin.log.line.rate', { ...slots, amount: nuraIn(row.details.to, locale) });
    }

    if (row.kind === 'coins-adjust')
    {
        const amount = Number(row.details.amount ?? '0');

        return amount >= 0
            ? locale.t('admin.log.line.coins.give', { ...slots, amount: locale.n(amount), coins: locale.n(Number(row.details.coins ?? '0')) })
            : locale.t('admin.log.line.coins.take', { ...slots, amount: locale.n(-amount), coins: locale.n(Number(row.details.coins ?? '0')) });
    }

    if (row.kind === 'discount-code')
    {
        if (row.details.active === undefined)
        {
            return locale.t('admin.log.line.discount.create', { ...slots, code: row.details.code ?? '', percent: locale.n(Number(row.details.percent ?? '0')) });
        }

        return locale.t(row.details.active === 'true' ? 'admin.log.line.discount.on' : 'admin.log.line.discount.off', { ...slots, code: row.details.code ?? '' });
    }

    if (row.kind === 'void' || row.kind === 'close')
    {
        const game = GAMES.find((one) => one.id === row.details.game);

        return locale.t(row.kind === 'void' ? 'admin.log.line.void' : 'admin.log.line.close', { ...slots, table: '{table}', game: game === undefined ? row.details.game ?? '' : locale.t(game.nameKey) });
    }

    return locale.t('admin.log.line.revoke', slots);
};

export const logParts = (row: LogRow, locale: LocaleApi) => handleParts(said(row, locale), { staff: row.staff ?? '', person: row.person ?? '', reporter: row.details.reporter ?? '', table: (row.details.table ?? '').toUpperCase() });

const DAY_MS = 86_400_000;

const dayKey = (at: number) =>
{
    const day = new Date(at);

    return `${ day.getFullYear() }-${ day.getMonth() + 1 }-${ day.getDate() }`;
};

export const dayGroups = (rows: readonly LogRow[], now: number, locale: LocaleApi) =>
{
    const today = dayKey(now);
    const yesterday = dayKey(now - DAY_MS);
    const days: { key: string; label: string; rows: LogRow[] }[] = [];

    for (const row of rows)
    {
        const at = Date.parse(row.at);
        const key = dayKey(at);
        const last = days.at(-1);

        if (last !== undefined && last.key === key)
        {
            last.rows.push(row);
            continue;
        }

        const label = key === today ? locale.t('admin.log.today') : (key === yesterday ? locale.t('admin.log.yesterday') : locale.date(at, { dateStyle: 'full' }));

        days.push({ key, label, rows: [row] });
    }

    return days;
};
