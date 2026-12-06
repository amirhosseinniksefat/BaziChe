import { createMemo, h, Show, componentScope } from 'azerothjs';

import type { Game } from '../../../shared/data/games.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Button from '../../../shared/ui/button.ts';
import Chip from '../../../shared/ui/chip.ts';
import GameArt from './game-art.component.ts';
import LiveStats from './live-stats.component.ts';
import SeatCount from './seat-count.component.ts';

export default function GameHero(props: { game: Game; onQuickPlay: () => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const lobby = useLobby();
        const known = createMemo(() => !catalogue.loading());
        const playable = createMemo(() => known() && catalogue.playable(props.game.id));
        const shutLead = createMemo(() => locale.t(catalogue.status(props.game.id) === 'disabled' ? 'games.pausedLead' : 'games.soonLead'));
        const rules = createMemo(() => catalogue.rules(props.game.id));
        const pairable = createMemo(() => rules().partners === 'optional');
        const name = createMemo(() => locale.t(props.game.nameKey));
        const finding = createMemo(() => lobby.finding().includes(props.game.id));

        return h('section',
            {
                class: 'hero-surface overflow-hidden rounded-hero',
                'aria-labelledby': 'game-title',
                'data-game-color': () => props.game.id
            },
            h('div', { class: 'grid @3xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] @3xl:items-center' },
                h('div', { class: 'relative p-3 pb-0 @3xl:order-2 @3xl:p-5' },
                    GameArt({
                        get game() { return props.game.id; },
                        priority: true,
                        class: 'rounded-panel border border-line shadow-2'
                    }),
                    LiveStats({
                        get game() { return props.game.id; },
                        only: 'players',
                        class: 'absolute left-6 top-6 rounded-full border border-line bg-void/70 px-3 py-1.5 backdrop-blur-sm @3xl:left-8 @3xl:top-8'
                    })
                ),
                h('div', { class: 'flex min-w-0 flex-col gap-4 p-5 @xl:p-7' },
                    h('div', {},
                        h('div', { class: 'flex flex-wrap items-center justify-between gap-x-3 gap-y-2' },
                            h('h1', { id: 'game-title', class: 'title text-ui-3xl @xl:text-ui-4xl' }, () => name()),
                            Chip({ icon: 'people', children: () => SeatCount({ get game() { return props.game; } }) }),
                            Show({
                                get when() { return pairable(); },
                                children: () => Chip({ icon: 'versus', children: () => locale.t('games.partners.optional') })
                            })
                        ),
                        h('p', { class: 'mt-2 max-w-[48ch] text-ui-md text-muted' },
                            () => locale.t(props.game.blurbKey)
                        )
                    ),
                    h('span', { class: 'sr-only', role: 'status' }, () => finding() ? locale.t('quickMatch.busy') : ''),
                    Show({
                        get when() { return known(); },
                        children: () => Show({
                            get when() { return playable(); },
                            fallback: () => h('p',
                                {
                                    class: 'flex items-start gap-2 rounded-tile border border-line bg-void/40 p-3 text-ui-sm text-muted'
                                },
                                Icon({ name: 'clock', get size() { return 16; }, class: 'mt-0.5 shrink-0 text-muted' }),
                                h('span', {}, () => shutLead())
                            ),
                            children: () => h('div', { class: 'hidden flex-wrap gap-3 sm:flex' },
                                h('span', { class: 'glow-cta flex rounded-control' },
                                    Button({
                                        variant: 'primary',
                                        size: 'lg',
                                        leading: 'play',
                                        icon: 'forward',
                                        class: 'whitespace-nowrap',
                                        get loading() { return finding(); },
                                        onClick: () => props.onQuickPlay(),
                                        children: () => locale.t('app.nav.quickPlay')
                                    })
                                ),
                                Button({
                                    variant: 'outline',
                                    size: 'lg',
                                    leading: 'add',
                                    class: 'whitespace-nowrap',
                                    get to() { return `/app/games/${ props.game.slug }/create`; },
                                    children: () => locale.t('games.create')
                                }),
                                Button({
                                    variant: 'outline',
                                    size: 'lg',
                                    leading: 'bag',
                                    class: 'whitespace-nowrap',
                                    get to() { return `/app/shop?for=${ props.game.id }`; },
                                    children: () => locale.t('app.nav.shop')
                                })
                            )
                        })
                    })
                )
            )
        );
    });
}
