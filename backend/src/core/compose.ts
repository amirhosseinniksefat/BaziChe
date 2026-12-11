import type { DataSource } from 'typeorm';

import { createIdentityPort } from '../api/auth/index.ts';
import { createAdminPort } from '../api/admin/index.ts';
import { createCallPort } from '../api/calls/index.ts';
import { createChannelPort } from '../api/channels/index.ts';
import { createChatPort } from '../api/chat/index.ts';
import { createDevicePort } from '../api/devices/index.ts';
import { createBazaar, createCoins, createCoinPort, createCoinService, createGooglePlay, createMyket, type CoinSweep } from '../api/coins/index.ts';
import { createDonatePort, type DonateSweep } from '../api/donations/index.ts';
import { createSocialPort } from '../api/friends/index.ts';
import { createCataloguePort } from '../api/games/index.ts';
import { createGroupPort } from '../api/groups/index.ts';
import { createMarketPort, type MarketSweep } from '../api/markets/index.ts';
import { createMatchPort } from '../api/matches/index.ts';
import { createMetaPort } from '../api/meta/index.ts';
import type { Pulse } from '../api/meta/meta.contract.ts';
import { createNotifyPort } from '../api/notifications/index.ts';
import type { ReconcileSweep } from '../api/reconcile/index.ts';
import { createShopPort, type ShopSweep } from '../api/shop/index.ts';
import { createSupportPort } from '../api/support/index.ts';
import type { FillSweep } from '../api/system/index.ts';
import type { AiFigures } from '../api/system/system.contract.ts';
import { createPartyPort, createTablePort } from '../api/tables/index.ts';
import { createVaultPort, type StakeSweep } from '../api/vault/index.ts';
import { createWalletPort } from '../api/wallet/index.ts';
import type { Ports } from '../api.ts';
import type { AiError } from '../engines/ai/runtime.ts';
import type { MarketsChain } from './chain/markets.ts';
import type { ShopChain } from './chain/shop.ts';
import type { TipsChain } from './chain/tips.ts';
import type { Vault } from './chain/vault.ts';
import { createBells } from './compose/bells.ts';
import { createCalls } from './compose/calls.ts';
import { createGames } from './compose/games.ts';
import { createMoney } from './compose/money.ts';
import { createServices } from './compose/services.ts';
import { createSweeps, type TableSweep, type TurnSweep } from './compose/sweeps.ts';
import type { ServerConfig } from './env.ts';
import type { OpsReader } from './http/ops.ts';
import type { Note } from './logger.ts';
import type { Sampled } from './ops/monitor.ts';
import type { PresenceReader, WriteListener } from './realtime/live.ts';

export type { TableSweep, TurnSweep };

/**
 * The composition root: builds every module's services and port, and wires them to one another.
 *
 * Each module's port is made by its own `create<Module>Port` from what this file hands it. What
 * several modules share is built in `compose/`, one concern a file: the domain services and the
 * staff check (`services.ts`), the notifications told and the rings sent to sockets (`bells.ts`),
 * matches and parties (`games.ts`), calls (`calls.ts`), the chain clients and what runs over them
 * (`money.ts`), and the passes over tables and matches (`sweeps.ts`). This file puts them together.
 *
 * SERVER-ONLY, and with `compose/` the only place under `core/` that may import modules (the other
 * is `db/entities.ts`). Nothing the browser imports may ever reach it.
 */

/**
 * Everything the composition root gives `main.ts`: the ports the API may call, plus the periodic
 * work. `Ports` is what `api.ts` takes, and the browser's typecheck follows it, so a sweep only the
 * server runs does not belong in it; it belongs here.
 */
export interface Services extends Ports
{
    jobs: {
        sweepTurns(forMs: number): Promise<TurnSweep>;
        sweepTables(): Promise<TableSweep>;

        /** Seats system players at quick tables people have waited at, starts those that fill, and lets them go again. */
        fillSeats(forMs: number): Promise<FillSweep>;

        /** Schedules a move for every system player to move that nothing has scheduled yet; the first call switches the AI runtime on. */
        driveSeats(forMs: number): Promise<{ looked: number; scheduled: number; errors: AiError[] }>;

        /** Cancels what the AI runtime has scheduled and ends its worker. */
        stopSeats(): Promise<void>;

        sweepStakes(forMs: number): Promise<StakeSweep>;
        sweepShop(forMs: number): Promise<ShopSweep>;
        sweepDonations(forMs: number): Promise<DonateSweep>;
        sweepMarkets(forMs: number): Promise<MarketSweep>;
        sweepCoins(forMs: number): Promise<CoinSweep>;

        reconcile(forMs: number): Promise<ReconcileSweep>;

        /** What only the database knows of the work behind: the queues, the stuck payments and the open disagreements. */
        sample(): Promise<Sampled>;
        waiting(): Promise<{ game: string; mode: string; players: number; tables: number; oldest: number }[]>;
        otherServers(): Promise<number>;
        tidy(): Promise<Record<string, number>>;
        liftSuspensions(): Promise<number>;

        /** Rings nobody answered, and live calls one side left, ended. */
        sweepCalls(): Promise<{ missed: number; ended: number }>;

        /** Everybody out of every call's room, as a server that has just started holds nobody in one. */
        emptyCallRooms(): Promise<number>;

        /** Somebody came into a call's room or went out of it, as the hub saw it. */
        callMoved(userId: string, room: string, here: boolean): Promise<void>;
    };

    pulse(): Promise<Pulse>;
}

export function buildPorts(db: DataSource, config: ServerConfig, live?: WriteListener, presence?: PresenceReader, note?: Note, vault?: Vault, ops?: OpsReader, shopChain?: ShopChain, tipsChain?: TipsChain, marketsChain?: MarketsChain, aiFigures?: () => AiFigures): Services
{
    const here = (userIds: readonly string[]) => presence?.present(userIds) ?? new Set(userIds);

    // The one coin service, built before the services that grant the starting coins at
    // sign-up and the money that settles the shop's orders: one instance, shared.
    const coinService = createCoinService(db);

    const services = createServices(db, config, { coins: coinService });
    const bells = createBells({ db, config, live, services });

    // The stakes are built after the games they start, so a match that ends wakes their sweep when
    // it ends, never while the games are being built.
    const kick = () => money.stakes.kick();

    const games = createGames({ db, live, presence, services, bells, kick });
    const call = createCalls({ live, services, bells });
    const money = createMoney({ db, config, live, presence, note, chains: { vault, shopChain, tipsChain, marketsChain }, services, bells, games, coins: coinService });
    const sweep = createSweeps({ db, live, here, services, bells, games, kick });

    const {
        social, franking, chat, group, achieve, owners, table, catalogue, notify, shop, match, calls, mustTable,
        shownOwners, accounts, notices, liveNow, device, identity, roleOf, ableTo, seenBy
    } = services;
    const { courtesy, keys, wake, tell, retract, announce, ring, ringTable, ringRooms, ringProfile } = bells;
    const { asMatch, logged, pushMatch, party, startPushed, finished, nudgeTurn, walkAway, played, ai } = games;
    const { rung, afterCall, recall } = call;
    const { vaults, looksShop, orders, stakes, donations, forecasts, markets, reconciler, sampleWork } = money;
    const { otherServers, tidy, stuckMatches, sweepTurns, sweepTables, fillSeats, fillNow } = sweep;

    // Coins bought with money: one instance, so the API that opens and settles payments and the
    // sweep that credits them share the same providers.
    const coins = createCoins({
        coins: coinService,
        myket: createMyket({
            accessToken: config.myketAccessToken, publicKey: config.myketPublicKey,
            packageName: config.myketPackageName, callbackUrl: config.myketCallbackUrl
        }),
        bazaar: createBazaar({
            clientId: config.bazaarClientId, clientSecret: config.bazaarClientSecret,
            refreshToken: config.bazaarRefreshToken, packageName: config.bazaarPackageName
        }),
        googleplay: createGooglePlay({
            clientEmail: config.googleplayClientEmail, privateKey: config.googleplayPrivateKey,
            packageName: config.googleplayPackageName
        }),
        origin: config.origin, note
    });

    return {
        jobs: {
            sweepTurns,
            sweepTables,
            fillSeats,
            driveSeats: (forMs) => ai.drive(forMs),
            stopSeats: () => ai.stop(),
            sweepStakes: (forMs) => stakes.sweep(forMs),
            sweepShop: (forMs) => orders.sweep(forMs),
            sweepDonations: (forMs) => donations.sweep(forMs),
            sweepMarkets: (forMs) => markets.sweep(forMs),
            sweepCoins: (forMs) => coins.sweep(forMs),
            reconcile: (forMs) => reconciler.sweep(forMs),
            sample: sampleWork,
            waiting: () => table.waitingByGame(),
            otherServers,
            tidy,
            liftSuspensions: () => accounts.expireDue(),

            sweepCalls: call.sweepCalls,
            emptyCallRooms: () => calls.emptyRooms(),
            callMoved: call.callMoved
        },

        async pulse()
        {
            const [counts, watching] = await Promise.all([liveNow(), table.watchingMark()]);

            return { games: counts.games, watching, ...(counts.notice === undefined ? {} : { notice: counts.notice }) };
        },

        meta: createMetaPort({ config }),

        catalogue: createCataloguePort({ catalogue, liveNow }),

        identity: createIdentityPort({ identity, live, courtesy, notify, ringProfile, config, roleOf }),

        vault: createVaultPort({ stakes }),


        shop: createShopPort({ shop, live, courtesy, ringProfile, orders }),

        donate: createDonatePort({ donations }),

        coins: createCoinPort({ coins }),

        markets: createMarketPort({ markets }),

        admin: createAdminPort({ ableTo, accounts, table, courtesy, walkAway, live, recall, notify, ringProfile, match, party, vaults, reconciler, looksShop, ops, presence, db, notices, aiFigures, ai, shownOwners, forecasts, pushMatch, nudgeTurn, finished, stakes, stuckMatches, owners, coins: coinService }),

        wallet: createWalletPort({ rpcUrl: config.rpcUrl, chainId: config.chainId }),

        support: createSupportPort({ ableTo, db }),
        social: createSocialPort({ social, seenBy, tell, retract, live, courtesy, party, recall, chat, franking, group }),

        channels: createChannelPort({ live, courtesy, tell, retract, social, db, config }),

        group: createGroupPort({ group, social, announce, live, ring, seenBy, courtesy, tell, config, identity, retract, calls }),

        table: createTablePort({ note, stakes, table, here, match, mustTable, courtesy, startPushed, nudgeTurn, ringTable, live, social, tell, chat, walkAway, fillWithAi: fillNow }),

        calls: createCallPort({ calls, rung, live, afterCall }),

        party: createPartyPort({ party }),

        match: createMatchPort({ match, asMatch, logged, startPushed, courtesy, nudgeTurn, played, achieve, table, stakes }),

        notify: createNotifyPort({ notify, live, keys }),

        device: createDevicePort({ device, ringRooms, live, db }),

        chat: createChatPort({ chat, device, live, group, notify, wake, announce, courtesy, social, db })
    };
}
