import type { DataSource } from 'typeorm';
import { In } from 'typeorm';

import { Wallet } from '../../api/auth/index.ts';
import { createCoinService, type CoinService } from '../../api/coins/index.ts';
import { createDonationService, donationLineOf } from '../../api/donations/index.ts';
import { PAID_GAMES } from '../../api/games/games.contract.ts';
import { createMarketService } from '../../api/markets/index.ts';
import { ENGINES } from '../../api/matches/index.ts';
import type { Auditor, CheckFamily, Holder } from '../../api/reconcile/reconcile.contract.ts';
import { createReconciler, createSampler } from '../../api/reconcile/index.ts';
import { createOrderService } from '../../api/shop/index.ts';
import { createStakeService } from '../../api/vault/index.ts';
import { createMarketsChain, type MarketsChain } from '../chain/markets.ts';
import type { Books } from '../chain/rpc.ts';
import { createShopChain, type ShopChain } from '../chain/shop.ts';
import { createTipsChain, type TipsChain } from '../chain/tips.ts';
import { createVault, type Vault } from '../chain/vault.ts';
import type { ServerConfig } from '../env.ts';
import type { Note } from '../logger.ts';
import type { PresenceReader, WriteListener } from '../realtime/live.ts';
import type { Bells } from './bells.ts';
import type { Games } from './games.ts';
import type { DomainServices } from './services.ts';

/** The chain clients a caller may hand in instead of the ones built from the config: a spec's fakes. */
export interface Chains
{
    vault?: Vault;
    shopChain?: ShopChain;
    tipsChain?: TipsChain;
    marketsChain?: MarketsChain;
}

export interface MoneyDeps
{
    db: DataSource;
    config: ServerConfig;
    live?: WriteListener;
    presence?: PresenceReader;
    note?: Note;
    chains: Chains;
    services: DomainServices;
    bells: Bells;
    games: Games;

    /** The one coin service, shared with the identity service that grants the starting coins. Built here when absent. */
    coins?: CoinService;
}

/**
 * What touches NuraChain, and what touches coins: the looks shop's orders, donations and the
 * forecast markets, each over its chain client, and the coin vault's stakes, escrows and packs
 * over the coin service — plus the reconciler and sampler that watch the books of whichever of
 * them is configured. The vault's stakes no longer touch a chain at all.
 */
export function createMoney({ db, config, live, presence, note, chains, services, bells, games, coins }: MoneyDeps)
{
    const { chat, table, match, owners } = services;
    const { courtesy, tell, ringProfile } = bells;
    const { pushMatch, nudgeTurn } = games;

    const vaults = chains.vault ?? createVault({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        vault: config.vaultAddress,
        refereeKey: config.refereeKey,
        games: PAID_GAMES
    });

    const coinService = coins ?? createCoinService(db);

    const looksShop = chains.shopChain ?? createShopChain({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        shop: config.shopAddress,
        sellerKey: config.refereeKey
    });

    /**
     * The owner user ids: the `.env` names wallet addresses (`owners()`), a user id is a uuid,
     * so the wallets table resolves one to the other. Async — the shop reads it when it checks
     * whether a look is free for the reader.
     */
    const ownerIds = async () =>
    {
        const rows = await db.getRepository(Wallet).find({ where: { address: In(owners()) }, select: { userId: true } });

        return rows.map((row) => row.userId);
    };

    const orders = createOrderService(db, coinService, {
        changed: (userIds) => userIds.forEach((userId) => live?.selfChanged(userId, 'shop')),
        gifted: (gift) => courtesy('gift notice', () => tell({
            userId: gift.recipient,
            kind: 'gift',
            actorId: gift.buyer,
            ref: { item: gift.item },
            dedupeKey: `gift:${ gift.order }`
        })),
        unworn: (userId) => courtesy('profile look', () => ringProfile(userId))
    }, ownerIds);

    const stakes = createStakeService(db, coinService, {
        begin: (escrowId) => match.begin(escrowId),

        async began(matchId)
        {
            const load = await match.peek(matchId);

            if (load === null)
            {
                return;
            }

            await courtesy('game push', () => pushMatch(matchId, load.match.rev - 1));
            await courtesy('turn notice', () => nudgeTurn(load, null));
        },

        changed: (tableId, players) => courtesy('table ring', async () =>
        {
            live?.tableChanged(tableId, await table.peopleAt(tableId));

            for (const player of players)
            {
                live?.selfChanged(player, 'vault');
            }
        })
    });

    const tipping = chains.tipsChain ?? createTipsChain({ rpcUrl: config.rpcUrl, chainId: config.chainId, tips: config.tipsAddress });

    /** A confirmed gift's line in its game's table chat: after the gift, which it can never undo. */
    const giftLine = async (donationId: string) =>
    {
        const said = await donationLineOf(db, donationId);

        if (said === null)
        {
            return;
        }

        await chat.post(said.conversationId, 'system', { key: 'chat.line.donation', params: said.params }, null);
        live?.chatChanged(said.conversationId);
    };

    const donations = createDonationService(db, tipping, (me) => stakes.standingOf(me), (tableId, userIds) => table.mayWatch(tableId, userIds), {
        changed: (userIds) => userIds.forEach((userId) => live?.selfChanged(userId, 'donations')),

        async confirmed(gift)
        {
            await courtesy('donation notice', () => tell({
                userId: gift.receiver,
                kind: 'donation',
                actorId: gift.giver,
                ref: { amount: gift.amount },
                dedupeKey: `donation:${ gift.id }`
            }));
            await courtesy('donation line', () => giftLine(gift.id));
        }
    });

    const forecasts = chains.marketsChain ?? createMarketsChain({ rpcUrl: config.rpcUrl, chainId: config.chainId, markets: config.marketsAddress, operatorKey: config.refereeKey });

    const markets = createMarketService(
        db,
        forecasts,
        ENGINES,
        (me) => stakes.standingOf(me),
        (tableId, userIds) => table.mayWatch(tableId, userIds),
        {
            changed(tableId, userIds)
            {
                for (const userId of new Set([...(tableId === null ? [] : presence?.looking?.(tableId) ?? []), ...userIds]))
                {
                    live?.selfChanged(userId, 'markets');
                }
            }
        }
    );

    const auditors = new Map<Exclude<CheckFamily, 'contract'>, Auditor>();
    const holders = new Map<Holder, () => Promise<Books>>();

    // The escrow auditor is always on: coin tables always run, and it compares the escrows
    // against the coin ledger in this same database — there is no chain book to reconcile
    // against any more, so the vault holder is gone with it.
    auditors.set('escrow', (ask) => stakes.audit(ask));

    if (looksShop.configured)
    {
        // No 'order' auditor: coin orders live only in this database — a purchase the store
        // itself calls paid is credited once by the coin sweep — so there is no second book to
        // reconcile them against. The diamond chain book is gone with the diamonds.
        holders.set('shop', () => looksShop.books());
    }

    if (tipping.configured)
    {
        auditors.set('donation', (ask) => donations.audit(ask));
    }

    if (forecasts.configured)
    {
        auditors.set('market', (ask) => markets.auditMarkets(ask));
        auditors.set('position', (ask) => markets.auditPositions(ask));
        holders.set('markets', () => forecasts.books());
    }

    const reconciler = createReconciler(db, auditors, holders, { said: (event, fields) => note?.(event, fields, 'warn') });

    const sampleWork = createSampler(db, {
        vault: true,
        shop: looksShop.configured,
        gifts: tipping.configured,
        markets: forecasts.configured,
        checks: reconciler.watching.length > 0
    });

    return { vaults, looksShop, orders, stakes, donations, forecasts, markets, reconciler, sampleWork, coinService };
}
