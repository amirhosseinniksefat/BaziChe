import { createResource, createSignal, createStore, untrack, type Getter } from 'azerothjs';

import {
    ApiError,
    client,
    type CoinBalance,
    type CoinDaily,
    type CoinHistory,
    type CoinOffer,
    type CoinOrderView,
    type CoinPreview
} from '../../../shared/api/api.ts';
import { isCoinRefusal } from '../../../../../backend/src/api/coins/coins.contract.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { forget, recallJson, rememberJson } from '../../../shared/lib/storage.ts';
import { whyFailed } from '../../../shared/lib/failure.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useRealtime } from '../../../shared/api/realtime.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { bazaarAvailable, nativeStore, playAvailable, storeBilling, type NativeStore } from '../lib/store-billing.ts';

/** How often an order on its way is asked about, and for how long: a store's credit lands in seconds. */
const FOLLOW_MS = 5_000;

const FOLLOW_TIMES = 60;

/** A native purchase the app opened but has not seen credited yet, kept across a restart. */
const PENDING_KEY = 'coins.pending-native';

interface PendingOrder
{
    order: string;
    sku: string;
    store: 'bazaar' | 'googleplay';
}

const isPending = (value: unknown): value is PendingOrder[] => Array.isArray(value)
    && value.every((one) => typeof one === 'object' && one !== null
        && typeof Reflect.get(one, 'order') === 'string'
        && typeof Reflect.get(one, 'sku') === 'string'
        && (Reflect.get(one, 'store') === 'bazaar' || Reflect.get(one, 'store') === 'googleplay'));

const pendingOrders = () => recallJson(PENDING_KEY, isPending) ?? [];

const keepPending = (list: PendingOrder[]) =>
{
    if (list.length === 0)
    {
        forget(PENDING_KEY);
        return;
    }

    rememberJson(PENDING_KEY, list);
};

const trackPending = (one: PendingOrder) => keepPending([...pendingOrders().filter((held) => held.order !== one.order), one]);

const dropPending = (order: string) => keepPending(pendingOrders().filter((held) => held.order !== order));

export type CoinBuyStep = 'preparing' | 'paying' | 'verifying' | 'done' | 'failed';

export interface CoinBuying
{
    sku: string;
    step: CoinBuyStep;
    order: CoinOrderView | null;
    said: MessageKey | null;
}

export type CoinHistoryEntry = CoinHistory['entries'][number];

export interface CoinsApi
{
    offer: Getter<CoinOffer | null>;
    offerLoading: Getter<boolean>;
    offerFailed: Getter<boolean>;
    error: Getter<unknown>;
    balance: Getter<CoinBalance | null>;
    balanceLoading: Getter<boolean>;
    claimed: Getter<CoinDaily | null>;
    history: Getter<readonly CoinHistoryEntry[]>;
    historyLoading: Getter<boolean>;
    hasOlder: Getter<boolean>;
    older(): Promise<void>;
    buying: Getter<CoinBuying | null>;
    order: Getter<CoinOrderView | null>;
    orderLost: Getter<boolean>;
    deviceStore: Getter<NativeStore | null>;

    /** Whether the store on this device is set up on the server, so a pack can be bought here. True while the offer has not been read yet. */
    storeOpen: Getter<boolean>;

    buyPack(sku: string, code?: string): Promise<void>;
    /** What a code does to a pack, before anything is bought and no use taken. */
    previewPack(sku: string, code: string): Promise<CoinPreview>;
    claimDaily(): Promise<boolean>;
    follow(id: string): void;
    recover(): Promise<void>;
    want(what: 'history'): void;
    listen(): () => void;
    refresh(): Promise<void>;
    reset(): void;
}

/** What a refused coins request is said as: the coins' own word, or what went wrong on the way. */
export function whyCoins(error: unknown, otherwise: MessageKey = 'common.actionFailed'): MessageKey
{
    if (!(error instanceof ApiError))
    {
        return whyFailed(error, otherwise);
    }

    return isCoinRefusal(error.code) ? `coins.refused.${ error.code }` : whyFailed(error, otherwise);
}

export const useCoins = createStore((): CoinsApi =>
{
    const account = useAccount();

    const reader = () => account.user()?.id ?? null;

    const [wanted, setWanted] = createSignal<readonly string[]>([]);

    const wants = (what: string) => () => (wanted().includes(what) ? reader() : null);

    const offer = createResource(reader, () => client.coins.offer(), { name: 'coins.offer' });

    const balance = createResource(reader, () => client.coins.balance(), { name: 'coins.balance' });

    const firstHistory = createResource(wants('history'), () => client.coins.history({ query: {} }), { name: 'coins.history' });

    const [olderPages, setOlderPages] = createSignal<readonly CoinHistoryEntry[]>([]);

    /** Where the next older page starts: the first page's own cursor until an older page has been read. */
    const [olderCursor, setOlderCursor] = createSignal<string | null | undefined>(undefined);

    const nextCursor = () =>
    {
        const after = olderCursor();

        return after === undefined ? firstHistory.data()?.cursor ?? null : after;
    };

    const [claimed, setClaimed] = createSignal<CoinDaily | null>(null);

    const [buying, setBuying] = createSignal<CoinBuying | null>(null);

    const [order, setOrder] = createSignal<CoinOrderView | null>(null);

    const [orderLost, setOrderLost] = createSignal(false);

    const [deviceStore, setDeviceStore] = createSignal<NativeStore | null>(null);

    let age = 0;

    let holds = 0;

    let unring: (() => void) | null = null;

    let inFlight: Promise<void> | null = null;

    let claiming = false;

    let recovering = false;

    let followedId = '';

    let waits: (() => void)[] = [];

    const quiet = () =>
    {
        unring?.();
        unring = null;
        holds = 0;
    };

    const later = (ms: number, run: () => void) =>
    {
        const cancel = runtime().clock.after(ms, () =>
        {
            waits = waits.filter((one) => one !== cancel);
            run();
        });

        waits.push(cancel);

        return cancel;
    };

    const verify = async (id: string, purchaseToken: string, store: 'bazaar' | 'googleplay'): Promise<CoinOrderView | null> =>
    {
        try
        {
            return store === 'bazaar'
                ? await client.coins.verifyBazaar({ input: { order: id, purchaseToken } })
                : await client.coins.verifyGooglePlay({ input: { order: id, purchaseToken } });
        }
        catch
        {
            return null;
        }
    };

    /** Asks about an order until it is credited or failed, or five minutes pass. */
    const look = (id: string, asked: number) =>
    {
        if (id !== followedId)
        {
            return;
        }

        void client.coins.order({ params: { id } }).then((view) => view, () => null).then((view) =>
        {
            if (id !== followedId)
            {
                return;
            }

            if (view === null)
            {
                if (asked >= 3)
                {
                    setOrderLost.set(true);
                    return;
                }

                later(FOLLOW_MS, () => look(id, asked + 1));
                return;
            }

            setOrder.set(view);

            if (view.state === 'credited')
            {
                dropPending(id);
                void balance.refetch();

                const buyingNow = untrack(buying);

                if (buyingNow !== null && buyingNow.order?.id === id)
                {
                    setBuying({ ...buyingNow, step: 'done', order: view });
                }

                return;
            }

            if (view.state === 'failed')
            {
                dropPending(id);
                return;
            }

            if (asked < FOLLOW_TIMES)
            {
                later(FOLLOW_MS, () => look(id, asked + 1));
                return;
            }

            setOrderLost.set(true);
        });
    };

    /**
     * Which store a pack is bought through: the native store on this device first, Myket's web
     * checkout when there is none. A Play-installed app never gets the Myket web checkout — the
     * plugin's getStore() routing is what enforces that. Myket is the path that must work first:
     * on a Bazaar device where Bazaar is not set up on the server, the buy falls through to
     * Myket's web checkout instead of refusing — the native branch must not block it. A Play
     * device with Play unconfigured has nowhere to fall through to, so that one still refuses.
     */
    const pickStore = async (): Promise<'myket' | 'bazaar' | 'googleplay' | null> =>
    {
        const offered = offer.data() ?? null;

        if (await bazaarAvailable())
        {
            if (offered === null || offered.bazaar)
            {
                return 'bazaar';
            }

            return offered.myket ? 'myket' : null;
        }

        if (await playAvailable())
        {
            return offered === null || offered.googleplay ? 'googleplay' : null;
        }

        return offered === null || offered.myket ? 'myket' : null;
    };

    const run = async (sku: string, code?: string) =>
    {
        const era = age;
        const locale = useLocale();

        const set = (patch: Partial<CoinBuying>) =>
        {
            if (era === age)
            {
                setBuying((now) => (now === null ? null : { ...now, ...patch }));
            }
        };

        setBuying({ sku, step: 'preparing', order: null, said: null });

        const store = await pickStore();

        if (store === null)
        {
            set({ step: 'failed', said: 'coins.refused.coins-unavailable' });
            return;
        }

        let payment: Awaited<ReturnType<typeof client.coins.buy>>;

        try
        {
            payment = await client.coins.buy({ input: { sku, store, ...(code === undefined ? {} : { code }) } });
        }
        catch (error)
        {
            set({ step: 'failed', said: whyCoins(error) });
            return;
        }

        // Myket pays on the web: the browser leaves for Myket's page and comes back to /app/coins
        // with ?order=, where the order is followed until it settles. A free pack — a 100% code —
        // carries no payment page at all: the order is already credited, so it is done at once.
        if (store === 'myket')
        {
            if (payment.url === undefined)
            {
                const view = await client.coins.order({ params: { id: payment.order } }).then((one) => one, () => null);

                if (view !== null && view.state === 'credited')
                {
                    set({ step: 'done', order: view });
                    void balance.refetch();
                    useToasts().show({ kind: 'success', text: locale.t('coins.verify.credited', { amount: locale.n(view.coins + view.bonus) }) });
                    return;
                }

                set({ step: 'failed', said: 'coins.refused.coins-myket' });
                return;
            }

            set({ step: 'paying' });
            window.location.href = payment.url;
            return;
        }

        // Bazaar and Google Play pay natively: the order stays open on the server until this
        // device hands its purchase token back, so the pending row survives a restart.
        trackPending({ order: payment.order, sku, store });
        set({ step: 'paying' });

        const billing = storeBilling();

        if (billing === null)
        {
            set({ step: 'failed', said: store === 'bazaar' ? 'coins.refused.coins-bazaar' : 'coins.refused.coins-store' });
            return;
        }

        let purchase: Awaited<ReturnType<typeof billing.purchase>>;

        try
        {
            purchase = await billing.purchase({ productId: sku, payload: `order=${ payment.order }` });
        }
        catch
        {
            // The buyer cancelled, or the store said no: the order stays open on the server and
            // no token exists to verify, so the pending row is dropped.
            dropPending(payment.order);
            set({ step: 'failed', said: store === 'bazaar' ? 'coins.refused.coins-bazaar' : 'coins.refused.coins-store' });
            return;
        }

        set({ step: 'verifying' });

        const view = await verify(payment.order, purchase.purchaseToken, store);

        if (view === null)
        {
            set({ step: 'failed', said: 'coins.verify.failed' });
            return;
        }

        if (view.state === 'credited')
        {
            dropPending(payment.order);
            set({ step: 'done', order: view });
            void balance.refetch();
            useToasts().show({ kind: 'success', text: locale.t('coins.verify.credited', { amount: locale.n(view.coins + view.bonus) }) });
            return;
        }

        if (view.state === 'failed')
        {
            dropPending(payment.order);
            set({ step: 'failed', order: view, said: 'coins.order.failed' });
            return;
        }

        // Paid, but the credit has not landed: follow the order until it settles.
        set({ order: view });
        followedId = view.id;
        setOrder.set(view);
        look(view.id, 0);
    };

    return {
        offer: () => offer.data() ?? null,
        offerLoading: () => offer.loading(),
        offerFailed: () => offer.error() !== null,
        error: offer.error,
        balance: () => balance.data() ?? null,
        balanceLoading: () => balance.loading(),
        claimed,

        history: () => [...(firstHistory.data()?.entries ?? []), ...olderPages()],
        historyLoading: () => firstHistory.loading(),
        hasOlder: () => nextCursor() !== null,

        async older()
        {
            const cursor = untrack(nextCursor);

            if (cursor === null)
            {
                return;
            }

            const page = await client.coins.history({ query: { cursor } });

            setOlderPages((now) => [...now, ...page.entries]);
            setOlderCursor(page.cursor ?? null);
        },

        buying,

        order,

        orderLost,

        deviceStore,

        storeOpen: () =>
        {
            const offered = offer.data() ?? null;
            const device = deviceStore();

            if (offered === null || device === null)
            {
                return true;
            }

            // Mirrors pickStore: a Bazaar device can still buy through Myket's web checkout
            // when Bazaar is not set up, so the packs stay open for it; a Play device cannot.
            return device === 'bazaar'
                ? offered.bazaar || offered.myket
                : device === 'googleplay' ? offered.googleplay : offered.myket;
        },

        buyPack(sku, code?)
        {
            inFlight ??= run(sku, code).finally(() =>
            {
                inFlight = null;
            });

            return inFlight;
        },

        previewPack(sku, code)
        {
            return client.coins.preview({ input: { sku, code } });
        },

        async claimDaily()
        {
            if (claiming)
            {
                return false;
            }

            claiming = true;

            try
            {
                const done = await client.coins.daily();

                setClaimed.set(done);
                await balance.refetch();

                return true;
            }
            catch (error)
            {
                useToasts().show({ kind: 'warning', text: useLocale().t(whyCoins(error, 'coins.error.failed')), dedupe: 'coins-daily' });
                return false;
            }
            finally
            {
                claiming = false;
            }
        },

        follow(id)
        {
            if (id === followedId)
            {
                return;
            }

            followedId = id;
            setOrderLost.set(false);
            setOrder.set(null);
            look(id, 0);
        },

        /**
         * A purchase paid but never verified — the app died between the payment and the verify
         * call — is found here and sent to the matching verify route, so it is never lost. The
         * purchase itself carries no store tag, so the route is chosen by the device's own
         * store, and the order it names is the one this store opened, read back from the
         * pending rows it kept.
         */
        async recover()
        {
            if (recovering)
            {
                return;
            }

            recovering = true;

            try
            {
                const billing = storeBilling();

                if (billing === null)
                {
                    return;
                }

                const store = await nativeStore();

                if (store === 'none')
                {
                    return;
                }

                const held = pendingOrders().filter((one) => one.store === store);

                if (held.length === 0)
                {
                    return;
                }

                let found: Awaited<ReturnType<typeof billing.queryPurchases>>;

                try
                {
                    found = await billing.queryPurchases();
                }
                catch
                {
                    return;
                }

                const locale = useLocale();

                for (const one of held)
                {
                    const view = await client.coins.order({ params: { id: one.order } }).then((read) => read, () => null);

                    if (view !== null && (view.state === 'credited' || view.state === 'failed'))
                    {
                        dropPending(one.order);

                        if (view.state === 'credited')
                        {
                            void balance.refetch();
                        }

                        continue;
                    }

                    const purchase = found.purchases.find((item) => item.productId === one.sku);

                    if (purchase === undefined)
                    {
                        continue;
                    }

                    const verified = await verify(one.order, purchase.purchaseToken, store);

                    if (verified !== null && verified.state === 'credited')
                    {
                        dropPending(one.order);
                        void balance.refetch();
                        useToasts().show({ kind: 'success', text: locale.t('coins.verify.credited', { amount: locale.n(verified.coins + verified.bonus) }) });
                    }
                }
            }
            finally
            {
                recovering = false;
            }
        },

        want(what)
        {
            setWanted((now) => (now.includes(what) ? now : [...now, what]));
        },

        listen()
        {
            holds += 1;

            if (unring === null && untrack(() => offer.data()) !== undefined && !untrack(() => offer.loading()))
            {
                void offer.refetch();
                void balance.refetch();
            }

            void nativeStore().then((store) => setDeviceStore.set(store)).catch(() => undefined);

            unring ??= useRealtime().onNudge((scope, id) =>
            {
                if (scope === 'me' && (id === undefined || id === 'coins') && untrack(() => account.user()) !== null)
                {
                    void balance.refetch();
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
            await Promise.all([offer.refetch(), balance.refetch()]);
        },

        reset()
        {
            age += 1;

            for (const cancel of waits)
            {
                cancel();
            }

            waits = [];
            followedId = '';
            recovering = false;
            claiming = false;
            inFlight = null;
            quiet();
            setBuying(null);
            setOrder(null);
            setOrderLost.set(false);
            setClaimed.set(null);
            setDeviceStore.set(null);
            setOlderPages([]);
            setOlderCursor(undefined);
            setWanted([]);
        }
    };
});
