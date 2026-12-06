import { createMemo, h, componentScope } from 'azerothjs';

import type { GameId } from '../../../shared/data/games.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Tooltip from '../../../shared/ui/tooltip.ts';

/** Who is playing a game. `only` sets the count on the game's art, as its mark and a number, its label read only by screen readers. */
export default function LiveStats(props: { game: GameId; only?: 'players'; class?: string })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const stats = createMemo(() => catalogue.stats(props.game));
        const counted = createMemo(() => catalogue.counted());
        const split = createMemo(() => props.only !== undefined);

        return h('ul',
            {
                class: () => [ 'flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-sm text-muted', counted() ? '' : 'invisible', props.class ?? '' ].filter(Boolean).join(' '),
                'aria-hidden': () => !counted()
            },
            h('li', {},
                    Tooltip({
                        get label() { return split() ? `${ locale.n(stats().playersOnline) } ${ locale.plural('games.live.playingLabel', stats().playersOnline) }` : ''; },
                        class: 'items-center gap-2',
                        children: () => [
                            h('span', { class: 'live-dot h-1.5 w-1.5', 'aria-hidden': 'true' }),
                            h('span', {},
                                h('span', { class: 'tally font-semibold text-text' }, () => locale.n(stats().playersOnline)),
                                h('span', { class: () => split() ? 'sr-only' : '' },
                                    ' ',
                                    () => locale.plural('games.live.playingLabel', stats().playersOnline)
                                )
                            )
                        ]
                    })
            )
        );
    });
}
