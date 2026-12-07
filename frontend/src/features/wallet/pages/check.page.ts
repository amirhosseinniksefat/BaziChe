import { createResource, untrack, useHead, useParams, createSignal, createEffect, createMemo, Show, h, For, componentScope } from 'azerothjs';

import { ApiError, client } from '../../../shared/api/api.ts';
import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Panel from '../../../shared/ui/panel.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import type { GameId } from '../../../shared/data/games.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { chunk } from '../../../shared/lib/chunks.ts';
import type { Checked } from '../lib/proof.ts';
import { useCatalogue } from '../../games/stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';

const checker = chunk(() => import('../lib/proof.ts'));

export default function CheckPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const people = usePeople();
        const params = useParams();

        useHead({ title: () => locale.t('fair.title') });

        /** Read once: a page that is being left still sees the address it is going to. */
        const id = untrack(() => params().id ?? '');

        const proof = createResource(
            () => (id === '' ? null : id),
            (matchId) => client.matches.proof({ params: { id: matchId } }),
            { name: 'matches.proof' }
        );
        const [checked, setChecked] = createSignal(null as Checked | null);
        const [broken, setBroken] = createSignal(false);
        createEffect(() => {
            const held = proof.data();

            untrack(() =>
            {
                setChecked.set(null);
                setBroken.set(false);
            });

            if (held === undefined || held === null)
            {
                return;
            }

            void people.want(held.players.map((player) => player.who));

            void checker()
                .then((module) => setChecked.set(module.check(held, id)))
                .catch(() => setBroken.set(true));
        });
        const held = createMemo(() => proof.data() ?? null);
        const trouble = createMemo(() => proof.error());
        const missing = createMemo(() =>
        {
            const troubleNow = trouble();
            return held() === null && troubleNow instanceof ApiError && troubleNow.status === 404;
        });
        const failed = createMemo(() => held() === null && trouble() !== null && !missing());
        const waiting = createMemo(() => held() === null && trouble() === null);
        const working = createMemo(() => held() !== null && checked() === null && !broken());
        const shown = createMemo(() => checked() !== null);
        const game = createMemo(() =>
        {
            const heldNow = held();
            return heldNow === null ? '' : locale.t(catalogue.byId(heldNow.game as GameId).nameKey);
        });
        const dealt = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && catalogue.byId(heldNow.game as GameId).category === 'cards';
        });
        const good = createMemo(() => { const checkedNow = checked(); return checkedNow !== null
            && checkedNow.wrong === null
            && checkedNow.seats.every((seat) => seat.kept); });
        const verdict = createMemo(() => locale.t(good() ? 'fair.ok' : 'fair.bad'));
        const verdictLead = createMemo(() => locale.t(good() ? (dealt() ? 'fair.okLead.cards' : 'fair.okLead.dice') : 'fair.badLead'));
        const lead = createMemo(() => locale.t(dealt() ? 'fair.lead.cards' : 'fair.lead.dice', { game: game() }));
        const seats = createMemo(() => (checked()?.seats ?? []).map((seat) =>
        {
            const person = people.byHandle(seat.who);
            const name = person === null ? seat.who : locale.text(person.displayName);

            return {
                ...seat,
                name,
                commit: `${ seat.commit.slice(0, 10) }…${ seat.commit.slice(-8) }`
            };
        }));
        const seed = createMemo(() => checked()?.seed ?? '');
        const replayed = createMemo(() =>
        {
            const checkedNow = checked();
            return checkedNow === null
                ? ''
                : locale.plural(
                    dealt() ? 'fair.moves.ok.cards' : 'fair.moves.ok.dice',
                    checkedNow.moves,
                    { game: game() }
                );
        });
        const wrong = createMemo(() => checked()?.wrong ?? null);
        const wrongLine = createMemo(() =>
        {
            const wrongNow = wrong();
            return wrongNow === null ? '' : locale.t('fair.moves.wrong', { rev: locale.n(wrongNow.rev) });
        });
        const coinsLead = createMemo(() =>
        {
            const heldNow = held();
            return heldNow === null
                ? ''
                : locale.t('fair.coins.lead', { entry: locale.n(heldNow.amount), prize: locale.n(heldNow.prizePerPlayer) });
        });
        const coinsBack = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && (heldNow.state === 'refunding' || heldNow.state === 'refunded' || heldNow.state === 'failed' || heldNow.state === 'reclaimed');
        });
        const coinsPaying = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && heldNow.state === 'settling';
        });
        const limits = createMemo(() => locale.t(dealt() ? 'fair.limits.cards' : 'fair.limits.dice'));

        return Page({
            width: 'narrow',
            get label() { return locale.t('fair.title'); },
            children: () => [
                PageHeader({ get title() { return locale.t('fair.title'); }, get lead() { return lead(); } }),
                Show({
                    get when() { return waiting(); },
                    children: () => h('div', { class: 'flex flex-col gap-3', 'data-reading': true },
                        h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                        Skeleton({ class: 'h-24 rounded-panel' }),
                        Skeleton({ class: 'h-40 rounded-panel' })
                    )
                }),
                Show({
                    get when() { return missing(); },
                    children: () => EmptyState({
                        icon: 'shield',
                        get title() { return locale.t('fair.missing'); },
                        get lead() { return locale.t('fair.missingLead'); }
                    })
                }),
                Show({
                    get when() { return failed(); },
                    children: () => ErrorState({
                        get error() { return trouble(); },
                        get title() { return locale.t('fair.failed'); },
                        onRetry: () => void proof.refetch()
                    })
                }),
                Show({
                    get when() { return broken(); },
                    children: () => ErrorState({ get title() { return locale.t('fair.broken'); } })
                }),
                Show({
                    get when() { return working(); },
                    children: () => h('p', { class: 'flex items-center gap-2 text-ui-sm text-muted', role: 'status' },
                        Icon({ name: 'timer', get size() { return 16; }, class: 'shrink-0' }),
                        h('span', {}, () => locale.t('fair.checking'))
                    )
                }),
                Show({
                    get when() { return shown(); },
                    children: () => h('div', { class: 'flex flex-col gap-4' },
                        Panel({
                            pad: 'md',
                            stack: 'sm',
                            get tone() { return good() ? 'live' : 'danger'; },
                            children: () => [
                                h('p',
                                    {
                                        class: 'flex items-center gap-2 text-ui-lg font-semibold text-text',
                                        role: 'status',
                                        'data-verdict': () => good() ? 'ok' : 'bad'
                                    },
                                    h('span',
                                        {
                                            'aria-hidden': 'true',
                                            class: () => ['flex shrink-0', good() ? 'text-win' : 'text-danger'].join(' ')
                                        },
                                        Icon({
                                            get name() { return good() ? 'verified' : 'error-circle'; },
                                            get size() { return 22; }
                                        })
                                    ),
                                    h('span', { class: 'min-w-0' }, () => verdict())
                                ),
                                h('p', { class: 'text-ui-sm text-muted' }, () => verdictLead())
                            ]
                        }),
                        h('section', { class: 'flex flex-col gap-2', 'aria-labelledby': 'fair-kept' },
                            h('h2', { id: 'fair-kept', class: 'title text-ui-lg text-text' },
                                () => locale.t('fair.kept.title')
                            ),
                            h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('fair.kept.lead')),
                            h('ul', { class: 'divide-y divide-line rounded-panel border border-line bg-field' },
                                For({
                                    get each() { return seats(); },
                                    key: (seat) => seat.seat,
                                    children: (seat) => h('li',
                                        {
                                            class: 'flex min-w-0 items-center gap-3 px-4 py-3',
                                            'data-seat': () => seat().seat,
                                            'data-kept': () => seat().kept ? 'yes' : 'no'
                                        },
                                        h('span',
                                            {
                                                'aria-hidden': 'true',
                                                class: () => ['flex shrink-0', seat().kept ? 'text-win' : 'text-danger'].join(' ')
                                            },
                                            Icon({
                                                get name() { return seat().kept ? 'check-circle' : 'error-circle'; },
                                                get size() { return 18; }
                                            })
                                        ),
                                        h('div', { class: 'flex min-w-0 flex-1 flex-col' },
                                            h('span',
                                                { class: 'truncate text-ui-sm font-semibold text-text', dir: 'auto' },
                                                () => seat().name
                                            ),
                                            h('span', { class: 'truncate text-ui-xs text-faint', dir: 'ltr' },
                                                () => seat().commit
                                            )
                                        ),
                                        h('span',
                                            {
                                                class: () => [
                                                    'shrink-0 text-ui-xs font-semibold',
                                                    seat().kept ? 'text-win' : 'text-danger'
                                                ].join(' ')
                                            },
                                            () => seat().kept ? locale.t('fair.kept.yes') : locale.t('fair.kept.no')
                                        )
                                    )
                                })
                            )
                        ),
                        h('section', { class: 'flex flex-col gap-2', 'aria-labelledby': 'fair-seed' },
                            h('h2', { id: 'fair-seed', class: 'title text-ui-lg text-text' },
                                () => locale.t('fair.seed.title')
                            ),
                            h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('fair.seed.lead')),
                            h('p',
                                {
                                    class: 'break-all rounded-tile bg-sunk px-3 py-2 font-mono text-ui-xs text-text',
                                    dir: 'ltr',
                                    'data-seed': true
                                },
                                () => seed()
                            )
                        ),
                        h('section', { class: 'flex flex-col gap-2', 'aria-labelledby': 'fair-moves' },
                            h('h2', { id: 'fair-moves', class: 'title text-ui-lg text-text' },
                                () => locale.t('fair.moves.title')
                            ),
                            Show({
                                get when() { return wrong(); },
                                fallback: () => h('p', { class: 'text-ui-sm text-text', 'data-moves': 'ok' },
                                    () => replayed()
                                ),
                                children: (off) => h('div', { class: 'flex flex-col gap-2', 'data-moves': 'wrong' },
                                    h('p', { class: 'text-ui-sm font-semibold text-danger' }, () => wrongLine()),
                                    h('details', { class: 'rounded-tile border border-line bg-field px-3 py-2' },
                                        h('summary', { class: 'cursor-pointer text-ui-xs font-semibold text-muted' },
                                            () => locale.t('fair.moves.said')
                                        ),
                                        h('pre',
                                            {
                                                class: 'mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-ui-2xs text-text',
                                                dir: 'ltr'
                                            },
                                            () => off().said
                                        )
                                    ),
                                    h('details', { class: 'rounded-tile border border-line bg-field px-3 py-2' },
                                        h('summary', { class: 'cursor-pointer text-ui-xs font-semibold text-muted' },
                                            () => locale.t('fair.moves.drawn')
                                        ),
                                        h('pre',
                                            {
                                                class: 'mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-ui-2xs text-text',
                                                dir: 'ltr'
                                            },
                                            () => off().drawn
                                        )
                                    )
                                )
                            })
                        ),
                        h('section', { class: 'flex flex-col gap-2', 'aria-labelledby': 'fair-coins' },
                            h('h2', { id: 'fair-coins', class: 'title text-ui-lg text-text' },
                                () => locale.t('fair.coins.title')
                            ),
                            h('p', { class: 'text-ui-sm text-muted' }, () => coinsLead()),
                            Show({
                                get when() { return coinsBack(); },
                                children: () => h('p', { class: 'text-ui-xs text-faint' }, () => locale.t('fair.coins.back'))
                            }),
                            Show({
                                get when() { return coinsPaying(); },
                                children: () => h('p', { class: 'text-ui-xs text-faint' }, () => locale.t('fair.coins.paying'))
                            })
                        ),
                        h('section', { class: 'flex flex-col gap-2', 'aria-labelledby': 'fair-limits' },
                            h('h2', { id: 'fair-limits', class: 'title text-ui-lg text-text' },
                                () => locale.t('fair.limits.title')
                            ),
                            h('p', { class: 'text-ui-sm text-muted' }, () => limits())
                        )
                    )
                })
            ]
        });
    });
}
