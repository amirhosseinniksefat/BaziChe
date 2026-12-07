import { createMemo, h, Show, componentScope } from 'azerothjs';

import type { OrderState } from '../../../../../backend/src/contract.ts';
import type { AdminShopOrders } from '../../../../../backend/src/contract.ts';
import { itemName, ORDER_TONES } from '../../shop/lib/shop.ts';
import { handleParts } from '../lib/staff-words.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import Said from './said.component.ts';
import When from '../../../shared/ui/when.ts';

export type AdminShopOrder = AdminShopOrders['rows'][number];

export const ORDER_COLUMNS = '@2xl:grid-cols-[3rem_minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.2fr)]';

export const ORDER_WORDS: Record<OrderState, MessageKey> = {
    paid: 'admin.shop.orders.state.paid',
    failed: 'admin.shop.orders.state.failed',
    refunded: 'admin.shop.orders.state.refunded'
};

export default function ShopOrderRow(props: { order: AdminShopOrder; mayRefund: boolean; busy: boolean; onRefund: () => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const name = createMemo(() => itemName(props.order.item, locale));
        const gift = createMemo(() => props.order.for !== undefined);
        const who = createMemo(() => gift()
            ? handleParts(locale.t('admin.shop.order.gift', { buyer: '{buyer}', for: '{for}' }), { buyer: props.order.buyer.handle, for: props.order.for?.handle ?? '' })
            : [{ at: 0, text: props.order.buyer.handle, handle: true }]);
        const price = createMemo(() => locale.n(props.order.price));
        const state = createMemo(() => locale.t(ORDER_WORDS[props.order.state]));
        const tone = createMemo(() => ORDER_TONES[props.order.state]);
        const nothing = createMemo(() => props.order.delivered === false);
        const failure = createMemo(() => props.order.failure ?? '');
        const failed = createMemo(() => failure() !== '');
        const said = createMemo(() => handleParts(locale.t('admin.shop.order.said', { word: '{word}' }), { word: failure() }));
        const refundable = createMemo(() => props.mayRefund && props.order.state === 'paid');
        const asked = createMemo(() => props.order.state === 'paid' && props.order.refundAsked !== undefined);
        const askedAt = createMemo(() => props.order.refundAsked ?? '');
        const refundLabel = createMemo(() => locale.t('admin.shop.order.refundLabel', { amount: price(), buyer: props.order.buyer.handle }));

        return h('div',
            {
                class: () => `flex items-center gap-3 px-4 py-3 @2xl:grid @2xl:gap-4 ${ ORDER_COLUMNS }`,
                'data-order': () => props.order.id,
                'data-state': () => props.order.state
            },
            h('img',
                {
                    alt: '',
                    width: '48',
                    height: '36',
                    loading: 'lazy',
                    decoding: 'async',
                    class: 'h-9 w-12 shrink-0 rounded-tile border border-line bg-sunk object-cover',
                    src: () => `/looks/${ props.order.item }.svg`
                }
            ),
            h('div', { class: 'flex min-w-0 flex-1 flex-col gap-0.5 @2xl:contents' },
                h('span', { class: 'min-w-0 text-ui-sm font-semibold text-text', 'data-name': true }, () => name()),
                h('span', { class: 'min-w-0 truncate text-ui-xs text-muted @2xl:text-ui-sm', 'data-who': true },
                    Said({ get parts() { return who(); } })
                ),
                h('p', { class: 'flex flex-wrap items-center gap-x-2 text-ui-xs @2xl:contents' },
                    h('span', { class: 'text-text @2xl:text-ui-sm', 'data-price': true },
                        h('span', { class: 'tally' }, () => price()),
                        ' ', () => locale.plural('wallet.unit', props.order.price)
                    ),
                    h('span', { class: 'text-faint @2xl:text-ui-sm', 'data-at': true },
                        When({ get at() { return props.order.at; } })
                    )
                )
            ),
            h('div',
                {
                    class: 'flex max-w-[45%] shrink-0 flex-col items-end gap-1 @2xl:max-w-none @2xl:items-start',
                    'data-standing': true
                },
                Badge({ dot: true, get text() { return state(); }, get tone() { return tone(); } }),
                Show({
                    get when() { return nothing(); },
                    children: () => Badge({ get text() { return locale.t('admin.shop.order.nothing'); }, tone: 'danger' })
                }),
                Show({
                    get when() { return failed(); },
                    children: () => h('span', { class: 'text-ui-2xs text-faint', 'data-failure': true },
                        Said({ get parts() { return said(); } })
                    )
                }),
                Show({
                    get when() { return asked(); },
                    children: () => h('span',
                        {
                            class: 'flex flex-wrap items-center gap-1.5 text-ui-2xs text-faint',
                            'data-refund-asked': true
                        },
                        Badge({ get text() { return locale.t('admin.shop.order.refundAsked'); }, tone: 'gold' }),
                        When({ get at() { return askedAt(); } })
                    )
                }),
                Show({
                    get when() { return refundable(); },
                    children: () => Button({
                        variant: 'destructive-ghost',
                        size: 'sm',
                        get label() { return refundLabel(); },
                        get loading() { return props.busy; },
                        get onClick() { return props.onRefund; },
                        children: () => locale.t('admin.shop.order.refund')
                    })
                })
            )
        );
    });
}
