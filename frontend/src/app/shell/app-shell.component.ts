import { ErrorBoundary, Outlet, untrack, useHead, useMatch, useNavigate, useRoute, type MountNode, createSignal, createEffect, onMount, createMemo, h, Show, componentScope } from 'azerothjs';

import { startCues, type CuesHand } from '../../features/games/stores/cues-loader.ts';
import { startParty } from '../../features/social/stores/party-loader.ts';
import { startCalls } from '../../features/calls/stores/call-loader.ts';

import '../../shared/icons/all.ts';
import '../../locales/app-catalogue.ts';
import { setHaptics } from '../../shared/lib/haptics.ts';
import { keepWorker } from '../../features/notifications/lib/push.ts';
import { routeMeta } from '../../shared/lib/route-meta.ts';
import { useCatalogue } from '../../features/games/stores/catalogue.store.ts';
import { useChat } from '../../features/chat/stores/chat.store.ts';
import { useSeal } from '../../features/wallet/stores/seal.store.ts';
import { useChannels } from '../../features/channels/stores/channels.store.ts';
import { useGroups } from '../../features/groups/stores/groups.store.ts';
import { useLobby } from '../../features/games/stores/lobby.store.ts';
import { useBoard } from '../../features/games/stores/match.store.ts';
import { useWatch } from '../../features/games/stores/watch.store.ts';
import { bareFor, useDevice } from '../../shared/stores/device.store.ts';
import { useDevices } from '../../features/account/stores/devices.store.ts';
import { useLocale } from '../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../shared/stores/overlay.store.ts';
import { useNotifications } from '../../features/notifications/stores/notifications.store.ts';
import { useRealtime } from '../../shared/api/realtime.store.ts';
import { useSession } from '../../features/account/stores/session.store.ts';
import { useSettings } from '../../features/account/stores/settings.store.ts';
import { useSocial } from '../../features/social/stores/social.store.ts';
import { useWallet } from '../../features/wallet/stores/wallet.store.ts';
import { useShell } from '../../shared/stores/shell.store.ts';
import BottomNav from './bottom-nav.component.ts';
import { watchSignedOut } from '../../features/account/components/sign-out.ts';
import { loadStrips, type StripsHand } from './strips-loader.ts';
import NavRail from './nav-rail.component.ts';
import OverlayHost from '../../shared/ui/overlay-host.ts';
import PageFailed from '../../shared/ui/page-failed.ts';
import Sidebar from './sidebar.component.ts';
import SkipLink from '../../shared/ui/skip-link.ts';
import SocialPanel from '../../features/social/components/social-panel.component.ts';
import ToastHost from '../../features/social/components/toast-host.component.ts';
import EmojiPopover from '../../features/chat/components/emoji-popover.component.ts';
import { useEmojiPop } from '../../features/chat/stores/emoji-pop.store.ts';
import { useToasts } from '../../shared/stores/toasts.store.ts';
import { useVoice } from '../../features/calls/stores/voice.store.ts';
import TopBar from './top-bar.component.ts';

export default function AppShell(props: { children?: MountNode })
{
    return componentScope(() =>
    {
        const device = useDevice();
        const settings = useSettings();
        const overlay = useOverlay();
        const shell = useShell();
        const locale = useLocale();
        const route = useRoute();
        const match = useMatch();
        const { navigate } = useNavigate();

        const cues: CuesHand = { current: null };

        const strips: StripsHand = { draw: null };
        const [stripped, setStripped] = createSignal(false);
        useHead({ titleTemplate: `%s · ${ locale.t('app.title') }` });

        let seenPath = untrack(() => route().pathname);
        createEffect(() => {
            setHaptics(settings.settings().haptics && device.coarse());
        });
        createEffect(() => {
            const location = route();
            if (!shell.arrive(location))
            {
                return;
            }
            if (location.pathname !== seenPath)
            {
                seenPath = location.pathname;
                untrack(() =>
                {
                    useEmojiPop().close();
                    overlay.closeAll();
                });
            }
        });
        onMount(() => {
            shell.resetDepth();
            const stops = [
                useToasts().start(),
                useRealtime().start(),
                useVoice().start(),
                useCatalogue().start(),
                useSocial().start(),
                useGroups().start(),
                useChannels().start(),
                useLobby().start(),
                useBoard().start(),
                useWatch().start(),
                useChat().start(),
                useSeal().start(),
                useNotifications().start(),
                useDevices().start(),
                useSession().start(),
                useWallet().start(),
                watchSignedOut()
            ];

            void useDevices().look();
            keepWorker();

            startCues(cues, navigate, stops);
            loadStrips(strips, () => setStripped.set(true), stops);
            startParty(stops);
            startCalls(stops);

            return () =>
            {
                cues.current = null;
                for (const stop of [...stops].reverse())
                {
                    try
                    {
                        stop();
                    }
                    catch (error)
                    {
                        reportError(error);
                    }
                }
            };
        });
        const posture = createMemo(() => device.posture());
        const immersive = createMemo(() => routeMeta(match()).immersive === true);
        const messenger = createMemo(() => routeMeta(match()).messenger === true);
        const showBottomNav = createMemo(() => posture() === 'phone' && !device.keyboardOpen() && !immersive());
        const showSocial = createMemo(() => posture() === 'sidebar' && device.social() && !immersive() && !messenger());
        const bare = createMemo(() => bareFor(immersive(), posture(), device.height()));
        const folded = createMemo(() => immersive() && !messenger() ? !settings.settings().tableSidebarOpen : !settings.settings().sidebarOpen);
        const compact = createMemo(() =>
        {
            const postureNow = posture();
            return !bare() && (postureNow === 'rail' || (postureNow === 'sidebar' && folded()));
        });

        return h('div', { class: 'contents' },
            h('div',
                {
                    id: 'app-shell',
                    'data-posture': () => posture(),
                    'data-nav': () => showBottomNav() ? 'island' : 'none',
                    inert: () => overlay.blocking(),
                    class: () => [
                        'grid h-dvh min-h-0 grid-cols-1 bg-void text-text',
                        posture() === 'phone' || bare()
                            ? ''
                            : compact()
                                ? 'min-[768px]:grid-cols-[var(--rail-w)_minmax(0,1fr)]'
                                : 'min-[1024px]:grid-cols-[var(--sidebar-w)_minmax(0,1fr)]'
                    ].join(' ')
                },
                SkipLink({ region: 'app-main' }),
                Show({ get when() { return compact(); }, children: () => NavRail() }),
                Show({
                    get when() { return posture() === 'sidebar' && !compact() && !bare(); },
                    children: () => Sidebar()
                }),
                h('div', { class: 'relative flex h-dvh min-h-0 min-w-0 flex-col' },
                    Show({ get when() { return stripped() && !immersive(); }, children: () => strips.draw?.() ?? [] }),
                    h('div', { class: 'flex min-h-0 flex-1' },
                        // The top bar lies inside the page's area, over its top, and scrolls away with it;
                        // `--bar-room` is the room each page leaves for it, and is nothing when no bar is drawn.
                        h('main',
                            {
                                id: 'app-main',
                                class: 'relative min-h-0 min-w-0 flex-1 overflow-hidden focus:outline-none has-[>header]:[--bar-room:calc(var(--topbar-h)+env(safe-area-inset-top,0px))]'
                            },
                            Show({ get when() { return !bare(); }, children: () => TopBar() }),
                            ErrorBoundary({
                                fallback: (error, reset) => PageFailed({
                                    get error() { return error; },
                                    get reset() { return reset; },
                                    home: '/app',
                                    get homeLabel() { return locale.t('page.home'); },
                                    class: 'h-full overflow-y-auto pt-[var(--bar-room,0px)]'
                                }),
                                children: () => Outlet({ get children() { return props.children; } })
                            })
                        ),
                        Show({ get when() { return showSocial(); }, children: () => SocialPanel() })
                    ),
                    Show({ get when() { return showBottomNav(); }, children: () => BottomNav() })
                )
            ),
            OverlayHost(),
            EmojiPopover(),
            ToastHost()
        );
    });
}
