import type { AdminPort } from './api/admin/admin.contract.ts';
import { adminRoutes } from './api/admin/admin.routes.ts';
import type { IdentityPort } from './api/auth/auth.contract.ts';
import { authRoutes } from './api/auth/auth.routes.ts';
import type { CallPort } from './api/calls/calls.contract.ts';
import { callsRoutes } from './api/calls/calls.routes.ts';
import type { ChannelPort } from './api/channels/channels.contract.ts';
import { channelsRoutes } from './api/channels/channels.routes.ts';
import type { ChatPort } from './api/chat/chat.contract.ts';
import { chatRoutes } from './api/chat/chat.routes.ts';
import type { DevicePort } from './api/devices/devices.contract.ts';
import type { DiamondPort } from './api/diamonds/diamonds.contract.ts';
import { diamondsRoutes } from './api/diamonds/diamonds.routes.ts';
import { devicesRoutes } from './api/devices/devices.routes.ts';
import type { DonatePort } from './api/donations/donations.contract.ts';
import { donationsRoutes } from './api/donations/donations.routes.ts';
import type { SocialPort } from './api/friends/friends.contract.ts';
import { friendsRoutes } from './api/friends/friends.routes.ts';
import type { CataloguePort } from './api/games/games.contract.ts';
import { gamesRoutes } from './api/games/games.routes.ts';
import type { GroupPort } from './api/groups/groups.contract.ts';
import { groupsRoutes } from './api/groups/groups.routes.ts';
import type { MarketPort } from './api/markets/markets.contract.ts';
import { marketsRoutes } from './api/markets/markets.routes.ts';
import type { MatchPort } from './api/matches/matches.contract.ts';
import { matchesRoutes } from './api/matches/matches.routes.ts';
import type { MetaPort } from './api/meta/meta.contract.ts';
import { metaRoutes } from './api/meta/meta.routes.ts';
import type { NotifyPort } from './api/notifications/notifications.contract.ts';
import { notificationsRoutes } from './api/notifications/notifications.routes.ts';
import { profileRoutes } from './api/profile/profile.routes.ts';
import type { ShopPort } from './api/shop/shop.contract.ts';
import { shopRoutes } from './api/shop/shop.routes.ts';
import type { SupportPort } from './api/support/support.contract.ts';
import { supportRoutes } from './api/support/support.routes.ts';
import type { PartyPort, TablePort } from './api/tables/tables.contract.ts';
import { tablesRoutes } from './api/tables/tables.routes.ts';
import type { VaultPort } from './api/vault/vault.contract.ts';
import { vaultRoutes } from './api/vault/vault.routes.ts';
import type { WalletPort } from './api/wallet/wallet.contract.ts';
import { walletRoutes } from './api/wallet/wallet.routes.ts';
import { requireSession } from './core/http/auth.ts';

/**
 * Every port the API may reach: each module's, intersected. `core/compose.ts` builds them; the
 * routes only ever see the slice of this they name.
 */
export type Ports =
    & { meta: MetaPort }
    & { catalogue: CataloguePort }
    & { identity: IdentityPort }
    & { device: DevicePort }
    & { notify: NotifyPort }
    & { social: SocialPort }
    & { group: GroupPort }
    & { channels: ChannelPort }
    & { chat: ChatPort }
    & { calls: CallPort }
    & { shop: ShopPort }
    & { vault: VaultPort }
    & { wallet: WalletPort }
    & { donate: DonatePort }
    & { diamonds: DiamondPort }
    & { markets: MarketPort }
    & { table: TablePort; party: PartyPort }
    & { match: MatchPort }
    & { support: SupportPort }
    & { admin: AdminPort };

/**
 * The whole API, declared once: every module's features, combined.
 *
 * Every route name is written exactly once, in its module's `<module>.routes.ts`: it keys this
 * object, the manifest, the browser's `client.<feature>.<route>`, and the OpenAPI operation. The
 * order here is the manifest's order.
 *
 * Handlers are taken from `ports` rather than imported, which is what keeps this file - and
 * therefore the browser's typed client - clear of the server's decorated entities: a routes file
 * imports only schemas, types and contracts.
 */
export function buildApi(ports: Ports)
{
    const session = requireSession((request) => ports.identity.principal(request));

    return {
        ...metaRoutes(ports),
        ...gamesRoutes(ports),
        ...authRoutes(ports, session),
        ...profileRoutes(ports),
        ...adminRoutes(ports, session),
        ...vaultRoutes(ports, session),
        ...walletRoutes(ports, session),
        ...shopRoutes(ports, session),
        ...donationsRoutes(ports, session),
        ...diamondsRoutes(ports, session),
        ...marketsRoutes(ports, session),
        ...supportRoutes(ports, session),
        ...friendsRoutes(ports, session),
        ...groupsRoutes(ports, session),
        ...channelsRoutes(ports, session),
        ...tablesRoutes(ports, session),
        ...callsRoutes(ports, session),
        ...matchesRoutes(ports, session),
        ...notificationsRoutes(ports, session),
        ...devicesRoutes(ports, session),
        ...chatRoutes(ports, session)
    };
}

/** The shape the browser builds its client from. Types only - erased at build. */
export type Api = ReturnType<typeof buildApi>;
