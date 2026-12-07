import { untrack, createSignal, createMemo, h, Show, componentScope } from 'azerothjs';

import { SALE_HOURS, type SaleHours } from '../../../../../backend/src/contract.ts';
import { SHOP_ITEM_STATUSES, type ShopItemStatus } from '../../../../../backend/src/contract.ts';
import { focusFirstInvalid } from '../../../shared/lib/form.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';
import Button from '../../../shared/ui/button.ts';
import Field from '../../../shared/ui/field.ts';
import Input from '../../../shared/ui/input.ts';
import Segmented from '../../../shared/ui/segmented.ts';
import Select from '../../../shared/ui/select.ts';
import TextArea from '../../../shared/ui/text-area.ts';
import { STATUS_WORDS, type AdminShopItem } from './shop-item-row.component.ts';

export type ShopChange = { price: number } | { sale: { price: number; hours: SaleHours } } | { sale: false } | { status: ShopItemStatus };

export interface ShopAsk
{
    change: ShopChange;
    reason: string;
}

type Part = 'price' | 'sale' | 'end' | 'status';

const PARTS = ['price', 'sale', 'status'] as const;

const REASON_MIN = 3;

/** Under a million coins, as the wire takes it. */
const MOST = 1_000_000;

const STATUS_LEADS: Record<ShopItemStatus, MessageKey> = {
    'on-sale': 'admin.shop.sheet.statusLead.on-sale',
    hidden: 'admin.shop.sheet.statusLead.hidden',
    retired: 'admin.shop.sheet.statusLead.retired'
};

const CONFIRMS: Record<Part, MessageKey> = {
    price: 'admin.shop.sheet.savePrice',
    sale: 'admin.shop.sheet.startSale',
    end: 'admin.shop.sheet.endSale',
    status: 'admin.shop.sheet.saveStatus'
};

const partOf = (change: ShopChange | undefined): Part =>
{
    if (change === undefined || 'price' in change)
    {
        return 'price';
    }

    if ('status' in change)
    {
        return 'status';
    }

    return change.sale === false ? 'end' : 'sale';
};

const coinsOf = (typed: string) =>
{
    const coins = Number(typed.trim());

    return Number.isInteger(coins) && coins >= 1 && coins < MOST ? coins : null;
};

export default function ShopItemSheet(props: OverlayProps & { item: AdminShopItem; name: string; initial?: ShopAsk })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const first = untrack(() => props.initial?.change);
        const held = untrack(() => props.item);
        const sale = first !== undefined && 'sale' in first && first.sale !== false ? first.sale : null;
        const [part, setPart] = createSignal(partOf(first));
        const [priceTyped, setPriceTyped] = createSignal(first !== undefined && 'price' in first ? String(first.price) : '');
        const [saleTyped, setSaleTyped] = createSignal(sale === null ? '' : String(sale.price));
        const [hours, setHours] = createSignal((sale?.hours ?? 24) as SaleHours);
        const [status, setStatus] = createSignal((first !== undefined && 'status' in first ? first.status : held.status) as ShopItemStatus);
        const [why, setWhy] = createSignal(untrack(() => props.initial?.reason ?? ''));
        const [told, setTold] = createSignal(null as string | null);
        const [whyTold, setWhyTold] = createSignal(null as string | null);
        let sheet: HTMLElement | null = null;

        const amount = (coins: number) => locale.n(coins);
        const running = createMemo(() => props.item.sale ?? null);
        const runs = createMemo(() => running() !== null);
        const shown = createMemo(() =>
        {
            const partNow = part();
            return partNow === 'end' ? 'sale' : partNow;
        });
        const onPrice = createMemo(() => part() === 'price');
        const onSale = createMemo(() => part() === 'sale');
        const onEnd = createMemo(() => part() === 'end');
        const onStatus = createMemo(() => part() === 'status');
        const telling = createMemo(() => told() !== null);
        const toldWords = createMemo(() => told() ?? '');
        const parts = createMemo(() => PARTS.map((id) => ({ id, label: locale.t(`admin.shop.sheet.${ id }`) })));
        const statuses = createMemo(() => SHOP_ITEM_STATUSES.map((id) => ({ id, label: locale.t(STATUS_WORDS[id]) })));
        const terms = createMemo(() => SALE_HOURS.map((one) => ({ value: String(one), label: locale.t(`admin.shop.hours.${ one }`) })));
        const priceHint = createMemo(() => locale.t('admin.shop.sheet.priceHint', { price: amount(props.item.price), listed: amount(props.item.listed) }));
        const saleHint = createMemo(() => locale.t('admin.shop.sheet.saleHint', { price: amount(props.item.price) }));
        const runningWords = createMemo(() => { const runningNow = running(); return runningNow === null
            ? ''
            : locale.t('admin.shop.sheet.running', { amount: amount(runningNow.price), until: locale.date(Date.parse(runningNow.until), { dateStyle: 'long', timeStyle: 'short' }) }); });
        const endingWords = createMemo(() =>
        {
            const runningNow = running();
            return runningNow === null
                ? ''
                : locale.t(
                    'admin.shop.sheet.ending',
                    { amount: amount(runningNow.price), price: amount(props.item.price) }
                );
        });
        const statusLead = createMemo(() => locale.t(STATUS_LEADS[status()]));
        const confirm = createMemo(() => locale.t(CONFIRMS[part()]));
        const choose = (id: string) =>
        {
            setPart.set(PARTS.find((one) => one === id) ?? 'price');
            setTold.set(null);
        };

        const typedPrice = (value: string) =>
        {
            setPriceTyped.set(value);
            setTold.set(null);
        };

        const typedSale = (value: string) =>
        {
            setSaleTyped.set(value);
            setTold.set(null);
        };

        const typedWhy = (value: string) =>
        {
            setWhy.set(value);
            setWhyTold.set(null);
        };

        const ending = () =>
        {
            setPart.set('end');
            setTold.set(null);
        };

        const chooseStatus = (id: string) =>
        {
            setStatus.set(SHOP_ITEM_STATUSES.find((one) => one === id) ?? status());
            setTold.set(null);
        };

        const changeOf = (): ShopChange | null =>
        {
            if (part() === 'end')
            {
                return { sale: false };
            }

            if (part() === 'status')
            {
                setTold.set(status() === props.item.status ? locale.t('admin.shop.sheet.statusSame') : null);

                return told() === null ? { status: status() } : null;
            }

            if (part() === 'sale')
            {
                const coins = coinsOf(saleTyped());

                setTold.set(coins === null
                    ? locale.t('admin.shop.sheet.saleBad')
                    : coins < props.item.price ? null : locale.t('admin.shop.sheet.saleOver', { price: amount(props.item.price) }));

                return coins === null || told() !== null ? null : { sale: { price: coins, hours: hours() } };
            }

            const coins = coinsOf(priceTyped());

            if (coins === null || coins === props.item.price)
            {
                setTold.set(locale.t(coins === null ? 'admin.shop.sheet.priceBad' : 'admin.shop.sheet.priceSame'));
                return null;
            }

            setTold.set(running() !== null && coins <= running()!.price ? locale.t('admin.shop.sheet.priceUnder', { sale: amount(running()!.price) }) : null);

            return told() === null ? { price: coins } : null;
        };

        const send = () =>
        {
            const change = changeOf();
            const reason = why().trim();

            setWhyTold.set(reason.length < REASON_MIN ? locale.t('admin.staff.reasonShort') : null);

            if (change === null || whyTold() !== null)
            {
                focusFirstInvalid(sheet);
                return;
            }

            const ask: ShopAsk = { change, reason };

            props.close(ask);
        };

        return h('div',
            {
                class: 'flex flex-col gap-5 p-5',
                'data-shop-sheet': true,
                ref: (element: HTMLDivElement) => sheet = element
            },
            h('div', { class: 'flex items-center gap-3' },
                h('img',
                    {
                        alt: '',
                        width: '64',
                        height: '48',
                        class: 'h-12 w-16 shrink-0 rounded-tile border border-line bg-sunk object-cover',
                        src: () => `/looks/${ props.item.id }.svg`
                    }
                ),
                h('h2', { class: 'title min-w-0 text-ui-xl text-text', 'data-ask': true }, () => props.name)
            ),
            Segmented({
                block: true,
                get items() { return parts(); },
                get value() { return shown(); },
                get label() { return locale.t('admin.shop.sheet.what'); },
                get onChange() { return choose; }
            }),
            Show({
                get when() { return onPrice(); },
                children: () => Field({
                    id: 'admin-shop-price',
                    get label() { return locale.t('admin.shop.sheet.priceLabel'); },
                    get hint() { return priceHint(); },
                    get error() { return told(); },
                    children: () => Input({
                        id: 'admin-shop-price',
                        get value() { return priceTyped(); },
                        inputmode: 'decimal',
                        autocomplete: 'off',
                        get invalid() { return telling(); },
                        get describedBy() { return telling() ? 'admin-shop-price-error' : 'admin-shop-price-hint'; },
                        get onInput() { return typedPrice; }
                    })
                })
            }),
            Show({
                get when() { return onSale(); },
                children: () => h('div', { class: 'flex flex-col gap-4', 'data-sale-part': true },
                    Show({
                        get when() { return runs(); },
                        children: () => h('div',
                            {
                                class: 'flex flex-col items-start gap-1 rounded-tile border border-gold/40 bg-gold/10 p-3',
                                'data-running': true
                            },
                            h('p', { class: 'text-ui-sm text-text' }, () => runningWords()),
                            h('button',
                                {
                                    type: 'button',
                                    class: 'min-h-11 text-ui-sm font-semibold text-accent underline-offset-2 hover:underline',
                                    'data-end-instead': true,
                                    onClick: ending
                                },
                                () => locale.t('admin.shop.sheet.endInstead')
                            )
                        )
                    }),
                    Field({
                        id: 'admin-shop-sale',
                        get label() { return locale.t('admin.shop.sheet.saleLabel'); },
                        get hint() { return saleHint(); },
                        get error() { return told(); },
                        children: () => Input({
                            id: 'admin-shop-sale',
                            get value() { return saleTyped(); },
                            inputmode: 'decimal',
                            autocomplete: 'off',
                            get invalid() { return telling(); },
                            get describedBy() { return telling() ? 'admin-shop-sale-error' : 'admin-shop-sale-hint'; },
                            get onInput() { return typedSale; }
                        })
                    }),
                    Select({
                        get label() { return locale.t('admin.shop.sheet.saleFor'); },
                        get value() { return String(hours()); },
                        get options() { return terms(); },
                        onChange: (value) => setHours.set(SALE_HOURS.find((one) => String(one) === value) ?? 24)
                    })
                )
            }),
            Show({
                get when() { return onEnd(); },
                children: () => h('div',
                    {
                        class: 'flex flex-col items-start gap-1 rounded-tile border border-line bg-sunk p-3',
                        'data-ending': true
                    },
                    h('p', { class: 'text-ui-sm text-text' }, () => endingWords()),
                    h('button',
                        {
                            type: 'button',
                            class: 'min-h-11 text-ui-sm font-semibold text-accent underline-offset-2 hover:underline',
                            'data-sale-instead': true,
                            onClick: () => setPart.set('sale')
                        },
                        () => locale.t('admin.shop.sheet.saleInstead')
                    )
                )
            }),
            Show({
                get when() { return onStatus(); },
                children: () => h('div', { class: 'flex flex-col gap-2', 'data-status-part': true },
                    Segmented({
                        block: true,
                        get items() { return statuses(); },
                        get value() { return status(); },
                        get label() { return locale.t('admin.shop.sheet.status'); },
                        get onChange() { return chooseStatus; }
                    }),
                    h('p', { class: 'text-ui-sm text-muted', 'data-status-lead': true }, () => statusLead()),
                    Show({
                        get when() { return telling(); },
                        children: () => h('p', { class: 'text-ui-xs font-medium text-danger', role: 'alert' },
                            () => toldWords()
                        )
                    })
                )
            }),
            Field({
                id: 'admin-shop-why',
                get label() { return locale.t('admin.staff.reason'); },
                get hint() { return locale.t('admin.staff.reasonHint'); },
                get error() { return whyTold(); },
                children: () => TextArea({
                    id: 'admin-shop-why',
                    get value() { return why(); },
                    get maxlength() { return 500; },
                    get invalid() { return whyTold() !== null; },
                    get describedBy() { return whyTold() !== null ? 'admin-shop-why-error' : 'admin-shop-why-hint'; },
                    get onInput() { return typedWhy; }
                })
            }),
            h('div', { class: 'flex flex-col gap-2 sm:flex-row-reverse' },
                Button({ variant: 'primary', block: true, get onClick() { return send; }, children: () => confirm() }),
                Button({
                    variant: 'secondary',
                    block: true,
                    onClick: () => props.close(null),
                    children: () => locale.t('common.cancel')
                })
            )
        );
    });
}
