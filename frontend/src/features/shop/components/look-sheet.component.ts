import { untrack, createSignal, createMemo, onMount, createEffect, h, Show, For, componentScope } from 'azerothjs';

import { bundleOf, lookOf, PROFILE_SLOTS, type ShopSlot } from '../../../../../backend/src/contract.ts';
import { NURA_PURCHASE_URL } from '../../wallet/data/chain.ts';
import { GAMES } from '../../../shared/data/games.ts';
import { burstOver } from '../../../engine/looks/equip.ts';
import { createVoices, type SoundHandle } from '../../../engine/core/sound.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { explorerTx, nuraOf } from '../../wallet/lib/nura.ts';
import { bundleSaving, collectionName, gameOfSlot, itemName, slotsFor } from '../lib/shop.ts';
import { shortAddress } from '../../wallet/lib/wallet.ts';
import { namesOf, narrowed } from '../../../shared/lib/search.service.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { useShop } from '../stores/shop.store.ts';
import { useSocial } from '../../social/stores/social.store.ts';
import Avatar from '../../../shared/ui/avatar.ts';
import Badge from '../../../shared/ui/badge.ts';
import Button from '../../../shared/ui/button.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import SearchInput from '../../../shared/ui/search-input.ts';
import Spinner from '../../../shared/ui/spinner.ts';

const TIER_TONE = { common: 'neutral', rare: 'accent', epic: 'epic', legendary: 'gold' } as const;

export default function LookSheet(props: OverlayProps & { item: string })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const shop = useShop();
        const social = useSocial();
        const people = usePeople();
        const settings = useSettings();

        let preview: HTMLElement | null = null;

        let voices: SoundHandle | null = null;
        const [giving, setGiving] = createSignal(false);
        const [query, setQuery] = createSignal('');
        const look = createMemo(() => lookOf(props.item) ?? null);
        const bundle = createMemo(() => bundleOf(props.item) ?? null);
        const bundled = createMemo(() => bundle() !== null);
        const name = createMemo(() => itemName(props.item, locale));
        const collectionId = createMemo(() => look()?.collection ?? bundle()?.collection ?? 'glow');
        const collection = createMemo(() => collectionName(collectionId(), locale));
        const tier = createMemo(() => look()?.tier ?? null);
        const mythic = createMemo(() => tier() === 'mythic');
        const ranked = createMemo(() => tier() !== null && !mythic());
        const tierWord = createMemo(() =>
        {
            const tierNow = tier();
            return tierNow === null ? '' : locale.t(`shop.tier.${ tierNow }`);
        });
        const tierTone = createMemo(() =>
        {
            const tierNow = tier();
            return tierNow === null || tierNow === 'mythic' ? 'neutral' : TIER_TONE[tierNow];
        });
        const where = createMemo(() =>
        {
            const lookNow = look();
            return lookNow === null ? '' : locale.t(`shop.where.${ lookNow.kind }`);
        });
        const held = createMemo(() => shop.state());
        const may = createMemo(() => held()?.may ?? null);
        const free = createMemo(() => held()?.free === true);
        const shut = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && !heldNow.open && !free();
        });
        const asked = createMemo(() => shop.priceFor(props.item));
        const owned = createMemo(() => shop.owns(props.item));
        const price = createMemo(() =>
        {
            const askedNow = asked();
            return askedNow === null ? '' : locale.n(nuraOf(askedNow.price), { maximumFractionDigits: 4 });
        });
        const was = createMemo(() =>
        {
            const askedNow = asked();
            return askedNow?.was === undefined ? '' : locale.n(nuraOf(askedNow.was), { maximumFractionDigits: 4 });
        });
        const sale = createMemo(() =>
        {
            const askedNow = asked();
            return askedNow?.until === undefined
                ? ''
                : locale.t(
                    'shop.sale.until',
                    { date: locale.date(Date.parse(askedNow.until), { dateStyle: 'medium', timeStyle: 'short' }) }
                );
        });
        const onSale = createMemo(() => was() !== '');
        const count = createMemo(() => bundle()?.looks.length ?? 0);
        const holds = createMemo(() => locale.plural('shop.bundle.holds', count()));
        const saves = createMemo(() => locale.t('shop.bundle.saves', { percent: locale.n(bundleSaving(held(), props.item), { style: 'percent', maximumFractionDigits: 0 }) }));
        const lacking = createMemo(() =>
        {
            const bundleNow = bundle();
            return bundleNow === null ? 0 : bundleNow.looks.filter((one) => !shop.owns(one)).length;
        });
        const partly = createMemo(() =>
        {
            const lackingNow = lacking();
            return bundled() && lackingNow > 0 && lackingNow < count();
        });
        const lackingWords = createMemo(() => locale.plural('shop.bundle.left', lacking()));
        const slots = createMemo(() =>
        {
            const lookNow = look();
            return lookNow === null ? [] : slotsFor(lookNow.kind);
        });
        const atTable = createMemo(() => slots().some((slot) => !(PROFILE_SLOTS as readonly ShopSlot[]).includes(slot)));
        const buying = createMemo(() => shop.buying());
        const mine = createMemo(() =>
        {
            const buyingNow = buying();
            return buyingNow !== null && buyingNow.item === props.item;
        });
        const step = createMemo(() => mine() ? buying()!.step : null);
        const working = createMemo(() =>
        {
            const stepNow = step();
            return stepNow === 'preparing' || stepNow === 'wallet' || stepNow === 'chain';
        });
        const finished = createMemo(() => step() === 'done');
        const failed = createMemo(() => step() === 'failed');
        const elsewhere = createMemo(() =>
        {
            const buyingNow = buying();
            return buyingNow !== null && !mine() && (buyingNow.step === 'preparing' || buyingNow.step === 'wallet' || buyingNow.step === 'chain');
        });
        const open = createMemo(() => may() !== null);
        const refusedWallet = createMemo(() => may() === 'shop-wallet');
        const refusedMinor = createMemo(() => may() === 'shop-minor');
        const buyable = createMemo(() => may() === 'yes' && !shut() && !owned() && asked() !== null && !working() && !elsewhere());
        const givable = createMemo(() => may() === 'yes' && held()?.open === true && asked() !== null && !working() && !elsewhere() && !finished());
        const priced = createMemo(() => (buyable() || shut()) && !owned() && asked() !== null);
        const usable = createMemo(() => open() && owned() && !bundled() && !working());
        const wholly = createMemo(() => bundled() && owned());
        const quoted = createMemo(() => mine() ? buying()!.order?.price ?? null : null);
        const paying = createMemo(() =>
        {
            const quotedNow = quoted();
            return quotedNow === null ? price() : locale.n(nuraOf(quotedNow), { maximumFractionDigits: 4 });
        });
        const stepWords = createMemo(() => { const stepNow = step(); return stepNow === 'wallet'
            ? locale.t('shop.step.wallet', { price: paying(), address: shortAddress(buying()?.from ?? '') })
            : locale.t(stepNow === 'chain' ? 'shop.step.chain' : 'shop.step.preparing'); });
        const link = createMemo(() =>
        {
            const buyingNow = buying();
            return buyingNow?.hash === null || buyingNow?.hash === undefined || buyingNow.chainId === null
                ? null
                : explorerTx(buyingNow.chainId, buyingNow.hash);
        });
        const linked = createMemo(() => mine() && link() !== null);
        const recipient = createMemo(() => buying()?.for ?? null);
        const doneWords = createMemo(() => { const recipientNow = recipient(); return recipientNow !== null
            ? locale.t('shop.step.sent', { name: people.byHandle(recipientNow)?.displayName ?? recipientNow })
            : locale.t(buying()?.said === 'shop.step.nothing' ? 'shop.step.nothing' : 'shop.step.mine'); });
        const short = createMemo(() => mine() ? buying()!.short : null);
        const shortWords = createMemo(() => { const shortNow = short(); return shortNow === null
            ? ''
            : shortNow.held === null
                ? locale.t('shop.shortPlain')
                : locale.t('shop.short', { price: locale.n(nuraOf(shortNow.price), { maximumFractionDigits: 4 }), held: locale.n(nuraOf(shortNow.held), { maximumFractionDigits: 4 }) }); });
        const isShort = createMemo(() => short() !== null);
        const failWords = createMemo(() => locale.t(buying()?.said ?? 'common.actionFailed'));
        const plainFail = createMemo(() => failed() && !isShort());
        const friends = createMemo(() => narrowed(social.friends(), query(), (handle) => namesOf({ displayName: people.byHandle(handle)?.displayName ?? handle, handle })));
        const lonely = createMemo(() => social.friends().length === 0);
        const nobody = createMemo(() => !lonely() && friends().length === 0);
        const listed = createMemo(() => friends().length > 0);
        onMount(() => {
            const unwatch = shop.watch(props.item);
            voices = createVoices(untrack(() => settings.settings().sound));

            return () =>
            {
                unwatch();
                shop.forget();
                voices?.dispose();
                voices = null;
            };
        });
        createEffect(() => {
            const on = settings.settings().sound;

            untrack(() => voices?.setEnabled(on));
        });
        const buy = () =>
        {
            void shop.buy(props.item);
        };

        const send = (handle: string) =>
        {
            setGiving.set(false);
            setQuery.set('');
            void shop.buy(props.item, handle);
        };

        const useAt = (slot: ShopSlot) =>
        {
            if (preview !== null && shop.chosen(slot) !== props.item)
            {
                burstOver(preview, props.item, voices);
            }
            void shop.choose(slot, props.item);
        };

        const slotWords = (slot: ShopSlot, chosen: boolean) =>
        {
            const game = GAMES.find((one) => one.id === gameOfSlot(slot));

            if (slots().length === 1 || game === undefined)
            {
                return locale.t(chosen ? 'shop.inUse' : 'shop.use');
            }

            return locale.t(chosen ? 'shop.inUseAt' : 'shop.useAt', { game: locale.t(game.nameKey) });
        };

        return h('div', { class: '@container flex max-h-[inherit] min-h-0 flex-col', 'data-look-sheet': () => props.item },
            h('header', { class: 'flex items-start justify-between gap-3 px-5 pb-2 pt-4' },
                h('div', { class: 'min-w-0' },
                    h('h2', { class: 'title text-ui-xl text-text' },
                        () =>
                        {
                            const nameNow = name();
                            return giving() ? locale.t('shop.gift.title', { look: nameNow }) : nameNow;
                        }
                    )
                ),
                Show({
                    get when() { return giving(); },
                    children: () => IconButton({
                        icon: 'back',
                        get label() { return locale.t('app.nav.back'); },
                        variant: 'ghost',
                        class: 'icon-flip',
                        onClick: () => setGiving.set(false)
                    })
                }),
                IconButton({
                    icon: 'close',
                    get label() { return locale.t('common.close'); },
                    variant: 'secondary',
                    onClick: () => props.close()
                })
            ),
            Show({
                get when() { return giving(); },
                children: () => h('div', { class: 'flex min-h-0 flex-col' },
                    h('div', { class: 'px-5 pb-3' },
                        SearchInput({
                            get value() { return query(); },
                            onInput: (value) => setQuery.set(value),
                            get placeholder() { return locale.t('shop.gift.search'); },
                            get label() { return locale.t('shop.gift.search'); },
                            autofocus: true
                        })
                    ),
                    h('div', { class: 'min-block-0 overflow-y-auto overscroll-contain px-3 pb-4 [touch-action:pan-y]' },
                        Show({
                            get when() { return lonely(); },
                            children: () => h('p', { class: 'px-2 pb-2 text-ui-sm text-muted' },
                                () => locale.t('shop.gift.none')
                            )
                        }),
                        Show({
                            get when() { return nobody(); },
                            children: () => h('p', { class: 'px-2 pb-2 text-ui-sm text-muted' },
                                () => locale.t('shop.gift.nobody')
                            )
                        }),
                        Show({
                            get when() { return listed(); },
                            children: () => h('ul', { class: 'flex flex-col gap-0.5', 'data-gift-friends': true },
                                For({
                                    get each() { return friends(); },
                                    key: (handle) => handle,
                                    children: (handle) => h('li', { class: 'flex min-h-14 items-center gap-3 rounded-tile px-2 py-2' },
                                        Avatar({ get person() { return people.byHandle(handle()); }, size: 'md' }),
                                        h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                            h('span',
                                                { class: 'truncate text-ui-base font-semibold text-text', dir: 'auto' },
                                                () =>
                                                {
                                                    const handleNow = handle();
                                                    return people.byHandle(handleNow)?.displayName ?? handleNow;
                                                }
                                            ),
                                            h('span', { class: 'truncate text-ui-xs text-muted', dir: 'ltr' },
                                                '@',
                                                () => handle()
                                            )
                                        ),
                                        Button({
                                            variant: 'primary',
                                            size: 'sm',
                                            leading: 'gift',
                                            class: 'shrink-0 whitespace-nowrap',
                                            get label()
                                            {
                                                const handleNow = handle();
                                                return locale.t(
                                                    'shop.gift.pick',
                                                    { name: people.byHandle(handleNow)?.displayName ?? handleNow }
                                                );
                                            },
                                            onClick: () => send(handle()),
                                            children: () => locale.t('shop.gift.send')
                                        })
                                    )
                                })
                            )
                        })
                    )
                )
            }),
            Show({
                get when() { return !giving(); },
                children: () => h('div', { class: 'min-block-0 overflow-y-auto overscroll-contain px-5 pb-5 [touch-action:pan-y]' },
                    h('div', { class: 'grid gap-5 @xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @xl:items-start' },
                        h('img',
                            {
                                alt: '',
                                width: '320',
                                height: '240',
                                decoding: 'async',
                                class: 'look-large block aspect-[4/3] w-full rounded-hero border border-line',
                                src: () => `/looks/${ props.item }.svg`,
                                'data-tier': () => look()?.tier ?? 'bundle',
                                ref: (element: HTMLImageElement) => preview = element
                            }
                        ),
                        h('div', { class: 'flex min-w-0 flex-col gap-4' },
                            h('p', { class: 'flex flex-wrap items-center gap-2 text-ui-sm text-muted' },
                                h('img',
                                    {
                                        alt: '',
                                        width: '20',
                                        height: '20',
                                        decoding: 'async',
                                        class: 'h-5 w-5 shrink-0',
                                        src: () => `/sigils/${ collectionId() }.svg`,
                                        'data-sigil': () => collectionId()
                                    }
                                ),
                                h('span', {}, () => collection()),
                                Show({
                                    get when() { return ranked(); },
                                    children: () => Badge({ get text() { return tierWord(); }, get tone() { return tierTone(); }, size: 'sm' })
                                }),
                                Show({
                                    get when() { return mythic(); },
                                    children: () => h('span',
                                        {
                                            class: 'tier-mythic inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-ui-2xs font-bold leading-none'
                                        },
                                        () => tierWord()
                                    )
                                })
                            ),
                            Show({
                                get when() { return !bundled(); },
                                children: () => h('div', { class: 'flex flex-col gap-1.5' },
                                    h('p', { class: 'text-ui-base text-text' }, () => where()),
                                    h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('shop.where.everyone'))
                                )
                            }),
                            Show({
                                get when() { return bundled(); },
                                children: () => h('div', { class: 'flex flex-col gap-1.5' },
                                    h('p', { class: 'text-ui-base text-text' }, () => holds()),
                                    h('p', { class: 'text-ui-sm font-semibold text-live' }, () => saves()),
                                    Show({
                                        get when() { return partly(); },
                                        children: () => h('p', { class: 'text-ui-sm text-muted' }, () => lackingWords())
                                    })
                                )
                            }),
                            Show({
                                get when() { return priced(); },
                                children: () => h('div', { class: 'flex flex-wrap items-baseline gap-x-2 gap-y-1' },
                                    h('span', { class: 'text-ui-2xl font-bold text-text' },
                                        h('span', { class: 'tally' }, () => price()),
                                        ' ', () => locale.plural('wallet.unit', nuraOf(asked()?.price ?? '0'))
                                    ),
                                    Show({
                                        get when() { return onSale(); },
                                        children: () => [
                                            h('s', { class: 'text-ui-sm text-faint' },
                                                h('span', { class: 'tally' }, () => was()),
                                                ' ', () => locale.plural('wallet.unit', nuraOf(asked()?.was ?? '0'))
                                            ),
                                            h('span', { class: 'text-ui-xs text-gold' }, () => sale())
                                        ]
                                    })
                                )
                            }),
                            Show({
                                get when() { return wholly(); },
                                children: () => h('p', { class: 'flex items-center gap-2 text-ui-sm font-semibold text-live' },
                                    Icon({ name: 'selected', get size() { return 15; } }),
                                    () => locale.t('shop.owned')
                                )
                            }),
                            Show({
                                get when() { return refusedWallet(); },
                                children: () => h('p', { class: 'rounded-tile border border-line bg-sunk p-3 text-ui-sm text-muted' },
                                    () => locale.t('shop.may.wallet')
                                )
                            }),
                            Show({
                                get when() { return refusedMinor(); },
                                children: () => h('p', { class: 'rounded-tile border border-line bg-sunk p-3 text-ui-sm text-muted' },
                                    () => locale.t('shop.may.minor')
                                )
                            }),
                            Show({
                                get when() { return elsewhere(); },
                                children: () => h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('shop.busy'))
                            }),
                            Show({
                                get when() { return working(); },
                                children: () => h('div',
                                    {
                                        role: 'status',
                                        class: 'flex items-start gap-3 rounded-tile border border-line bg-sunk p-3',
                                        'data-buy-step': () => step() ?? ''
                                    },
                                    Spinner({ get size() { return 16; } }),
                                    h('div', { class: 'flex min-w-0 flex-col gap-1' },
                                        h('p', { class: 'text-ui-sm text-text' }, () => stepWords()),
                                        Show({
                                            get when() { return linked(); },
                                            children: () => h('a',
                                                {
                                                    target: '_blank',
                                                    rel: 'noopener noreferrer',
                                                    class: 'text-ui-sm font-semibold text-accent underline-offset-2 hover:underline',
                                                    href: () => link() ?? ''
                                                },
                                                () => locale.t('shop.step.transaction')
                                            )
                                        })
                                    )
                                )
                            }),
                            Show({
                                get when() { return finished(); },
                                children: () => h('div',
                                    {
                                        role: 'status',
                                        class: 'flex items-start gap-3 rounded-tile border border-live/40 bg-live/10 p-3',
                                        'data-buy-step': 'done'
                                    },
                                    Icon({
                                        name: 'check-circle',
                                        get size() { return 18; },
                                        class: 'shrink-0 text-live'
                                    }),
                                    h('div', { class: 'flex min-w-0 flex-col gap-1' },
                                        h('p', { class: 'text-ui-sm font-semibold text-text' }, () => doneWords()),
                                        Show({
                                            get when() { return linked(); },
                                            children: () => h('a',
                                                {
                                                    target: '_blank',
                                                    rel: 'noopener noreferrer',
                                                    class: 'text-ui-sm font-semibold text-accent underline-offset-2 hover:underline',
                                                    href: () => link() ?? ''
                                                },
                                                () => locale.t('shop.step.transaction')
                                            )
                                        })
                                    )
                                )
                            }),
                            Show({
                                get when() { return failed(); },
                                children: () => h('div',
                                    {
                                        role: 'alert',
                                        class: 'flex flex-col gap-2 rounded-tile border border-gold/40 bg-gold/10 p-3',
                                        'data-buy-step': 'failed'
                                    },
                                    Show({
                                        get when() { return plainFail(); },
                                        children: () => h('p', { class: 'text-ui-sm text-text' }, () => failWords())
                                    }),
                                    Show({
                                        get when() { return isShort(); },
                                        children: () => [
                                            h('p', { class: 'text-ui-sm text-text' }, () => shortWords()),
                                            h('a',
                                                {
                                                    target: '_blank',
                                                    rel: 'noopener noreferrer',
                                                    class: 'inline-flex min-h-11 items-center self-start text-ui-sm font-semibold text-accent underline-offset-2 hover:underline',
                                                    href: NURA_PURCHASE_URL
                                                },
                                                () => locale.t('shop.getNura')
                                            )
                                        ]
                                    })
                                )
                            }),
                            Show({
                                get when() { return usable(); },
                                children: () => [
                                    h('ul', { class: 'flex flex-wrap gap-2' },
                                        For({
                                            get each() { return slots(); },
                                            key: (slot) => slot,
                                            children: (slot) => h('li', {},
                                                Button({
                                                    get variant()
                                                    {
                                                        return shop.chosen(slot()) === props.item
                                                            ? 'secondary'
                                                            : 'primary';
                                                    },
                                                    get leading()
                                                    {
                                                        return shop.chosen(slot()) === props.item
                                                            ? 'selected'
                                                            : undefined;
                                                    },
                                                    get pressed() { return shop.chosen(slot()) === props.item; },
                                                    onClick: () => useAt(slot()),
                                                    children: () =>
                                                    {
                                                        const slotNow = slot();
                                                        return slotWords(slotNow, shop.chosen(slotNow) === props.item);
                                                    }
                                                })
                                            )
                                        })
                                    ),
                                    Show({
                                        get when() { return atTable(); },
                                        children: () => h('p', { class: 'text-ui-sm text-muted', 'data-next-game': true },
                                            () => locale.t('shop.useNext')
                                        )
                                    })
                                ]
                            }),
                            h('div', { class: 'flex flex-col gap-2' },
                                Show({
                                    get when() { return buyable(); },
                                    children: () => Button({
                                        variant: 'primary',
                                        size: 'lg',
                                        block: true,
                                        leading: 'coins',
                                        get onClick() { return buy; },
                                        children: () => free()
                                            ? locale.t('shop.free')
                                            : locale.t('shop.buy', { price: price() })
                                    })
                                }),
                                Show({
                                    get when() { return givable(); },
                                    children: () => Button({
                                        variant: 'outline',
                                        size: 'lg',
                                        block: true,
                                        leading: 'gift',
                                        onClick: () => setGiving.set(true),
                                        children: () => locale.t('shop.give')
                                    })
                                })
                            )
                        )
                    )
                )
            })
        );
    });
}
