import { createResource, untrack, createMemo, createSignal, onMount, h, Show, For, componentScope } from 'azerothjs';

import { may } from '../../../../../backend/src/contract.ts';
import { isItemId } from '../../../../../backend/src/contract.ts';
import type { OrderState } from '../../../../../backend/src/contract.ts';
import type { AdminShopOrders } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { ownerSends } from '../../calls/lib/owner-call.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { itemName } from '../../shop/lib/shop.ts';
import { SEARCH_FIELD, keyboardTo } from '../../../shared/lib/way-back.ts';
import { SEARCH_PAUSE_MS } from '../../../shared/lib/search.service.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useSession } from '../../account/stores/session.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import FilterBar from '../../../shared/ui/filter-bar.ts';
import LoadMore from '../../../shared/ui/load-more.ts';
import SearchInput from '../../../shared/ui/search-input.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import AdminEmpty from './admin-empty.component.ts';
import ReasonSheet from './reason-sheet.component.ts';
import ShopOrderRow, { ORDER_COLUMNS, ORDER_WORDS, type AdminShopOrder } from './shop-order-row.component.ts';

/** A state, or the paid orders that delivered nothing. */
type Chip = OrderState | 'undelivered';

interface Asked
{
    state: Chip | null;
    person: string;
    item: string;
}

interface Tail
{
    from: AdminShopOrders;
    rows: AdminShopOrder[];
    cursor: string | undefined;
}

/** The states in the order the staff look for them: what was paid first, what ran out last. */
export const STATE_CHIPS = ['paid', 'undelivered', 'failed', 'refunded'] as const satisfies readonly Chip[];

const stateOf = (chip: Chip) => (chip === 'undelivered' ? { state: 'paid' as const, delivered: 'no' as const } : { state: chip });

const queryOf = (asked: Asked) => ({
    ...(asked.state === null ? {} : stateOf(asked.state)),
    ...(asked.person === '' ? {} : { person: asked.person }),
    ...(asked.item === '' ? {} : { item: asked.item })
});

export default function ShopOrders()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const address = useAddress();
        const session = useSession();
        const vaults = useVault();
        const overlay = useOverlay();
        const toasts = useToasts();
        const kept = new Map<string, string>();
        const state = createMemo(() => STATE_CHIPS.find((one) => one === address.text('state')) ?? null);
        const person = createMemo(() => address.text('person').trim());
        const asked = createMemo(() => address.text('item'));
        const item = createMemo(() =>
        {
            const askedNow = asked();
            return isItemId(askedNow) ? askedNow : '';
        });
        const [typed, setTyped] = createSignal(untrack(() => address.text('person')));
        const [tail, setTail] = createSignal(null as Tail | null);
        const [paging, setPaging] = createSignal(false);
        const [landed, setLanded] = createSignal([] as readonly string[]);
        let pending: (() => void) | null = null;

        const first = createResource(() => ({ state: state(), person: person(), item: item() }), (query) => client.admin.shopOrders({ query: queryOf(query) }), { name: 'admin.shop.orders' });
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
        const cursor = createMemo(() =>
        {
            const continuedNow = continued();
            return continuedNow === null ? page()?.cursor : continuedNow.cursor;
        });
        const more = createMemo(() => cursor() !== undefined);
        const listed = createMemo(() => rows().length > 0);
        const filtered = createMemo(() => state() !== null || person() !== '' || item() !== '');
        const none = createMemo(() => page() !== null && rows().length === 0 && !filtered());
        const noneFound = createMemo(() => page() !== null && rows().length === 0 && filtered());
        const only = createMemo(() => item() !== '');
        const onlyWords = createMemo(() =>
        {
            const itemNow = item();
            return itemNow === '' ? '' : locale.t('admin.shop.orders.only', { look: itemName(itemNow, locale) });
        });
        const states = createMemo(() => [
            { id: 'all', label: locale.t('admin.shop.orders.state.all') },
            ...STATE_CHIPS.map((one) => ({ id: one, label: locale.t(one === 'undelivered' ? 'admin.shop.orders.state.undelivered' : ORDER_WORDS[one]) }))
        ]);
        const owner = createMemo(() => may(session.account()?.staff ?? null, 'wallet'));
        const apply = () =>
        {
            pending?.();
            pending = null;
            address.write({ person: typed().trim() });
        };

        const search = (value: string) =>
        {
            setTyped.set(value);
            pending?.();
            pending = runtime().clock.after(SEARCH_PAUSE_MS, apply);
        };

        let toolbar: HTMLElement | null = null;

        const everyOrder = () =>
        {
            keyboardTo(toolbar, SEARCH_FIELD);
            setTyped.set('');
            address.write({ state: '', person: '', item: '' });
        };

        /** A paid order's price given back in coins: the coins are returned, and the order worker takes back what it delivered. */
        const refund = async (order: AdminShopOrder) =>
        {
            const said = { amount: locale.n(order.price), buyer: order.buyer.handle };
            const typed = kept.get(order.id);
            const reason = await overlay.open(
                ReasonSheet,
                {
                    title: locale.t('admin.shop.refund.ask', said),
                    lead: locale.t('admin.shop.refund.lead'),
                    confirm: locale.t('admin.shop.refund.confirm'),
                    destructive: true,
                    ...(typed === undefined ? {} : { initial: typed })
                },
                { label: locale.t('admin.shop.refund.title') }
            ).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            const answer = await ownerSends(vaults, () => client.admin.shopRefund({ params: { id: order.id }, input: { reason } }));

            void first.refetch();

            if (answer !== null)
            {
                kept.set(order.id, reason);
                toasts.show({ kind: 'error', text: locale.t(answer) });
                return;
            }

            kept.delete(order.id);
            setLanded.set([...landed(), order.id]);
            toasts.show({ kind: 'success', text: locale.t('admin.shop.refund.done', said) });
        };

        /** An order refunded in coins is drawn so at once: the order worker writes it down at its next beat. */
        const shown = (order: AdminShopOrder): AdminShopOrder => (order.state === 'paid' && landed().includes(order.id) ? { ...order, state: 'refunded' } : order);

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
                const next = await client.admin.shopOrders({ query: { ...queryOf({ state: state(), person: person(), item: item() }), cursor: after } });

                if (first.data() === from)
                {
                    setTail.set({ from, rows: [...kept, ...next.rows], cursor: next.cursor });
                }
            })());

            setPaging.set(false);
        };

        return h('div', { class: 'flex flex-col gap-4', 'data-shop-orders': true },
            h('div',
                {
                    class: 'flex flex-col gap-3 @2xl:flex-row @2xl:items-center @2xl:gap-4',
                    'data-toolbar': true,
                    ref: (element: HTMLDivElement) => toolbar = element
                },
                SearchInput({
                    class: '@2xl:w-80 @2xl:shrink-0',
                    get value() { return typed(); },
                    get label() { return locale.t('admin.shop.orders.person'); },
                    get placeholder() { return locale.t('admin.shop.orders.person'); },
                    get onInput() { return search; },
                    get onEnter() { return apply; }
                }),
                FilterBar({
                    class: 'min-w-0 @2xl:flex-1',
                    get items() { return states(); },
                    get value() { return state() ?? 'all'; },
                    get label() { return locale.t('admin.shop.orders.states'); },
                    onChange: (id) => address.write({ state: id === 'all' ? '' : id })
                })
            ),
            Show({
                get when() { return only(); },
                children: () => h('div', { class: 'flex flex-wrap items-center gap-2', 'data-only': true },
                    Badge({ get text() { return onlyWords(); }, tone: 'accent' }),
                    Button({
                        variant: 'ghost',
                        size: 'sm',
                        leading: 'close',
                        onClick: () => address.write({ item: '' }),
                        children: () => locale.t('admin.shop.orders.every')
                    })
                )
            }),
            Show({
                get when() { return waiting(); },
                children: () => Skeleton({ get lines() { return 5; }, avatar: true })
            }),
            Show({
                get when() { return failed(); },
                children: () => ErrorState({
                    get error() { return trouble(); },
                    get title() { return locale.t('admin.shop.orders.failed'); },
                    onRetry: () => void first.refetch()
                })
            }),
            Show({
                get when() { return none(); },
                children: () => AdminEmpty({
                    icon: 'bag',
                    get title() { return locale.t('admin.shop.orders.none'); },
                    get lead() { return locale.t('admin.shop.orders.noneLead'); }
                })
            }),
            Show({
                get when() { return noneFound(); },
                children: () => AdminEmpty({
                    icon: 'bag',
                    get title() { return locale.t('admin.shop.orders.noneFound'); },
                    get action() { return locale.t('admin.shop.orders.everyOrder'); },
                    get onAction() { return everyOrder; }
                })
            }),
            Show({
                get when() { return listed(); },
                children: () => h('div', { class: 'flex flex-col' },
                    h('div', { class: 'overflow-hidden rounded-panel border border-line bg-field' },
                        h('div',
                            {
                                'aria-hidden': 'true',
                                'data-columns': true,
                                class: () => `hidden gap-4 border-b border-line px-4 py-2.5 text-ui-xs font-semibold text-faint @2xl:grid ${ ORDER_COLUMNS }`
                            },
                            h('span', { class: 'col-start-2' }, () => locale.t('admin.shop.orders.column.look')),
                            h('span', {}, () => locale.t('admin.shop.orders.column.who')),
                            h('span', {}, () => locale.t('admin.shop.orders.column.price')),
                            h('span', {}, () => locale.t('admin.shop.orders.column.when')),
                            h('span', {}, () => locale.t('admin.shop.orders.column.state'))
                        ),
                        h('ul', { class: 'divide-y divide-line', 'data-orders': true },
                            For({
                                get each() { return rows(); },
                                key: (one) => one.id,
                                children: (row) => h('li', {},
                                    ShopOrderRow({
                                        get order() { return shown(row()); },
                                        get mayRefund() { return owner(); },
                                        get busy() { return vaults.busy(); },
                                        onRefund: () => void refund(row())
                                    })
                                )
                            })
                        )
                    ),
                    Show({
                        get when() { return more(); },
                        children: () => LoadMore({
                            get label() { return locale.t('admin.shop.orders.more'); },
                            get loading() { return paging(); },
                            onMore: () => void older()
                        })
                    })
                )
            })
        );
    });
}
