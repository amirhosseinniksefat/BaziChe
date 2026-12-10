import { createResource, createSignal, createStore, untrack, type Getter } from 'azerothjs';

import {
    client,
    type ShopCollectionView,
    type ShopOrderView,
    type ShopState
} from '../../../shared/api/api.ts';
import { bundleOf, bundlePriceFor, type ShopSlot } from '../../../../../backend/src/contract.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { createGuesses } from '../../../shared/lib/guess.ts';
import { newestRead } from '../../../shared/lib/newest-read.ts';
import { itemName, priceOf, whyShop, type Price } from '../lib/shop.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useRealtime } from '../../../shared/api/realtime.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';

export type BuyStep = 'preparing' | 'done' | 'failed';

export interface Buying
{
    item: string;
    for: string | null;
    step: BuyStep;
    said: MessageKey | null;
}

export interface ShopApi
{
    state: Getter<ShopState | null>;
    loading: Getter<boolean>;
    failed: Getter<boolean>;
    error: Getter<unknown>;
    collection: Getter<ShopCollectionView | null>;
    collectionLoading: Getter<boolean>;
    collectionFailed: Getter<boolean>;
    collectionError: Getter<unknown>;

    /** Whether the reader owns a look, or every look of a bundle. */
    owns(item: string): boolean;

    /** Whether a look is chosen anywhere. */
    inUse(item: string): boolean;

    /** What the reader would pay for an item now: a bundle priced down for the looks they own, as the server prices it. */
    priceFor(item: string): Price | null;
    chosen(slot: ShopSlot): string | null;
    choose(slot: ShopSlot, item: string | null): Promise<boolean>;
    buying: Getter<Buying | null>;
    buy(item: string, recipient?: string): Promise<void>;
    watch(item: string): () => void;
    forget(): void;
    orders: Getter<readonly ShopOrderView[]>;
    ordersLoading: Getter<boolean>;
    hasOlder: Getter<boolean>;
    older(): Promise<void>;
    want(what: 'orders'): void;
    listen(): () => void;
    refresh(): Promise<void>;
    reset(): void;
}

export const useShop = createStore((): ShopApi =>
{
    const account = useAccount();

    const reader = () => account.user()?.id ?? null;

    const [wanted, setWanted] = createSignal<readonly string[]>([]);

    const wants = (what: string) => () => (wanted().includes(what) ? reader() : null);

    const state = createResource(reader, () => client.shop.state(), { name: 'shop.state' });

    const held = createResource(reader, () => client.shop.collection(), { name: 'shop.collection' });

    const readHeld = newestRead(held);

    const firstOrders = createResource(wants('orders'), () => client.shop.orders({ query: {} }), { name: 'shop.orders' });

    const guesses = createGuesses<ShopCollectionView | null>();

    const [olderPages, setOlderPages] = createSignal<readonly ShopOrderView[]>([]);

    /** Where the next older page starts: the first page's own cursor until an older page has been read. */
    const [olderCursor, setOlderCursor] = createSignal<string | null | undefined>(undefined);

    const nextCursor = () =>
    {
        const after = olderCursor();

        return after === undefined ? firstOrders.data()?.cursor ?? null : after;
    };

    const [buying, setBuying] = createSignal<Buying | null>(null);

    let age = 0;

    let holds = 0;

    let unring: (() => void) | null = null;

    let inFlight: Promise<void> | null = null;

    let watched: string | null = null;

    const collection = () => guesses.over(held.data() ?? null);

    const owned = (look: string) => collection()?.owned.some((one) => one.item === look) === true;

    const priceNow = (item: string) =>
    {
        const asked = priceOf(state.data() ?? null, item);
        const bundle = bundleOf(item);

        if (asked === null || bundle === undefined)
        {
            return asked;
        }

        const looks = bundle.looks.map((look) => ({ price: priceOf(state.data() ?? null, look)?.price ?? 0, owned: owned(look) }));

        return { ...asked, price: bundlePriceFor(asked.price, looks) };
    };

    const readAgain = async () =>
    {
        await readHeld();

        const error = held.error();

        if (error !== null)
        {
            throw error;
        }
    };

    const mine = () =>
    {
        void readHeld().then(() =>
        {
            if (held.error() === null)
            {
                guesses.landed();
            }
        });

        if (untrack(wanted).includes('orders'))
        {
            setOlderPages([]);
            setOlderCursor(undefined);
            void firstOrders.refetch();
        }
    };

    const quiet = () =>
    {
        unring?.();
        unring = null;
        holds = 0;
    };

    /**
     * One POST buys a look or a bundle, for the reader or for a friend: the server takes the
     * Coins from the buyer's balance and answers `{given}`. There is no wallet to ask and no
     * chain to wait for, so there is nothing to settle afterwards.
     */
    const run = async (item: string, recipient: string | null) =>
    {
        const era = age;
        const locale = useLocale();

        const set = (patch: Partial<Buying>) =>
        {
            if (era === age)
            {
                setBuying((now) => (now === null ? null : { ...now, ...patch }));
            }
        };

        setBuying({ item, for: recipient, step: 'preparing', said: null });

        const arrived = () =>
        {
            mine();

            if (untrack(() => watched) !== item)
            {
                useToasts().show({ kind: 'success', text: recipient === null ? locale.t('shop.step.mineNamed', { look: itemName(item, locale) }) : locale.t('shop.step.sent', { name: recipient }) });
            }
        };

        let placed: Awaited<ReturnType<typeof client.shop.order>>;

        try
        {
            placed = await client.shop.order({ input: { item, ...(recipient === null ? {} : { for: recipient }) } });
        }
        catch (error)
        {
            set({ step: 'failed', said: whyShop(error) });
            return;
        }

        if ('given' in placed || 'order' in placed)
        {
            // A paid coin purchase answers with its order: the Coins were taken and the
            // look delivered on the server, so the order is the success, not a failure.
            // (A retry after a lost answer returns the same paid order, which is also
            // a success — the buyer is never charged twice.)
            set({ step: 'done' });
            arrived();
            return;
        }

        // An answer in neither shape is not a purchase at all: fail instead of leaving
        // a half-paid order behind.
        set({ step: 'failed', said: 'shop.failure.other' });
    };

    return {
        state: () => state.data() ?? null,
        loading: () => state.loading(),
        failed: () => state.error() !== null,
        error: state.error,

        collection,

        collectionLoading: () => held.loading(),

        collectionFailed: () => held.error() !== null,

        collectionError: held.error,

        owns: (item) => (bundleOf(item)?.looks ?? [item]).every((look) => owned(look)),

        inUse: (item) => collection()?.chosen.some((one) => one.item === item) === true,

        priceFor: priceNow,

        chosen: (slot) => collection()?.chosen.find((one) => one.slot === slot)?.item ?? null,

        choose: (slot, item) => attempt(
            guesses.during(
                (now) => (now === null
                    ? now
                    : { ...now, chosen: [...now.chosen.filter((one) => one.slot !== slot), ...(item === null ? [] : [{ slot, item }])] }),
                () => client.shop.choose({ input: { slot, ...(item === null ? {} : { item }) } }),
                readAgain
            ),
            undefined,
            (error) => whyShop(error)
        ),

        buying,

        buy(item, recipient)
        {
            inFlight ??= run(item, recipient ?? null).finally(() =>
            {
                inFlight = null;
            });

            return inFlight;
        },

        watch(item)
        {
            watched = item;

            return () =>
            {
                if (watched === item)
                {
                    watched = null;
                }
            };
        },

        forget()
        {
            const now = untrack(buying);

            if (now !== null && (now.step === 'done' || now.step === 'failed'))
            {
                setBuying(null);
            }
        },

        orders: () => [...(firstOrders.data()?.orders ?? []), ...olderPages()],

        ordersLoading: () => firstOrders.loading(),

        hasOlder: () => nextCursor() !== null,

        async older()
        {
            const cursor = untrack(nextCursor);

            if (cursor === null)
            {
                return;
            }

            const page = await client.shop.orders({ query: { cursor } });

            setOlderPages((now) => [...now, ...page.orders]);
            setOlderCursor(page.cursor ?? null);
        },

        want(what)
        {
            setWanted((now) => (now.includes(what) ? now : [...now, what]));
        },

        listen()
        {
            holds += 1;

            if (unring === null && untrack(() => held.data()) !== undefined && !untrack(() => held.loading()))
            {
                void state.refetch();
                mine();
            }

            unring ??= useRealtime().onNudge((scope, id) =>
            {
                if (scope === 'me' && (id === undefined || id === 'shop') && untrack(() => account.user()) !== null)
                {
                    mine();
                }
            });

            let holding = true;

            return () =>
            {
                if (!holding)
                {
                    return;
                }

                holding = false;
                holds -= 1;

                if (holds === 0)
                {
                    quiet();
                }
            };
        },

        async refresh()
        {
            await Promise.all([state.refetch(), readHeld()]);
        },

        reset()
        {
            age += 1;
            inFlight = null;
            watched = null;
            quiet();
            guesses.clear();
            setBuying(null);
            setOlderPages([]);
            setOlderCursor(undefined);
            setWanted([]);
        }
    };
});
