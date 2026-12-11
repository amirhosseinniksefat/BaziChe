import { feature } from '@azerothjs/http/api';
import type { SessionGuard } from '../../core/http/auth.ts';
import { onlyAdmin } from '../../core/http/found.ts';
import { walletCall } from '../../core/lib/wire.ts';
import { supportList, supportListQuery, supportRef, supportReply, supportThread, supportThreadQuery } from '../support/support.contract.ts';
import type { SupportPort } from '../support/support.contract.ts';
import { vaultAmountInput } from '../vault/vault.contract.ts';
import {
    adminCheckClose,
    adminCheckClosed,
    adminChecks,
    adminChecksQuery,
    adminClearInput,
    adminCloseInput,
    adminCoinsAdjust,
    adminCoinsAdjustInput,
    adminDiscountCodeInput,
    adminDiscountCodes,
    adminDiscountCodeSetInput,
    adminFeeInput,
    adminGameFeeInput,
    adminGameInput,
    adminGiveInput,
    adminHistoryQuery,
    adminLiftInput,
    adminLive,
    adminLiveQuery,
    adminMarkets,
    adminMatches,
    adminMatchesQuery,
    adminMinorInput,
    adminNoteInput,
    adminNotice,
    adminNoticeEnd,
    adminNoticeInput,
    adminOverview,
    adminPauseInput,
    adminPeople,
    adminPeopleQuery,
    adminPerson,
    adminPlay,
    adminRate,
    adminRateInput,
    adminRefereeInput,
    adminReport,
    adminReports,
    adminReportsQuery,
    adminReviewInput,
    adminSeasonStart,
    adminSeasons,
    adminShop,
    adminShopFeatureInput,
    adminShopItemInput,
    adminShopMoney,
    adminShopOrders,
    adminShopOrdersQuery,
    adminShopRefundInput,
    adminShopRepriceInput,
    adminSignOutInput,
    adminSuspendInput,
    adminSystem,
    adminSystemGames,
    adminSystemPlayer,
    adminSystemPlayers,
    adminSystemPlayersQuery,
    adminSystemRetire,
    adminSystemSettings,
    adminSystemSwitch,
    adminTables,
    adminTablesQuery,
    adminTakeInput,
    adminVault,
    adminVoidInput,
    reportsWaiting,
    staffInput,
    staffList,
    staffLog,
    staffLogQuery
} from './admin.schema.ts';
import type { AdminPort } from './admin.types.ts';

/** Admin: the staff's tools, area by area: the routes. */
export function adminRoutes(ports: { admin: AdminPort; support: SupportPort }, session: SessionGuard)
{
    return {
        admin: feature('/admin', [session], (routes) => ({
            supportQueue: routes.get('/support', { query: supportListQuery, output: supportList },
                async (ctx) => onlyAdmin(await ports.support.queue(ctx.principal.userId, ctx.query))),
            supportThread: routes.get('/support/:id', { query: supportThreadQuery, output: supportThread },
                async (ctx) => onlyAdmin(await ports.support.read(ctx.principal.userId, ctx.params.id, ctx.query.before))),
            supportAnswer: routes.post('/support/:id/replies', { input: supportReply, output: supportRef },
                async (ctx) => onlyAdmin(await ports.support.answer(ctx.principal.userId, ctx.params.id, ctx.input))),
            supportClose: routes.post('/support/:id/close', { output: supportRef },
                async (ctx) => onlyAdmin(await ports.support.close(ctx.principal.userId, ctx.params.id))),

            vault: routes.get('/vault', { output: adminVault }, async (context) => onlyAdmin(await ports.admin.vault(context.principal.userId))),

            fee: routes.post('/vault/fee', { input: adminFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.fee(context.principal.userId, context.input.bps))),

            gameFee: routes.post('/vault/game-fee', { input: adminGameFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.gameFee(context.principal.userId, context.input.game, context.input.bps))),

            referee: routes.post('/vault/referee', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.referee(context.principal.userId, context.input.address))),

            ceiling: routes.post('/vault/ceiling', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.ceiling(context.principal.userId, context.input.amount))),

            fees: routes.post('/vault/fees', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.fees(context.principal.userId, context.input.amount))),

            pause: routes.post('/vault/pause', { input: adminPauseInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.pause(context.principal.userId, context.input.paused))),

            staff: routes.get('/staff', { output: staffList }, async (context) => onlyAdmin(await ports.admin.staff(context.principal.userId))),

            setStaff: routes.post('/staff', { input: staffInput, output: staffList },
                async (context) => onlyAdmin(await ports.admin.setStaff(context.principal.userId, context.input))),

            log: routes.get('/log', { query: staffLogQuery, output: staffLog },
                async (context) => onlyAdmin(await ports.admin.log(context.principal.userId, context.query))),

            people: routes.get('/people', { query: adminPeopleQuery, output: adminPeople },
                async (context) => onlyAdmin(await ports.admin.people(context.principal.userId, context.query))),

            person: routes.get('/people/:handle', { output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.person(context.principal.userId, context.params.handle))),

            history: routes.get('/people/:handle/history', { query: adminHistoryQuery, output: staffLog },
                async (context) => onlyAdmin(await ports.admin.history(context.principal.userId, context.params.handle, context.query.cursor ?? null))),

            note: routes.post('/people/:handle/notes', { input: adminNoteInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.note(context.principal.userId, context.params.handle, context.input))),

            suspend: routes.post('/people/:handle/suspend', { input: adminSuspendInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.suspend(context.principal.userId, context.params.handle, context.input))),

            lift: routes.post('/people/:handle/lift', { input: adminLiftInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.lift(context.principal.userId, context.params.handle, context.input))),

            clear: routes.post('/people/:handle/clear', { input: adminClearInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.clear(context.principal.userId, context.params.handle, context.input))),

            signOut: routes.post('/people/:handle/sign-out', { input: adminSignOutInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.signOut(context.principal.userId, context.params.handle, context.input))),

            minor: routes.post('/people/:handle/minor', { input: adminMinorInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.minor(context.principal.userId, context.params.handle, context.input))),

            giveLook: routes.post('/people/:handle/looks', { input: adminGiveInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.giveLook(context.principal.userId, context.params.handle, context.input))),

            takeLook: routes.post('/people/:handle/looks/:item/take', { input: adminTakeInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.takeLook(context.principal.userId, context.params.handle, context.params.item, context.input))),

            reports: routes.get('/reports', { query: adminReportsQuery, output: adminReports },
                async (context) => onlyAdmin(await ports.admin.reports(context.principal.userId, context.query))),

            reportsWaiting: routes.get('/reports/waiting', { output: reportsWaiting },
                async (context) => onlyAdmin(await ports.admin.reportsWaiting(context.principal.userId))),

            report: routes.get('/reports/:id', { output: adminReport },
                async (context) => onlyAdmin(await ports.admin.report(context.principal.userId, context.params.id))),

            review: routes.post('/reports/:id/review', { input: adminReviewInput, output: adminReport },
                async (context) => onlyAdmin(await ports.admin.review(context.principal.userId, context.params.id, context.input))),

            play: routes.get('/play', { output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.play(context.principal.userId))),

            switchGame: routes.post('/play/games/:game', { input: adminGameInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.switchGame(context.principal.userId, context.params.game, context.input))),

            liveMatches: routes.get('/play/matches', { query: adminMatchesQuery, output: adminMatches },
                async (context) => onlyAdmin(await ports.admin.liveMatches(context.principal.userId, context.query))),

            waitingTables: routes.get('/play/tables', { query: adminTablesQuery, output: adminTables },
                async (context) => onlyAdmin(await ports.admin.waitingTables(context.principal.userId, context.query))),

            voidMatch: routes.post('/play/matches/:id/void', { input: adminVoidInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.voidMatch(context.principal.userId, context.params.id, context.input))),

            closeTable: routes.post('/play/tables/:id/close', { input: adminCloseInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.closeTable(context.principal.userId, context.params.id, context.input))),

            overview: routes.get('/overview', { output: adminOverview },
                async (context) => onlyAdmin(await ports.admin.overview(context.principal.userId))),

            checks: routes.get('/checks', { query: adminChecksQuery, output: adminChecks },
                async (context) => onlyAdmin(await ports.admin.checks(context.principal.userId, context.query))),

            closeCheck: routes.post('/checks/:id/close', { input: adminCheckClose, output: adminCheckClosed },
                async (context) => onlyAdmin(await ports.admin.closeCheck(context.principal.userId, context.params.id, context.input))),

            live: routes.get('/live', { query: adminLiveQuery, output: adminLive },
                async (context) => onlyAdmin(await ports.admin.live(context.principal.userId, context.query))),

            notice: routes.get('/notice', { output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.notice(context.principal.userId))),

            stakeRate: routes.get('/money/rate', { output: adminRate },
                async (context) => onlyAdmin(await ports.admin.stakeRate(context.principal.userId))),

            setStakeRate: routes.post('/money/rate', { input: adminRateInput, output: adminRate },
                async (context) => onlyAdmin(await ports.admin.setStakeRate(context.principal.userId, context.input))),

            adjustCoins: routes.post('/money/coins/adjust', { input: adminCoinsAdjustInput, output: adminCoinsAdjust },
                async (context) => onlyAdmin(await ports.admin.adjustCoins(context.principal.userId, context.input))),

            discountCodes: routes.get('/money/codes', { output: adminDiscountCodes },
                async (context) => onlyAdmin(await ports.admin.discountCodes(context.principal.userId))),

            createDiscountCode: routes.post('/money/codes', { input: adminDiscountCodeInput, output: adminDiscountCodes },
                async (context) => onlyAdmin(await ports.admin.createDiscountCode(context.principal.userId, context.input))),

            setDiscountCode: routes.post('/money/codes/:id', { input: adminDiscountCodeSetInput, output: adminDiscountCodes },
                async (context) => onlyAdmin(await ports.admin.setDiscountCode(context.principal.userId, context.params.id, context.input))),

            putNotice: routes.post('/notice', { input: adminNoticeInput, output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.putNotice(context.principal.userId, context.input))),

            endNotice: routes.post('/notice/end', { input: adminNoticeEnd, output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.endNotice(context.principal.userId, context.input))),

            seasons: routes.get('/seasons', { output: adminSeasons },
                async (context) => onlyAdmin(await ports.admin.seasons(context.principal.userId))),

            startSeason: routes.post('/seasons', { input: adminSeasonStart, output: adminSeasons },
                async (context) => onlyAdmin(await ports.admin.startSeason(context.principal.userId, context.input))),

            shop: routes.get('/shop', { output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shop(context.principal.userId))),

            shopItem: routes.post('/shop/items/:id', { input: adminShopItemInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopItem(context.principal.userId, context.params.id, context.input))),

            shopFeature: routes.post('/shop/featured', { input: adminShopFeatureInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopFeature(context.principal.userId, context.input))),

            shopReprice: routes.post('/shop/reprice', { input: adminShopRepriceInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopReprice(context.principal.userId, context.input))),

            shopOrders: routes.get('/shop/orders', { query: adminShopOrdersQuery, output: adminShopOrders },
                async (context) => onlyAdmin(await ports.admin.shopOrders(context.principal.userId, context.query))),

            shopRefund: routes.post('/shop/orders/:id/refund', { input: adminShopRefundInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopRefund(context.principal.userId, context.params.id, context.input))),

            shopMoney: routes.get('/shop/money', { output: adminShopMoney },
                async (context) => onlyAdmin(await ports.admin.shopMoney(context.principal.userId))),

            shopWithdraw: routes.post('/shop/money/withdraw', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopWithdraw(context.principal.userId, context.input.amount))),

            shopSeller: routes.post('/shop/money/seller', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopSeller(context.principal.userId, context.input.address))),

            marketsMoney: routes.get('/markets/money', { output: adminMarkets },
                async (context) => onlyAdmin(await ports.admin.marketsMoney(context.principal.userId))),

            marketsOperator: routes.post('/markets/money/operator', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.marketsOperator(context.principal.userId, context.input.address))),

            shopPause: routes.post('/shop/money/pause', { input: adminPauseInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopPause(context.principal.userId, context.input.paused))),

            system: routes.get('/system', { output: adminSystem },
                async (context) => onlyAdmin(await ports.admin.system(context.principal.userId))),

            switchSystem: routes.post('/system/switch', { input: adminSystemSwitch, output: adminSystem },
                async (context) => onlyAdmin(await ports.admin.switchSystem(context.principal.userId, context.input))),

            setSystemGames: routes.post('/system/games', { input: adminSystemGames, output: adminSystem },
                async (context) => onlyAdmin(await ports.admin.setSystemGames(context.principal.userId, context.input))),

            setSystemSettings: routes.post('/system/settings', { input: adminSystemSettings, output: adminSystem },
                async (context) => onlyAdmin(await ports.admin.setSystemSettings(context.principal.userId, context.input))),

            systemPlayers: routes.get('/system/players', { query: adminSystemPlayersQuery, output: adminSystemPlayers },
                async (context) => onlyAdmin(await ports.admin.systemPlayers(context.principal.userId, context.query))),

            retireSystemPlayer: routes.post('/system/players/:handle/retire', { input: adminSystemRetire, output: adminSystemPlayer },
                async (context) => onlyAdmin(await ports.admin.retireSystemPlayer(context.principal.userId, context.params.handle, context.input)))
        }))
    };
}
