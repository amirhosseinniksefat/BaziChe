import type { DataSource } from 'typeorm';
import type { MarketsChain } from '../../core/chain/markets.ts';
import type { ShopChain } from '../../core/chain/shop.ts';
import type { Vault } from '../../core/chain/vault.ts';
import type { OpsReader } from '../../core/http/ops.ts';
import type { PresenceReader, WriteListener } from '../../core/realtime/live.ts';
import type { createReconciler } from '../reconcile/index.ts';
import { createSystemAdmin, strategiesOf } from '../system/index.ts';
import type { AiFigures } from '../system/system.contract.ts';
import { OPENNESS } from '../../engines/ai/agent.ts';
import { AGENTS } from '../../engines/ai/agents.ts';
import type { createAiRuntime } from '../../engines/ai/runtime.ts';
import type { MatchLoad, createMatchService } from '../matches/index.ts';
import type { createNotifyService } from '../notifications/index.ts';
import type { createParties } from '../tables/tables.contract.ts';
import type { createTableService } from '../tables/index.ts';
import { createVaultAdmin } from '../vault/index.ts';
import type { CoinService } from '../coins/coins.service.ts';
import { createDiscountService } from '../coins/discounts.ts';
import { createMoneyAdmin } from './money/money.service.ts';
import { createAdminMoneyPort } from './money/money.port.ts';
import type { createStakeService } from '../vault/index.ts';
import { createLiveService } from './overview/overview.live.ts';
import { createMarketsMoney } from './markets/markets.money.ts';
import type { createNoticeService } from './notices/notices.service.ts';
import type { createPeopleService } from './people/people.service.ts';
import { createPlayService, type Stuck } from './play/play.service.ts';
import { createReportsService } from './reports/reports.service.ts';
import { type AbleTo } from './admin.roles.ts';
import { createSeasonService } from './notices/notices.seasons.ts';
import { createShopMoney } from './shop/shop.money.ts';
import { createShopAdmin } from './shop/shop.service.ts';
import { createStaffService } from './staff/staff.service.ts';
import type { AdminPort } from './admin.types.ts';
import { PAID_GAMES } from '../games/games.contract.ts';
import { createAdminVaultPort } from './vault/vault.port.ts';
import { createAdminStaffPort } from './staff/staff.port.ts';
import { createAdminPeoplePort } from './people/people.port.ts';
import { createAdminReportsPort } from './reports/reports.port.ts';
import { createAdminPlayPort } from './play/play.port.ts';
import { createAdminOverviewPort } from './overview/overview.port.ts';
import { createAdminNoticesPort } from './notices/notices.port.ts';
import { createAdminShopPort } from './shop/shop.port.ts';
import { createAdminMarketsPort } from './markets/markets.port.ts';
import { createAdminSystemPort } from './system/system.port.ts';

/** What createAdminPort is given by the composition root. */
export interface AdminPortDeps
{
    ableTo: AbleTo;
    accounts: ReturnType<typeof createPeopleService>;
    table: ReturnType<typeof createTableService>;
    courtesy: (what: string, run: () => Promise<void>) => Promise<void>;
    walkAway: (me: string, tableId: string, forfeit: boolean) => Promise<void>;
    live?: WriteListener;
    recall: (userId: string) => Promise<void>;
    notify: ReturnType<typeof createNotifyService>;
    ringProfile: (userId: string) => Promise<void>;
    match: ReturnType<typeof createMatchService>;
    party: ReturnType<typeof createParties>;
    vaults: Vault;
    reconciler: ReturnType<typeof createReconciler>;
    looksShop: ShopChain;
    ops?: OpsReader;
    presence?: PresenceReader;
    db: DataSource;
    notices: ReturnType<typeof createNoticeService>;
    aiFigures?: () => AiFigures;
    ai: ReturnType<typeof createAiRuntime>;
    shownOwners: () => string[];
    forecasts: MarketsChain;
    pushMatch: (matchId: string, before: number) => Promise<void>;
    nudgeTurn: (load: MatchLoad, actor: string | null) => Promise<void>;
    finished: (matchId: string) => Promise<void>;
    stakes: ReturnType<typeof createStakeService>;
    stuckMatches: Map<string, Stuck>;
    owners: () => string[];
    /** The coins service, for the hand adjustments on the money page. */
    coins: CoinService;
}

/** The services and helpers every area of the admin port shares, built once. */
function adminKit(deps: AdminPortDeps)
{
    const { accounts, table, courtesy, live, match, vaults, looksShop, db, aiFigures, ai, shownOwners, forecasts, pushMatch, nudgeTurn, finished, stakes, stuckMatches, owners, coins } = deps;

    const systemAdmin = createSystemAdmin(db, aiFigures ?? (() => ai.figures()), strategiesOf(AGENTS, OPENNESS));

    const vaultAdmin = createVaultAdmin(db, vaults, PAID_GAMES);

    const shopFunds = createShopMoney(db, looksShop);

    const team = createStaffService(db, shownOwners);

    const desk = createReportsService(db, shownOwners);

    const plays = createPlayService(db, owners, shownOwners);

    const onlineNow = createLiveService(db, shownOwners);

    const seasons = createSeasonService(db);

    const shopAdmin = createShopAdmin(db);

    const discounts = createDiscountService(db);

    const moneyAdmin = createMoneyAdmin(db, coins);

    const stuckNow = async () =>
    {
        const live = new Set(await plays.stillLive([...stuckMatches.keys()]));

        for (const id of [...stuckMatches.keys()])
        {
            if (!live.has(id))
            {
                stuckMatches.delete(id);
            }
        }

        return stuckMatches;
    };

    const playNow = async () => ({ games: await plays.games(), stuck: (await stuckNow()).size });

    const marketsFunds = createMarketsMoney(forecasts);

    const afterVoid = async (matchId: string, ended: { tableId: string; before: number }) =>
    {
        await courtesy('game push', () => pushMatch(matchId, ended.before));

        const load = await match.peek(matchId);

        if (load !== null)
        {
            await courtesy('turn notice', () => nudgeTurn(load, null));
        }

        await finished(matchId);
        live?.tableChanged(ended.tableId, await table.peopleAt(ended.tableId));
        stakes.kick();
    };

    const reportOf = async (id: string) =>
    {
        const found = await desk.find(id);

        if (found === null)
        {
            return null;
        }

        const [together, history] = await Promise.all([
            desk.together(found.row.by_id, found.row.about_id),
            team.ofReport(id)
        ]);

        return { ...found.report, together, history };
    };

    /** One person as the staff read them, marked when it is a system player. */
    const personOf = async (handle: string) =>
    {
        const found = await accounts.view(handle);

        if (found === null)
        {
            return null;
        }

        const [history, games, paid, looks] = await Promise.all([
            team.about(found.id, null),
            match.history(found.id, null),
            stakes.games(found.id, null),
            shopAdmin.looksOf(found.id)
        ]);

        return {
            ...found.person,
            history: history.rows,
            ...(history.cursor === undefined ? {} : { historyCursor: history.cursor }),
            games: games.matches,
            paidGames: paid.games,
            looks
        };
    };

    return { ...deps, systemAdmin, vaultAdmin, shopFunds, team, desk, plays, onlineNow, seasons, shopAdmin, discounts, moneyAdmin, stuckNow, playNow, marketsFunds, afterVoid, reportOf, personOf };
}

/** What every area of the admin port is built from. */
export type AdminKit = ReturnType<typeof adminKit>;

/** Admin: the staff's tools, area by area: the port the routes call. */
export function createAdminPort(deps: AdminPortDeps): AdminPort
{
    const kit = adminKit(deps);

    return {
        ...createAdminVaultPort(kit),
        ...createAdminStaffPort(kit),
        ...createAdminPeoplePort(kit),
        ...createAdminReportsPort(kit),
        ...createAdminPlayPort(kit),
        ...createAdminOverviewPort(kit),
        ...createAdminNoticesPort(kit),
        ...createAdminShopPort(kit),
        ...createAdminMarketsPort(kit),
        ...createAdminSystemPort(kit),
        ...createAdminMoneyPort(kit)
    };
}
