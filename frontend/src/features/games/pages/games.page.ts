import { useHead, createMemo, h, componentScope } from 'azerothjs';

import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import GameGrid from '../components/game-grid.component.ts';
import LiveTables from '../components/live-tables.component.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';

export default function GamesPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();

        useHead({ title: () => locale.t('app.nav.games') });
        const totals = createMemo(() => catalogue.totals());
        const counted = createMemo(() => catalogue.counted());
        const building = createMemo(() => !catalogue.loading() && catalogue.games.some((game) => catalogue.status(game.id) !== 'disabled' && !catalogue.playable(game.id)));
        const pausing = createMemo(() => !catalogue.loading() && catalogue.games.some((game) => catalogue.status(game.id) === 'disabled'));
        /** Only a word on games still being built or paused: the page needs no line of its own under its title. */
        const lead = createMemo(() => [building() ? locale.t('games.leadSoon') : '', pausing() ? locale.t('games.leadPaused') : ''].filter((part) => part !== '').join(' '));

        return Page({
            get label() { return locale.t('app.nav.games'); },
            onRefresh: () => catalogue.refresh(),
            children: () => [
                PageHeader({
                    get title() { return locale.t('app.nav.games'); },
                    get lead() { return lead() === '' ? undefined : lead(); },
                    // Who is playing right now, on the title's own line.
                    beside: h('span',
                        {
                            'data-counts': true,
                            class: () => [ 'flex items-center gap-2 text-ui-sm text-muted', counted() ? '' : 'invisible' ].filter(Boolean).join(' '),
                            'aria-hidden': () => !counted()
                        },
                        h('span', { class: 'live-dot h-2 w-2', 'aria-hidden': 'true' }),
                        h('span', {},
                            h('span', { class: 'tally font-semibold text-text' }, () => locale.n(totals().playersOnline)),
                            ' ',
                            () => locale.t('games.live.online')
                        )
                    ),
                    // Watching live games and the leaderboard, as icons on the title's line.
                    actions: h('div', { class: 'flex items-center gap-2' },
                        IconButton({
                            icon: 'watch',
                            get label() { return locale.t('watch.page.link'); },
                            variant: 'ghost',
                            size: 'lg',
                            tip: true,
                            to: '/app/watch'
                        }),
                        IconButton({
                            icon: 'trophy',
                            get label() { return locale.t('app.nav.leaderboard'); },
                            variant: 'ghost',
                            size: 'lg',
                            tip: true,
                            to: '/app/leaderboard'
                        })
                    ),
                    inline: true
                }),
                // The tables the reader sits at and the games they are playing: only while there is one.
                LiveTables(),
                GameGrid({
                    get games() { return catalogue.games; },
                    detailed: true,
                    get label() { return locale.t('app.nav.games'); }
                })
            ]
        });
    });
}
