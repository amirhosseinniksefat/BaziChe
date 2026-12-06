import { untrack, useHead, useNavigate, useParams, onMount, createMemo, createSignal, Show, h, For, componentScope } from 'azerothjs';

import { mayIn } from '../../../../../backend/src/contract.ts';
import type { GroupSummary } from '../../../shared/api/api.ts';
import ConfirmSheet from '../../../shared/ui/confirm-sheet.ts';
import Page from '../../../shared/ui/page.ts';
import OpenHereSheet from '../../games/components/open-here-sheet.component.ts';
import GroupAdd from '../components/group-add.component.ts';
import GroupCrest from '../components/group-crest.component.ts';
import GroupForm from '../components/group-form.component.ts';
import GroupMemberRow from '../components/group-member-row.component.ts';
import GroupMemberSheet from '../components/group-member-sheet.component.ts';
import LazyGroupPanel from '../../social/components/lazy-group-panel.component.ts';
import Button from '../../../shared/ui/button.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import LoadMore from '../../../shared/ui/load-more.ts';
import SearchInput from '../../../shared/ui/search-input.ts';
import SectionHeading from '../../../shared/ui/section-heading.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Tabs from '../../../shared/ui/tabs.ts';
import type { GameId } from '../../../shared/data/games.ts';
import { formatsWithin } from '../../games/data/tables.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { useCatalogue } from '../../games/stores/catalogue.store.ts';
import { createTable } from '../../games/lib/create-table.ts';
import { useGroupAdmin, type GroupMember } from '../stores/group-admin.store.ts';
import { useGroups } from '../stores/groups.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { usePresence } from '../../social/stores/presence.store.ts';
import { useShell } from '../../../shared/stores/shell.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { mutedWordsOf } from '../lib/group-mute.ts';
import { whyGroup } from '../lib/group-refusal.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { SEARCH_FIELD, keyboardTo } from '../../../shared/lib/way-back.ts';
import { SEARCH_FROM, SEARCH_PAUSE_MS } from '../../../shared/lib/search.service.ts';

export default function GroupPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const presence = usePresence();
        const catalogue = useCatalogue();
        const groups = useGroups();
        const admin = useGroupAdmin();
        const overlay = useOverlay();
        const shell = useShell();
        const toasts = useToasts();
        const params = useParams();
        const { navigate } = useNavigate();

        let pause: (() => void) | null = null;
        onMount(() => {
            const mine = untrack(() => params().id ?? '');

            groups.open(mine);
            admin.open(mine);
            const listen = admin.start();
            const release = shell.claimTitle(() => name());

            return () =>
            {
                release();
                listen();
                pause?.();

                if (untrack(groups.openId) === mine)
                {
                    groups.close();
                }
                if (untrack(admin.slug) === mine)
                {
                    admin.close();
                }
            };
        });
        const group = createMemo(() => groups.viewing());
        const loading = createMemo(() => groups.viewLoading() && group() === null);
        const failed = createMemo(() => groups.viewFailed() !== null && group() === null);
        const missing = createMemo(() => !loading() && !failed() && group() === null);
        const name = createMemo(() => { const groupNow = group(); return groupNow !== null
            ? groupNow.name
            : locale.t(missing() ? 'groups.notFound' : (failed() ? 'state.errorTitle' : 'common.loading')); });
        useHead({ title: () => name() });
        const owns = createMemo(() => group()?.role === 'owner');
        const joined = createMemo(() => group()?.role !== undefined);
        const standing = createMemo(() =>
        {
            const groupNow = group();
            return ({ role: groupNow?.role ?? null, rights: groupNow?.rights ?? [], muted: groupNow?.muted !== undefined });
        });
        const answers = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'approve');
        });
        const links = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'links');
        });
        const works = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'reports');
        });
        const bans = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'ban');
        });
        const logged = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'log');
        });
        const permits = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'permissions');
        });
        const editable = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'info');
        });
        const adds = createMemo(() =>
        {
            const groupNow = group();
            return groupNow !== null && mayIn(standing(), groupNow.switches, 'add');
        });
        const waits = createMemo(() => group()?.requested === true);
        const joinWords = createMemo(() => locale.t(group()?.approval === true ? 'groups.requestJoin' : 'groups.join'));
        const askedWords = createMemo(() => locale.t('groups.asked', { name: group()?.name ?? '' }));
        const silenced = createMemo(() => group()?.muted !== undefined);
        const mutedWords = createMemo(() =>
        {
            const groupNow = group();
            return groupNow?.muted === undefined ? '' : mutedWordsOf(locale, groupNow.muted);
        });
        const [joining, setJoining] = createSignal(false);
        const waiting = createMemo(() => group()?.requests ?? 0);
        const reported = createMemo(() => group()?.reports ?? 0);
        /** The staff's panels, each only for a reader whose place opens it; the members are everybody's. */
        const tabs = createMemo(() => { const waitingNow = waiting(); const reportedNow = reported(); return [
            { id: 'members', label: locale.t('groups.tab.members') },
            ...(answers() ? [{ id: 'requests', label: locale.t('groups.tab.requests'), ...(waitingNow > 0 ? { count: waitingNow } : {}) }] : []),
            ...(works() ? [{ id: 'reports', label: locale.t('groups.tab.reports'), ...(reportedNow > 0 ? { count: reportedNow } : {}) }] : []),
            ...(links() ? [{ id: 'links', label: locale.t('groups.tab.links') }] : []),
            ...(bans() ? [{ id: 'banned', label: locale.t('groups.tab.banned') }] : []),
            ...(logged() ? [{ id: 'log', label: locale.t('groups.tab.log') }] : []),
            ...(permits() ? [{ id: 'permissions', label: locale.t('groups.tab.permissions') }] : [])
        ]; });
        const tabbed = createMemo(() => tabs().length > 1);
        const address = useAddress();
        const asked = createMemo(() => address.text('tab'));
        const tab = createMemo(() => tabs().some((one) => one.id === asked()) ? asked() : 'members');
        const onMembers = createMemo(() => tab() === 'members');
        const onRequests = createMemo(() => tab() === 'requests');
        const onReports = createMemo(() => tab() === 'reports');
        const onLinks = createMemo(() => tab() === 'links');
        const onBanned = createMemo(() => tab() === 'banned');
        const onLog = createMemo(() => tab() === 'log');
        const onPermissions = createMemo(() => tab() === 'permissions');
        /** A tab chosen lets go of the words of the panel it leaves: the reports' list is the only one. */
        const show = (id: string) => address.write({ tab: id === 'members' ? '' : id, list: '' });
        const members = createMemo(() => admin.members());
        /** Counted from the members list once it is read whole and not narrowed by a search; a part of it would undercount the group, so then it says nothing. */
        const whole = createMemo(() => admin.reading() === 'read' && !admin.hasMore() && admin.query().trim() === '');
        const online = createMemo(() => whole() ? members().filter((member) => presence.isOnline(member.person.handle)) : []);
        const listReading = createMemo(() => admin.reading() === 'reading' && members().length === 0);
        const listFailed = createMemo(() => admin.reading() === 'failed' && members().length === 0);
        const moreMembers = createMemo(() => admin.hasMore());
        const [query, setQuery] = createSignal('');
        const game = createMemo(() => (group()?.game ?? null) as GameId | null);
        const blurbed = createMemo(() => (group()?.blurb ?? '') !== '');
        const anyOnline = createMemo(() => online().length > 0);
        const closedDoors = createMemo(() => group()?.privacy === 'private');
        const roomed = createMemo(() => group()?.conversationId !== undefined);
        const playable = createMemo(() =>
        {
            const gameNow = game();
            return gameNow !== null && catalogue.playable(gameNow);
        });
        const searched = createMemo(() => admin.query().trim() !== '');
        const searchable = createMemo(() => admin.count() > SEARCH_FROM || searched());
        const nobodyFound = createMemo(() => searched() && admin.reading() === 'read' && members().length === 0);
        /** Asks the server once the typing pauses, as every search here does. */
        const search = (value: string) =>
        {
            setQuery.set(value);
            pause?.();
            pause = runtime().clock.after(SEARCH_PAUSE_MS, () => admin.search(value));
        };

        let searchBox: HTMLElement | null = null;

        /** The way back asks at once: nothing is being typed, so there is nothing to wait for. */
        const clearSearch = () =>
        {
            keyboardTo(searchBox, SEARCH_FIELD);
            pause?.();
            setQuery.set('');
            admin.search('');
        };

        const playTogether = () =>
        {
            if (group() === null || group()!.conversationId === undefined)
            {
                return;
            }
            const pick = game() !== null && catalogue.playable(game()!) ? game()! : catalogue.featured();

            if (formatsWithin(catalogue.rules(pick), group()!.memberCount).length === 0)
            {
                toasts.show({ kind: 'info', text: locale.t('groups.tooFew'), dedupe: 'group-play' });
                return;
            }

            overlay.open(
                OpenHereSheet,
                { conversationId: group()!.conversationId!, game: pick, heads: group()!.memberCount },
                { label: locale.t('openHere.title') }
            );
        };

        const edit = () =>
        {
            if (group() !== null)
            {
                overlay.open(GroupForm, { group: group()! }, { label: locale.t('groups.edit') });
            }
        };

        const addSomebody = () =>
        {
            if (group() !== null)
            {
                overlay.open(GroupAdd, { group: group()! }, { label: locale.t('groups.add') });
            }
        };

        const join = async (one: GroupSummary) =>
        {
            if (joining())
            {
                return;
            }
            setJoining.set(true);

            let asked = false;
            const went = groups.join(one.id).then((after) =>
            {
                asked = after.requested === true;
            });

            if (await attempt(went, undefined, whyGroup))
            {
                toasts.show(asked
                    ? { kind: 'info', text: locale.t('groups.requestSent') }
                    : { kind: 'success', text: locale.t('groups.joined', { name: one.name }) });
            }
            setJoining.set(false);
        };

        const withdraw = (one: GroupSummary) =>
            void attempt(groups.withdraw(one.id), { kind: 'info', text: locale.t('groups.withdrawn', { name: one.name }) }, whyGroup);

        const leave = async (one: GroupSummary) =>
        {
            const alone = one.memberCount <= 1;
            const yes = await overlay.open(
                ConfirmSheet,
                {
                    title: locale.t('groups.leaveTitle', { name: one.name }),
                    lead: alone
                        ? locale.t('groups.leaveLast')
                        : (owns() ? locale.t('groups.ownerLeaving') : locale.t('groups.leaveLead')),
                    confirm: locale.t('groups.leave'),
                    destructive: true
                },
                { label: locale.t('groups.leaveTitle', { name: one.name }) }
            ).closed;

            if (yes !== true)
            {
                return;
            }

            if (await attempt(groups.leave(one.id), { kind: 'info', text: locale.t('groups.left', { name: one.name }) }))
            {
                navigate('/app/chats?tab=groups');
            }
        };

        const manage = (crew: GroupSummary, member: GroupMember) =>
        {
            overlay.open(GroupMemberSheet, { member, group: crew }, { label: locale.t('groups.manage', { name: member.person.displayName }) });
        };

        return Page({
            get label() { return name(); },
            children: () => [
                Show({
                    get when() { return loading(); },
                    children: () => h('div', { class: 'flex flex-col items-center gap-3 pt-4', 'data-reading': true },
                        h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                        Skeleton({ class: 'h-20 w-20 rounded-panel' }),
                        Skeleton({ class: 'h-7 w-48' }),
                        Skeleton({ class: 'h-5 w-64' })
                    )
                }),
                Show({
                    get when() { return failed(); },
                    children: () => ErrorState({
                        get error() { return groups.viewFailed(); },
                        get title() { return locale.t('state.errorTitle'); },
                        get lead() { return locale.t('state.errorLead'); },
                        onRetry: () => void groups.refresh(),
                        class: 'py-12'
                    })
                }),
                Show({
                    get when() { return missing(); },
                    children: () => EmptyState({
                        icon: 'people',
                        heading: true,
                        get title() { return locale.t('groups.notFound'); },
                        get action() { return locale.t('chats.tab.groups'); },
                        to: '/app/chats?tab=groups',
                        class: 'py-12'
                    })
                }),
                Show({
                    get when() { return group(); },
                    children: (crew) => h('div', { class: 'flex flex-col gap-6' },
                        h('section',
                            {
                                class: 'hero-surface relative overflow-hidden rounded-hero p-5 @xl:p-7',
                                'aria-labelledby': 'group-name'
                            },
                            h('div',
                                { class: 'relative grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_auto] @2xl:items-center' },
                                h('div', { class: 'flex min-w-0 items-center gap-4' },
                                    GroupCrest({
                                        get crest() { return crew().crest; },
                                        get hue() { return crew().hue; },
                                        get photo() { return crew().photo; },
                                        size: 'lg'
                                    }),
                                    h('div', { class: 'flex min-w-0 flex-col gap-1.5' },
                                        h('h1',
                                            {
                                                id: 'group-name',
                                                class: 'title truncate text-ui-2xl @xl:text-ui-3xl',
                                                dir: 'auto'
                                            },
                                            () => crew().name
                                        ),
                                        Show({
                                            get when() { return blurbed(); },
                                            children: () => h('p', { class: 'max-w-[52ch] text-ui-md text-muted', dir: 'auto' },
                                                () => crew().blurb
                                            )
                                        }),
                                        h('p', { class: 'facts text-ui-sm text-muted' },
                                            h('span', {},
                                                h('span', { class: 'tally' }, () => locale.n(crew().memberCount)),
                                                ' ',
                                                () => locale.plural('groups.membersLabel', crew().memberCount)
                                            ),
                                            Show({
                                                get when() { return anyOnline(); },
                                                children: () => h('span', {},
                                                    h('span', { class: 'text-live' },
                                                        h('span', { class: 'tally' }, () => locale.n(online().length)),
                                                        ' ',
                                                        () => locale.plural('groups.onlineLabel', online().length)
                                                    )
                                                )
                                            }),
                                            Show({
                                                get when() { return closedDoors(); },
                                                children: () => h('span', { class: 'flex items-center gap-1' },
                                                    Icon({ name: 'lock', get size() { return 13; } }),
                                                    () => locale.t('groups.private')
                                                )
                                            }),
                                            Show({
                                                get when() { return game(); },
                                                children: (played) => h('span', {},
                                                    () => locale.t(catalogue.byId(played()).nameKey)
                                                )
                                            })
                                        ),
                                        Show({
                                            get when() { return silenced(); },
                                            children: () => h('p',
                                                {
                                                    class: 'flex items-center gap-1.5 text-ui-sm text-gold',
                                                    'data-muted': true
                                                },
                                                Icon({ name: 'clock', get size() { return 14; }, class: 'shrink-0' }),
                                                h('span', {}, () => mutedWords())
                                            )
                                        })
                                    )
                                ),
                                h('div', { class: 'grid grid-cols-2 gap-2 @2xl:flex @2xl:w-56 @2xl:flex-col' },
                                    Show({
                                        get when() { return joined(); },
                                        fallback: () => Show({
                                            get when() { return waits(); },
                                            fallback: () => Button({
                                                variant: 'primary',
                                                leading: 'friend-add',
                                                block: true,
                                                class: 'col-span-2',
                                                get loading() { return joining(); },
                                                onClick: () => void join(crew()),
                                                children: () => joinWords()
                                            }),
                                            children: () => h('div', { class: 'col-span-2 flex flex-col gap-2', 'data-asked': true },
                                                h('p', { class: 'text-ui-sm text-muted', dir: 'auto' },
                                                    () => askedWords()
                                                ),
                                                Button({
                                                    variant: 'outline',
                                                    block: true,
                                                    onClick: () => withdraw(crew()),
                                                    children: () => locale.t('groups.withdraw')
                                                })
                                            )
                                        }),
                                        children: () => [
                                            Show({
                                                get when() { return roomed(); },
                                                children: () => Button({
                                                    variant: 'primary',
                                                    leading: 'play',
                                                    block: true,
                                                    class: 'col-span-2',
                                                    get onClick() { return playTogether; },
                                                    children: () => locale.t('groups.playTogether')
                                                })
                                            }),
                                            Show({
                                                get when() { return roomed(); },
                                                children: () => Button({
                                                    variant: 'secondary',
                                                    leading: 'chats',
                                                    block: true,
                                                    get to() { return `/app/chats/${ crew().conversationId ?? '' }`; },
                                                    children: () => locale.t('groups.chat')
                                                })
                                            }),
                                            Show({
                                                get when() { return playable(); },
                                                children: () => Button({
                                                    variant: 'outline',
                                                    leading: 'add',
                                                    block: true,
                                                    onClick: () => { const gameNow = game(); if (gameNow !== null) { createTable(gameNow); } },
                                                    children: () => locale.t('groups.createGame')
                                                })
                                            })
                                        ]
                                    })
                                )
                            )
                        ),
                        Show({
                            get when() { return tabbed(); },
                            children: () => Tabs({
                                get label() { return name(); },
                                get value() { return tab(); },
                                get onChange() { return show; },
                                get items() { return tabs(); }
                            })
                        }),
                        Show({
                            get when() { return onRequests(); },
                            children: () => LazyGroupPanel({ panel: 'requests', get group() { return crew(); } })
                        }),
                        Show({
                            get when() { return onReports(); },
                            children: () => LazyGroupPanel({ panel: 'reports', get group() { return crew(); } })
                        }),
                        Show({
                            get when() { return onLinks(); },
                            children: () => LazyGroupPanel({ panel: 'links', get group() { return crew(); } })
                        }),
                        Show({
                            get when() { return onBanned(); },
                            children: () => LazyGroupPanel({ panel: 'banned', get group() { return crew(); } })
                        }),
                        Show({
                            get when() { return onLog(); },
                            children: () => LazyGroupPanel({ panel: 'log', get group() { return crew(); } })
                        }),
                        Show({
                            get when() { return onPermissions(); },
                            children: () => LazyGroupPanel({ panel: 'permissions', get group() { return crew(); } })
                        }),
                        h('section', { hidden: () => !onMembers() },
                            SectionHeading({
                                get title() { return locale.t('groups.members'); },
                                get actions()
                                {
                                    return [
                                        Show({
                                            get when() { return editable(); },
                                            children: () => IconButton({
                                                icon: 'edit',
                                                get label() { return locale.t('groups.edit'); },
                                                variant: 'ghost',
                                                size: 'sm',
                                                get onClick() { return edit; }
                                            })
                                        }),
                                        Show({
                                            get when() { return adds(); },
                                            children: () => IconButton({
                                                icon: 'friend-add',
                                                get label() { return locale.t('groups.add'); },
                                                variant: 'ghost',
                                                size: 'sm',
                                                get onClick() { return addSomebody; }
                                            })
                                        })
                                    ];
                                }
                            }),
                            Show({
                                get when() { return searchable(); },
                                children: () => h('div', { class: 'mb-3', ref: (element: HTMLDivElement) => searchBox = element },
                                    SearchInput({
                                        get value() { return query(); },
                                        get onInput() { return search; },
                                        get placeholder() { return locale.t('groups.searchMembers'); },
                                        get label() { return locale.t('groups.searchMembers'); }
                                    })
                                )
                            }),
                            Show({
                                get when() { return nobodyFound(); },
                                children: () => EmptyState({
                                    icon: 'search',
                                    get title() { return locale.t('search.empty', { query: query().trim() }); },
                                    get action() { return locale.t('search.clearQuery'); },
                                    wayBack: true,
                                    get onAction() { return clearSearch; },
                                    class: 'py-8'
                                })
                            }),
                            Show({
                                get when() { return listReading(); },
                                children: () => h('div', { class: 'flex flex-col gap-2', 'data-reading': true },
                                    h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                                    Skeleton({ class: 'h-16 w-full rounded-tile' }),
                                    Skeleton({ class: 'h-16 w-full rounded-tile' })
                                )
                            }),
                            Show({
                                get when() { return listFailed(); },
                                children: () => ErrorState({
                                    compact: true,
                                    get error() { return admin.failure(); },
                                    get title() { return locale.t('state.errorTitle'); },
                                    get lead() { return locale.t('state.errorLead'); },
                                    onRetry: () => void admin.refresh()
                                })
                            }),
                            h('ul',
                                {
                                    class: 'flex flex-col divide-y divide-line rounded-panel border border-line bg-field px-2 empty:hidden',
                                    'aria-label': () => locale.t('groups.members')
                                },
                                For({
                                    get each() { return members(); },
                                    key: (member) => member.person.handle,
                                    children: (member) => h('li', {},
                                        GroupMemberRow({
                                            get member() { return member(); },
                                            get group() { return crew(); },
                                            onManage: (one) => manage(crew(), one)
                                        })
                                    )
                                })
                            ),
                            Show({
                                get when() { return moreMembers(); },
                                children: () => LoadMore({
                                    get label() { return locale.t('groups.moreMembers'); },
                                    onMore: () => void admin.more()
                                })
                            })
                        ),
                        h('div', { class: 'flex flex-col items-center gap-4' },
                            h('p', { class: 'flex flex-wrap items-center justify-center gap-2 text-ui-xs text-faint' },
                                Icon({ name: 'history', get size() { return 13; } }),
                                () => locale.t(
                                    'groups.since',
                                    {
                                        date: locale.date(
                                            Date.parse(crew().createdAt),
                                            { year: 'numeric', month: 'long' }
                                        )
                                    }
                                ),
                                h('span',
                                    { class: 'h-1 w-1 rounded-full bg-current opacity-50', 'aria-hidden': 'true' }
                                ),
                                h('span', {},
                                    () => locale.t('groups.owner'),
                                    ': ',
                                    h('span', { dir: 'ltr' }, '@', () => crew().owner)
                                )
                            ),
                            Show({
                                get when() { return joined(); },
                                children: () => Button({
                                    variant: 'destructive',
                                    size: 'sm',
                                    leading: 'sign-out',
                                    onClick: () => void leave(crew()),
                                    children: () => locale.t('groups.leave')
                                })
                            })
                        )
                    )
                })
            ]
        });
    });
}
