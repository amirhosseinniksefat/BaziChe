import { Link, createMemo, h, Show, componentScope } from 'azerothjs';

import type { Game } from '../../../shared/data/games.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import GameArt from './game-art.component.ts';
import SeatCount from './seat-count.component.ts';

export default function GameCard(props: {
    game: Game;
    compact?: boolean;
    detailed?: boolean;
    class?: string;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const name = createMemo(() => locale.t(props.game.nameKey));
        const stats = createMemo(() => catalogue.stats(props.game.id));
        const href = createMemo(() => `/app/games/${ props.game.slug }`);
        const known = createMemo(() => !catalogue.loading());
        const playable = createMemo(() => known() && catalogue.playable(props.game.id));
        const live = createMemo(() => playable() && stats().playersOnline > 0);
        const paused = createMemo(() => known() && catalogue.status(props.game.id) === 'disabled');
        const shut = createMemo(() => locale.t(paused() ? 'games.paused' : 'games.soon'));

        /** A count on the picture: an icon and a number, the words said only to a screen reader and on hover. */
        const pill = (icon: 'people', count: () => number, words: () => string) => h('span',
            {
                class: 'art-badge flex h-6 items-center gap-1 rounded-full px-2 text-ui-xs font-semibold text-text',
                title: () => words()
            },
            Icon({ name: icon, get size() { return 13; }, class: 'shrink-0' }),
            h('span', { class: 'tally', 'aria-hidden': 'true' }, () => locale.n(count())),
            h('span', { class: 'sr-only' }, () => words())
        );
        const playing = () => stats().playersOnline;
        const playingSaid = () => `${ locale.n(playing()) } ${ locale.plural('games.live.playingLabel', playing()) }`;

        return h('article',
            {
                'data-game-color': () => props.game.id,
                class: () => `group relative flex flex-col overflow-hidden panel-surface rounded-panel border border-line transition duration-200 ease-[var(--ease-ui)] hover:-translate-y-0.5 hover:border-line-strong hover:shadow-2 ${ props.class ?? '' }`
            },
            Link({
                get to() { return href(); },
                class: 'art-frame block',
                get 'aria-label'() { return name(); },
                prefetch: 'hover',
                children: () => [
                    GameArt({
                        get game() { return props.game.id; },
                        get ratio() { return props.compact === true ? 'wide' : 'card'; },
                        class: 'transition-transform duration-500 ease-[var(--ease-reveal)] group-hover:scale-[1.03]'
                    }),
                    // Who is playing at the top left, beside the game's own word.
                    h('span', { class: 'absolute start-2.5 top-2.5 flex items-center gap-1.5' },
                        pill('people', playing, playingSaid),
                        h('span', { class: 'art-badge flex rounded-full' },
                            Show({
                                get when() { return live(); },
                                children: () => Badge({ dot: true, get text() { return locale.t('games.livePill'); }, tone: 'live' })
                            }),
                            Show({
                                get when() { return known() && !playable(); },
                                children: () => Badge({
                                    dot: true,
                                    get text() { return shut(); },
                                    get tone() { return paused() ? 'gold' : 'neutral'; }
                                })
                            })
                        )
                    )
                ]
            }),
            h('div',
                { class: () => [ 'flex flex-1 flex-col gap-1', props.compact === true ? 'p-3' : 'p-3.5' ].join(' ') },
                Link({
                    get to() { return href(); },
                    'data-inline': true,
                    class: 'title truncate text-ui-md text-text hover:text-accent',
                    children: () => name()
                }),
                SeatCount({ get game() { return props.game; }, class: 'text-ui-xs text-muted' }),
                Show({
                    get when() { return props.detailed === true; },
                    children: () => h('p', { class: 'hidden text-ui-sm text-muted @[13rem]:line-clamp-2' },
                        () => locale.t(props.game.blurbKey)
                    )
                }),
                h('div', { class: 'mt-auto pt-3' },
                    Show({
                        get when() { return known(); },
                        fallback: () => h('span',
                            {
                                class: 'block h-10 w-full animate-pulse rounded-control bg-raised motion-reduce:animate-none coarse:h-11',
                                'aria-hidden': 'true'
                            }
                        ),
                        children: () => Show({
                            get when() { return playable(); },
                            fallback: () => Button({
                                variant: 'outline',
                                size: 'md',
                                block: true,
                                disabled: true,
                                children: () => shut()
                            }),
                            children: () => Button({
                                variant: 'primary',
                                size: 'md',
                                block: true,
                                get to() { return href(); },
                                get label() { return locale.t('games.playGame', { game: name() }); },
                                children: () => locale.t('games.play')
                            })
                        })
                    })
                )
            )
        );
    });
}
