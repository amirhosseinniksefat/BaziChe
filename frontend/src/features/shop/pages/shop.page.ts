import { useHead, createMemo, onMount, h, Show, For, componentScope } from 'azerothjs';

import { BUNDLES, COLLECTION_BLURBS } from '../../../../../backend/src/contract.ts';
import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import Rail from '../../../shared/ui/rail.ts';
import LookCard from '../components/look-card.component.ts';
import Button from '../../../shared/ui/button.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import FilterBar from '../../../shared/ui/filter-bar.ts';
import SectionHeading from '../../../shared/ui/section-heading.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import { GAMES, type GameId } from '../../../shared/data/games.ts';
import { gameIcon } from '../../games/components/art.ts';
import { openLook } from '../lib/look-sheet.ts';
import { useAddress } from '../../../shared/lib/page-param.ts';
import { SHOP_FILTERS, collectionName, isShopFilter, kindOfItem, kindsFor, looksOf } from '../lib/shop.ts';
import '../../../locales/shop-catalogue.ts';
import { priceText } from '../../coins/lib/coins.ts';
import { useCoins } from '../../coins/stores/coins.store.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useShop } from '../stores/shop.store.ts';

export default function ShopPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const shop = useShop();
        const coins = useCoins();
        const account = useAccount();
        const address = useAddress();

        useHead({ title: () => locale.t('shop.title') });
        const word = createMemo(() => address.text('for'));
        const filter = createMemo(() =>
        {
            const wordNow = word();
            return isShopFilter(wordNow) ? wordNow : 'all';
        });
        const kinds = createMemo(() => [...kindsFor(filter())]);
        const held = createMemo(() => shop.state());
        const awaited = createMemo(() => held() === null && shop.loading());
        const refused = createMemo(() => held() === null && !shop.loading() && shop.failed());
        const listed = createMemo(() => held() !== null);
        const featured = createMemo(() =>
        {
            const heldNow = held();
            return heldNow === null ? 'glow' : heldNow.featured;
        });
        const featuredName = createMemo(() => collectionName(featured(), locale));
        const blurb = createMemo(() => locale.text(COLLECTION_BLURBS[featured()]));
        const onSale = createMemo(() =>
        {
            const heldNow = held();
            if (heldNow === null)
            {
                return [];
            }
            // A sale section follows the filter: tapping Mench shows only Mench looks on sale,
            // not every game's. Bundles belong to no one kind, so a filter hides them here.
            const kindsNow = kinds();
            const all = filter() === 'all';
            return heldNow.items
                .filter((item) =>
                {
                    if (item.sale === undefined)
                    {
                        return false;
                    }

                    if (all)
                    {
                        return true;
                    }

                    const kind = kindOfItem(item.id);

                    return kind !== null && kindsNow.includes(kind);
                })
                .map((item) => item.id);
        });
        const selling = createMemo(() => onSale().length > 0);
        const showBundles = createMemo(() => filter() === 'all');
        const balance = createMemo(() => coins.balance());
        const heldCoins = createMemo(() => balance()?.coins ?? 0);
        const handle = createMemo(() => account.user()?.handle ?? '');
        const packs = createMemo(() => coins.offer()?.packs ?? []);
        const buyingCoins = createMemo(() => coins.buying());
        const busyBuyingCoins = createMemo(() => buyingCoins() !== null && buyingCoins()!.step !== 'done' && buyingCoins()!.step !== 'failed');
        const storeOpen = createMemo(() => coins.storeOpen());
        const packsOff = createMemo(() => coins.offer() !== null && !storeOpen());
        const filters = createMemo(() => SHOP_FILTERS.map((id) => ({
            id,
            label: id === 'all' ? locale.t('shop.for.all') : id === 'profile' ? locale.t('shop.for.profile') : locale.t(GAMES.find((game) => game.id === id)?.nameKey ?? 'shop.for.all'),
            icon: id === 'all' ? 'bag' as const : id === 'profile' ? 'me' as const : undefined,
            image: id === 'all' || id === 'profile' ? undefined : gameIcon(id as GameId)
        })));
        const see = async (item: string) =>
        {
            address.write({ item });
            await openLook(item);
            address.write({ item: '' });
        };
        /**
         * A section's looks, in one row that slides sideways instead of a grid that wraps: on a phone the
         * grid made the page one long column of cards. Each card keeps its width, so about two sit on a
         * phone with the next one showing at the edge, and a swipe settles on a card.
         */
        const lookRow = (label: () => string, items: () => string[]) => Rail({
            get label() { return label(); },
            bleed: true,
            inner: 'snap-mandatory',
            children: () => For({
                get each() { return items(); },
                key: (item) => item,
                children: (item) => h('div', { class: 'w-36 shrink-0 snap-start @xl:w-44' },
                    LookCard({
                        get item() { return item(); },
                        onOpen: (picked) => void see(picked)
                    })
                )
            })
        });
        onMount(() => {
            const asked = address.text('item');

            if (asked !== '')
            {
                void see(asked);
            }

            const stopShop = shop.listen();
            const stopCoins = coins.listen();

            return () =>
            {
                stopShop();
                stopCoins();
            };
        });

        return Page({
            get label() { return locale.t('shop.title'); },
            onRefresh: () => void Promise.all([shop.refresh(), coins.refresh()]),
            children: () => [
                PageHeader({
                    get title() { return locale.t('shop.title'); },
                    get lead() { return locale.t('shop.lead'); },
                    // The fitting room is a door beside the heading, an icon alone.
                    get corner()
                    {
                        return IconButton({
                            icon: 'palette',
                            get label() { return locale.t('shop.lab.door'); },
                            variant: 'ghost',
                            to: '/app/shop/lab'
                        });
                    },
                    get actions()
                    {
                        return h('div', { class: 'flex flex-wrap items-center gap-2' },
                            h('span',
                                {
                                    class: 'flex items-baseline gap-1.5 rounded-full border border-line bg-field px-3 py-1.5 text-ui-sm text-muted',
                                    'data-shop-wallet': true
                                },
                                h('span', {}, () => locale.t('shop.inWallet')),
                                h('span', { class: 'font-semibold text-text' },
                                    h('span', { class: 'tally' }, () => locale.n(heldCoins())),
                                    ' ', () => locale.plural('wallet.unit', heldCoins())
                                )
                            )
                        );
                    }
                }),
                Show({
                    get when() { return awaited(); },
                    children: () => h('div', { class: 'flex gap-2.5 overflow-hidden', 'data-reading': true },
                        h('span', { class: 'sr-only' }, () => locale.t('common.loading')),
                        Skeleton({ get lines() { return 4; }, class: 'w-36 shrink-0 rounded-panel border border-line bg-field p-4 @xl:w-44' }),
                        Skeleton({ get lines() { return 4; }, class: 'w-36 shrink-0 rounded-panel border border-line bg-field p-4 @xl:w-44' })
                    )
                }),
                Show({
                    get when() { return refused(); },
                    children: () => ErrorState({
                        get error() { return shop.error(); },
                        get title() { return locale.t('shop.failed'); },
                        onRetry: () => void shop.refresh()
                    })
                }),
                Show({
                    get when() { return listed(); },
                    children: () => h('div', { class: 'flex flex-col gap-6' },
                        h('section', { 'aria-labelledby': 'shop-packs' },
                            SectionHeading({
                                id: 'shop-packs',
                                get title() { return locale.t('shop.section.packs'); }
                            }),
                            Show({
                                get when() { return handle() !== ''; },
                                children: () => h('p', { class: 'mb-3 text-ui-sm text-muted' },
                                    () => locale.t('shop.buyingFor', { handle: handle() })
                                )
                            }),
                            Show({
                                get when() { return packsOff(); },
                                children: () => h('p', { class: 'mb-3 rounded-tile border border-line bg-sunk p-3 text-ui-sm text-muted' },
                                    () => locale.t('shop.packsNote')
                                )
                            }),
                            h('div', { class: 'grid grid-cols-2 gap-3 @xl:grid-cols-4' },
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
                                            get disabled() { return !storeOpen() || busyBuyingCoins(); },
                                            get loading() { return buyingCoins()?.sku === pack().sku && busyBuyingCoins(); },
                                            onClick: () => void coins.buyPack(pack().sku),
                                            children: () => locale.t('coins.title')
                                        })
                                    )
                                })
                            )
                        ),
                        h('section',
                            {
                                class: 'hero-surface overflow-hidden rounded-hero',
                                'aria-labelledby': 'shop-featured',
                                'data-featured': () => featured()
                            },
                            h('div',
                                {
                                    class: 'grid gap-5 p-5 @xl:grid-cols-[minmax(0,1fr)_minmax(0,15rem)] @xl:items-center @xl:p-7'
                                },
                                h('div', { class: 'flex min-w-0 flex-col gap-3' },
                                    h('p', { class: 'text-ui-sm font-semibold text-gold' },
                                        () => locale.t('shop.featured')
                                    ),
                                    h('div', { class: 'flex min-w-0 items-center gap-3' },
                                        h('img',
                                            {
                                                alt: '',
                                                width: '56',
                                                height: '56',
                                                decoding: 'async',
                                                class: 'h-12 w-12 shrink-0 @xl:h-14 @xl:w-14',
                                                src: () => `/sigils/${ featured() }.svg`,
                                                'data-sigil': () => featured()
                                            }
                                        ),
                                        h('h2',
                                            { id: 'shop-featured', class: 'title min-w-0 text-ui-3xl @xl:text-ui-4xl' },
                                            () => featuredName()
                                        )
                                    ),
                                    h('p', { class: 'max-w-[48ch] text-ui-md text-muted' }, () => blurb())
                                ),
                                h('div', { class: 'w-full max-w-[15rem] justify-self-center @xl:justify-self-end' },
                                    LookCard({
                                        get item() { return `bundle.${ featured() }`; },
                                        onOpen: (item) => void see(item)
                                    })
                                )
                            )
                        ),
                        FilterBar({
                            get items() { return filters(); },
                            get value() { return filter(); },
                            get label() { return locale.t('shop.title'); },
                            look: 'card',
                            onChange: (id) => address.write({ for: id === 'all' ? '' : id })
                        }),
                        Show({
                            get when() { return selling(); },
                            children: () => h('section', { 'aria-labelledby': 'shop-sale' },
                                SectionHeading({
                                    id: 'shop-sale',
                                    get title() { return locale.t('shop.section.sale'); }
                                }),
                                lookRow(() => locale.t('shop.section.sale'), onSale)
                            )
                        }),
                        Show({
                            get when() { return showBundles(); },
                            children: () => h('section', { 'aria-labelledby': 'shop-bundles' },
                                SectionHeading({
                                    id: 'shop-bundles',
                                    get title() { return locale.t('shop.section.bundles'); }
                                }),
                                lookRow(() => locale.t('shop.section.bundles'), () => BUNDLES.map((bundle) => bundle.id))
                            )
                        }),
                        For({
                            get each() { return kinds(); },
                            key: (kind) => kind,
                            children: (kind) => h('section', { 'aria-labelledby': () => `shop-${ kind() }`, 'data-kind': () => kind() },
                                SectionHeading({
                                    get id() { return `shop-${ kind() }`; },
                                    get title() { return locale.t(`shop.kinds.${ kind() }`); }
                                }),
                                lookRow(() => locale.t(`shop.kinds.${ kind() }`), () => looksOf(kind()).map((look) => look.id))
                            )
                        })
                    )
                })
            ]
        });
    });
}
