import { createMemo, h, Show, componentScope } from 'azerothjs';

import type { ShopOrderView } from '../../../shared/api/api.ts';
import { itemName, ORDER_TONES } from '../lib/shop.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import Badge from '../../../shared/ui/badge.ts';

export default function OrderRow(props: { order: ShopOrderView })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const people = usePeople();
        const item = createMemo(() => props.order.item);
        const name = createMemo(() => itemName(item(), locale));
        const price = createMemo(() => locale.n(props.order.price));
        const at = createMemo(() => locale.date(Date.parse(props.order.at), { dateStyle: 'medium' }));
        const recipient = createMemo(() => props.order.for ?? null);
        const gift = createMemo(() => recipient() !== null);
        const forWords = createMemo(() =>
        {
            const recipientNow = recipient();
            return locale.t(
                'shop.collection.forName',
                { name: recipientNow === null ? '' : people.byHandle(recipientNow)?.displayName ?? recipientNow }
            );
        });
        const state = createMemo(() => props.order.state);
        const stateWords = createMemo(() => locale.t(`shop.order.${ state() }`));

        return h('div', { class: 'flex items-center gap-3 py-2.5' },
            h('img',
                {
                    alt: '',
                    width: '64',
                    height: '48',
                    loading: 'lazy',
                    decoding: 'async',
                    class: 'block aspect-[4/3] w-16 shrink-0 rounded-control',
                    src: () => `/looks/${ item() }.svg`
                }
            ),
            h('span', { class: 'flex min-w-0 flex-1 flex-col gap-0.5' },
                h('span', { class: 'truncate text-ui-sm font-semibold text-text' }, () => name()),
                h('span', { class: 'flex flex-wrap items-center gap-x-2 text-ui-xs text-muted' },
                    h('span', {}, h('span', { class: 'tally' }, () => price()), ' ', () => locale.plural('wallet.unit', props.order.price)),
                    Show({ get when() { return gift(); }, children: () => h('span', { dir: 'auto' }, () => forWords()) }),
                    h('span', {}, () => at())
                )
            ),
            h('span', { class: 'flex shrink-0 flex-col items-end gap-1' },
                Badge({ dot: true, get text() { return stateWords(); }, get tone() { return ORDER_TONES[state()]; } }),
            )
        );
    });
}
