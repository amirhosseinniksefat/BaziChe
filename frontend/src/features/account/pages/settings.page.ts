import { untrack, useHead, useRoute, createMemo, onMount, createSignal, createEffect, h, For, Show, componentScope } from 'azerothjs';

import Page from '../../../shared/ui/page.ts';
import FriendRow from '../../social/components/friend-row.component.ts';
import LanguageSwitch from '../../../shared/ui/language-switch.ts';
import ThemePicker from '../../../shared/ui/theme-picker.ts';
import Panel from '../../../shared/ui/panel.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import ConfirmSheet from '../../../shared/ui/confirm-sheet.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Pagination from '../../../shared/ui/pagination.ts';
import Rail from '../../../shared/ui/rail.ts';
import SectionHeading from '../../../shared/ui/section-heading.ts';
import Segmented from '../../../shared/ui/segmented.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Slider from '../../../shared/ui/slider.ts';
import Toggle from '../../../shared/ui/switch.ts';
import type { Person } from '../../../shared/data/person.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import type { IconName } from '../../../shared/icons/registry.ts';
import DeviceNotices from '../components/device-notices.component.ts';
import FeatureOff from '../../wallet/components/feature-off.component.ts';
import WalletFileExport from '../../wallet/components/wallet-file-export.component.ts';
import VoiceInputSettings from '../../calls/components/voice-input-settings.component.ts';
import VoiceOutputSettings from '../../calls/components/voice-output-settings.component.ts';
import { signOut } from '../components/sign-out.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { whyFailed } from '../../../shared/lib/failure.ts';
import { REPORT_TONES } from '../../admin/lib/report-status.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useAccount } from '../stores/account.store.ts';
import { useDonations } from '../../donate/stores/donations.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { pagingFor, visible } from '../../../shared/lib/pagination.ts';
import { usePageParams } from '../../../shared/lib/page-param.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSettings, type BedChoice } from '../stores/settings.store.ts';
import { useSocial } from '../../social/stores/social.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useVoice } from '../../calls/stores/voice.store.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { NOTICES, type Notice } from '../../../../../backend/src/contract.ts';

const SAFETY_PAGE = 5;

const SECTIONS: readonly { id: string; icon: IconName; key: MessageKey }[] = [
    { id: 'settings-account', icon: 'me', key: 'settings.account' },
    { id: 'settings-appearance', icon: 'palette', key: 'settings.appearance' },
    { id: 'settings-safety', icon: 'shield', key: 'settings.safety' },
    { id: 'settings-notifications', icon: 'bell', key: 'settings.notifications' },
    { id: 'settings-sound', icon: 'sound', key: 'settings.sound' },
    { id: 'settings-voice', icon: 'voice', key: 'voice.settings' },
    { id: 'settings-helpers', icon: 'idea', key: 'helpers.title' }
];

export default function SettingsPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const account = useAccount();
        const social = useSocial();
        const settings = useSettings();
        const device = useDevice();
        const people = usePeople();
        const toasts = useToasts();
        const voice = useVoice();
        const donations = useDonations();

        useHead({ title: () => locale.t('settings.title') });

        const save = async (patch: Parameters<typeof social.setPrivacy>[0]) =>
        {
            try
            {
                await social.setPrivacy(patch);
            }
            catch (error)
            {
                toasts.show({ kind: 'error', text: locale.t(whyFailed(error, 'settings.safety.saveFailed')) });
            }
        };
        const current = createMemo(() => settings.settings());
        const background = createMemo(() => current().background);
        const bedHint = createMemo(() => locale.t(`settings.sound.kindHint.${ current().backgroundKind }`));
        const inBrowser = createMemo(() => account.inBrowser());
        const hear = async (notice: Notice) =>
        {
            try
            {
                await social.toggleMute('notice', notice);
            }
            catch (error)
            {
                toasts.show({ kind: 'error', text: locale.t(whyFailed(error, 'settings.safety.saveFailed')) });
            }
        };

        const pages = usePageParams(['blocked', 'muted', 'reports']);
        const blockedPage = createMemo(() => pages.page('blocked'));
        const mutedPage = createMemo(() => pages.page('muted'));
        const reportsPage = createMemo(() => pages.page('reports'));
        const allBlocked = createMemo(() => social.blocked()
            .map((id) => people.byHandle(id))
            .filter((person): person is Person => person !== null));
        const paging = createMemo(() => pagingFor(device.posture() === 'phone'));
        const blocked = createMemo(() => visible(allBlocked(), SAFETY_PAGE, blockedPage(), paging()));
        const blocking = createMemo(() => allBlocked().length > 0);
        const allMuted = createMemo(() => social.mutes()
            .filter((entry) => entry.kind === 'person')
            .map((entry) => people.byHandle(entry.id))
            .filter((person): person is Person => person !== null));
        const privacy = createMemo(() => social.privacy());
        const donating = createMemo(() => donations.state()?.open === true);
        const donationsOff = createMemo(() => donations.state()?.open === false);
        const muted = createMemo(() => visible(allMuted(), SAFETY_PAGE, mutedPage(), paging()));
        const muting = createMemo(() => allMuted().length > 0);
        onMount(() => {
            social.want('reports');
            void voice.survey();
        });
        const allReports = createMemo(() => [...social.reports()].sort((a, b) => b.at - a.at));
        const reports = createMemo(() => visible(allReports(), SAFETY_PAGE, reportsPage(), paging()));
        const reported = createMemo(() => allReports().length > 0);
        const graph = createMemo(() => social.reading('graph'));
        const graphReading = createMemo(() => graph() === 'reading');
        const graphFailed = createMemo(() => graph() === 'failed');
        const unblocked = createMemo(() => graph() === 'read' && !blocking());
        const unmuted = createMemo(() => graph() === 'read' && !muting());
        const reportsRead = createMemo(() => social.reading('reports'));
        const reportsReading = createMemo(() => reportsRead() === 'reading');
        const reportsFailed = createMemo(() => reportsRead() === 'failed');
        const unreported = createMemo(() => reportsRead() === 'read' && !reported());
        const [leaving, setLeaving] = createSignal(false);
        const overlay = useOverlay();
        /** Disconnecting ends this session on this device, so it is asked first. */
        const leave = async () =>
        {
            const yes = await overlay.open(
                ConfirmSheet,
                {
                    title: locale.t('settings.account.disconnectAsk'),
                    confirm: locale.t('settings.account.disconnect'),
                    destructive: true
                },
                { label: locale.t('settings.account.disconnect') }
            ).closed === true;

            if (!yes)
            {
                return;
            }
            setLeaving.set(true);
            setLeaving.set(await signOut());
        };
        const [active, setActive] = createSignal(SECTIONS[0].id);
        let body: HTMLElement | null = null;

        let nav: HTMLElement | null = null;
        createEffect(() => {
            const id = active();

            nav?.querySelector(`[data-section="${ id }"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
        });
        let pinned: (() => void) | null = null;

        const spot = () =>
        {
            const page = body?.closest('.page') ?? null;

            if (body === null || nav === null || page === null || pinned !== null)
            {
                return;
            }

            const bar = nav.getBoundingClientRect();
            const across = bar.width >= body.getBoundingClientRect().width;
            const line = across ? bar.bottom + 32 : page.getBoundingClientRect().top + 48;
            const bottomed = page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
            const tops = [...body.querySelectorAll<HTMLElement>('section[id]')].map((section) => ({ id: section.id, top: section.getBoundingClientRect().top }));
            const current = bottomed
                ? tops.at(-1)
                : tops.filter((one) => one.top <= line).reduce<{ id: string; top: number } | undefined>((best, one) => (best === undefined || one.top > best.top + 1 ? one : best), undefined);

            setActive.set(current?.id ?? SECTIONS[0].id);
        };

        const go = (id: string, smooth = true) =>
        {
            setActive.set(id);
            pinned?.();
            pinned = runtime().clock.after(900, () => pinned = null);
            document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: smooth && !device.reducedMotion() ? 'smooth' : 'auto' });
        };

        const route = useRoute();
        onMount(() => {
            const page = body?.closest('.page') ?? null;
            const asked = untrack(route).hash.slice(1);

            page?.addEventListener('scroll', spot, { passive: true });
            spot();

            // A turn later: `Page` puts its scroll back to the top in its own mount, and until then this
            // page may not be in the document for the section to be found in.
            const opening = SECTIONS.some((section) => section.id === asked)
                ? runtime().clock.after(0, () => go(asked, false))
                : null;

            return () =>
            {
                page?.removeEventListener('scroll', spot);
                opening?.();
                pinned?.();
            };
        });

        return Page({
            get label() { return locale.t('settings.title'); },
            children: () => [
                // No heading of its own: the bar above names the page.
                h('div', { class: '@container' },
                    h('div',
                        {
                            class: 'flex flex-col gap-6 @4xl:grid @4xl:grid-cols-[13rem_minmax(0,1fr)] @4xl:items-start @4xl:gap-8'
                        },
                        h('nav',
                            {
                                class: 'bleed sticky top-[calc(var(--page-pad)*-1)] z-10 border-b border-line bg-void @4xl:top-0 @4xl:mx-0 @4xl:border-0 @4xl:bg-transparent',
                                ref: (element: HTMLElement) => nav = element,
                                'aria-label': () => locale.t('settings.sections')
                            },
                            Rail({
                                get label() { return locale.t('settings.sections'); },
                                inner: 'bleed-pad gap-1 @4xl:flex-col @4xl:gap-0.5 @4xl:overflow-visible @4xl:px-0',
                                children: () => For({
                                    get each() { return [...SECTIONS]; },
                                    key: (section) => section.id,
                                    children: (section) => h('button',
                                        {
                                            type: 'button',
                                            class: () => [
                                                'relative flex h-11 shrink-0 cursor-pointer snap-start items-center gap-2 whitespace-nowrap rounded-control px-3 text-ui-sm font-semibold transition-colors duration-150',
                                                '@4xl:h-10 @4xl:w-full @4xl:rounded-tile',
                                                active() === section().id
                                                    ? 'text-text @4xl:bg-raised'
                                                    : 'text-muted hover:text-text @4xl:hover:bg-raised/60'
                                            ].join(' '),
                                            'data-section': () => section().id,
                                            'aria-current': () => active() === section().id ? 'true' : undefined,
                                            onClick: () => go(section().id)
                                        },
                                        Icon({
                                            get name() { return section().icon; },
                                            get size() { return 16; },
                                            get class() { return active() === section().id ? 'text-accent' : ''; }
                                        }),
                                        () => locale.t(section().key),
                                        h('span',
                                            {
                                                'aria-hidden': 'true',
                                                class: () => [
                                                    'absolute inset-x-3 bottom-0 h-0.5 rounded-full transition-colors duration-200 @4xl:hidden',
                                                    active() === section().id ? 'bg-accent' : 'bg-transparent'
                                                ].join(' ')
                                            }
                                        )
                                    )
                                })
                            })
                        ),
                        h('div',
                            { class: 'flex min-w-0 flex-col gap-8', ref: (element: HTMLDivElement) => body = element },
                            h('section',
                                {
                                    id: 'settings-account',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-account-title'
                                },
                                SectionHeading({
                                    id: 'settings-account-title',
                                    get title() { return locale.t('settings.account'); }
                                }),
                                Panel({
                                    stack: 'sm',
                                    class: '@2xl:flex-row @2xl:items-center @2xl:justify-between',
                                    children: () => [
                                        h('div', { class: 'flex min-w-0 items-start gap-3' },
                                            h('span',
                                                {
                                                    class: 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-live/15 text-live'
                                                },
                                                Icon({ name: 'key', get size() { return 18; } })
                                            ),
                                            h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                                h('span', { class: 'text-ui-md font-semibold text-text' },
                                                    () => locale.t('settings.account.yours')
                                                ),
                                            )
                                        ),
                                        h('div', { class: 'flex flex-col gap-2 @md:flex-row @2xl:shrink-0' },
                                            Button({
                                                variant: 'outline',
                                                leading: 'chats',
                                                to: '/app/support',
                                                class: 'w-full @2xl:w-auto',
                                                children: () => locale.t('support.title')
                                            }),
                                            Button({
                                                variant: 'outline',
                                                leading: 'key',
                                                to: '/app/me/devices',
                                                class: 'w-full @2xl:w-auto',
                                                children: () => locale.t('devices.title')
                                            }),
                                            Button({
                                                variant: 'outline',
                                                leading: 'sign-out',
                                                get loading() { return leaving(); },
                                                class: 'w-full @2xl:w-auto',
                                                onClick: () => void leave(),
                                                children: () => locale.t('settings.account.delete')
                                            })
                                        )
                                    ]
                                })
                            ),
                            h('section',
                                {
                                    id: 'settings-appearance',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-appearance-title'
                                },
                                SectionHeading({
                                    id: 'settings-appearance-title',
                                    get title() { return locale.t('settings.appearance'); }
                                }),
                                Panel({
                                    stack: 'md',
                                    children: () => [
                                        h('div', { class: 'flex flex-wrap items-center justify-between gap-3' },
                                            h('span', { class: 'text-ui-md font-semibold text-text' },
                                                () => locale.t('settings.appearance.language')
                                            ),
                                            LanguageSwitch({ class: 'w-48' })
                                        ),
                                        h('div',
                                            {
                                                class: 'flex flex-wrap items-center justify-between gap-3 border-bs border-line pt-3'
                                            },
                                            h('span', { class: 'text-ui-md font-semibold text-text' },
                                                () => locale.t('theme.label')
                                            ),
                                            ThemePicker()
                                        ),
                                        Show({
                                            get when() { return device.reducedMotion(); },
                                            children: () => h('p', { class: 'flex items-center gap-2 text-ui-xs text-muted' },
                                                Icon({ name: 'info', get size() { return 13; } }),
                                                () => locale.t('settings.appearance.motion')
                                            )
                                        })
                                    ]
                                })
                            ),
                            h('section',
                                {
                                    id: 'settings-safety',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-safety-title'
                                },
                                SectionHeading({
                                    id: 'settings-safety-title',
                                    get title() { return locale.t('settings.safety'); }
                                }),
                                Show({
                                    get when() { return inBrowser(); },
                                    children: () => Panel({ stack: 'md', class: 'mb-4', children: () => WalletFileExport() })
                                }),
                                Panel({
                                    stack: 'md',
                                    children: () => [
                                        h('div', { class: 'flex flex-col gap-4' },
                                            Toggle({
                                                get checked() { return privacy().allowStrangerMessages; },
                                                get disabled() { return privacy().isMinor; },
                                                get label() { return locale.t('settings.safety.strangers'); },
                                                get description()
                                                {
                                                    return privacy().isMinor
                                                        ? locale.t('settings.safety.strangersLocked')
                                                        : locale.t('settings.safety.strangersHint');
                                                },
                                                onChange: (checked) => void save({ allowStrangerMessages: checked })
                                            }),
                                            Toggle({
                                                get checked() { return privacy().showOnline; },
                                                get label() { return locale.t('settings.safety.online'); },
                                                get description() { return locale.t('settings.safety.onlineHint'); },
                                                onChange: (checked) => void save({ showOnline: checked })
                                            }),
                                            Show({
                                                get when() { return donating(); },
                                                children: () => Toggle({
                                                    get checked() { return donations.accepting(); },
                                                    get label() { return locale.t('settings.safety.donations'); },
                                                    get description()
                                                    {
                                                        return locale.t('settings.safety.donationsHint');
                                                    },
                                                    onChange: (checked) => void donations.accept(checked)
                                                })
                                            }),
                                            Show({
                                                get when() { return donationsOff(); },
                                                children: () => FeatureOff({ feature: 'donations', brief: true })
                                            })
                                        ),
                                        h('div', { class: 'flex flex-col gap-6 border-t border-line pt-4' },
                                            h('div', {},
                                                h('p', { class: 'label text-ui-sm text-text' },
                                                    () => locale.t('settings.safety.blocked')
                                                ),
                                                h('p', { class: 'mt-1 text-ui-xs text-muted' },
                                                    () => locale.t('settings.safety.blockedLead')
                                                ),
                                                Show({
                                                    get when() { return graphReading(); },
                                                    children: () => h('div', { class: 'mt-2', 'data-reading': true },
                                                        h('span', { class: 'sr-only' },
                                                            () => locale.t('common.loading')
                                                        ),
                                                        Skeleton({ get lines() { return 1; } })
                                                    )
                                                }),
                                                Show({
                                                    get when() { return graphFailed(); },
                                                    children: () => ErrorState({
                                                        compact: true,
                                                        get error() { return social.failure('graph'); },
                                                        onRetry: () => void social.refresh(),
                                                        class: 'mt-1'
                                                    })
                                                }),
                                                Show({
                                                    get when() { return unblocked(); },
                                                    children: () => h('p', { class: 'mt-2 text-ui-sm text-faint' },
                                                        () => locale.t('settings.safety.blockedEmpty')
                                                    )
                                                }),
                                                Show({
                                                    get when() { return blocking(); },
                                                    children: () => h('ul',
                                                        {
                                                            class: 'mt-2 flex flex-col gap-0.5',
                                                            'aria-label': () => locale.t('settings.safety.blocked')
                                                        },
                                                        For({
                                                            get each() { return blocked(); },
                                                            key: (person) => person.id,
                                                            children: (person) => h('li', {},
                                                                FriendRow({
                                                                    get person() { return person(); },
                                                                    get subtitle() { return `@${ person().handle }`; },
                                                                    get actions()
                                                                    {
                                                                        return Button({
                                                                            variant: 'ghost',
                                                                            size: 'sm',
                                                                            class: 'whitespace-nowrap',
                                                                            onClick: () =>
                                                                            {
                                                                                const personNow = person();
                                                                                return void attempt(social.unblock(personNow.id), locale.t('actions.unblocked', { name: personNow.displayName.split(' ')[0] }));
                                                                            },
                                                                            children: () => locale.t(
                                                                                'actions.unblock',
                                                                                {
                                                                                    name: person().displayName.split(' ')[0]
                                                                                }
                                                                            )
                                                                        });
                                                                    }
                                                                })
                                                            )
                                                        })
                                                    )
                                                }),
                                                Pagination({
                                                    get total() { return allBlocked().length; },
                                                    get size() { return SAFETY_PAGE; },
                                                    get page() { return blockedPage(); },
                                                    get mode() { return paging(); },
                                                    get label() { return locale.t('settings.safety.blocked'); },
                                                    onPage: (page) => pages.turn('blocked', page)
                                                })
                                            ),
                                            h('div', {},
                                                h('p', { class: 'label text-ui-sm text-text' },
                                                    () => locale.t('settings.safety.muted')
                                                ),
                                                h('p', { class: 'mt-1 text-ui-xs text-muted' },
                                                    () => locale.t('settings.safety.mutedLead')
                                                ),
                                                Show({
                                                    get when() { return graphReading(); },
                                                    children: () => h('div', { class: 'mt-2', 'data-reading': true },
                                                        h('span', { class: 'sr-only' },
                                                            () => locale.t('common.loading')
                                                        ),
                                                        Skeleton({ get lines() { return 1; } })
                                                    )
                                                }),
                                                Show({
                                                    get when() { return graphFailed(); },
                                                    children: () => ErrorState({
                                                        compact: true,
                                                        get error() { return social.failure('graph'); },
                                                        onRetry: () => void social.refresh(),
                                                        class: 'mt-1'
                                                    })
                                                }),
                                                Show({
                                                    get when() { return unmuted(); },
                                                    children: () => h('p', { class: 'mt-2 text-ui-sm text-faint' },
                                                        () => locale.t('settings.safety.mutedEmpty')
                                                    )
                                                }),
                                                Show({
                                                    get when() { return muting(); },
                                                    children: () => h('ul',
                                                        {
                                                            class: 'mt-2 flex flex-col gap-0.5',
                                                            'aria-label': () => locale.t('settings.safety.muted')
                                                        },
                                                        For({
                                                            get each() { return muted(); },
                                                            key: (person) => person.id,
                                                            children: (person) => h('li', {},
                                                                FriendRow({
                                                                    get person() { return person(); },
                                                                    get subtitle() { return `@${ person().handle }`; },
                                                                    get actions()
                                                                    {
                                                                        return Button({
                                                                            variant: 'ghost',
                                                                            size: 'sm',
                                                                            class: 'whitespace-nowrap',
                                                                            onClick: () =>
                                                                            {
                                                                                const personNow = person();
                                                                                return void attempt(social.toggleMute('person', personNow.id), { kind: 'info', text: locale.t('actions.unmuted', { name: personNow.displayName.split(' ')[0] }) });
                                                                            },
                                                                            children: () => locale.t(
                                                                                'actions.unmute',
                                                                                {
                                                                                    name: person().displayName.split(' ')[0]
                                                                                }
                                                                            )
                                                                        });
                                                                    }
                                                                })
                                                            )
                                                        })
                                                    )
                                                }),
                                                Pagination({
                                                    get total() { return allMuted().length; },
                                                    get size() { return SAFETY_PAGE; },
                                                    get page() { return mutedPage(); },
                                                    get mode() { return paging(); },
                                                    get label() { return locale.t('settings.safety.muted'); },
                                                    onPage: (page) => pages.turn('muted', page)
                                                })
                                            ),
                                            h('div', {},
                                                h('p', { class: 'label text-ui-sm text-text' },
                                                    () => locale.t('settings.safety.reports')
                                                ),
                                                h('p', { class: 'mt-1 text-ui-xs text-muted' },
                                                    () => locale.t('settings.safety.reportsLead')
                                                ),
                                                Show({
                                                    get when() { return reportsReading(); },
                                                    children: () => h('div', { class: 'mt-2', 'data-reading': true },
                                                        h('span', { class: 'sr-only' },
                                                            () => locale.t('common.loading')
                                                        ),
                                                        Skeleton({ get lines() { return 1; } })
                                                    )
                                                }),
                                                Show({
                                                    get when() { return reportsFailed(); },
                                                    children: () => ErrorState({
                                                        compact: true,
                                                        get error() { return social.failure('reports'); },
                                                        onRetry: () => void social.refresh(),
                                                        class: 'mt-1'
                                                    })
                                                }),
                                                Show({
                                                    get when() { return unreported(); },
                                                    children: () => h('p', { class: 'mt-2 text-ui-sm text-faint' },
                                                        () => locale.t('report.empty')
                                                    )
                                                }),
                                                Show({
                                                    get when() { return reported(); },
                                                    children: () => h('ul',
                                                        {
                                                            class: 'mt-2 flex flex-col gap-1',
                                                            'aria-label': () => locale.t('settings.safety.reports')
                                                        },
                                                        For({
                                                            get each() { return reports(); },
                                                            key: (report) => report.id,
                                                            children: (report) => h('li',
                                                                {
                                                                    class: 'flex items-center gap-3 rounded-tile bg-raised/50 px-3 py-2'
                                                                },
                                                                Icon({
                                                                    name: 'report',
                                                                    get size() { return 15; },
                                                                    class: 'shrink-0 text-danger'
                                                                }),
                                                                h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                                                    h('span',
                                                                        { class: 'truncate text-ui-sm text-text' },
                                                                        () =>
                                                                        {
                                                                            const reportNow = report();
                                                                            return locale.text(
                                                                                people.byHandle(reportNow.against)?.displayName ?? { en: reportNow.against, fa: reportNow.against }
                                                                            );
                                                                        },
                                                                        h('span',
                                                                            {
                                                                                class: 'mx-1.5 inline-block h-1 w-1 rounded-full bg-faint align-middle',
                                                                                'aria-hidden': 'true'
                                                                            }
                                                                        ),
                                                                        () => locale.t(
                                                                            `report.category.${ report().category }`
                                                                        )
                                                                    ),
                                                                    h('span', { class: 'text-ui-2xs text-faint' },
                                                                        () => locale.relative(report().at)
                                                                    )
                                                                ),
                                                                h('span',
                                                                    {
                                                                        class: 'shrink-0',
                                                                        'data-report-status': () => report().status
                                                                    },
                                                                    Badge({
                                                                        dot: true,
                                                                        get text()
                                                                        {
                                                                            return locale.t(
                                                                                `report.status.${ report().status }`
                                                                            );
                                                                        },
                                                                        get tone()
                                                                        {
                                                                            return REPORT_TONES[report().status];
                                                                        }
                                                                    })
                                                                )
                                                            )
                                                        })
                                                    )
                                                }),
                                                Pagination({
                                                    get total() { return allReports().length; },
                                                    get size() { return SAFETY_PAGE; },
                                                    get page() { return reportsPage(); },
                                                    get mode() { return paging(); },
                                                    get label() { return locale.t('settings.safety.reports'); },
                                                    onPage: (page) => pages.turn('reports', page)
                                                })
                                            )
                                        )
                                    ]
                                })
                            ),
                            h('section',
                                {
                                    id: 'settings-notifications',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-notifications-title'
                                },
                                SectionHeading({
                                    id: 'settings-notifications-title',
                                    get title() { return locale.t('settings.notifications'); }
                                }),
                                h('div', { class: 'mb-3' }, DeviceNotices()),
                                Panel({
                                    children: () => h('div', { class: 'flex flex-col gap-1' },
                                        For({
                                            get each() { return [...NOTICES]; },
                                            key: (notice) => notice,
                                            children: (notice) => h('div', {},
                                                Toggle({
                                                    get checked() { return !social.isMuted('notice', notice()); },
                                                    get label()
                                                    {
                                                        return locale.t(`settings.notifications.${ notice() }`);
                                                    },
                                                    onChange: () => void hear(notice())
                                                })
                                            )
                                        }),
                                        Show({
                                            get when() { return device.coarse(); },
                                            children: () => Toggle({
                                                get checked() { return current().haptics; },
                                                get label() { return locale.t('settings.notifications.haptics'); },
                                                get description()
                                                {
                                                    return locale.t('settings.notifications.hapticsHint');
                                                },
                                                onChange: (checked) => settings.update({ haptics: checked })
                                            })
                                        })
                                    )
                                })
                            ),
                            h('section',
                                {
                                    id: 'settings-sound',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-sound-title'
                                },
                                SectionHeading({
                                    id: 'settings-sound-title',
                                    get title() { return locale.t('settings.sound'); }
                                }),
                                Panel({
                                    children: () => h('div', { class: 'flex flex-col gap-1' },
                                        Toggle({
                                            get checked() { return current().sound; },
                                            get label() { return locale.t('settings.sound.table'); },
                                            onChange: (checked) => settings.update({ sound: checked })
                                        }),
                                        Toggle({
                                            get checked() { return current().animalSounds; },
                                            get label() { return locale.t('settings.sound.animals'); },
                                            get description() { return locale.t('settings.sound.animalsHint'); },
                                            onChange: (checked) => settings.update({ animalSounds: checked })
                                        }),
                                        Toggle({
                                            get checked() { return current().background; },
                                            get label() { return locale.t('settings.sound.background'); },
                                            get description() { return locale.t('settings.sound.backgroundHint'); },
                                            onChange: (checked) => settings.update({ background: checked })
                                        }),
                                        Show({
                                            get when() { return background(); },
                                            children: () => [
                                                h('div', { class: 'flex max-w-md flex-col gap-2 px-1 py-2' },
                                                    h('span', { class: 'text-ui-md font-semibold text-text' },
                                                        () => locale.t('settings.sound.kind')
                                                    ),
                                                    Segmented({
                                                        get items()
                                                        {
                                                            return [
                                                                {
                                                                    id: 'music',
                                                                    label: locale.t('settings.sound.kind.music')
                                                                },
                                                                {
                                                                    id: 'rain',
                                                                    label: locale.t('settings.sound.kind.rain')
                                                                },
                                                                {
                                                                    id: 'birds',
                                                                    label: locale.t('settings.sound.kind.birds')
                                                                }
                                                            ];
                                                        },
                                                        get value() { return current().backgroundKind; },
                                                        get label() { return locale.t('settings.sound.kind'); },
                                                        get block() { return true; },
                                                        onChange: (id) => settings.update({ backgroundKind: id as BedChoice })
                                                    }),
                                                    h('p', { class: 'text-ui-xs text-muted' }, () => bedHint())
                                                ),
                                                Slider({
                                                    get value() { return current().backgroundVolume; },
                                                    get min() { return 0; },
                                                    get max() { return 1; },
                                                    get step() { return 0.05; },
                                                    get label() { return locale.t('settings.sound.volume'); },
                                                    get valueText()
                                                    {
                                                        return locale.n(
                                                            current().backgroundVolume,
                                                            { style: 'percent' }
                                                        );
                                                    },
                                                    class: 'max-w-md px-1 py-2',
                                                    onChange: (value) => settings.update({ backgroundVolume: value })
                                                })
                                            ]
                                        })
                                    )
                                })
                            ),
                            h('section',
                                {
                                    id: 'settings-voice',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-voice-title'
                                },
                                SectionHeading({
                                    id: 'settings-voice-title',
                                    get title() { return locale.t('voice.settings'); }
                                }),
                                h('div', { class: 'flex flex-col gap-4' },
                                    Panel({ stack: 'md', children: () => VoiceInputSettings() }),
                                    Panel({ stack: 'md', children: () => VoiceOutputSettings() }),
                                    Panel({
                                        stack: 'md',
                                        children: () => [
                                            h('h3', { class: 'label text-ui-sm text-text' },
                                                () => locale.t('voice.section.table')
                                            ),
                                            Toggle({
                                                get checked() { return current().voiceStartMuted; },
                                                get label() { return locale.t('voice.startMuted'); },
                                                get description() { return locale.t('voice.startMutedHint'); },
                                                onChange: (checked) => settings.update({ voiceStartMuted: checked })
                                            }),
                                            Toggle({
                                                get checked() { return current().voiceAutoJoin; },
                                                get label() { return locale.t('voice.autoJoin'); },
                                                get description() { return locale.t('voice.autoJoinHint'); },
                                                onChange: (checked) => settings.update({ voiceAutoJoin: checked })
                                            }),
                                            Toggle({
                                                get checked() { return current().voiceTables; },
                                                get label() { return locale.t('voice.tables'); },
                                                get description() { return locale.t('voice.tablesHint'); },
                                                onChange: (checked) => settings.update({ voiceTables: checked })
                                            }),
                                            Toggle({
                                                get checked() { return current().voiceTeam; },
                                                get label() { return locale.t('voice.team'); },
                                                get description() { return locale.t('voice.teamHint'); },
                                                get disabled() { return !current().voiceTables; },
                                                onChange: (checked) => settings.update({ voiceTeam: checked })
                                            })
                                        ]
                                    })
                                )
                            ),
                            h('section',
                                {
                                    id: 'settings-helpers',
                                    class: 'scroll-mt-16 @4xl:scroll-mt-4',
                                    'aria-labelledby': 'settings-helpers-title'
                                },
                                SectionHeading({
                                    id: 'settings-helpers-title',
                                    get title() { return locale.t('helpers.title'); }
                                }),
                                Panel({
                                    stack: 'md',
                                    children: () => [
                                        h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('helpers.lead')),
                                        Toggle({
                                            get checked() { return current().hintMoves; },
                                            get label() { return locale.t('helpers.moves'); },
                                            get description() { return locale.t('helpers.movesHint'); },
                                            onChange: (checked) => settings.update({ hintMoves: checked })
                                        }),
                                        Toggle({
                                            get checked() { return current().hintOutcome; },
                                            get label() { return locale.t('helpers.outcome'); },
                                            get description() { return locale.t('helpers.outcomeHint'); },
                                            onChange: (checked) => settings.update({ hintOutcome: checked })
                                        })
                                    ]
                                })
                            ),
                            // The account's whole address, last on the page, in a box of its own with a copy button.
                            Panel({
                                stack: 'sm',
                                children: () => [
                                    h('span', { class: 'text-ui-sm font-semibold text-text' }, () => locale.t('settings.account.address')),
                                    h('div', { class: 'flex items-center gap-2 rounded-control border border-line bg-sunk py-1 pe-1 ps-3' },
                                        h('code',
                                            {
                                                class: 'tally min-w-0 flex-1 break-all text-ui-sm text-text rtl:text-right',
                                                dir: 'ltr',
                                                'data-address': true
                                            },
                                            () => account.address() ?? ''
                                        ),
                                        IconButton({
                                            icon: 'copy',
                                            get label() { return locale.t('wallet.address.copy'); },
                                            variant: 'ghost',
                                            onClick: () =>
                                            {
                                                const address = account.address();
                                                if (address !== null)
                                                {
                                                    void copyText(address, 'wallet.address.copied', { dedupe: 'wallet.address' });
                                                }
                                            }
                                        })
                                    )
                                ]
                            })
                        )
                    )
                )
            ]
        });
    });
}
