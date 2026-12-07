// DRAFT — BaziChe UX fixes, 2026-12-07 (problems 1 + 4).
// The old Home page was almost empty by design (brand + bell only), so /app
// looked blank. This version shows a greeting, the always-visible balance
// chip (0 while unknown — see FIXES_PLAN.md §4), a Quick Play button and a
// card per game, so the page is never an empty void.
// DRAFT STATUS: imports and globals (useShop, GAMES, gameIcon, Page,
// PageHeader, SectionHeading, Button, Link) are copied from shop.page.ts /
// match-result.component.ts patterns and MUST be verified with a local build
// before use. TODO: point each game card at its own detail page once that
// route is confirmed (currently all cards link to /app/games).
// Locale keys needed (see FIXES_PLAN.md appendix): home.hello, home.lead,
// home.quickPlay, home.balance, home.games.

import { createMemo, onMount, h, Show, For, componentScope } from 'azerothjs';

import { nuraOf } from '../../wallet/lib/nura.ts';
import { useShop } from '../../shop/stores/shop.store.ts';
import { gameIcon } from '../components/art.ts';

export default function HomePage()
{
return componentScope(() =>
{
const locale = useLocale();
const shop = useShop();

const wallet = createMemo(() => shop.balance());
const balance = createMemo(() => locale.n(nuraOf(wallet()?.wallet ?? '0'), { maximumFractionDigits: 4 }));

onMount(() =>
{
shop.want('balance');
return shop.listen();
});

return Page({
get label() { return locale.t('home.hello'); },
onRefresh: () => void shop.refresh(),
children: () => [
PageHeader({
get title() { return locale.t('home.hello'); },
get lead() { return locale.t('home.lead'); },
get actions()
{
return h('div', { class: 'flex flex-wrap items-center gap-2' },
h('span',
{
class: 'flex items-baseline gap-1.5 rounded-full border border-line bg-field px-3 py-1.5 text-ui-sm text-muted',
'data-home-wallet': true
},
h('span', {}, () => locale.t('home.balance')),
h('span', { class: 'font-semibold text-text' },
h('span', { class: 'tally' }, () => balance()),
' ', () => locale.plural('wallet.unit', nuraOf(wallet()?.wallet ?? '0'))
)
)
);
}
}),

Button({
variant: 'primary',
size: 'lg',
leading: 'play',
to: '/app/games',
children: () => locale.t('home.quickPlay')
}),

h('section', { 'aria-labelledby': 'home-games' },
SectionHeading({
id: 'home-games',
get title() { return locale.t('home.games'); }
}),
Show({
get when() { return GAMES.length > 0; },
fallback: () => h('div', { class: 'grid grid-cols-2 gap-3 @xl:grid-cols-3' },
Skeleton({ get lines() { return 3; }, class: 'rounded-panel border border-line bg-field p-4' }),
Skeleton({ get lines() { return 3; }, class: 'rounded-panel border border-line bg-field p-4' })
),
children: () => h('div', { class: 'grid grid-cols-2 gap-3 @xl:grid-cols-3' },
For({
get each() { return GAMES; },
key: (game) => game.id,
children: (game) => Link({
to: '/app/games',
class: 'flex min-w-0 flex-col items-center gap-2 rounded-panel border border-line bg-field p-4 text-center hover:border-accent',
children: () => [
h('img', {
alt: '',
width: '48',
height: '48',
decoding: 'async',
class: 'h-12 w-12 shrink-0',
src: () => gameIcon(game().id as GameId)
}),
h('span', { class: 'min-w-0 truncate text-ui-sm font-semibold text-text' },
() => locale.t(game().nameKey))
]
})
})
)
})
)
]
});
});
}
