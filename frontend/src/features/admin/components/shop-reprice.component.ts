import { createSignal, h, componentScope } from 'azerothjs';

import { lookOf } from '../../../../../backend/src/contract.ts';
import { REPRICE_LEAST, REPRICE_MOST, isRepricePercent, movedBy } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { whyStaffRefused } from '../lib/staff-words.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import Button from '../../../shared/ui/button.ts';
import Field from '../../../shared/ui/field.ts';
import Input from '../../../shared/ui/input.ts';
import Panel from '../../../shared/ui/panel.ts';
import ReasonSheet from './reason-sheet.component.ts';

/**
 * Every price in the shop moved at once by a percentage the owner types: up (20) or down (-10).
 * The sheet that asks for the reason says what it does to the looks' prices before anything moves;
 * bundles are priced again from their looks, and running sales move with them (`reprice.ts`).
 */
export default function ShopReprice(props: { items: readonly { id: string; price: number }[]; onDone: () => Promise<void> })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const overlay = useOverlay();
        const [typed, setTyped] = createSignal('');
        const [told, setTold] = createSignal(null as string | null);
        const whole = (coins: number) => locale.n(coins, { maximumFractionDigits: 0 });

        const signed = (percent: number) => `${ percent > 0 ? '+' : '' }${ locale.n(percent) }%`;

        const send = async () =>
        {
            const percent = Number(typed().trim());

            if (typed().trim() === '' || !isRepricePercent(percent))
            {
                setTold.set(locale.t('admin.shop.every.bad', { least: locale.n(REPRICE_LEAST), most: locale.n(REPRICE_MOST) }));
                return;
            }

            const looks = props.items.filter((one) => lookOf(one.id) !== undefined).map((one) => one.price).sort((a, b) => a - b);
            const cheapest = looks[0] ?? 0;
            const dearest = looks.at(-1) ?? 0;

            const reason = await overlay.open(
                ReasonSheet,
                {
                    title: locale.t('admin.shop.every.ask', { percent: signed(percent) }),
                    lead: locale.t('admin.shop.every.askLead', {
                        from: `${ whole(cheapest) }–${ whole(dearest) }`,
                        to: `${ whole(movedBy(cheapest, percent)) }–${ whole(movedBy(dearest, percent)) }`
                    }),
                    confirm: locale.t('admin.shop.every.send')
                },
                { label: locale.t('admin.shop.every.title') }
            ).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            const done = await attempt(client.admin.shopReprice({ input: { percent, reason } }), locale.t('admin.shop.every.done', { percent: signed(percent) }), whyStaffRefused);

            if (done)
            {
                setTyped.set('');
                await props.onDone();
            }
        };

        return Panel({
            pad: 'md',
            stack: 'sm',
            children: () => [
                h('h2', { class: 'text-ui-md font-semibold text-text' }, () => locale.t('admin.shop.every.title')),
                h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('admin.shop.every.lead')),
                Field({
                    id: 'admin-shop-every',
                    get label() { return locale.t('admin.shop.every.label'); },
                    get hint() { return locale.t('admin.shop.every.hint'); },
                    get error() { return told(); },
                    children: () => h('div', { class: 'flex flex-wrap items-center gap-2' },
                        Input({
                            id: 'admin-shop-every',
                            class: 'w-28',
                            get value() { return typed(); },
                            inputmode: 'numeric',
                            autocomplete: 'off',
                            enterkeyhint: 'send',
                            get invalid() { return told() !== null; },
                            get describedBy()
                            {
                                return told() !== null ? 'admin-shop-every-error' : 'admin-shop-every-hint';
                            },
                            onInput: (value) =>
                            {
                                setTyped.set(value);
                                setTold.set(null);
                            },
                            onEnter: () => void send()
                        }),
                        Button({
                            variant: 'outline',
                            onClick: () => void send(),
                            children: () => locale.t('admin.shop.every.send')
                        })
                    )
                })
            ]
        });
    });
}
