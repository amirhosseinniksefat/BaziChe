import { Dynamic, type MountNode, onCleanup, untrack, useHead, useNavigate, useParams, useRoute, createSignal, createMemo, createEffect, onMount, Show, h, componentScope } from 'azerothjs';

import ConfirmSheet from '../../../shared/ui/confirm-sheet.ts';
import Page from '../../../shared/ui/page.ts';
import PlayHeader from '../components/play-header.component.ts';
import LazyMarketDoor from '../components/lazy-market-door.component.ts';
import TableDock from '../components/table-dock.component.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import type { GameId } from '../../../shared/data/games.ts';
import { inPlay } from '../../../engine/core/match.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import Badge from '../../../shared/ui/badge.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useChat } from '../../chat/stores/chat.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { SHORT_MAX, useDevice } from '../../../shared/stores/device.store.ts';
import { useVoice } from '../../calls/stores/voice.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { startBed } from '../stores/bed-loader.ts';
import type { BedState } from '../../../engine/core/bed.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { useWatch, type Watched as WatchedGame } from '../stores/watch.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useShell } from '../../../shared/stores/shell.store.ts';
import { TOAST_ACTION_DURATION, useToasts } from '../../../shared/stores/toasts.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';
import Panel from '../../../shared/ui/panel.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import { gistOf } from '../../chat/components/gist.ts';
import { holdScreen } from '../../../shared/lib/wake-lock.ts';
import { watchEdge, watchFold, watchSheet, type SheetSize } from '../../../shared/lib/sheet-room.ts';
import { chunk, reloadPage } from '../../../shared/lib/chunks.ts';
import { inviteTo } from '../lib/invite-sheet.ts';
import { leaveLead, whyRefused } from '../lib/open-table.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';
import { joinVoice } from '../../calls/lib/join-voice.ts';
import { BOARDS, drawable, stakedOf, type BoardComponent, type Staked } from '../components/boards.ts';
import { turnMs } from '../../../../../backend/src/contract.ts';
import { feeFor } from '../../../../../backend/src/contract.ts';
import { asDynamic } from '../../../shared/lib/dynamic.ts';

const RESULT_VISIBLE_MS = 10_000;

export default function PlayPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const lobby = useLobby();
        const voice = useVoice();
        const board = useBoard();
        const settings = useSettings();
        const catalogue = useCatalogue();
        const device = useDevice();
        const watch = useWatch();
        const overlay = useOverlay();
        const shell = useShell();
        const toasts = useToasts();
        const vaults = useVault();
        const params = useParams();
        const { navigate } = useNavigate();
        const chat = useChat();
        const people = usePeople();

        const mine = untrack(() => params().id ?? '');
        const [chatOpen, setChatOpen] = createSignal(false);
        const [chatWide, setChatWide] = createSignal(false);
        const [arena, setArena] = createSignal<HTMLElement | null>(null);
        let sheetBox: HTMLElement | null = null;
        const [starting, setStarting] = createSignal(false);
        let Board: BoardComponent | null = null;

        let Chat: ((props: { conversationId: string; class?: string; closeIcon?: 'panel-close' | 'close'; wide?: boolean; onResize?: () => void; onClose?: () => void }) => MountNode) | null = null;
        const [chatReady, setChatReady] = createSignal(false);
        let Watched: ((props: { watch: WatchedGame; events: EventBatch; onDone?: () => void }) => MountNode) | null = null;

        let watchAsked = false;
        const [watchReady, setWatchReady] = createSignal(false);
        const [watchLost, setWatchLost] = createSignal(false);
        let Lobby: typeof import('../components/lobby-panel.component.ts').default | null = null;

        let lobbyAsked = false;
        const [lobbyReady, setLobbyReady] = createSignal(false);
        const [lobbyLost, setLobbyLost] = createSignal(false);
        let talk: Record<string, string> = {};

        let version = 0;
        const [stamp, setStamp] = createSignal(0);
        const publish = () =>
        {
            version += 1;
            setStamp.set(version);
        };
        const speech = createMemo(() => ((): Record<string, string> => (stamp() >= 0 ? { ...talk } : {}))());
        let heard = new Set<string>();

        let primed = false;

        let hush: (() => void)[] = [];

        let offer = '';

        let resultShown = '';
        let cancelReturn = () => {};

        const stranded = new Map<string, string>();

        const withdraw = () =>
        {
            if (offer !== '')
            {
                toasts.dismiss(offer);
                offer = '';
            }
        };
        const [drawn, setDrawn] = createSignal('');
        const route = useRoute();
        createEffect(() => {
            const here = route().pathname;
            const id = params().id ?? '';

            if (id !== '' && here.startsWith('/app/play/'))
            {
                lobby.open(id, params().token);
            }
        });
        onMount(() => {
            const release = shell.claimTitle(() => title());

            void import('../components/table-chat.component.ts').then((module) =>
            {
                Chat = module.default;
                setChatReady.set(true);
            });

            return () =>
            {
                release();
                withdraw();
                cancelReturn();

                for (const toast of stranded.values())
                {
                    toasts.dismiss(toast);
                }

                stranded.clear();

                if (untrack(voice.table) === mine)
                {
                    voice.leave();
                }

                for (const stop of hush)
                {
                    stop();
                }
                hush = [];

                const held = untrack(lobby.openId);

                if (held === mine || held === '')
                {
                    lobby.close();
                    board.close();
                    watch.close();
                }
            };
        });
        const table = createMemo(() => lobby.table());
        createEffect(() => {
            if (params().token !== undefined && table() !== null && table()!.id === params().id && table()!.mine !== undefined)
            {
                navigate(`/app/play/${ table()!.id }`, { replace: true });
            }
        });
        const loading = createMemo(() => lobby.loading() && table() === null);
        const failed = createMemo(() => lobby.failed() !== null && table() === null && !lobby.loading());
        const seated = createMemo(() => table()?.mine !== undefined);
        const talkable = createMemo(() =>
        {
            const tableNow = table();
            return seated() && tableNow !== null && tableNow.voice !== 'off' && tableNow.status !== 'closed';
        });
        let entered = '';
        createEffect(() => {
            const id = talkable() ? table()!.id : null;
            const joined = voice.table();

            if (id === null)
            {
                entered = '';
            }

            if (joined !== null && joined !== id)
            {
                voice.leave();
                return;
            }

            if (id !== null && joined === null && id !== entered && untrack(settings.settings).voiceAutoJoin)
            {
                entered = id;
                void joinVoice(id);
            }
        });
        const amHost = createMemo(() => table()?.chairs.find((chair) => chair.seat === table()!.mine)?.host === true);
        createEffect(() => {
            const apart = voice.unreached();

            for (const who of apart)
            {
                if (!stranded.has(who))
                {
                    const person = people.byHandle(who);

                    stranded.set(who, toasts.show({
                        kind: 'warning',
                        icon: 'voice-off',
                        text: locale.t('voice.unreached', { name: person === null ? who : locale.text(person.displayName) }),
                        duration: TOAST_ACTION_DURATION,
                        dedupe: `voice-unreached-${ who }`
                    }));
                }
            }

            for (const [who, toast] of [...stranded])
            {
                if (!apart.includes(who))
                {
                    toasts.dismiss(toast);
                    stranded.delete(who);
                }
            }
        });
        let offered = '';
        createEffect(() => {
            const id = talkable() ? table()!.id : null;
            const calling = voice.table() !== null;

            if (id === null || calling)
            {
                withdraw();
            }

            if (id === null)
            {
                offered = '';
                return;
            }

            if (!calling && !untrack(settings.settings).voiceAutoJoin && id !== offered)
            {
                offered = id;
                offer = toasts.show({
                    kind: 'info',
                    icon: 'voice',
                    text: locale.t(untrack(lobby.table)?.voice === 'team' ? 'voice.offeredTeam' : 'voice.offered'),
                    action: { label: locale.t('voice.join'), run: () => void joinVoice(id, true) },
                    dedupe: `voice-offer-${ id }`
                });
            }
        });
        const switchVoice = () =>
        {
            const current = untrack(lobby.table);

            if (current === null)
            {
                return;
            }

            const on = current.voice === 'off';

            void lobby.setVoice(current.id, on ? 'table' : 'off')
                .then(() => toasts.show({ kind: 'success', text: locale.t(on ? 'voice.turnedOn' : 'voice.turnedOff'), dedupe: 'table-voice' }))
                .catch((error: unknown) => toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, 'voice.switchFailed', 'voice.refused.playing')), dedupe: 'table-voice' }));
        };

        const switchScope = () =>
        {
            const current = untrack(lobby.table);

            if (current === null || current.voice === 'off')
            {
                return;
            }

            const next = current.voice === 'team' ? 'table' : 'team';

            void lobby.setVoice(current.id, next)
                .then(() => toasts.show({ kind: 'success', text: locale.t(next === 'team' ? 'voice.nowTeam' : 'voice.nowTable'), dedupe: 'table-voice' }))
                .catch((error: unknown) => toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, 'voice.switchFailed', 'voice.refused.playing')), dedupe: 'table-voice' }));
        };
        const closed = createMemo(() => table()?.status === 'closed');
        const matchId = createMemo(() =>
        {
            const tableNow = table();
            return (seated() ? tableNow?.matchId : undefined) ?? (closed() ? tableNow?.lastMatchId : undefined);
        });
        const behind = createMemo(() =>
        {
            const matchIdNow = matchId();
            return matchIdNow !== undefined && board.match()?.id !== matchIdNow;
        });
        const unfetched = createMemo(() => behind() && board.lost());
        const showing = createMemo(() =>
        {
            const matchIdNow = matchId();
            return matchIdNow !== undefined && board.match()?.id === matchIdNow;
        });
        const awake = createMemo(() => showing() && board.match()!.finishedAt === undefined);
        createEffect(() => {
            if (awake())
            {
                onCleanup(holdScreen());
            }
        });
        const [bed, setBed] = createSignal<BedState>('off');
        const backdrop = createMemo(() =>
        {
            const tableNow = table();
            return tableNow !== null && tableNow.id === mine && tableNow.status !== 'closed' ? tableNow.game : '';
        });
        createEffect(() => {
            if (backdrop() !== '')
            {
                const quiet = startBed(mine, backdrop() as GameId, (state) => setBed.set(state));

                onCleanup(() =>
                {
                    quiet();
                    setBed.set('off');
                });
            }
        });
        const ready = createMemo(() => { const tableNow = table(); return tableNow !== null
            && tableNow.status === 'ready'
            && tableNow.chairs.every((chair) => chair.ready); });
        const title = createMemo(() => { const tableNow = table(); return tableNow !== null
            ? locale.t(catalogue.byId(tableNow.game as GameId).nameKey)
            : locale.t(loading() ? 'common.loading' : (failed() ? 'state.errorTitle' : 'play.notFound')); });
        useHead({ title: () => title() });
        const sideways = createMemo(() => device.landscape() && device.height() <= SHORT_MAX);
        const floating = createMemo(() => !sideways() && (device.posture() === 'sidebar' || (device.posture() === 'rail' && device.landscape())));
        const hasChat = createMemo(() => seated() && table()?.conversationId !== undefined);
        const room = createMemo(() => table()?.conversationId ?? '');
        const missing = createMemo(() => !loading() && !failed() && table() === null);
        const closedLead = createMemo(() => locale.t(table()?.closedBy === 'staff' ? 'play.closedLead.staff' : 'play.closedLead'));
        const dealing = createMemo(() => behind() && !showing() && !unfetched());
        const lobbyOpen = createMemo(() => seated() && !showing() && !behind());
        const removed = createMemo(() => table()?.removed === true);
        const seatOffered = createMemo(() => !removed());
        const spectated = createMemo(() => watch.view());
        const watching = createMemo(() =>
        {
            const tableNow = table();
            return !seated() && tableNow !== null && (tableNow.matchId !== undefined || spectated()?.match.tableId === tableNow.id);
        });
        const opened = createMemo(() =>
        {
            const tableNow = table();
            return tableNow !== null && (!closed() || matchId() !== undefined || watching()) ? tableNow : null;
        });
        const backable = createMemo(() => { const tableNow = table(); const spectatedNow = spectated(); return watching() && tableNow !== null && tableNow.privacy === 'public' && tableNow.mode === 'live'
            ? tableNow.matchId ?? (spectatedNow?.match.tableId === tableNow.id ? spectatedNow.match.id : null)
            : null; });
        const marketable = createMemo(() => backable() !== null);
        const standing = createMemo(() =>
        {
            const tableNow = table();
            return !seated() && !showing() && tableNow !== null && tableNow.matchId === undefined && !watching();
        });
        const roomOpen = createMemo(() => !closed() && (lobbyOpen() || standing()));
        const paused = createMemo(() =>
        {
            const tableNow = table();
            return tableNow !== null && catalogue.status(tableNow.game as GameId) === 'disabled';
        });
        const startable = createMemo(() => !showing() && ready() && seated() && table()?.stake === undefined && !paused());
        const watched = createMemo(() => watchReady() ? spectated() : null);
        const callAt = createMemo(() => talkable() ? table()?.id : undefined);
        const settledCall = createMemo(() =>
        {
            const tableNow = table();
            return tableNow !== null && tableNow.status !== 'closed' && !(tableNow.teams && tableNow.matchId !== undefined);
        });
        const hostVoice = createMemo(() => amHost() && settledCall() ? table()!.voice !== 'off' : undefined);
        const hostScope = createMemo(() =>
        {
            const tableNow = table();
            return amHost() && settledCall() && tableNow!.teams && tableNow!.voice !== 'off'
                ? tableNow!.voice === 'team'
                : undefined;
        });
        const railOpen = createMemo(() => settings.settings().railOpen);
        const cardOpen = createMemo(() => floating() && hasChat() && railOpen());
        const sheetVisible = createMemo(() => !floating() && hasChat() && chatOpen());
        onCleanup(toasts.lift());
        const halfSheet = createMemo(() => sheetVisible() && !sideways() && !chatWide());
        const [sheet, setSheet] = createSignal<SheetSize | null>(null);
        createEffect(() => {
            if (!halfSheet() || arena() === null || sheetBox === null)
            {
                setSheet.set(null);
                return;
            }

            onCleanup(watchSheet(arena()!, sheetBox, (size) => setSheet.set(size)));
        });
        const over = createMemo(() =>
        {
            const sheetNow = sheet();
            return halfSheet() && sheetNow !== null && sheetNow.height > sheetNow.pad;
        });
        const [folded, setFolded] = createSignal(false);
        createEffect(() => {
            if (sheetVisible() || floating() || sideways() || arena() === null)
            {
                setFolded.set(false);
                return;
            }

            onCleanup(watchFold(arena()!, (fold) => setFolded.set(fold)));
        });
        const besideSheet = createMemo(() => sheetVisible() && sideways());
        const underHead = createMemo(() => sheetVisible() && !sideways() && chatWide());
        const [head, setHead] = createSignal(0);
        createEffect(() => {
            const header = underHead() ? arena()?.querySelector<HTMLElement>('header') ?? null : null;

            if (header === null)
            {
                setHead.set(0);
                return;
            }

            onCleanup(watchEdge(header, (bottom) => setHead.set(bottom)));
        });
        const rowStyle = createMemo(() => { const sheetNow = sheet(); const headNow = head(); return [
            halfSheet() && sheetNow !== null ? `--sheet: ${ sheetNow.pad }px; --sheet-h: ${ sheetNow.height }px` : '',
            underHead() && headNow > 0 ? `--head: ${ headNow }px` : ''
        ].filter(Boolean).join('; '); });
        const chatShown = createMemo(() => cardOpen() || sheetVisible());
        const openChat = createMemo(() => hasChat() && !chatShown()
            ? () =>
            {
                if (floating())
                {
                    settings.update({ railOpen: true });
                    return;
                }

                setChatOpen.set(true);
            }
            : undefined);
        const closeChat = () =>
        {
            if (floating())
            {
                settings.update({ railOpen: false });
                return;
            }

            setChatOpen.set(false);
        };
        const said = createMemo(() => chat.openId() === room() ? chat.messages() : []);
        const unread = createMemo(() =>
        {
            const roomNow = room();
            return roomNow === '' ? 0 : chat.unread(roomNow);
        });
        const preview = createMemo(() => ((): string =>
        {
            if (unread() === 0)
            {
                return '';
            }

            const last = [...said()].reverse().find((message) => (message.kind === 'text' || message.kind === 'voice' || message.kind === 'file') && message.from !== lobby.me());

            if (last === undefined)
            {
                return '';
            }

            const person = people.byHandle(last.from);

            return `${ person === null ? last.from : locale.text(person.displayName) }: ${ gistOf(last, locale) }`;
        })());
        createEffect(() => {
            const lines = said();
            const settled = chat.openId() === room() && room() !== '' && !chat.threadLoading();
            const fresh = lines.filter((message) => (message.kind === 'text' || message.kind === 'voice' || message.kind === 'file') && !heard.has(message.id));

            if (!primed)
            {
                if (settled)
                {
                    primed = true;
                    heard = new Set(lines.map((message) => message.id));
                }
                return;
            }

            heard = new Set([...heard, ...lines.map((message) => message.id)]);

            for (const message of fresh)
            {
                const who = message.from;
                const text = gistOf(message, locale);

                talk = { ...talk, [who]: text };
                publish();

                hush.push(runtime().clock.after(4500, () =>
                {
                    if (talk[who] === text)
                    {
                        talk = Object.fromEntries(Object.entries(talk).filter(([key]) => key !== who));
                        publish();
                    }
                }));
            }
        });
        createEffect(() => {
            const open = chatShown();
            const waiting = unread();

            if (open && waiting > 0 && room() !== '')
            {
                void chat.markRead(room());
            }
        });
        const gone = createMemo(() => (() =>
        {
            const current = board.match();

            return showing() && current !== null && current.finishedAt === undefined
                && current.players.some((player) => player.seat === current.mine && player.result !== undefined);
        })());
        const resigning = createMemo(() => (() =>
        {
            const current = board.match();

            return seated() && showing() && current !== null && inPlay(current);
        })());
        const resign = async () =>
        {
            const yes = await overlay.open(
                ConfirmSheet,
                {
                    title: locale.t('match.resign.title'),
                    lead: locale.t('match.resign.lead'),
                    confirm: locale.t('match.resign.confirm'),
                    destructive: true
                },
                { label: locale.t('match.resign.title') }
            ).closed;

            if (yes === true)
            {
                await board.resign();
            }
        };
        const playing = createMemo(() => showing() ? (board.match()?.game ?? '') : '');
        const played = createMemo(() =>
        {
            const playingNow = playing();
            return playingNow !== '' && drawn() === playingNow ? board.match() : null;
        });
        const [boardFailed, setBoardFailed] = createSignal(false);
        const draw = (want: string) =>
        {
            setBoardFailed.set(false);

            const load = BOARDS[want];

            if (load === undefined)
            {
                return;
            }

            void load().then((module) =>
            {
                if (playing() !== want)
                {
                    return;
                }

                Board = module.default;
                setDrawn.set(want);
            }).catch(() =>
            {
                if (playing() === want)
                {
                    setBoardFailed.set(true);
                }
            });
        };

        const reload = () => void reloadPage();

        const retry = () =>
        {
            if (unfetched())
            {
                void board.refresh().catch(() => undefined);
                return;
            }

            reload();
        };
        createEffect(() => {
            const want = playing();

            if (want === '' || want === drawn())
            {
                return;
            }

            draw(want);
        });
        const vaultHeld = createMemo(() => vaults.state());
        const vaultOpen = createMemo(() =>
        {
            const vaultHeldNow = vaultHeld();
            return vaultHeldNow !== null && vaultHeldNow.configured ? vaultHeldNow : null;
        });
        const staked = createMemo(() =>
        {
            const tableNow = table();
            const vaultOpenNow = vaultOpen();
            return tableNow === null
                ? undefined
                : stakedOf(
                    tableNow,
                    vaultOpenNow === null ? 0 : feeFor(vaultOpenNow, tableNow.game),
                    vaultOpenNow?.chainId ?? 0,
                    vaultOpenNow?.balances?.free
                );
        });
        const paidSeat = createMemo(() => seated() && table()?.stake !== undefined);
        createEffect(() => {
            if (paidSeat())
            {
                onCleanup(vaults.listen());
            }
        });
        const afterResult = (id: string) =>
        {
            if (resultShown === id)
            {
                return;
            }

            resultShown = id;
            cancelReturn();
            const clock = runtime().clock;
            let remaining = RESULT_VISIBLE_MS;
            let visibleSince: number | null = null;
            let cancelTick = () => {};

            const visibility = () =>
            {
                cancelTick();

                if (visibleSince !== null)
                {
                    remaining -= clock.now() - visibleSince;
                    visibleSince = null;
                }

                if (!document.hidden)
                {
                    visibleSince = clock.now();
                    cancelTick = clock.after(Math.max(0, remaining), () =>
                    {
                        cancelReturn();

                        if (untrack(board.match)?.id === id && untrack(() => route().pathname) === `/app/play/${ mine }`)
                        {
                            navigate('/app/games', { replace: true });
                        }
                    });
                }
            };

            document.addEventListener('visibilitychange', visibility);
            cancelReturn = () =>
            {
                cancelTick();
                document.removeEventListener('visibilitychange', visibility);
            };
            visibility();
        };

        const boardProps = (match: MatchView): { match: MatchView; events: EventBatch; stake?: Staked; speech: Record<string, string>; turnMs: number; onResult: (id: string) => void } => ({
            match,
            events: board.events(),
            stake: staked(),
            speech: speech(),
            turnMs: turnMs(table()?.mode ?? 'live'),
            onResult: afterResult
        });
        createEffect(() => {
            const id = matchId();

            if (id !== undefined)
            {
                if (board.openId() !== id)
                {
                    board.open(id);
                }

                return;
            }

            board.close();
        });
        const drawWatch = () =>
        {
            watchAsked = true;

            void chunk(() => import('../components/watch-board.component.ts'))().then((module) =>
            {
                Watched = module.default;
                setWatchReady.set(true);
            }).catch(() =>
            {
                setWatchLost.set(true);
            });
        };

        const leaveWatch = () => watch.close();

        const rewatch = () =>
        {
            if (Watched === null)
            {
                reload();
            }
            else
            {
                watch.retry();
            }
        };
        createEffect(() => {
            const id = table()?.matchId;
            const here = table()?.id;

            if (seated() || here === undefined)
            {
                watch.close();
            }
            else if (id !== undefined)
            {
                watch.open(id);

                if (!watchAsked)
                {
                    drawWatch();
                }
            }
            else if (untrack(() => watch.view())?.match.tableId === here)
            {
                watch.settle();
            }
            else
            {
                watch.close();
            }
        });
        const drawLobby = () =>
        {
            lobbyAsked = true;

            void chunk(() => import('../components/lobby-panel.component.ts'))().then((module) =>
            {
                Lobby = module.default;
                setLobbyReady.set(true);
            }).catch(() =>
            {
                setLobbyLost.set(true);
            });
        };
        createEffect(() => {
            if (!lobbyAsked && (roomOpen() || lobby.seated().some((one) => one.id === mine && one.matchId === undefined)))
            {
                drawLobby();
            }
        });
        const starter = (step: (tableId: string) => Promise<void>) => async () =>
        {
            if (table() === null || starting())
            {
                return;
            }

            setStarting.set(true);

            try
            {
                await step(table()!.id);
            }
            catch (error)
            {
                toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, 'state.errorLead')) });
            }
            finally
            {
                setStarting.set(false);
            }
        };

        const begin = starter((tableId) => lobby.begin(tableId));

        const copyLink = async () =>
        {
            if (table() === null)
            {
                return;
            }
            const token = table()!.linkToken ?? params().token;
            const path = `/app/play/${ table()!.id }${ token === undefined ? '' : `/invite/${ token }` }`;
            await copyText(`${ window.location.origin }${ path }`, 'play.lobby.copied');
        };

        const sitDown = async () =>
        {
            if (table() === null)
            {
                return;
            }
            try
            {
                const seat = await lobby.claim(table()!.id);

                toasts.show(seat === null
                    ? { kind: 'warning', text: locale.t('play.table.tooLate') }
                    : { kind: 'success', text: locale.t('play.table.satDown') });
            }
            catch (error)
            {
                toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, 'common.actionFailed', 'play.table.playing')), dedupe: 'sit-down' });
                void lobby.refresh();
            }
        };

        const leave = async (live: MatchView | null) =>
        {
            if (table() === null)
            {
                return;
            }
            const id = table()!.id;
            const lead = leaveLead(live, table()!.taken);
            const yes = await overlay.open(
                ConfirmSheet,
                {
                    title: locale.t('play.leave.title'),
                    lead: locale.t(lead),
                    confirm: locale.t('play.lobby.leave'),
                    destructive: true
                },
                { label: locale.t('play.leave.title') }
            ).closed;

            if (yes === true)
            {
                try
                {
                    await lobby.leave(id, lead === 'play.leave.forfeit');
                    navigate('/app/games');
                }
                catch (error)
                {
                    toasts.show({ kind: 'warning', text: locale.t(whyRefused(error, 'common.actionFailed', 'play.leave.started')), dedupe: 'leave-table' });
                    void lobby.refresh();
                }
            }
        };

        return Page({
            get label() { return title(); },
            fill: true,
            class: 'page-table',
            children: () => [
                Show({
                    get when() { return loading(); },
                    children: () => h('div', { class: 'flex flex-col gap-4 pt-4', 'data-reading': true },
                        h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                        Skeleton({ class: 'h-8 w-48' }),
                        h('div', { class: 'grid grid-cols-2 gap-3 sm:grid-cols-4' },
                            Skeleton({ class: 'h-[9.5rem] rounded-panel' }),
                            Skeleton({ class: 'h-[9.5rem] rounded-panel' }),
                            Skeleton({ class: 'h-[9.5rem] rounded-panel' }),
                            Skeleton({ class: 'h-[9.5rem] rounded-panel' })
                        )
                    )
                }),
                Show({
                    get when() { return failed(); },
                    children: () => ErrorState({
                        get error() { return lobby.failed(); },
                        get title() { return locale.t('state.errorTitle'); },
                        get lead() { return locale.t('state.errorLead'); },
                        onRetry: () => void lobby.refresh(),
                        class: 'py-12'
                    })
                }),
                Show({
                    get when() { return missing(); },
                    children: () => EmptyState({
                        icon: 'seat',
                        heading: true,
                        get title() { return locale.t('play.notFound'); },
                        get lead() { return locale.t('play.notFoundLead'); },
                        get action() { return locale.t('app.nav.games'); },
                        to: '/app/games',
                        class: 'py-12'
                    })
                }),
                Show({
                    get when() { return closed() && opened() === null; },
                    children: () => EmptyState({
                        icon: 'clock',
                        get title() { return locale.t('play.closed'); },
                        get lead() { return closedLead(); },
                        get action() { return locale.t('app.nav.games'); },
                        to: '/app/games',
                        class: 'py-12'
                    })
                }),
                Show({
                    get when() { return opened(); },
                    children: (shown) => h('div',
                        {
                            class: 'flex min-h-0 flex-1 gap-4',
                            style: () =>
                            {
                                const rowStyleNow = rowStyle();
                                return rowStyleNow === '' ? undefined : rowStyleNow;
                            }
                        },
                        h('div',
                            {
                                ref: (element: HTMLDivElement) => setArena.set(element),
                                'data-sheet': () => over() ? 'over' : halfSheet() ? 'half' : undefined,
                                'data-beside': () => besideSheet() ? chatWide() ? 'wide' : 'narrow' : undefined,
                                'data-bed': () =>
                                {
                                    const bedNow = bed();
                                    return bedNow === 'off' ? undefined : bedNow;
                                },
                                class: () => [ 'flex min-h-0 min-w-0 flex-1 flex-col gap-2 bg-void', halfSheet() ? 'pb-[var(--sheet,48dvh)]' : '', cardOpen() ? (chatWide() ? 'pe-[31.5rem]' : 'pe-[24.5rem]') : '' ].filter(Boolean).join(' ')
                            },
                            PlayHeader({
                                get table() { return shown(); },
                                get others() { return lobby.seated().filter((one) => one.id !== shown().id); },
                                get compact() { return halfSheet() || besideSheet() || folded(); },
                                get bare() { return besideSheet(); },
                                get class()
                                {
                                    return besideSheet()
                                        ? chatWide() ? 'pe-[min(30rem,85vw)]' : 'pe-[min(23rem,60vw)]'
                                        : undefined;
                                },
                                get tools()
                                {
                                    return h('span', { class: 'flex items-center gap-2' },
                                        Show({
                                            get when() { return marketable(); },
                                            children: () => LazyMarketDoor({ get match() { return backable()!; } })
                                        }),
                                        TableDock({
                                            get code() { return shown().code; },
                                            get game() { return shown().game as GameId; },
                                            get animals() { return playing() === 'chess'; },
                                            get target() { return arena(); },
                                            get onChat() { return floating() ? undefined : openChat(); },
                                            get onResign() { return resigning() ? () => void resign() : undefined; },
                                            get onLeave()
                                            {
                                                return seated() && showing()
                                                    ? () => void leave(board.match())
                                                    : undefined;
                                            },
                                            get voice() { return callAt(); },
                                            get hostVoice() { return hostVoice(); },
                                            get onHostVoice() { return switchVoice; },
                                            get hostScope() { return hostScope(); },
                                            get onHostScope() { return switchScope; }
                                        }),
                                        Show({
                                            get when() { return floating() && hasChat() && !cardOpen(); },
                                            children: () => h('button',
                                                {
                                                    type: 'button',
                                                    class: 'table-pill flex min-h-11 max-w-[16rem] cursor-pointer items-center gap-2.5 rounded-full border border-line-strong bg-lifted py-1 ps-1 pe-4 text-start',
                                                    'aria-label': () => locale.t('play.table.chatShow'),
                                                    onClick: () => openChat()?.()
                                                },
                                                h('span',
                                                    {
                                                        class: 'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-fill text-accent-ink'
                                                    },
                                                    Icon({ name: 'chats', get size() { return 18; } }),
                                                    Show({
                                                        get when() { return unread() > 0; },
                                                        children: () => Badge({
                                                            get count() { return unread(); },
                                                            tone: 'danger',
                                                            class: 'absolute -end-1 -top-1'
                                                        })
                                                    })
                                                ),
                                                h('span', { class: 'flex min-w-0 flex-col' },
                                                    h('span', { class: 'text-ui-sm font-semibold text-text' },
                                                        () => locale.t('play.tab.chat')
                                                    ),
                                                    Show({
                                                        get when() { return preview() !== ''; },
                                                        children: () => h('span',
                                                            { class: 'truncate text-ui-xs text-muted', dir: 'auto' },
                                                            () => preview()
                                                        )
                                                    })
                                                )
                                            )
                                        })
                                    );
                                }
                            }),
                            Show({
                                get when() { return gone(); },
                                children: () => h('p',
                                    {
                                        'data-gone': true,
                                        role: 'status',
                                        class: 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-ui-xs text-muted'
                                    },
                                    Icon({ name: 'activity', get size() { return 14; }, class: 'shrink-0 text-accent' }),
                                    h('span', { class: 'font-semibold text-text' }, () => locale.t('watch.gone'))
                                )
                            }),
                            Show({
                                get when() { return played(); },
                                children: (match) => Dynamic({ component: () => asDynamic(Board!), props: () => boardProps(match()) })
                            }),
                            Show({
                                get when()
                                {
                                    const playingNow = playing();
                                    return unfetched() || (playingNow !== '' && drawn() !== playingNow && boardFailed());
                                },
                                children: () => ErrorState({
                                    get title() { return locale.t('state.errorTitle'); },
                                    get lead() { return locale.t('state.errorLead'); },
                                    get onRetry() { return retry; },
                                    class: 'py-12'
                                })
                            }),
                            Show({
                                get when()
                                {
                                    const playingNow = playing();
                                    return playingNow !== '' && !drawable(playingNow);
                                },
                                children: () => EmptyState({
                                    icon: 'dice',
                                    get title() { return locale.t('match.cannotDraw'); },
                                    get lead() { return locale.t('match.cannotDrawLead'); },
                                    get action() { return locale.t('match.cannotDrawAction'); },
                                    get onAction() { return reload; },
                                    class: 'py-12'
                                })
                            }),
                            Show({
                                get when()
                                {
                                    const playingNow = playing();
                                    return dealing() || (playingNow !== '' && drawable(playingNow) && drawn() !== playingNow && !boardFailed());
                                },
                                children: () => h('div', { class: 'flex flex-col gap-3', 'data-reading': true },
                                    h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                                    Skeleton({ class: 'aspect-[16/10] w-full rounded-hero' }),
                                    Skeleton({ class: 'h-24 w-full rounded-panel' })
                                )
                            }),
                            Show({
                                get when() { return watching(); },
                                children: () => h('div', { class: 'flex min-h-0 flex-1 flex-col gap-3' },
                                    Show({
                                        get when() { return watched(); },
                                        children: (seen) => Dynamic({
                                            component: () => asDynamic(Watched!),
                                            props: () => ({ watch: seen(), events: watch.events(), onDone: leaveWatch })
                                        })
                                    }),
                                    Show({
                                        get when() { return watch.refused(); },
                                        children: () => Panel({
                                            pad: 'lg',
                                            class: 'items-center text-center',
                                            children: () => h('p',
                                                {
                                                    'data-unwatchable': true,
                                                    class: 'max-w-[44ch] text-ui-base text-muted'
                                                },
                                                () => locale.t('watch.refused')
                                            )
                                        })
                                    }),
                                    Show({
                                        get when() { return watch.failed() || watchLost(); },
                                        children: () => ErrorState({
                                            get error() { return watch.error(); },
                                            get title() { return locale.t('state.errorTitle'); },
                                            get lead() { return locale.t('state.errorLead'); },
                                            get onRetry() { return rewatch; },
                                            class: 'py-12'
                                        })
                                    })
                                )
                            }),
                            Show({
                                get when() { return roomOpen() && lobbyReady(); },
                                children: () => Dynamic({
                                    component: () => asDynamic(Lobby!),
                                    props: () => ({
                                        table: shown(),
                                        starting: starting(),
                                        removed: removed(),
                                        paused: paused(),
                                        onStart: startable() ? () => void begin() : undefined,
                                        onSit: standing() && seatOffered() ? () => void sitDown() : undefined,
                                        onInvite: () => inviteTo(shown().id),
                                        onCopyLink: () => void copyLink(),
                                        onLeave: () => void leave(null)
                                    })
                                })
                            }),
                            Show({
                                get when() { return roomOpen() && lobbyLost(); },
                                children: () => ErrorState({
                                    get title() { return locale.t('state.errorTitle'); },
                                    get lead() { return locale.t('state.errorLead'); },
                                    get onRetry() { return reload; },
                                    class: 'py-12'
                                })
                            })
                        ),
                        Show({
                            get when() { return hasChat(); },
                            children: () => h('div',
                                {
                                    ref: (element: HTMLDivElement) => sheetBox = element,
                                    class: () =>
                                    {
                                        const chatWideNow = chatWide();
                                        return [
                                    'flex flex-col overflow-hidden bg-field',
                                    floating()
                                        ? [
                                            'table-card fixed bottom-5 end-5 z-30 rounded-panel border border-line-strong',
                                            chatWideNow ? 'w-[min(30rem,calc(100vw-2.5rem))] h-[calc(100dvh-6.5rem)]' : 'w-[min(23rem,calc(100vw-2.5rem))] h-[min(34rem,calc(100dvh-6.5rem))]'
                                        ].join(' ')
                                        : (sideways()
                                            ? [
                                                'table-sheet fixed inset-y-0 end-0 z-30 border-s border-line-strong',
                                                chatWideNow ? 'w-[min(30rem,85vw)]' : 'w-[min(23rem,60vw)]'
                                            ]
                                            : [
                                                'table-sheet fixed inset-x-0 bottom-0 z-30 rounded-t-sheet border-t border-line-strong',
                                                chatWideNow ? 'top-[calc(var(--head,0.5rem)+0.25rem)]' : 'h-[var(--sheet-h,48dvh)]'
                                            ]).join(' '),
                                    chatShown() ? '' : 'hidden'
                                ].filter(Boolean).join(' ');
                                    }
                                },
                                Show({
                                    get when() { return chatReady(); },
                                    children: () => Dynamic({
                                        component: () => asDynamic(Chat!),
                                        props: () => ({
                                                conversationId: room(),
                                                class: 'min-h-0 flex-1',
                                                closeIcon: 'close' as const,
                                                wide: chatWide(),
                                                onResize: () => setChatWide.set(!chatWide()),
                                                onClose: closeChat
                                            })
                                    })
                                })
                            )
                        })
                    )
                })
            ]
        });
    });
}
