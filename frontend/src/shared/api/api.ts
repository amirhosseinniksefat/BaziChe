import { createClient, readManifest, type Manifest } from '@azerothjs/http/api/shared';

import type { Api } from '../../../../backend/src/contract.ts';
import { sent } from './read-again.ts';

export type {
    Account,
    AdminVault,
    AchievementFamily,
    AchievementLadder,
    AchievementRarity,
    AchievementSummary,
    AchievementTier,
    Attestation,
    Challenge,
    CallHistory,
    CallView,
    CallsState,
    ChatMessage,
    CoinBalance,
    CoinBuyInput,
    CoinDaily,
    CoinHistory,
    CoinOffer,
    CoinOrderView,
    CoinPayment,
    CoinPort,
    CoinPreview,
    CoinPreviewInput,
    BazaarVerifyInput,
    GooglePlayVerifyInput,
    ConversationDevices,
    ConversationSigners,
    Device,
    DeviceList,
    DonationPaying,
    DonationPlayers,
    Donations,
    DonationsState,
    DonationView,
    ArchiveList,
    EpochState,
    EarnedAchievement,
    GameSummary,
    LiveCounts,
    MarketChoice,
    MarketPaying,
    MarketPositions,
    MarketPositionView,
    MarketsState,
    MarketView,
    PlayerRecord,
    GroupLinkFace,
    GroupLinks,
    GroupLog,
    GroupMembers,
    GroupPrivacy,
    GroupRequests,
    GroupReport,
    GroupReports,
    GroupRole,
    GroupSummary,
    ChannelPost,
    ChannelSummary,


    LeaderboardWindow,
    Standing,
    MatchHistory,
    MatchHistoryEntry,
    MatchLog,
    MatchPlay,
    MatchProof,
    MatchView,
    MatchWatch,
    WatchableTables,
    MuteSubject,
    Notification,
    NotificationKind,
    PartyInvite,
    PartyState,
    PartyView,
    PeerDevice,
    PeerSigner,
    PersonRecord,
    PersonSummary,
    PersonView,
    Privacy,
    Progress,
    RecoveryState,
    ServerInfo,
    SessionState,
    ShopBalance,
    ShopCollectionView,

    ShopOrders,
    ShopOrderView,
    ShopPurchase,
    ShopState,
    SiteNotice,
    SocialGraph,
    TableSeat,
    TableStatus,
    TableSummary,
    TableMoney,
    StakeQuote,
    VaultGame,
    VaultGames,
    VaultState,
    VoiceChatState,
    WalletCall
} from '../../../../backend/src/contract.ts';

export type {
    ClientFrame,
    PresenceEntry,
    PresenceState,
    ServerFrame
} from '../../../../backend/src/contract.ts';

export { ApiError, applyFieldErrors } from '@azerothjs/http/api/shared';

async function loadManifest(): Promise<Manifest>
{
    if (typeof document === 'undefined')
    {
        return {};
    }
    const embedded = readManifest();
    if (embedded !== undefined)
    {
        return embedded;
    }
    try
    {
        const response = await fetch('/api/_manifest');
        return response.ok ? await response.json() as Manifest : {};
    }
    catch
    {
        return {};
    }
}

export const REQUEST_MS = 15_000;

const refusals = new Set<() => void>();

export function onUnauthorized(listener: () => void)
{
    refusals.add(listener);

    return () =>
    {
        refusals.delete(listener);
    };
}

const heard = async (request: Request) =>
{
    const response = await sent(request, REQUEST_MS);

    if (response.status === 401)
    {
        for (const listener of [...refusals])
        {
            listener();
        }
    }

    return response;
};

export const client = createClient<Api>(await loadManifest(), {
    baseUrl: '/api',
    ...(typeof window !== 'undefined' ? { fetch: heard } : {})
});
