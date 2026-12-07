import { createMemo, h, Show, componentScope } from 'azerothjs';

import { lookOf } from '../../../../../backend/src/contract.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { itemName } from '../lib/shop.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useShop } from '../stores/shop.store.ts';

export default function LookCard(props: { item: string; onOpen: (item: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const shop = useShop();
        const name = createMemo(() => itemName(props.item, locale));
        const tier = createMemo(() => lookOf(props.item)?.tier ?? 'bundle');
        const bundled = createMemo(() => tier() === 'bundle');
        const sigil = createMemo(() => `/sigils/${ props.item.slice(props.item.indexOf('.') + 1) }.svg`);
        const asked = createMemo(() => shop.priceFor(props.item));
        const owned = createMemo(() => shop.owns(props.item));
        const using = createMemo(() => shop.inUse(props.item));
        const kept = createMemo(() => owned() && !using());
        const priced = createMemo(() => !owned() && asked() !== null);
        const price = createMemo(() =>
        {
            const askedNow = asked();
            return askedNow === null ? '' : locale.n(askedNow.price);
        });
        const was = createMemo(() =>
        {
            const askedNow = asked();
            return askedNow?.was === undefined ? '' : locale.n(askedNow.was);
        });
        const cut = createMemo(() => priced() && was() !== '');

        return h('button',
            {
                type: 'button',
                class: 'look-card group flex h-full w-full min-w-0 flex-col overflow-hidden rounded-panel border bg-field text-start transition-[border-color,transform] duration-150 hover:-translate-y-0.5 focus-visible:-translate-y-0.5 motion-reduce:transform-none',
                'data-tier': () => tier(),
                'data-look': () => props.item,
                onClick: () => props.onOpen(props.item)
            },
            h('span', { class: 'art-frame block' },
                h('img',
                    {
                        alt: '',
                        width: '160',
                        height: '120',
                        loading: 'lazy',
                        decoding: 'async',
                        class: 'block aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.04] motion-reduce:transition-none',
                        src: () => `/looks/${ props.item }.svg`
                    }
                ),
                Show({
                    get when() { return bundled(); },
                    children: () => h('img',
                        {
                            alt: '',
                            width: '32',
                            height: '32',
                            loading: 'lazy',
                            decoding: 'async',
                            class: 'absolute bottom-2 start-2 h-8 w-8 drop-shadow-md',
                            'data-sigil': true,
                            src: () => sigil()
                        }
                    )
                })
            ),
            h('span', { class: 'flex min-w-0 flex-1 flex-col gap-1 px-3 pb-3 pt-2.5' },
                h('span', { class: 'line-clamp-2 text-ui-sm font-semibold text-text' }, () => name()),
                h('span', { class: 'mt-auto flex min-h-5 flex-wrap items-center gap-x-2 text-ui-xs' },
                    Show({
                        get when() { return using(); },
                        children: () => h('span', { class: 'flex items-center gap-1 font-semibold text-live' },
                            Icon({ name: 'selected', get size() { return 13; } }),
                            () => locale.t('shop.inUse')
                        )
                    }),
                    Show({
                        get when() { return kept(); },
                        children: () => h('span', { class: 'font-semibold text-muted' }, () => locale.t('shop.owned'))
                    }),
                    Show({
                        get when() { return priced(); },
                        children: () => h('span', { class: 'font-semibold text-text' },
                            h('span', { class: 'tally' }, () => price()),
                            ' ', () => locale.plural('wallet.unit', asked()?.price ?? 0)
                        )
                    }),
                    Show({
                        get when() { return cut(); },
                        children: () => h('s', { class: 'text-faint' }, h('span', { class: 'tally' }, () => was()))
                    })
                )
            )
        );
    });
}
