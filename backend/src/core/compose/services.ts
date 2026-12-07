import { NotFoundError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';

import { may, ownersOf, shownOwnersOf, type Ability, type AbleTo, type GrantedRole } from '../../api/admin/admin.contract.ts';
import { createNoticeService, createPeopleService } from '../../api/admin/index.ts';
import { isAdminAddress } from '../../api/auth/auth.contract.ts';
import { createIdentityService, katabumpMail, noopMail, noopSms, resendMail, smtpMail } from '../../api/auth/index.ts';
import type { CoinService } from '../../api/coins/index.ts';
import { createCallService } from '../../api/calls/index.ts';
import { createChatService, createFranking } from '../../api/chat/index.ts';
import { createDeviceService } from '../../api/devices/index.ts';
import { maySeeOnline, type PersonSummary } from '../../api/friends/friends.contract.ts';
import { createSocialService, type PersonRow } from '../../api/friends/index.ts';
import { createCatalogueService } from '../../api/games/index.ts';
import { createGroupService } from '../../api/groups/index.ts';
import { ENGINES, createMatchService } from '../../api/matches/index.ts';
import { createNotifyService } from '../../api/notifications/index.ts';
import { createAchieveService } from '../../api/profile/index.ts';
import { worn } from '../../api/shop/shop.contract.ts';
import { createShopService } from '../../api/shop/index.ts';
import { createTableService } from '../../api/tables/index.ts';
import type { ServerConfig } from '../env.ts';
import { SESSION_TTL_SECONDS } from '../http/auth.ts';

/**
 * Every module's domain service, each built once over the one DataSource, and what is read straight
 * off them: who is staff and what they may do, what is live now, and a person as a viewer sees them.
 */
export function createServices(db: DataSource, config: ServerConfig, deps: { coins?: CoinService } = {})
{
    const social = createSocialService(db);
    const franking = createFranking(config.secret);
    const chat = createChatService(db, social, franking);
    const group = createGroupService(db, social);
    const achieve = createAchieveService(db);

    const owners = () => ownersOf(config.adminWallet);

    const table = createTableService(db, social);
    const catalogue = createCatalogueService(db);
    const notify = createNotifyService(db, social);
    const shop = createShopService(db);
    const match = createMatchService(db, achieve, ENGINES, shop.looksAt);
    const calls = createCallService(db, social, group);

    const mustTable = async (me: string, tableId: string, token?: string) =>
    {
        const found = await table.byId(me, tableId, token);
        if (found === null)
        {
            throw new NotFoundError('No table there.');
        }
        return found;
    };

    const shownOwners = () => shownOwnersOf(config.adminWallet);

    const accounts = createPeopleService(db, owners, shownOwners, config.origin);

    const notices = createNoticeService(db);

    const liveNow = async () =>
    {
        const [counts, notice] = await Promise.all([catalogue.live(), notices.current()]);

        return { ...counts, ...(notice === null ? {} : { notice }) };
    };

    const device = createDeviceService(db, {
        origin: config.origin,
        chainId: config.chainId,
        rpcUrl: config.rpcUrl
    });

    /**
     * Sending the activation code to a real email. The KataBump relay is tried first:
     * a tiny API on a KataBump server that sends the code through Gmail SMTP — Railway
     * blocks outbound SMTP outright, but the relay's network allows it. The relay URL
     * and its shared secret are written below; written empty, Resend's HTTPS API below
     * is tried; written empty too, the SMTP account below is tried; written empty too,
     * the test sender stays in place and the code is written to the server log instead.
     * The free KataBump server needs a manual renewal every 4 days — if it lapses,
     * sends fail until it is renewed (the log shows `[mail:katabump]`).
     */
    const mail = config.katabumpUrl !== '' && config.katabumpKey !== ''
        ? katabumpMail({ url: config.katabumpUrl, key: config.katabumpKey })
        : config.resendApiKey !== ''
            ? resendMail({
                apiKey: config.resendApiKey,
                from: config.resendFrom !== '' ? config.resendFrom : 'onboarding@resend.dev'
            })
            : config.smtpUser !== '' && config.smtpPass !== ''
                ? smtpMail({
                    host: config.smtpHost !== '' ? config.smtpHost : 'smtp.gmail.com',
                    port: config.smtpPort !== '' ? Number.parseInt(config.smtpPort, 10) || 587 : 587,
                    user: config.smtpUser,
                    pass: config.smtpPass
                })
                : noopMail;

    const identity = createIdentityService(db, {
        origin: config.origin,
        sessionTtlSeconds: SESSION_TTL_SECONDS
    }, { coins: deps.coins, sms: noopSms, mail });

    /**
     * The owner is the account id now that sign-in is username and password, not a wallet
     * address: `ADMIN_USER_ID`, set to the owner's registered account id after registering.
     * The wallet address still counts during the transition, for accounts that signed in
     * with one — a password account has no wallet, so without the id check the owner would
     * lose /admin the moment they re-registered.
     */
    const roleOf = (row: { id: string; address?: string | null; staff_role: GrantedRole | null }) =>
        row.id === config.adminUserId || isAdminAddress(row.address ?? null, config.adminWallet) ? 'owner' as const : row.staff_role;

    const staffOf = async (me: string) =>
    {
        const row = await identity.profileFor(me);
        const role = row === null || row.is_suspended ? null : roleOf(row);

        return row === null || role === null
            ? null
            : { id: row.id, handle: row.handle, role, address: null };
    };

    const ableTo: AbleTo = async (me: string, ability: Ability) =>
    {
        const actor = await staffOf(me);

        return actor !== null && may(actor.role, ability) ? actor : null;
    };

    const seenBy = (viewer: PersonRow, row: PersonRow, relation: Parameters<typeof maySeeOnline>[2]): PersonSummary =>
    {
        const summary: PersonSummary = {
            ...(row.ai ? { ai: true as const } : {}),
            // The handle, not the uuid. The browser keys people by handle - it is the public
            // identifier, it is what the URL carries, and it is what a message's author is - so
            // the wire says the same thing everywhere rather than two names for one person.
            id: row.handle,
            handle: row.handle,
            displayName: row.display_name,
            bio: row.bio,
            ...(row.avatar === null ? {} : { avatar: row.avatar }),
            hue: row.hue,
            isMinor: row.is_minor,
            ...worn('deco', row.deco),
            ...worn('nameplate', row.nameplate)
        };

        if (row.last_seen_at !== null && maySeeOnline(social.partyOf(viewer), social.partyOf(row), relation))
        {
            summary.lastSeenAt = row.last_seen_at.toISOString();
        }
        return summary;
    };

    return {
        social, franking, chat, group, achieve, owners, table, catalogue, notify, shop, match, calls, mustTable,
        shownOwners, accounts, notices, liveNow, device, identity, roleOf, ableTo, seenBy
    };
}

export type DomainServices = ReturnType<typeof createServices>;
