import { createMemo, h, Show, componentScope } from 'azerothjs';

import type { ShopItemStatus } from '../../../../../backend/src/contract.ts';
import type { AdminShop } from '../../../../../backend/src/contract.ts';
import { itemName } from '../../shop/lib/shop.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import type { Tone } from '../../../shared/ui/variants.ts';
import When from '../../../shared/ui/when.ts';

export type AdminShopItem = AdminShop['items'][number];

export const ITEM_COLUMNS = '@2xl:grid-cols-[4rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.3fr)_4.5rem_7rem]';

export const STATUS_WORDS: Record<ShopItemStatus, MessageKey> = {
    'on-sale': 'admin.shop.status.on-sale',
    hidden: 'admin.shop.status.hidden',
    retired: 'admin.shop.status.retired'
};

const STATUS_TONES: Record<ShopItemStatus, Tone> = {
    'on-sale': 'live',
    hidden: 'gold',
    retired: 'neutral'
};

export default function ShopItemRow(props: { item: AdminShopItem; onChange: () => void; onOrders: () => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();

        const amount = (coins: number) => locale.n(coins);
        const name = createMemo(() => itemName(props.item.id, locale));
        const price = createMemo(() => amount(props.item.price));
        const moved = createMemo(() => props.item.price !== props.item.listed);
        const listed = createMemo(() => locale.t('admin.shop.listed', { amount: amount(props.item.listed) }));
        const sale = createMemo(() => props.item.sale ?? null);
        const onSale = createMemo(() => sale() !== null);
        const saleWords = createMemo(() =>
        {
            const saleNow = sale();
            return saleNow === null ? '' : locale.t('admin.shop.saleShort', { amount: amount(saleNow.price) });
        });
        const until = createMemo(() => sale()?.until ?? '');
        const ends = createMemo(() =>
        {
            const saleNow = sale();
            return saleNow === null
                ? ''
                : locale.t('admin.shop.ends', { when: locale.relative(Date.parse(saleNow.until)) });
        });
        const withheld = createMemo(() => props.item.status !== 'on-sale');
        const status = createMemo(() => locale.t(STATUS_WORDS[props.item.status]));
        const tone = createMemo(() => STATUS_TONES[props.item.status]);
        const sold = createMemo(() => props.item.sold);
        const soldWord = createMemo(() => locale.plural('admin.shop.sold', sold()));
        const soldLabel = createMemo(() => locale.t('admin.shop.soldLabel', { look: name() }));
        const changeLabel = createMemo(() => locale.t('admin.shop.changeLabel', { look: name() }));

        return h('div',
            {
                class: () => `flex items-center gap-3 px-4 py-3 @2xl:grid @2xl:gap-4 ${ ITEM_COLUMNS }`,
                'data-item': () => props.item.id,
                'data-status': () => props.item.status
            },
            h('img',
                {
                    alt: '',
                    width: '64',
                    height: '48',
                    loading: 'lazy',
                    decoding: 'async',
                    class: 'h-12 w-16 shrink-0 rounded-tile border border-line bg-sunk object-cover',
                    src: () => `/looks/${ props.item.id }.svg`
                }
            ),
            h('div', { class: 'flex min-w-0 flex-1 flex-col gap-1 @2xl:contents' },
                h('div', { class: 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1' },
                    h('span', { class: 'min-w-0 text-ui-sm font-semibold text-text', 'data-name': true }, () => name()),
                    Show({
                        get when() { return withheld(); },
                        children: () => Badge({ dot: true, get text() { return status(); }, get tone() { return tone(); } })
                    })
                ),
                h('p', { class: 'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ui-xs text-muted @2xl:contents' },
                    h('span', { class: 'flex flex-col @2xl:text-ui-sm', 'data-price': true },
                        h('span', { class: 'text-text', 'data-now': true },
                            h('span', { class: 'tally' }, () => price()),
                            ' ', () => locale.plural('wallet.unit', props.item.price)
                        ),
                        h('span', { class: 'text-ui-2xs text-faint', 'data-listed': true, hidden: () => !moved() },
                            () => listed()
                        )
                    ),
                    h('span', { class: 'flex flex-col @2xl:text-ui-sm', 'data-sale': true },
                        Show({
                            get when() { return onSale(); },
                            fallback: () => h('span', { class: 'hidden text-faint @2xl:inline' },
                                () => locale.t('admin.shop.noSale')
                            ),
                            children: () => [
                                h('span', { class: 'tally text-gold' }, () => saleWords()),
                                h('span', { class: 'text-ui-2xs text-faint' },
                                    When({ get at() { return until(); }, get said() { return ends(); } })
                                )
                            ]
                        })
                    ),
                    h('button',
                        {
                            type: 'button',
                            class: 'inline-flex min-h-11 items-center gap-1 text-start text-accent underline-offset-2 hover:underline @2xl:text-ui-sm',
                            'data-sold': true,
                            'aria-label': () => soldLabel(),
                            onClick: props.onOrders
                        },
                        h('span', { class: 'tally' }, () => locale.n(sold())),
                        ' ',
                        h('span', { class: '@2xl:sr-only' }, () => soldWord())
                    )
                )
            ),
            h('div', { class: 'flex shrink-0 items-center @2xl:justify-end' },
                Button({
                    variant: 'secondary',
                    size: 'sm',
                    get label() { return changeLabel(); },
                    get onClick() { return props.onChange; },
                    children: () => locale.t('admin.shop.change')
                })
            )
        );
    });
}
