import { createResource, untrack, useHead, createMemo, createSignal, onMount, h, Show, For, componentScope } from 'azerothjs';

import { ACTION_KINDS, type ActionKind } from '../../../../../backend/src/contract.ts';
import type { StaffLog } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import AdminEmpty from '../components/admin-empty.component.ts';
import LogEntry from '../components/log-entry.component.ts';
import AdminHead from '../components/admin-head.component.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Field from '../../../shared/ui/field.ts';
import FilterBar from '../../../shared/ui/filter-bar.ts';
import Input from '../../../shared/ui/input.ts';
import LoadMore from '../../../shared/ui/load-more.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { dayGroups, foldHandle, type LogRow } from '../lib/staff-words.ts';
import { FIRST_CHIP, keyboardTo } from '../../../shared/lib/way-back.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { SEARCH_PAUSE_MS } from '../../../shared/lib/search.service.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';

interface Asked
{
    kind: ActionKind | null;
    staff: string;
    person: string;
}

interface Tail
{
    from: StaffLog;
    rows: LogRow[];
    cursor: string | undefined;
}

const KIND_WORDS: Record<ActionKind | 'all', MessageKey> = {
    all: 'admin.log.kind.all',
    grant: 'admin.log.kind.grant',
    change: 'admin.log.kind.change',
    revoke: 'admin.log.kind.revoke',
    note: 'admin.log.kind.note',
    suspend: 'admin.log.kind.suspend',
    lift: 'admin.log.kind.lift',
    expire: 'admin.log.kind.expire',
    clear: 'admin.log.kind.clear',
    'sign-out': 'admin.log.kind.sign-out',
    report: 'admin.log.kind.report',
    game: 'admin.log.kind.game',
    void: 'admin.log.kind.void',
    close: 'admin.log.kind.close',
    minor: 'admin.log.kind.minor',
    notice: 'admin.log.kind.notice',
    check: 'admin.log.kind.check',
    'shop-item': 'admin.log.kind.shop-item',
    'shop-feature': 'admin.log.kind.shop-feature',
    'shop-grant': 'admin.log.kind.shop-grant',
    'shop-revoke': 'admin.log.kind.shop-revoke',
    'shop-refund': 'admin.log.kind.shop-refund',
    season: 'admin.log.kind.season',
    rate: 'admin.log.kind.rate',
    'coins-adjust': 'admin.log.kind.coins-adjust',
    'discount-code': 'admin.log.kind.discount-code',
    support: 'support.title',
    'system-players': 'admin.log.kind.system-players'
};

const queryOf = (asked: Asked) => ({
    ...(asked.kind === null ? {} : { kind: asked.kind }),
    ...(asked.staff === '' ? {} : { staff: asked.staff }),
    ...(asked.person === '' ? {} : { person: asked.person })
});

export default function LogPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const address = useAddress();

        useHead({ title: () => locale.t('admin.section.log') });
        const kind = createMemo(() => ACTION_KINDS.find((one) => one === address.text('kind')) ?? null);
        const staff = createMemo(() => foldHandle(address.text('staff')));
        const person = createMemo(() => foldHandle(address.text('person')));
        const [staffText, setStaffText] = createSignal(untrack(() => address.text('staff')));
        const [personText, setPersonText] = createSignal(untrack(() => address.text('person')));
        const [tail, setTail] = createSignal(null as Tail | null);
        const [paging, setPaging] = createSignal(false);
        let pending: (() => void) | null = null;

        const first = createResource(() => ({ kind: kind(), staff: staff(), person: person() }), (asked) => client.admin.log({ query: queryOf(asked) }), { name: 'admin.log' });
        onMount(() => {
            return () =>
            {
                pending?.();
                pending = null;
            };
        });
        const page = createMemo(() => first.data() ?? null);
        const trouble = createMemo(() => first.error());
        const waiting = createMemo(() => page() === null && trouble() === null);
        const failed = createMemo(() => page() === null && trouble() !== null);
        const continued = createMemo(() =>
        {
            const tailNow = tail();
            return tailNow !== null && tailNow.from === page() ? tailNow : null;
        });
        const rows = createMemo(() =>
        {
            const pageNow = page();
            return pageNow === null ? [] : [...pageNow.rows, ...(continued()?.rows ?? [])];
        });
        const days = createMemo(() => dayGroups(rows(), runtime().clock.now(), locale));
        const cursor = createMemo(() =>
        {
            const continuedNow = continued();
            return continuedNow === null ? page()?.cursor : continuedNow.cursor;
        });
        const more = createMemo(() => cursor() !== undefined);
        const filtered = createMemo(() => kind() !== null || staff() !== '' || person() !== '');
        const listed = createMemo(() => rows().length > 0);
        const empty = createMemo(() => page() !== null && rows().length === 0);
        const blank = createMemo(() => locale.t(filtered() ? 'admin.log.noneFiltered' : 'admin.log.none'));
        const kinds = createMemo(() => (['all', ...ACTION_KINDS] as const).map((one) => ({ id: one, label: locale.t(KIND_WORDS[one]) })));
        const apply = () =>
        {
            pending?.();
            pending = null;
            address.write({ staff: foldHandle(staffText()), person: foldHandle(personText()) });
        };

        const typed = (field: 'staff' | 'person', value: string) =>
        {
            if (field === 'staff')
            {
                setStaffText.set(value);
            }
            else
            {
                setPersonText.set(value);
            }

            pending?.();
            pending = runtime().clock.after(SEARCH_PAUSE_MS, apply);
        };

        const choose = (id: string) =>
        {
            address.write({ kind: id === 'all' ? '' : id });
        };

        let toolbar: HTMLElement | null = null;

        const clearFilters = () =>
        {
            keyboardTo(toolbar, FIRST_CHIP);
            setStaffText.set('');
            setPersonText.set('');
            address.write({ kind: '', staff: '', person: '' });
        };

        const older = async () =>
        {
            const from = page();
            const after = cursor();
            const kept = continued()?.rows ?? [];

            if (from === null || after === undefined || paging())
            {
                return;
            }

            setPaging.set(true);

            await attempt((async () =>
            {
                const next = await client.admin.log({ query: { ...queryOf({ kind: kind(), staff: staff(), person: person() }), cursor: after } });

                if (first.data() === from)
                {
                    setTail.set({ from, rows: [...kept, ...next.rows], cursor: next.cursor });
                }
            })());

            setPaging.set(false);
        };

        return h('div', { class: 'flex flex-col gap-6' },
            AdminHead({
                get title() { return locale.t('admin.section.log'); },
                get lead() { return locale.t('admin.log.lead'); }
            }),
            h('div', { class: 'flex flex-col gap-4', ref: (element: HTMLDivElement) => toolbar = element },
                FilterBar({
                    get items() { return kinds(); },
                    get value() { return kind() ?? 'all'; },
                    get label() { return locale.t('admin.log.kinds'); },
                    get onChange() { return choose; }
                }),
                h('div', { class: 'grid gap-3 sm:grid-cols-2' },
                    Field({
                        id: 'admin-log-staff',
                        get label() { return locale.t('admin.log.staff'); },
                        children: () => Input({
                            id: 'admin-log-staff',
                            get value() { return staffText(); },
                            leading: 'search',
                            clearable: true,
                            autocomplete: 'off',
                            enterkeyhint: 'search',
                            get maxlength() { return 33; },
                            onInput: (value) => typed('staff', value),
                            get onEnter() { return apply; }
                        })
                    }),
                    Field({
                        id: 'admin-log-person',
                        get label() { return locale.t('admin.log.person'); },
                        children: () => Input({
                            id: 'admin-log-person',
                            get value() { return personText(); },
                            leading: 'search',
                            clearable: true,
                            autocomplete: 'off',
                            enterkeyhint: 'search',
                            get maxlength() { return 33; },
                            onInput: (value) => typed('person', value),
                            get onEnter() { return apply; }
                        })
                    })
                )
            ),
            Show({ get when() { return waiting(); }, children: () => Skeleton({ get lines() { return 5; } }) }),
            Show({
                get when() { return failed(); },
                children: () => ErrorState({
                    get error() { return trouble(); },
                    get title() { return locale.t('admin.log.failed'); },
                    onRetry: () => void first.refetch()
                })
            }),
            Show({
                get when() { return empty(); },
                children: () => AdminEmpty({
                    icon: 'history',
                    get title() { return blank(); },
                    get action() { return filtered() ? locale.t('admin.log.clear') : undefined; },
                    get onAction() { return clearFilters; }
                })
            }),
            Show({
                get when() { return listed(); },
                children: () => h('div', { class: 'flex flex-col' },
                    h('div', { class: 'flex flex-col gap-5', 'data-log': true },
                        For({
                            get each() { return days(); },
                            key: (day) => day.key,
                            children: (day) => h('section',
                                {
                                    class: 'flex flex-col gap-2',
                                    'aria-label': () => day().label,
                                    'data-day': () => day().key
                                },
                                h('h2',
                                    {
                                        class: 'sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-10 bg-void/95 py-1.5 text-ui-xs font-semibold text-muted backdrop-blur md:top-0',
                                        'data-day-label': true
                                    },
                                    () => day().label
                                ),
                                h('ol',
                                    {
                                        class: 'divide-y divide-line overflow-hidden rounded-panel border border-line bg-field'
                                    },
                                    For({
                                        get each() { return day().rows; },
                                        key: (one) => one.id,
                                        children: (row) => h('li', { 'data-entry': () => row().id, 'data-kind': () => row().kind },
                                            LogEntry({ get row() { return row(); } })
                                        )
                                    })
                                )
                            )
                        })
                    ),
                    Show({
                        get when() { return more(); },
                        children: () => LoadMore({
                            get label() { return locale.t('admin.log.more'); },
                            get loading() { return paging(); },
                            onMore: () => void older()
                        })
                    })
                )
            })
        );
    });
}
