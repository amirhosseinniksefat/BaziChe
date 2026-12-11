/**
 * The backend's contract with the frontend: the ONE file under backend/src the application may import.
 *
 * Everything here is either a type or a pure value (constants, schema-derived helpers, the game engines
 * the browser runs itself). Nothing that touches the database, the network or Node belongs here, because
 * the browser bundle reaches through this file.
 */

export type { Api } from './api.ts';

// api/admin
export { ACTION_KINDS, outranks as adminOutranks, GRANTED_ROLES, isStaffRefusal, LIVE_PAGE, LOG_PAGE, may, NOTICE_HOURS, NOTICE_MAX, PEOPLE_LISTS, PEOPLE_PAGE, PLAY_PAGE, REPORT_LISTS, REPORTS_PAGE, SALE_HOURS, SEASON_NAME_MOST, SHOP_ORDERS_PAGE, STAFF_REFUSALS, STAFF_ROLES, SUSPEND_CATEGORIES } from './api/admin/admin.contract.ts';
export type { Ability, ActionKind, AdminCheck, AdminChecks, AdminCoinsAdjust, AdminDiscountCodes, AdminLive, AdminMarkets, AdminMatches, AdminNotice, AdminOverview, AdminPeople, AdminPerson, AdminPlay, AdminReport, AdminReports, AdminShop, AdminShopMoney, AdminShopOrders, AdminSystem, AdminSystemPlayer, AdminSystemPlayers, AdminTables, AdminVault, ClearPart, GrantedRole, MatchList, NoticeHours, PeopleList, ReportList, ReportOutcome, ReportStatus, SaleHours, SeasonView, StaffList, StaffLog, StaffRefusal, StaffRole, StuckKind, SuspendCategory, SuspendDays } from './api/admin/admin.contract.ts';

// api/auth
export type { Account, Challenge, SessionState } from './api/auth/auth.contract.ts';

// api/calls
export { CALL_ENDINGS, CALL_REFUSALS, CALL_ROOM } from './api/calls/calls.contract.ts';
export type { CallEnding, CallHistory, CallKind, CallRefusal, CallsState, CallView, VoiceChatState } from './api/calls/calls.contract.ts';

// api/channels
export { CHANNEL_BIO_MOST, CHANNEL_NAME_LEAST, CHANNEL_NAME_MOST, CHANNEL_TEXT_MOST, POLL_ANSWER_MOST, POLL_ANSWERS_LEAST, POLL_ANSWERS_MOST, POLL_QUESTION_MOST } from './api/channels/channels.contract.ts';
export type { ChannelPost, ChannelSummary } from './api/channels/channels.contract.ts';

// api/chat
export { albumMarkOf, EDIT_HOURS, epochCommitment, epochConfirmationText, FILE_ALBUM_LEAST, FILE_ALBUM_MOST, FILE_CAPTION_MOST, FILE_MOST, FILE_NAME_MOST, FILE_PHOTO_MOST, FILE_PHOTO_SIDE, FILE_THUMB_MOST, fileAad, isMessageRefusal, label, MEDIA_PAGE, messageAad, PROTOCOL, recipientList, sentFileOf, THREAD_MOST, THREAD_PAGE, threadSize, VOICE_FILE_MOST, VOICE_MOST_MS, VOICE_WAVE_BARS, voiceAad } from './api/chat/chat.contract.ts';
export type { AlbumMark, ChatMessage, ConversationSummary, EpochState, FileAs, FileRefusal, MediaKind, MessageAad, SentFile, VoiceRefusal } from './api/chat/chat.contract.ts';

// api/devices
export { deviceLine, namesDevice, RECOVERY_PROTOCOL, recoveryChallenge } from './api/devices/devices.contract.ts';
export type { ArchiveList, Attestation, ConversationDevices, ConversationSigners, Device, DeviceList, PeerDevice, PeerSigner, RecoveryState } from './api/devices/devices.contract.ts';

// api/coins
export { coinBalance, coinBuyInput, coinDaily, coinHistory, coinHistoryQuery, coinOffer, coinOrderView, coinPayment, coinPreview, coinPreviewInput, bazaarVerifyInput, googleplayVerifyInput } from './api/coins/coins.contract.ts';
export { type BazaarVerifyInput, type CoinBalance, type CoinBuyInput, type CoinDaily, type CoinHistory, type CoinOffer, type CoinOrderView, type CoinPayment, type CoinPort, type CoinPreview, type CoinPreviewInput, type GooglePlayVerifyInput } from './api/coins/coins.contract.ts';
export { bonusOf, COIN_ORDER_STATES, COIN_PACKS, COIN_START, COIN_STORES, dailyFor, DAILY_BASE, DAILY_MAX, DAILY_STEP, dayOf, DISCOUNT_CODE_PATTERN, discountBonusOf, ENTRY_LADDER, GAME_PRIZE_PER_PLAYER, houseOf, isCoinStore, isDiscountCode, isEntry, isPackSku, LEDGER_REASONS, type CoinOrderState, type CoinPack, type CoinPackSku, type CoinStore, type LedgerReason, normalizeCode, OPEN_FOR_MS, PACK_BONUS_PERCENT, packOf, potOf, previousDay, prizeFor, prizeOf, prizeShareOf, prizeTotalOf, STREAK_DAYS, TABLE_ENTRY_FEE, TABLE_PRIZE_MIN, TABLE_PRIZE_PER_PLAYER, totalOf, winnerShareOf } from './api/coins/coins.contract.ts';
export { COIN_REFUSALS, type CoinRefusal, isCoinRefusal } from './api/coins/coins.contract.ts';

// api/donations
export { isDonateRefusal } from './api/donations/donations.contract.ts';
export type { DonationPaying, DonationPlayers, Donations, DonationsState, DonationView } from './api/donations/donations.contract.ts';

// api/friends
export { NAMES_MAX, PEOPLE_FOUND_MAX, SEARCH_FROM, searchNeedle } from './api/friends/friends.contract.ts';
export type { MuteSubject, PersonSummary, PersonView, Privacy, SocialGraph } from './api/friends/friends.contract.ts';

// api/games
export type { GameSummary, LeaderboardWindow, LiveCounts, SiteNotice, Standing } from './api/games/games.contract.ts';

// api/groups
export { FACES, FIRST_MEMBERS_MOST, GROUP_LOG_PAGE, GROUP_REFUSALS, GROUP_REPORTS_PAGE, GROUP_RIGHTS, outranks as groupOutranks, LINK_HOURS, LINK_USES, mayIn, mayOn, MEMBERS_PAGE, MUTE_HOURS, PINS_MOST, RANK, SWITCH_DEFAULTS, SWITCHES } from './api/groups/groups.contract.ts';
export type { GroupAct, GroupEventKind, GroupLinkFace, GroupLinks, GroupLog, GroupMembers, GroupPrivacy, GroupRefusal, GroupReport, GroupReports, GroupRequests, GroupRight, GroupRole, GroupSummary, GroupSwitch, GroupSwitches } from './api/groups/groups.contract.ts';

// api/markets
export { isMarketRefusal } from './api/markets/markets.contract.ts';
export type { MarketChoice, MarketPaying, MarketPositions, MarketPositionView, MarketsState, MarketView } from './api/markets/markets.contract.ts';

// api/matches
export { isRefusal, REFUSALS as MATCH_REFUSALS } from './api/matches/matches.contract.ts';
export type { MatchProof, MatchView, MatchWatch, WatchableTables } from './api/matches/matches.contract.ts';

// api/meta
export type { ServerInfo } from './api/meta/meta.contract.ts';

// api/notifications
export { NOTICE_OF, NOTICES } from './api/notifications/notifications.contract.ts';
export type { Notice, Notification, NotificationKind } from './api/notifications/notifications.contract.ts';

// api/profile
export { checkHandle, handleFromAddress, normalizeHandle } from './api/profile/profile.contract.ts';
export type { AchievementFamily, AchievementLadder, AchievementRarity, AchievementSummary, AchievementTier, EarnedAchievement, HandleRefusal, MatchHistory, MatchHistoryEntry, PersonRecord, PlayerRecord, Progress } from './api/profile/profile.contract.ts';

// api/reconcile
export { CHECK_LISTS, CHECKS_PAGE } from './api/reconcile/reconcile.contract.ts';
export type { CheckFamily, CheckKind, CheckList, CheckResolution } from './api/reconcile/reconcile.contract.ts';

// api/shop
export { bundleOf, bundlePriceFor, BUNDLES, CELEBRATION_SLOT, COLLECTION_BLURBS, COLLECTION_NAMES, FEATURED_FIRST, GAME_SLOTS, isItemId, isRepricePercent, isShopRefusal, LEGENDARY_COLLECTIONS, lookOf, LOOKS, movedBy, OWNED_VIA, PROFILE_SLOTS, REPRICE_LEAST, REPRICE_MOST, repriced, SHOP_COLLECTIONS, SHOP_ITEM_STATUSES, SHOP_KINDS, SHOP_SLOTS, tableSlotsOf } from './api/shop/shop.contract.ts';
export type { LookId, OrderState, OwnedVia, ShopBalance, ShopCollection, ShopCollectionView, ShopGame, ShopItemStatus, ShopKind, ShopOrders, ShopOrderView, ShopPurchase, ShopSlot, ShopState } from './api/shop/shop.contract.ts';

// api/support
export { BODY_LIMIT, SUBJECT_LIMIT, SUPPORT_STATES } from './api/support/support.contract.ts';
export type { SupportStatus } from './api/support/support.contract.ts';

// api/system
export { isSkill, POOL_LEAST, POOL_MOST, SKILLS, WAIT_LEAST, WAIT_MOST } from './api/system/system.contract.ts';
export type { Skill } from './api/system/system.contract.ts';

// api/tables
export { chairFor, CLOCK_DEFAULT, clockOf, createParties, createRegistry, guestChairs, INVITE_MS, isPartyRefusal, isTableRefusal, PARTY_REFUSALS, quickOf, scopeFor, seatsByDefault, TABLE_NAME, TABLE_NAME_MAX, TABLE_REFUSALS, teamsOf } from './api/tables/tables.contract.ts';
export type { ClockId, Parties, Partners, PartyInvite, PartyState, PartyView, PartyWhy, QuickAsk, TableLinkAudience, TableMoney, TableRefusal, TableSeat, TableStatus, TableSummary, VoiceScope } from './api/tables/tables.contract.ts';

// api/vault
export { stakeQuote, vaultAmountInput, vaultBreakInput, vaultGame, vaultGames, vaultGamesQuery, vaultState, vaultTermsInput } from './api/vault/vault.contract.ts';
export { type StakeQuote, type VaultGame, type VaultGames, type VaultPort, type VaultState } from './api/vault/vault.contract.ts';
export { BREAK_DAYS, type BreakDays, coinOf, ELIGIBILITIES, type Eligibility, eligibilityOf, ESCROW_STATES, type EscrowState, fitsVault, LADDER_COINS, maskOf, MAX_FEE_BPS, MAX_STAKE_COINS, MAX_STAKE_NURA, MAX_STAKE_WEI, MIN_FEE_BPS, MIN_TABLE_STAKE, onLadder, seatsOfMask, STAKE_LADDER, STAKE_STEP_WEI, type VaultStanding, WEI_PER_NURA, weiOf } from './api/vault/vault.contract.ts';

// engines/backgammon/backgammon.engine
export { backgammonEngine } from './engines/backgammon/backgammon.engine.ts';

// engines/backgammon/rules/board
export { START as BACKGAMMON_START, BAR, facing, keyOf, OFF, pips } from './engines/backgammon/rules/board.ts';
export type { Hop, Side } from './engines/backgammon/rules/board.ts';

// engines/backgammon/rules/cube
export { cubeLive } from './engines/backgammon/rules/cube.ts';

// engines/backgammon/rules/engine
export { apply as backgammonApply, create as backgammonCreate, legalMoves as backgammonLegalMoves } from './engines/backgammon/rules/engine.ts';
export type { Die } from './engines/backgammon/rules/engine.ts';

// engines/backgammon/rules/moves
export { diceOf, stage } from './engines/backgammon/rules/moves.ts';

// engines/backgammon/rules/state
export type { BackgammonAction, BackgammonEvent, BackgammonState } from './engines/backgammon/rules/state.ts';

// engines/chess/chess.engine
export { chessEngine } from './engines/chess/chess.engine.ts';

// engines/chess/rules/board
export { START as CHESS_START, colourOf, EMPTY, fenOf, kindOf, nameOf, opponent, parseFen, pieceOf, squareNamed } from './engines/chess/rules/board.ts';
export type { Colour, Kind, Piece, Position, Promotion } from './engines/chess/rules/board.ts';

// engines/chess/rules/moves
export { attacked, legalMoves as chessLegalMoves, inCheck, kingOf, play } from './engines/chess/rules/moves.ts';
export type { Move } from './engines/chess/rules/moves.ts';

// engines/chess/rules/san
export { sanOf } from './engines/chess/rules/san.ts';

// engines/chess/rules/state
export type { ChessState } from './engines/chess/rules/state.ts';

// engines/engines.schema
export type { MatchLog, MatchPlay } from './engines/engines.schema.ts';

// engines/hokm/hokm.engine
export { hokmEngine } from './engines/hokm/hokm.engine.ts';

// engines/hokm/rules/cards
export { trickWinner } from './engines/hokm/rules/cards.ts';

// engines/hokm/rules/engine
export { autoplay, apply as hokmApply, create as hokmCreate, legalMoves as hokmLegalMoves } from './engines/hokm/rules/engine.ts';

// engines/hokm/rules/scoring
export { dealerOf } from './engines/hokm/rules/scoring.ts';

// engines/hokm/rules/state
export type { HokmEvent, HokmState } from './engines/hokm/rules/state.ts';

// engines/ludo/ludo.engine
export { ludoEngine } from './engines/ludo/ludo.engine.ts';

// engines/ludo/rules/board
export { cellAt, coloursFor, ENTRY, FINISHED, RING_CELLS, RING_STEPS, ringIndex, TOKENS_PER_PLAYER, YARD } from './engines/ludo/rules/board.ts';
export type { Cell, LudoColour } from './engines/ludo/rules/board.ts';

// engines/ludo/rules/engine
export { apply as ludoApply, create as ludoCreate } from './engines/ludo/rules/engine.ts';

// engines/ludo/rules/state
export type { EngineAction, GameEvent, LudoState } from './engines/ludo/rules/state.ts';

// engines/poker/poker.engine
export { pokerEngine } from './engines/poker/poker.engine.ts';

// engines/poker/rules/betting
export { toCall } from './engines/poker/rules/betting.ts';

// engines/poker/rules/engine
export { apply as pokerApply, create as pokerCreate, legalMoves as pokerLegalMoves } from './engines/poker/rules/engine.ts';

// engines/poker/rules/evaluator
export { evaluate } from './engines/poker/rules/evaluator.ts';
export type { Category } from './engines/poker/rules/evaluator.ts';

// engines/poker/rules/pots
export { leftOf, split, standing } from './engines/poker/rules/pots.ts';

// engines/poker/rules/state
export { blindsAt, HANDS_PER_LEVEL, OPENING as BLINDS_OPENING, STACK } from './engines/poker/rules/state.ts';
export type { PokerAction, PokerState, Street } from './engines/poker/rules/state.ts';

// engines/shared/cards
export { cardOf, rankOf, RANKS, suitOf, SUITS } from './engines/shared/cards.ts';
export type { Rank, Suit } from './engines/shared/cards.ts';

// engines/shared/engine
export type { Draws, Engine, ForfeitReason, Moment, TableConfig } from './engines/shared/engine.ts';

// engines/shared/fair
export { bytesOf, hexOf, OPENING, seedOf, stakeDraws, stakeMatchId } from './engines/shared/fair.ts';

// engines/shared/pauses
export { PAUSES } from './engines/shared/pauses.ts';

// engines/shared/sides
export { partnerOf, sideOf, variantOf } from './engines/shared/sides.ts';

// engines/shared/turns
export { nextMissForfeits, turnMs, WATCH_TAIL } from './engines/shared/turns.ts';

// core/chain/stake
export { commitOf, STAKE_FIELDS, stakeDigest, stakeDomain } from './core/chain/stake.ts';

// core/db/wallet-fixtures
export { WALLET_FIXTURES } from './dev/wallet-fixtures.ts';

// core/lib/hash
export { hmacSha256, keccak } from './core/lib/hash.ts';

// core/lib/naming
export { normalizeName } from './core/lib/naming.ts';

// core/lib/wire
export type { WalletCall } from './core/lib/wire.ts';

// core/ops/measures
export { ALERT_ABILITY, MOVES, REFUSALS as OPS_REFUSALS, QUEUES, WORKERS } from './core/ops/measures.ts';
export type { AlertKind, Queue, Worker } from './core/ops/measures.ts';

// core/realtime/frames
export { FRAME_FLOORS, SEE_MOST } from './core/realtime/frames.ts';
export type { ClientFrame, PresenceEntry, PresenceState, ServerFrame } from './core/realtime/frames.ts';
