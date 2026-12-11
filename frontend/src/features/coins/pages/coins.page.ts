import { useHead, createMemo, createSignal, onMount, h, Show, For, componentScope } from 'azerothjs';

import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import SectionHeading from '../../../shared/ui/section-heading.ts';
import Button from '../../../shared/ui/button.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Spinner from '../../../shared/ui/spinner.ts';
import { priceText } from '../lib/coins.ts';
import '../../../locales/coins-catalogue.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useCoins } from '../stores/coins.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import type { CoinOffer } from '../../../shared/api/api.ts';
import CodeSheet from '../components/code-sheet.component.ts';

/** A wait in milliseconds as HH:MM:SS, the countdown the daily claim shows. */
const formatWait = (ms: number) =>
{
    const total = Math.floor(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
};

export default function CoinsPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const coins = useCoins();
        const account = useAccount();
        const address = useAddress();
        const overlay = useOverlay();

        useHead({ title: () => locale.t('coins.page.title') });

        const offer = createMemo(() => coins.offer());
        const packs = createMemo(() => offer()?.packs ?? []);
        const awaiting = createMemo(() => offer() === null && coins.offerLoading());
        const refused = createMemo(() => offer() === null && !coins.offerLoading() && coins.offerFailed());
        const balance = createMemo(() => coins.balance());
        const held = createMemo(() => balance()?.coins ?? 0);
        const handle = createMemo(() => account.user()?.handle ?? '');
        const hasHandle = createMemo(() => handle() !== '');
        const claimed = createMemo(() => coins.claimed());
        /** The clock the countdown ticks on: one tick a second while the page is open. */
        const [nowMs, setNowMs] = createSignal(Date.now());
        /** When the next daily claim opens: the claim just made, else the balance's own time. */
        const nextDailyAt = createMemo(() => claimed()?.nextDailyAt ?? balance()?.nextDailyAt ?? null);
        const nextInMs = createMemo(() => nextDailyAt() === null ? 0 : Date.parse(nextDailyAt()!) - nowMs());
        const claimOpen = createMemo(() => nextInMs() <= 0);
        const countdown = createMemo(() => formatWait(Math.max(0, nextInMs())));
        const [claiming, setClaiming] = createSignal(false);
        const buying = createMemo(() => coins.buying());
        const busyBuying = createMemo(() => buying() !== null && buying()!.step !== 'done' && buying()!.step !== 'failed');
        const buyingSaid = createMemo(() => buying()?.said ?? null);
        const buyingFailed = createMemo(() => buying() !== null && buying()!.step === 'failed');
        const buyingStep = createMemo(() =>
        {
            const step = buying()?.step;
            return step === 'preparing' ? locale.t('coins.buy.opening') : step === 'paying' ? locale.t('coins.buy.paying') : step === 'verifying' ? locale.t('coins.buy.verifying') : '';
        });
        const storeOpen = createMemo(() => coins.storeOpen());
        const storeOff = createMemo(() => offer() !== null && !storeOpen());
        const storeName = createMemo(() =>
        {
            const device = coins.deviceStore();
            return device === 'bazaar' ? locale.t('coins.method.bazaar') : device === 'googleplay' ? locale.t('coins.method.googleplay') : locale.t('coins.method.myket');
        });
        const orderId = createMemo(() => address.text('order'));
        const returned = createMemo(() => address.text('result'));
        const followed = createMemo(() => coins.order());
        const lost = createMemo(() => coins.orderLost());
        const orderLine = createMemo(() =>
        {
            const view = followed();

            if (view === null)
            {
                return null;
            }

            const amount = locale.n(view.coins + view.bonus);

            if (view.state === 'credited')
            {
                return locale.t('coins.order.credited', { amount });
            }

            if (view.state === 'failed')
            {
                return locale.t('coins.order.failed');
            }

            if (view.state === 'paid')
            {
                return locale.t('coins.order.paid', { amount });
            }

            return locale.t('coins.order.open');
        });
        const history = createMemo(() => coins.history());
        const historyEmpty = createMemo(() => history().length === 0 && !coins.historyLoading());

        onMount(() =>
        {
            coins.want('history');
            void coins.recover();

            const id = orderId();

            if (id !== '')
            {
                coins.follow(id);
            }

            const tick = setInterval(() => setNowMs.set(Date.now()), 1000);
            const stopListening = coins.listen();

            return () =>
            {
                clearInterval(tick);
                stopListening();
            };
        });

        return Page({
            get label() { return locale.t('coins.page.title'); },
            onRefresh: () => void coins.refresh(),
            children: () => [
                PageHeader({
                    get title() { return locale.t('coins.page.title'); },
                    get lead() { return locale.t('coins.page.lead'); },
                    get actions()
                    {
                        return h('div', { class: 'flex flex-wrap items-center gap-2' },
                            h('span',
                                {
                                    class: 'flex items-baseline gap-1.5 rounded-full border border-line bg-field px-3 py-1.5 text-ui-sm text-muted',
                                    'data-coins-balance': true
                                },
                                h('span', {}, () => locale.t('coins.balance')),
                                h('span', { class: 'font-semibold text-text' },
                                    h('span', { class: 'tally' }, () => locale.n(held())),
                                    ' ', () => locale.plural('wallet.unit', held())
                                )
                            )
                        );
                    }
                }),
                Show({
                    get when() { return hasHandle(); },
                    children: () => h('p', { class: 'text-ui-sm text-muted' },
                        () => locale.t('coins.buyingFor', { handle: handle() })
                    )
                }),
                Show({
                    get when() { return awaiting(); },
                    children: () => h('div', { class: 'flex gap-2.5 overflow-hidden', 'data-reading': true },
                        h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                        Skeleton({ get lines() { return 4; }, class: 'w-36 shrink-0 rounded-panel border border-line bg-field p-4 @xl:w-44' }),
                        Skeleton({ get lines() { return 4; }, class: 'w-36 shrink-0 rounded-panel border border-line bg-field p-4 @xl:w-44' })
                    )
                }),
                Show({
                    get when() { return refused(); },
                    children: () => ErrorState({
                        get error() { return coins.error(); },
                        get title() { return locale.t('coins.failed'); },
                        onRetry: () => void coins.refresh()
                    })
                }),
                Show({
                    get when() { return orderId() !== ''; },
                    children: () => h('section',
                        {
                            role: 'status',
                            class: 'rounded-panel border border-line bg-field p-4',
                            'aria-labelledby': 'coins-order'
                        },
                        h('h2', { id: 'coins-order', class: 'title text-ui-lg' }, () => locale.t('coins.title')),
                        Show({
                            get when() { return followed() !== null; },
                            fallback: () => h('p', { class: 'mt-1 text-ui-sm text-muted' },
                                () => locale.t(lost() ? 'coins.order.unknown' : returned() === 'failed' ? 'coins.order.failed' : 'coins.order.open')
                            ),
                            children: () => h('p', { class: 'mt-1 text-ui-sm text-text' }, () => orderLine() ?? '')
                        })
                    )
                }),
                Show({
                    get when() { return busyBuying(); },
                    children: () => h('div',
                        {
                            role: 'status',
                            class: 'flex items-start gap-3 rounded-tile border border-line bg-sunk p-3',
                            'data-buy-step': () => buying()?.step ?? ''
                        },
                        Spinner({ get size() { return 16; } }),
                        h('p', { class: 'text-ui-sm text-text' }, () => buyingStep())
                    )
                }),
                Show({
                    get when() { return buyingFailed(); },
                    children: () => h('div',
                        {
                            role: 'alert',
                            class: 'flex flex-col gap-2 rounded-tile border border-gold/40 bg-gold/10 p-3',
                            'data-buy-step': 'failed'
                        },
                        h('p', { class: 'text-ui-sm text-text' },
                            () => locale.t(buyingSaid() ?? 'coins.error.failed')
                        )
                    )
                }),
                h('section', { 'aria-labelledby': 'coins-daily' },
                    SectionHeading({
                        id: 'coins-daily',
                        get title() { return locale.t('coins.daily.title'); }
                    }),
                    h('div', { class: 'flex flex-col gap-3 rounded-panel border border-line bg-field p-4' },
                        h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('coins.daily.lead')),
                        Show({
                            get when() { return claimed() !== null; },
                            children: () => h('p', { class: 'text-ui-sm font-semibold text-live' },
                                () => locale.t('coins.daily.claimed', { amount: locale.n(claimed()!.claimed) })
                            )
                        }),
                        Show({
                            get when() { return !claimOpen(); },
                            children: () => h('p', { class: 'text-ui-sm font-semibold text-text' },
                                () => locale.t('coins.daily.next', { time: countdown() })
                            )
                        }),
                        Show({
                            get when() { return claimOpen(); },
                            children: () => Button({
                                variant: 'primary',
                                size: 'lg',
                                block: true,
                                leading: 'coins',
                                get disabled() { return claiming(); },
                                get loading() { return claiming(); },
                                onClick: () => void claim(),
                                children: () => locale.t('coins.daily.claim')
                            })
                        })
                    )
                ),
                h('section', { 'aria-labelledby': 'coins-packs' },
                    SectionHeading({
                        id: 'coins-packs',
                        get title() { return locale.t('coins.packs.title'); }
                    }),
                    h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('coins.packs.note')),
                    Show({
                        get when() { return storeOff(); },
                        children: () => h('p', { class: 'rounded-tile border border-line bg-sunk p-3 text-ui-sm text-muted' },
                            () => locale.t('coins.packs.off', { store: storeName() })
                        )
                    }),
                    h('div', { class: 'mt-3 grid grid-cols-2 gap-3 @xl:grid-cols-4' },
                        For({
                            get each() { return packs(); },
                            key: (pack) => pack.sku,
                            children: (pack) => h('div',
                                {
                                    class: 'flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-field p-4',
                                    'data-pack': () => pack().sku
                                },
                                h('p', { class: 'text-ui-xl font-bold text-text' },
                                    h('span', { class: 'tally' }, () => locale.n(pack().total)),
                                    ' ', () => locale.plural('wallet.unit', pack().total)
                                ),
                                h('p', { class: 'text-ui-sm font-semibold text-live' },
                                    () => locale.t('coins.bonus', { amount: locale.n(pack().bonus) })
                                ),
                                h('p', { class: 'text-ui-sm text-muted' },
                                    () => priceText(pack().price, locale)
                                ),
                                Button({
                                    variant: 'primary',
                                    size: 'md',
                                    block: true,
                                    get disabled() { return !storeOpen() || busyBuying(); },
                                    get loading() { return buying()?.sku === pack().sku && busyBuying(); },
                                    onClick: () => void buy(pack()),
                                    children: () => locale.t('coins.title')
                                })
                            )
                        })
                    )
                ),
                h('section', { 'aria-labelledby': 'coins-history' },
                    SectionHeading({
                        id: 'coins-history',
                        get title() { return locale.t('coins.history.title'); }
                    }),
                    Show({
                        get when() { return historyEmpty(); },
                        children: () => h('p', { class: 'text-ui-sm text-muted' },
                            () => locale.t('coins.history.empty')
                        )
                    }),
                    h('ul', { class: 'flex flex-col gap-0.5' },
                        For({
                            get each() { return [...history()]; },
                            key: (entry) => entry.id,
                            children: (entry) => h('li', { class: 'flex min-h-12 items-center gap-3 rounded-tile px-2 py-2' },
                                h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                    h('span', { class: 'truncate text-ui-base font-semibold text-text' },
                                        () => locale.t(`coins.history.reason.${ entry().reason }`)
                                    ),
                                    h('span', { class: 'text-ui-xs text-muted' },
                                        () => locale.date(Date.parse(entry().at), { dateStyle: 'medium', timeStyle: 'short' })
                                    )
                                ),
                                h('span', { class: 'flex shrink-0 flex-col items-end' },
                                    h('span', { class: 'tally text-ui-base font-semibold text-text' },
                                        () => `${ entry().amount > 0 ? '+' : '' }${ locale.n(entry().amount) }`
                                    ),
                                    h('span', { class: 'text-ui-xs text-muted' },
                                        () => locale.n(entry().balance)
                                    )
                                )
                            )
                        })
                    ),
                    Show({
                        get when() { return coins.hasOlder(); },
                        children: () => Button({
                            variant: 'outline',
                            size: 'md',
                            block: true,
                            get loading() { return coins.historyLoading(); },
                            onClick: () => void coins.older(),
                            children: () => locale.t('coins.history.older')
                        })
                    })
                )
            ]
        });

        /** The daily claim, once per press: the store says whether it landed. */
        async function claim()
        {
            if (claiming())
            {
                return;
            }

            setClaiming.set(true);

            try
            {
                await coins.claimDaily();
            }
            finally
            {
                setClaiming.set(false);
            }
        }

        /**
         * Buying a pack opens the code step first: a code when the buyer has one, nothing
         * when they do not, and the purchase goes on with what the step closes with.
         */
        async function buy(pack: CoinOffer['packs'][number])
        {
            const code = await overlay.open(CodeSheet, { pack }, { label: locale.t('coins.code.title') }).closed;

            if (code === null)
            {
                return;
            }

            await coins.buyPack(pack.sku, typeof code === 'string' ? code : undefined);
        }
    });
}
