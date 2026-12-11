import { Notice, Season, Setting, StaffAction, StaffMember, Suspension } from '../../api/admin/index.ts';
import { EmailCode, PhoneCode, Session, SiweNonce, User, Wallet } from '../../api/auth/index.ts';
import { Call, CallParticipant } from '../../api/calls/index.ts';
import { Channel, ChannelMember, ChannelPost, ChannelVote } from '../../api/channels/index.ts';
import { ChatFile, Conversation, ConversationEpoch, ConversationMember, ConversationPin, EpochArchive, EpochKey, Message, VoiceNote, VoicePlay } from '../../api/chat/index.ts';
import { CoinBalance, CoinLedger, CoinOrder, DiscountCode } from '../../api/coins/index.ts';
import { Device, RecoveryNonce, RecoveryVault } from '../../api/devices/index.ts';
import { Donation, DonationsOff } from '../../api/donations/index.ts';
import { Block, FriendRequest, Friendship, Mute, Report } from '../../api/friends/index.ts';
import { Game, GameRule } from '../../api/games/index.ts';
import { Group, GroupBan, GroupEvent, GroupInvite, GroupMember, GroupMute, GroupReport, GroupRequest } from '../../api/groups/index.ts';
import { Market, MarketDisclosure, MarketPosition } from '../../api/markets/index.ts';
import { Match, MatchAction, MatchPlayer, PlayerStats } from '../../api/matches/index.ts';
import { Notification, PushSubscription } from '../../api/notifications/index.ts';
import { Achievement, Avatar, UserAchievement } from '../../api/profile/index.ts';
import { Discrepancy } from '../../api/reconcile/index.ts';
import { EquippedItem, OwnedItem, ShopCollection, ShopItem, ShopOrder } from '../../api/shop/index.ts';
import { SupportMessage, SupportTicket } from '../../api/support/index.ts';
import { SystemPlayer } from '../../api/system/index.ts';
import { QuickTable, Table, TableRemoval, TableSeat, TableStake } from '../../api/tables/index.ts';
import { Escrow, EscrowSeat, PaidAccount } from '../../api/vault/index.ts';

/**
 * Every entity, as each module exports it, in the order the data source has always been given them.
 *
 * Collected here rather than by a glob: TypeORM resolves a glob against `process.cwd()`, so one
 * finds nothing from another working directory and resurrects a stale compiled file from a
 * deleted entity. A module adds an entity by exporting it and naming it here.
 */
export const entities: Function[] = [
    Game, GameRule, Achievement,
    User, Avatar, Wallet, Session, SiweNonce, PhoneCode, EmailCode, Device,
    Friendship, FriendRequest, Block, Mute, Report, SupportTicket, SupportMessage,
    Conversation, ConversationMember, VoiceNote, ChatFile, Message, VoicePlay, ConversationPin, ConversationEpoch, EpochKey, EpochArchive,
    RecoveryVault, RecoveryNonce,
    Group, GroupMember, GroupBan, GroupMute, GroupInvite, GroupRequest, GroupEvent, GroupReport,
    Channel, ChannelMember, ChannelPost, ChannelVote,
    Call, CallParticipant,
    Table, TableSeat, TableRemoval, QuickTable,
    Match, MatchPlayer, MatchAction, PlayerStats, UserAchievement,
    Notification, PushSubscription,
    PaidAccount, TableStake, Escrow, EscrowSeat,
    StaffMember, StaffAction, Suspension, Notice, Season, Setting,
    ShopItem, ShopCollection, ShopOrder, OwnedItem, EquippedItem,
    Donation, DonationsOff,
    CoinBalance, CoinLedger, CoinOrder, DiscountCode,
    Market, MarketPosition, MarketDisclosure,
    Discrepancy,
    SystemPlayer
];
