import { createResource, useHead, createMemo, h, Show, For, componentScope } from 'azerothjs';

import { SHOP_COLLECTIONS, bundleOf, lookOf, type ShopCollection } from '../../../../../backend/src/contract.ts';
import type { AdminShop } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import AdminEmpty from '../components/admin-empty.component.ts';
import AdminHead from '../components/admin-head.component.ts';
import ReasonSheet from '../components/reason-sheet.component.ts';
import ShopGroup from '../components/shop-group.component.ts';
import ShopItemSheet, { type ShopAsk, type ShopChange } from '../components/shop-item-sheet.component.ts';
import type { AdminShopItem } from '../components/shop-item-row.component.ts';
import ShopOrders from '../components/shop-orders.component.ts';
import ShopReprice from '../components/shop-reprice.component.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import FilterBar from '../../../shared/ui/filter-bar.ts';
import Select from '../../../shared/ui/select.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { createGuesses, type Guess } from '../../../shared/lib/guess.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { collectionName, itemName } from '../../shop/lib/shop.ts';
import { whyStaffRefused } from '../lib/staff-words.ts';
import { FIRST_CHIP, keyboardTo } from '../../../shared/lib/way-back.ts';
import type { MessageKey } from '../../../locales/en.ts';
import '../../../locales/shop-catalogue.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';

const VIEWS = ['looks', 'orders'] as const;

const LISTS = ['all', 'sale', 'hidden', 'retired'] as const;

type ItemList = (typeof LISTS)[number];

const LIST_WORDS: Record<ItemList, MessageKey> = {
    all: 'admin.shop.list.all',
    sale: 'admin.shop.list.sale',
    hidden: 'admin.shop.list.hidden',
    retired: 'admin.shop.list.retired'
};

const HOUR_MS = 3_600_000;

const collectionOf = (id: string) => lookOf(id)?.collection ?? bundleOf(id)?.collection ?? null;

const keeps = (list: ItemList, item: AdminShopItem) => (list === 'sale' ? item.sale !== undefined : list === 'all' || item.status === list);

const isAsk = (value: unknown): value is ShopAsk => typeof value === 'object' && value !== null && 'change' in value && 'reason' in value;

/** The item as the change leaves it, drawn at the press. */
const changed = (item: AdminShopItem, change: ShopChange): AdminShopItem =>
{
    if ('price' in change)
    {
        return { ...item, price: change.price };
    }

    if ('status' in change)
    {
        return { ...item, status: change.status };
    }

    return change.sale === false
        ? { id: item.id, price: item.price, listed: item.listed, status: item.status, sold: item.sold }
        : { ...item, sale: { price: change.sale.price, until: new Date(runtime().clock.now() + change.sale.hours * HOUR_MS).toISOString() } };
};

export default function ShopAdminPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const overlay = useOverlay();
        const address = useAddress();

        useHead({ title: () => locale.t('admin.section.shop') });

        const read = createResource(() => client.admin.shop(), { name: 'admin.shop' });

        const guesses = createGuesses<AdminShop>();

        const refused = new Map<string, ShopAsk>();
        const shown = createMemo(() => VIEWS.find((one) => one === address.text('view')) ?? 'looks');
        const list = createMemo(() => LISTS.find((one) => one === address.text('list')) ?? 'all');
        const only = createMemo(() => SHOP_COLLECTIONS.find((one) => one === address.text('collection')) ?? null);
        const held = createMemo(() => read.data() ?? null);
        const trouble = createMemo(() => read.error());
        const waiting = createMemo(() => held() === null && trouble() === null);
        const failed = createMemo(() => held() === null && trouble() !== null);
        const shop = createMemo(() =>
        {
            const heldNow = held();
            return heldNow === null ? null : guesses.over(heldNow);
        });
        const featured = createMemo(() => shop()?.featured ?? null);
        const inCollection = createMemo(() =>
        {
            const shopNow = shop();
            return shopNow === null
                ? []
                : shopNow.items.filter((one) =>
                {
                    const onlyNow = only();
                    return onlyNow === null || collectionOf(one.id) === onlyNow;
                });
        });
        const groups = createMemo(() => SHOP_COLLECTIONS
            .map((collection) => ({ collection, items: inCollection().filter((one) => collectionOf(one.id) === collection && keeps(list(), one)) }))
            .filter((group) => group.items.length > 0));
        const ready = createMemo(() => shop() !== null);
        const listed = createMemo(() => groups().length > 0);
        const empty = createMemo(() => shop() !== null && groups().length === 0);
        let toolbar: HTMLElement | null = null;

        const everyLook = () =>
        {
            keyboardTo(toolbar, FIRST_CHIP);
            address.write({ collection: '', list: '' });
        };
        const onLooks = createMemo(() => shown() === 'looks');
        const onOrders = createMemo(() => shown() === 'orders');
        const views = createMemo(() => VIEWS.map((id) => ({ id, label: locale.t(`admin.shop.view.${ id }`) })));
        const lists = createMemo(() => LISTS.map((id) => ({ id, label: locale.t(LIST_WORDS[id]), ...(shop() === null ? {} : { count: inCollection().filter((one) => keeps(id, one)).length }) })));
        const collections = createMemo(() => [
            { value: '', label: locale.t('admin.shop.everyCollection') },
            ...SHOP_COLLECTIONS.map((one) => ({ value: one, label: collectionName(one, locale) }))
        ]);
        const amount = (coins: number) => locale.n(coins);

        const reread = async () =>
        {
            await read.refetch();

            if (read.error() !== null)
            {
                throw read.error();
            }

            guesses.landed();
        };

        const doneOf = (name: string, change: ShopChange) =>
        {
            if ('price' in change)
            {
                return locale.t('admin.shop.done.price', { look: name, amount: amount(change.price) });
            }

            if ('status' in change)
            {
                return locale.t(`admin.shop.done.${ change.status }`, { look: name });
            }

            return change.sale === false
                ? locale.t('admin.shop.done.end', { look: name })
                : locale.t('admin.shop.done.sale', { look: name, amount: amount(change.sale.price) });
        };

        const change = async (item: AdminShopItem) =>
        {
            const name = itemName(item.id, locale);
            const kept = refused.get(item.id);
            const asked = await overlay.open(
                ShopItemSheet,
                { item, name, ...(kept === undefined ? {} : { initial: kept }) },
                { label: locale.t('admin.section.shop') }
            ).closed;

            if (!isAsk(asked))
            {
                return;
            }

            const guess: Guess<AdminShop> = (from) => ({ ...from, items: from.items.map((one) => (one.id === item.id ? changed(one, asked.change) : one)) });
            const sent = guesses.during(guess, () => client.admin.shopItem({ params: { id: item.id }, input: { ...asked.change, reason: asked.reason } }), reread);

            if (await attempt(sent, doneOf(name, asked.change), whyStaffRefused))
            {
                refused.delete(item.id);
            }
            else
            {
                refused.set(item.id, asked);
            }
        };

        const feature = async (collection: ShopCollection) =>
        {
            const name = collectionName(collection, locale);
            const reason = await overlay.open(
                ReasonSheet,
                {
                    title: locale.t('admin.shop.top.ask', { collection: name }),
                    lead: locale.t('admin.shop.top.askLead', { from: featured() === null ? '' : collectionName(featured()!, locale) }),
                    confirm: locale.t('admin.shop.top.confirm')
                },
                { label: locale.t('admin.section.shop') }
            ).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            const sent = guesses.during((from) => ({ ...from, featured: collection }), () => client.admin.shopFeature({ input: { collection, reason } }), reread);

            await attempt(sent, locale.t('admin.shop.top.done', { collection: name }), whyStaffRefused);
        };

        const ordersOf = (item: AdminShopItem) =>
        {
            address.write({ view: 'orders', item: item.id, state: '', person: '' });
        };

        return h('div', { class: 'flex flex-col gap-6 @container' },
            AdminHead({
                get title() { return locale.t('admin.section.shop'); },
                get lead() { return locale.t('admin.shop.lead'); },
                get how() { return locale.t('admin.shop.how'); }
            }),
            FilterBar({
                get items() { return views(); },
                get value() { return shown(); },
                get label() { return locale.t('admin.shop.views'); },
                onChange: (id) => address.write({ view: id === 'looks' ? '' : id })
            }),
            Show({
                get when() { return onLooks(); },
                children: () => [
                    Show({
                        get when() { return waiting(); },
                        children: () => Skeleton({ get lines() { return 6; }, avatar: true })
                    }),
                    Show({
                        get when() { return failed(); },
                        children: () => ErrorState({
                            get error() { return trouble(); },
                            get title() { return locale.t('admin.shop.failed'); },
                            onRetry: () => void read.refetch()
                        })
                    }),
                    Show({
                        get when() { return ready(); },
                        children: () => [
                            ShopReprice({ get items() { return shop()?.items ?? []; }, get onDone() { return reread; } }),
                            h('div',
                                {
                                    class: 'flex flex-col gap-3 @2xl:flex-row @2xl:items-end @2xl:gap-4',
                                    'data-toolbar': true,
                                    ref: (element: HTMLDivElement) => toolbar = element
                                },
                                Select({
                                    class: '@2xl:w-72 @2xl:shrink-0',
                                    get label() { return locale.t('admin.shop.collection'); },
                                    get value() { return only() ?? ''; },
                                    get options() { return collections(); },
                                    onChange: (value) => address.write({ collection: value })
                                }),
                                FilterBar({
                                    class: 'min-w-0 @2xl:flex-1',
                                    get items() { return lists(); },
                                    get value() { return list(); },
                                    get label() { return locale.t('admin.shop.lists'); },
                                    onChange: (id) => address.write({ list: id === 'all' ? '' : id })
                                })
                            )
                        ]
                    }),
                    Show({
                        get when() { return empty(); },
                        children: () => AdminEmpty({
                            icon: 'bag',
                            get title() { return locale.t('admin.shop.noneFound'); },
                            get action() { return locale.t('admin.shop.every'); },
                            get onAction() { return everyLook; }
                        })
                    }),
                    Show({
                        get when() { return listed(); },
                        children: () => h('div', { class: 'flex flex-col gap-8', 'data-groups': true },
                            For({
                                get each() { return groups(); },
                                key: (group) => group.collection,
                                children: (group) => h('div', {},
                                    ShopGroup({
                                        get collection() { return group().collection; },
                                        get items() { return group().items; },
                                        get featured() { return featured() === group().collection; },
                                        onChange: (item) => void change(item),
                                        get onOrders() { return ordersOf; },
                                        onFeature: () => void feature(group().collection)
                                    })
                                )
                            })
                        )
                    })
                ]
            }),
            Show({ get when() { return onOrders(); }, children: () => ShopOrders() })
        );
    });
}
