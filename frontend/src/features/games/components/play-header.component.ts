import { Link, useNavigate, type Child, createMemo, h, Show, For, componentScope } from 'azerothjs';

import Rail from '../../../shared/ui/rail.ts';
import GameIcon from './game-icon.component.ts';
import Badge from '../../../shared/ui/badge.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import type { GameId } from '../../../shared/data/games.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useConnection } from '../../../shared/api/connection.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { TableSummary } from '../../../shared/api/api.ts';
import { copyText } from '../../../shared/lib/clipboard.ts';
import { leave, useShell } from '../../../shared/stores/shell.store.ts';
import { faceOf } from '../lib/clocks.ts';
import { nuraOf } from '../../wallet/lib/nura.ts';

export default function PlayHeader(props: { table: TableSummary; others: TableSummary[]; tools?: Child; compact?: boolean; bare?: boolean; class?: string })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const shell = useShell();
        const { back, replace } = useNavigate();

        const goBack = () => leave({ back, replace }, shell.depth(), '/app/games');

        const copyCode = () =>
        {
            void copyText(props.table.code, 'play.dock.codeCopied', { dedupe: 'table-code' });
        };
        const catalogue = useCatalogue();
        const nameOf = createMemo(() => (game: string) => locale.t(catalogue.byId(game as GameId).nameKey));
        const waitingOn = createMemo(() => props.others.filter((table) => table.yourTurn === true));
        const waiting = createMemo(() => waitingOn().length);
        const listed = createMemo(() =>
        {
            const waitingOnNow = waitingOn();
            return props.compact === true
                ? waitingOnNow
                : [...waitingOnNow, ...props.others.filter((table) => table.yourTurn !== true)];
        });
        const listing = createMemo(() => listed().length > 0);
        const beside = createMemo(() => listing() && props.compact !== true);
        const voiced = createMemo(() => props.table.voice !== 'off');
        const paid = createMemo(() => props.table.stake !== undefined);
        const clocked = createMemo(() => props.table.clock !== undefined);
        const clockFace = createMemo(() => props.table.clock === undefined ? '' : faceOf(locale, props.table.clock));
        const stakeFigure = createMemo(() => locale.n(nuraOf(props.table.stake ?? '0'), { maximumFractionDigits: 4 }));
        const connection = useConnection();
        const link = createMemo(() => connection.state());
        const linked = createMemo(() =>
        {
            const linkNow = link();
            return linkNow === 'online' || linkNow === 'restored';
        });

        return h('header',
            {
                'data-game-color': () => props.table.game,
                class: () => [ 'play-heading @container/head min-w-0', props.class ?? '' ].filter(Boolean).join(' ')
            },
            h('div', { class: 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 @2xl:flex-nowrap' },
                h('div',
                    {
                        class: () => beside()
                            ? '@container/title flex min-w-0 flex-1 items-center gap-3 @2xl:flex-[0_1_22rem]'
                            : '@container/title flex min-w-0 flex-1 items-center gap-3'
                    },
                    IconButton({
                        icon: 'back',
                        get label() { return locale.t('app.nav.back'); },
                        get onClick() { return goBack; },
                        flip: true,
                        class: 'shrink-0'
                    }),
                    h('span', { class: 'hidden shrink-0 @min-[14rem]/title:block' },
                        GameIcon({ get game() { return props.table.game as GameId; }, class: 'h-10 w-10' })
                    ),
                    h('div', { class: 'play-heading-identity min-w-0 flex-1' },
                        h('h1', { class: 'truncate text-ui-lg font-bold text-text @min-[14rem]/title:text-ui-xl' },
                            () => nameOf()(props.table.game)
                        ),
                        h('p',
                            {
                                class: 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-ui-xs font-medium text-muted'
                            },
                            Show({
                                get when() { return linked(); },
                                fallback: () => h('span',
                                    {
                                        role: 'status',
                                        class: () => [
                                            'flex min-w-0 items-center gap-1.5 font-semibold',
                                            link() === 'offline' ? 'text-danger' : 'text-accent'
                                        ].join(' ')
                                    },
                                    Icon({
                                        get name() { return link() === 'offline' ? 'wifi-off' : 'history'; },
                                        get size() { return 12; },
                                        class: 'shrink-0'
                                    }),
                                    h('span', { class: 'truncate' },
                                        () => locale.t(
                                            link() === 'offline' ? 'play.link.offline' : 'play.link.reconnecting'
                                        )
                                    )
                                ),
                                children: () => [
                                    h('span', { class: 'shrink-0' },
                                        () => props.table.teams
                                            ? locale.t('create.format.teams')
                                            : locale.plural('common.players', props.table.seats)
                                    ),
                                    h('span',
                                        { class: 'h-1 w-1 shrink-0 rounded-full bg-faint', 'aria-hidden': 'true' }
                                    ),
                                    h('span', { class: 'truncate' },
                                        () => locale.t(
                                            props.table.mode === 'turns' ? 'games.mode.turns' : 'games.mode.live'
                                        )
                                    ),
                                    Show({
                                        get when() { return clocked(); },
                                        children: () => h('span', { class: 'tally shrink-0', 'data-clock': true },
                                            h('span', { class: 'sr-only' }, () => locale.t('create.clock'), ' '),
                                            () => clockFace()
                                        )
                                    }),
                                    Show({
                                        get when() { return paid(); },
                                        children: () => h('span',
                                            {
                                                class: 'shrink-0 rounded-full bg-madder px-1.5 text-ui-2xs font-semibold text-bright-ink',
                                                'data-stake': true
                                            },
                                            h('span', { class: 'sr-only' }, () => locale.t('create.stake'), ' '),
                                            h('span', { class: 'tally' }, () => stakeFigure()),
                                            ' ', () => locale.plural('wallet.unit', nuraOf(props.table.stake ?? '0'))
                                        )
                                    }),
                                    Show({
                                        get when() { return voiced(); },
                                        children: () => h('span', { class: 'flex shrink-0 items-center gap-1 text-accent' },
                                            Icon({ name: 'voice', get size() { return 12; } }),
                                            h('span', { class: 'hidden @min-[26rem]/title:inline' },
                                                () => locale.t(
                                                    props.table.voice === 'team' ? 'voice.teamHas' : 'voice.tableHas'
                                                )
                                            ),
                                            h('span', { class: 'sr-only @min-[26rem]/title:hidden' },
                                                () => locale.t(
                                                    props.table.voice === 'team' ? 'voice.teamHas' : 'voice.tableHas'
                                                )
                                            )
                                        )
                                    })
                                ]
                            }),
                            h('span',
                                {
                                    class: 'hidden h-1 w-1 shrink-0 rounded-full bg-faint @min-[21rem]/title:block',
                                    'aria-hidden': 'true'
                                }
                            ),
                            h('button',
                                {
                                    type: 'button',
                                    class: 'tally -my-3 hidden min-h-11 shrink-0 @min-[21rem]/title:flex cursor-pointer items-center gap-1 rounded-control px-1 font-semibold uppercase tracking-wide text-muted transition-colors hover:text-text',
                                    'aria-label': () => locale.t(
                                        'play.dock.copy',
                                        { code: props.table.code.toUpperCase() }
                                    ),
                                    onClick: () => copyCode()
                                },
                                () => props.table.code,
                                Icon({ name: 'copy', get size() { return 12; }, class: 'text-faint' })
                            )
                        )
                    )
                ),
                Show({
                    get when() { return props.tools !== undefined && props.bare !== true; },
                    children: () => h('div', { class: 'order-2 shrink-0 @2xl:order-3' }, props.tools)
                }),
                Show({
                    get when() { return listing(); },
                    children: () => h('nav',
                        {
                            class: () => [
                                'play-others flex min-w-0 items-center',
                                props.compact === true
                                    ? 'order-1 max-w-[6.5rem] shrink-0'
                                    : 'order-3 basis-full @2xl:order-2 @2xl:min-w-0 @2xl:flex-1 @2xl:justify-end'
                            ].join(' '),
                            'aria-label': () => locale.t('play.tables')
                        },
                        h('p', { class: 'sr-only' },
                            () => locale.t('play.tables'),
                            Show({
                                get when() { return waiting() > 0; },
                                children: () => h('span', {},
                                    ', ',
                                    h('span', { class: 'tally' }, () => locale.n(waiting())),
                                    ' ',
                                    () => locale.plural('play.tables.waiting', waiting())
                                )
                            })
                        ),
                        Rail({
                            class: '-mx-1 max-w-full',
                            inner: 'px-1',
                            children: () => h('ul', { class: 'flex shrink-0 gap-2' },
                                For({
                                    get each() { return listed(); },
                                    key: (table) => table.id,
                                    children: (table) => h('li', { class: 'shrink-0' },
                                        Link({
                                            get to() { return `/app/play/${ table().id }`; },
                                            class: 'play-table-link',
                                            get 'data-compact'() { return props.compact === true ? '' : undefined; },
                                            get 'data-turn'() { return table().yourTurn === true ? '' : undefined; },
                                            children: () => [
                                                GameIcon({
                                                    get game() { return table().game as GameId; },
                                                    class: 'h-8 w-8'
                                                }),
                                                h('span',
                                                    {
                                                        'data-words': true,
                                                        class: () => props.compact === true
                                                            ? 'sr-only'
                                                            : 'contents @2xl/head:block @2xl/head:sr-only @4xl/head:contents'
                                                    },
                                                    // The icon says which game it is; the name stays for a screen reader only.
                                                    h('span', { class: 'sr-only' },
                                                        () => nameOf()(table().game)
                                                    ),
                                                    h('span',
                                                        {
                                                            class: 'shrink-0 text-ui-xs font-normal uppercase tracking-wide text-muted'
                                                        },
                                                        () => table().code
                                                    ),
                                                    Show({
                                                        get when() { return table().yourTurn === true; },
                                                        children: () => Badge({
                                                            dot: true,
                                                            get text() { return locale.t('card.yourTurn'); },
                                                            tone: 'live'
                                                        })
                                                    })
                                                )
                                            ]
                                        })
                                    )
                                })
                            )
                        })
                    )
                })
            )
        );
    });
}
