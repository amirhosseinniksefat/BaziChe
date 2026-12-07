import AiBadge from './ai-badge.component.ts';
import { Link, untrack, createMemo, createSignal, createEffect, h, Show, For, componentScope } from 'azerothjs';
import Button from '../../../shared/ui/button.ts';
import Panel from '../../../shared/ui/panel.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import type { GameId } from '../../../shared/data/games.ts';
import { playersOf, scoreOf, type MatchPlayer } from '../../../engine/core/match.ts';
import type { MatchView, TableMoney } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';
import { prizeFor, winnerShareOf } from '../../../../../backend/src/contract.ts';
import { resultWord } from './plate-tag.ts';

const PAYING = new Set(['settling', 'settled', 'refunding', 'refunded', 'reclaimed']);

export default function MatchResult(props: { match: MatchView; mine?: number; stake?: Staked })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const people = usePeople();
        const catalogue = useCatalogue();
        const gameName = createMemo(() => locale.t(catalogue.byId(props.match.game as GameId).nameKey));
        const rankOf = (player: MatchPlayer) => player.place ?? (player.result === 'won' ? 1 : 2);
        const chairs = createMemo(() => playersOf(props.match)
            .map((player) => ({ player, score: scoreOf(props.match, player.seat) }))
            .sort((a, b) =>
                rankOf(a.player) - rankOf(b.player)
                || (a.player.side ?? a.player.seat) - (b.player.side ?? b.player.seat)
                || a.player.seat - b.player.seat));
        const sided = createMemo(() =>
        {
            const chairsNow = chairs();
            return new Set(chairsNow.map((chair) => chair.player.side ?? chair.player.seat)).size < chairsNow.length;
        });
        const home = createMemo(() => props.match.players.find((player) => player.seat === props.mine)?.side);
        const titleOf = (side: number) =>
            { const homeNow = home(); return homeNow === undefined
                ? locale.t('team.n', { n: locale.n(side + 1) })
                : locale.t(side === homeNow ? 'team.yours' : 'team.theirs'); };
        const groups = createMemo(() => { const chairsNow = chairs(); return sided()
            ? [...new Set(chairsNow.map((chair) => chair.player.side ?? chair.player.seat))].map((side) => ({
                key: `side-${ side }`,
                says: titleOf(side) as string | undefined,
                chairs: chairs().filter((chair) => (chair.player.side ?? chair.player.seat) === side)
            }))
            : [{ key: 'all', says: undefined as string | undefined, chairs: chairsNow }]; });
        const ranked = createMemo(() => props.match.view.kind === 'poker');
        const [kept, setKept] = createSignal(null as { id: string; money: TableMoney } | null);
        createEffect(() => {
            const now = props.stake?.money;
            const id = props.match.id;

            if (now !== undefined && PAYING.has(now.state))
            {
                untrack(() => setKept.set({ id, money: now }));
            }
        });
        const money = createMemo(() => { const keptNow = kept(); return props.stake?.money !== undefined && PAYING.has(props.stake.money.state)
            ? props.stake.money
            : (keptNow !== null && keptNow.id === props.match.id ? keptNow.money : undefined); });
        const payees = createMemo(() => money()?.winners ?? []);
        const awaiting = createMemo(() => money() === undefined && props.stake?.money?.state === 'open');
        const drawn = createMemo(() => props.match.outcome === 'drawn');
        const voided = createMemo(() => props.match.outcome !== 'won' && !drawn() && payees().length === 0 && !awaiting());
        const staffed = createMemo(() => props.match.voided === true);
        const tooEarly = createMemo(() => voided() && !staffed() && props.match.players.some((player) => player.result === 'abandoned'));
        const uncounted = createMemo(() => props.mine !== undefined && props.match.players.some((player) => player.seat === props.mine && player.result === 'void'));
        const mineWon = createMemo(() => { const payeesNow = payees(); return props.mine !== undefined && (payeesNow.length > 0
            ? payeesNow.includes(props.mine)
            : props.match.players.some((player) => player.seat === props.mine && player.result === 'won')); });
        const winners = createMemo(() => payees().length > 0
            ? props.match.players.filter((player) => payees().includes(player.seat))
            : props.match.players.filter((player) => player.result === 'won'));
        const uncountedLine = createMemo(() => locale.t(payees().length > 0 ? 'match.over.voidPaid' : 'match.over.voidMine'));
        const nameOf = (handle: string) =>
        {
            const person = people.byHandle(handle);

            return person === null ? handle : locale.text(person.displayName);
        };
        const headline = createMemo(() => (() =>
        {
            if (staffed())
            {
                return locale.t('match.over.staff');
            }

            if (voided())
            {
                return locale.t('match.over.void');
            }

            if (drawn())
            {
                return locale.t('match.over.drawn');
            }

            if (mineWon())
            {
                return locale.t('match.won.you');
            }

            if (winners().length === 0)
            {
                return locale.t('match.over.nobody');
            }

            return locale.plural('match.won.them', winners().length, { names: locale.list(winners().map((player) => nameOf(player.who))) });
        })());
        const ending = createMemo(() => props.match.view.kind === 'chess' ? props.match.view.over?.reason ?? null : null);
        const reason = createMemo(() =>
        {
            const endingNow = ending();
            return endingNow === null ? '' : locale.t(`chess.reason.${ endingNow }`);
        });
        const reasoned = createMemo(() => reason() !== '');
        const moneyLine = createMemo(() => (() =>
        {
            const stake = props.stake;

            if (stake === undefined || props.mine === undefined || money() === undefined)
            {
                return '';
            }

            if (money()!.state === 'reclaimed')
            {
                return locale.t('match.money.reclaimed');
            }

            if (payees().length === 0)
            {
                return locale.t(money()!.state === 'refunded' ? 'match.money.refunded' : 'match.money.refunding');
            }

            if (!payees().includes(props.mine))
            {
                return locale.t('match.money.lost', { amount: locale.n(stake.amount) });
            }

            const share = winnerShareOf(props.match.players.length, payees().length, prizeFor(props.match.game));

            return locale.t(money()!.state === 'settled' ? 'match.money.won' : 'match.money.winning', { amount: locale.n(share) });
        })());
        const moneyShown = createMemo(() => moneyLine() !== '');
        const checkTo = createMemo(() => `/app/me/wallet/check/${ props.match.id }`);
        const moved = (player: MatchPlayer) =>
            player.ratingAfter === undefined || player.ratingBefore === undefined
                ? null
                : player.ratingAfter - player.ratingBefore;

        const signed = (points: number) => `${ points >= 0 ? '+' : '−' }${ locale.n(Math.abs(points)) }`;

        return Panel({
            pad: 'md',
            stack: 'md',
            get tone() { return voided() ? 'field' : 'accent'; },
            children: () => [
                h('div', { class: 'flex items-center gap-3' },
                    h('span',
                        {
                            'aria-hidden': 'true',
                            class: () => [
                                'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                                voided()
                                    ? 'bg-raised text-muted'
                                    : drawn() ? 'bg-gold/15 text-gold' : 'bg-win/15 text-win'
                            ].join(' ')
                        },
                        Icon({
                            get name() { return voided() ? 'clock' : drawn() ? 'equal' : 'trophy'; },
                            get size() { return 22; }
                        })
                    ),
                    h('div', { class: 'flex min-w-0 flex-1 flex-col gap-0.5' },
                        h('p', { class: 'text-ui-xs text-muted' }, () => gameName()),
                        h('h2', { class: 'text-ui-lg font-semibold text-text', 'aria-live': 'polite' },
                            () => headline()
                        ),
                        Show({
                            get when() { return reasoned(); },
                            children: () => h('p', { class: 'text-ui-sm text-muted' }, () => reason())
                        })
                    )
                ),
                For({
                    get each() { return groups(); },
                    key: (group) => group.key,
                    children: (group) => h('div', { class: 'flex flex-col gap-1.5' },
                        Show({
                            get when() { return group().says; },
                            children: (said) => h('p', { class: 'label text-ui-2xs text-faint', 'aria-hidden': 'true' },
                                () => said()
                            )
                        }),
                        h('ul', { class: 'flex flex-col gap-1.5', 'aria-label': () => group().says },
                            For({
                                get each() { return group().chairs; },
                                key: (chair) => chair.player.seat,
                                children: (chair) => h('li', { class: 'flex items-center gap-2 rounded-tile bg-raised/50 px-2.5 py-2' },
                                    Show({
                                        get when() { return ranked() && chair().player.place !== undefined; },
                                        fallback: () => h('span',
                                            {
                                                class: 'tally flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-fill text-ui-2xs font-bold text-accent-ink',
                                                'aria-hidden': 'true'
                                            },
                                            () => locale.n(chair().score)
                                        ),
                                        children: () => h('span',
                                            {
                                                class: 'flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-accent-fill px-1.5 text-ui-2xs font-bold text-accent-ink',
                                                'data-place': () => chair().player.place
                                            },
                                            () => locale.ordinal('match.place', chair().player.place ?? 0)
                                        )
                                    }),
                                    AiBadge({ get ai() { return chair().player.ai; } }),
                                    h('span', { class: 'min-w-0 flex-1 truncate text-ui-sm text-text', dir: 'auto' },
                                        () =>
                                        {
                                            const chairNow = chair();
                                            return chairNow.player.seat === props.mine
                                                ? locale.t('match.you')
                                                : nameOf(chairNow.player.who);
                                        }
                                    ),
                                    Show({
                                        get when() { return chair().player.result !== undefined; },
                                        children: () => h('span', { class: 'shrink-0 text-ui-2xs text-muted' },
                                            () =>
                                            {
                                                const chairNow = chair();
                                                return resultWord(locale, chairNow.player.result!, chairNow.player.exit);
                                            }
                                        )
                                    }),
                                    Show({
                                        get when() { return moved(chair().player) !== null; },
                                        children: () => h('span',
                                            {
                                                class: () => [
                                                    'tally inline-flex shrink-0 items-center gap-1.5 text-ui-xs font-semibold',
                                                    moved(chair().player)! >= 0 ? 'text-win' : 'text-muted'
                                                ].join(' ')
                                            },
                                            h('span', {}, () => signed(moved(chair().player)!)),
                                            h('span',
                                                {
                                                    class: 'h-1 w-1 rounded-full bg-current opacity-60',
                                                    'aria-hidden': 'true'
                                                }
                                            ),
                                            h('span', {}, () => locale.n(chair().player.ratingAfter!))
                                        )
                                    })
                                )
                            })
                        )
                    )
                }),
                Show({
                    get when() { return moneyShown(); },
                    children: () => h('p',
                        {
                            class: 'flex flex-wrap items-center gap-x-2 gap-y-1 text-ui-sm font-semibold text-madder',
                            'data-money': true
                        },
                        Icon({ name: 'coins', get size() { return 15; }, class: 'shrink-0' }),
                        h('span', { class: 'min-w-0' }, () => moneyLine()),
                    )
                }),
                Show({
                    get when() { return moneyShown(); },
                    children: () => Link({
                        to: () => checkTo(),
                        class: 'inline-flex min-h-11 items-center gap-1.5 self-start text-ui-sm font-semibold text-accent hover:underline',
                        'data-check': true,
                        children: () => [
                            Icon({ name: 'shield', get size() { return 15; }, class: 'shrink-0' }),
                            h('span', {}, () => locale.t('match.check'))
                        ]
                    })
                }),
                Show({
                    get when() { return staffed(); },
                    children: () => h('p', { class: 'text-ui-xs text-muted', 'data-staffed': true },
                        () => locale.t('match.over.staffLead')
                    )
                }),
                Show({
                    get when() { return tooEarly(); },
                    children: () => h('p', { class: 'text-ui-xs text-muted' }, () => locale.t('match.over.voidLead'))
                }),
                Show({
                    get when() { return !voided() && !awaiting() && uncounted() && !staffed(); },
                    children: () => h('p', { class: 'text-ui-xs text-muted' }, () => uncountedLine())
                }),
                Button({
                    variant: 'primary',
                    size: 'lg',
                    leading: 'games',
                    to: '/app/games',
                    children: () => locale.t('app.nav.games')
                })
            ]
        });
    });
}
