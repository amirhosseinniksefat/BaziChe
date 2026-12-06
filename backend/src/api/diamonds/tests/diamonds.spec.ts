import { describe, expect, it } from 'vitest';
import type { Address, Hex } from 'viem';

import type { DiamondsChain } from '../../../core/chain/diamonds.ts';
import { createDiamonds, type DiamondsDeps } from '../diamonds.payments.ts';
import { bonusOf, DIAMOND_PACKS, packPrice, totalOf } from '../diamonds.policy.ts';
import type { DiamondService, KeptCredit } from '../diamonds.service.ts';
import type { DiamondOrder } from '../entities/diamond-order.entity.ts';

const ME = '00000000-0000-4000-8000-000000000001';
const WALLET = '0x00000000000000000000000000000000000000AB';
const AUTHORITY = 'A00000000000000000000000000000000001';
const TRACK = '15966442233311';
const UNIT = 10n ** 18n;

/** The order table, in memory, keeping the same rule the service does: a move happens only from the state it leaves. */
const fakeOrders = (wallet: string | null = WALLET) =>
{
    const rows = new Map<string, DiamondOrder>();
    let made = 0;

    const orders: DiamondService = {
        async open(buyerId, order)
        {
            made += 1;
            const id = `00000000-0000-4000-8000-${ String(made).padStart(12, '0') }`;
            rows.set(id, {
                id, buyerId, diamonds: order.diamonds, bonus: order.bonus, method: order.method, amount: order.amount.toString(),
                currency: order.currency, state: 'open', providerRef: null, buyerAddress: order.buyerAddress, paidRef: null, paidAt: null,
                txHash: null, txRaw: null, txNonce: null, creditedAt: null, failure: null, createdAt: new Date(0), updatedAt: new Date(0)
            } as DiamondOrder);
            return id;
        },
        async opened(id, ref) { rows.get(id)!.providerRef = ref; },
        async failed(id, why)
        {
            const row = rows.get(id)!;
            if (row.state !== 'open') { return false; }
            Object.assign(row, { state: 'failed', failure: why });
            return true;
        },
        async paid(id, ref)
        {
            const row = rows.get(id)!;
            if (row.state !== 'open' && !(row.state === 'failed' && row.failure === 'expired')) { return false; }
            Object.assign(row, { state: 'paid', paidRef: ref, paidAt: new Date(), failure: null });
            return true;
        },
        find: async (id) => rows.get(id) ?? null,
        waiting: async (method) => [...rows.values()].filter((row) => row.state === 'open' && row.method === method),
        async owed()
        {
            const paid = [...rows.values()].filter((row) => row.state === 'paid');
            return [...paid.filter((row) => row.txHash !== null), ...paid.filter((row) => row.txHash === null)];
        },
        async signed(id, credit: KeptCredit)
        {
            const row = rows.get(id)!;
            if (row.state !== 'paid' || row.txHash !== null) { return false; }
            Object.assign(row, { txHash: credit.hash, txRaw: credit.raw, txNonce: credit.nonce });
            return true;
        },
        async unsigned(id, hash)
        {
            const row = rows.get(id)!;
            if (row.txHash !== hash) { return false; }
            Object.assign(row, { txHash: null, txRaw: null, txNonce: null });
            return true;
        },
        async credited(id, hash)
        {
            const row = rows.get(id)!;
            if (row.state !== 'paid' || row.txHash !== hash) { return false; }
            Object.assign(row, { state: 'credited', creditedAt: new Date() });
            return true;
        },
        async reverted(id, hash)
        {
            const row = rows.get(id)!;
            if (row.state !== 'paid' || row.txHash !== hash) { return false; }
            Object.assign(row, { state: 'failed', failure: 'credit-reverted' });
            return true;
        },
        exclusively: async (work) => work(),
        walletOf: async () => wallet
    };

    return { orders, rows };
};

/** A treasury on a chain that mines what it is told to, when it is told to. */
const fakeChain = (stock = 10_000n * UNIT) =>
{
    const sent: { to: Address; amount: bigint; nonce: number }[] = [];
    const broadcasts: Hex[] = [];
    const receipts = new Map<string, 'success' | 'reverted'>();
    const state = { pending: 0, mined: 0, stock };

    const chain: DiamondsChain = {
        configured: true,
        sendable: async (_to, amount) => amount <= state.stock,
        nextNonce: async () => state.pending,
        minedNonce: async () => state.mined,
        async sign(to, amount, nonce)
        {
            sent.push({ to, amount, nonce });
            const hash = `0x${ String(sent.length).padStart(64, '0') }` as Hex;
            return { hash, raw: `0xraw${ sent.length }` as Hex, nonce };
        },
        async broadcast(raw)
        {
            broadcasts.push(raw);
            state.pending += 1;
        },
        mined: async (hash) => receipts.get(hash) ?? 'pending'
    };

    return { chain, sent, broadcasts, receipts, state };
};

const answering = (...answers: [number, unknown][]) =>
{
    const asked: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) =>
    {
        asked.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
        const [status, body] = answers[Math.min(asked.length - 1, answers.length - 1)];
        return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;

    return { fetchFn, asked };
};

const OPENED = [200, { data: { code: 100, authority: AUTHORITY }, errors: [] }] as [number, unknown];

const diamondsWith = (deps: Partial<DiamondsDeps>) => createDiamonds({
    orders: fakeOrders().orders,
    chain: fakeChain().chain,
    origin: 'https://play.example.com',
    sandbox: true,
    zarinpalMerchant: '',
    zibalMerchant: '',
    rialPerDiamond: '',
    ...deps
});

const card = (deps: Partial<DiamondsDeps> = {}) => diamondsWith({ zarinpalMerchant: 'merchant', rialPerDiamond: '1000', ...deps });

const viaZibal = (deps: Partial<DiamondsDeps> = {}) => diamondsWith({ zibalMerchant: 'live-merchant', rialPerDiamond: '1000', ...deps });

const ZIBAL_OPENED = [200, { trackId: Number(TRACK), result: 100, message: 'success' }] as [number, unknown];

describe('the Diamond packs', () =>
{
    it('are sold smallest first, each with five percent more on top', () =>
    {
        expect([...DIAMOND_PACKS]).toEqual([...DIAMOND_PACKS].sort((a, b) => a - b));
        expect(bonusOf(200)).toBe(10);
        expect(totalOf(200)).toBe(210);
        expect(DIAMOND_PACKS.map(bonusOf)).toEqual(DIAMOND_PACKS.map((pack) => pack * 5 / 100));
    });

    it('are priced on the Diamonds paid for, in whole rials', () =>
    {
        expect(packPrice(200, '1000', 'IRR')).toBe(200_000n);
        expect(packPrice(200, '', 'IRR')).toBeNull();
        expect(packPrice(200, '-1', 'IRR')).toBeNull();
        expect(packPrice(200, '0', 'IRR')).toBeNull();
    });
});

describe('opening a payment', () =>
{
    it('offers a way to pay only with its key, its price and a treasury to credit from', () =>
    {
        const unconfigured = { ...fakeChain().chain, configured: false };

        expect(card().offer().methods).toEqual([
            { id: 'zarinpal', ready: true, currency: 'IRR', unitPrice: '1000' },
            { id: 'zibal', ready: false, currency: 'IRR' }
        ]);
        expect(viaZibal().offer().methods[1]).toEqual({ id: 'zibal', ready: true, currency: 'IRR', unitPrice: '1000' });
        expect(viaZibal({ rialPerDiamond: '' }).offer().methods[1].ready).toBe(false);
        expect(card({ chain: unconfigured }).offer().methods[0].ready).toBe(false);
    });

    it('refuses a way that is not set up, a pack not on sale, an account under age and one with no wallet, before anything is written', async () =>
    {
        const { orders, rows } = fakeOrders();

        await expect(diamondsWith({ orders }).pay(ME, false, { diamonds: 200, method: 'zarinpal' })).rejects.toMatchObject({ status: 409, code: 'diamonds-unavailable' });
        await expect(card({ orders }).pay(ME, false, { diamonds: 201, method: 'zarinpal' })).rejects.toMatchObject({ status: 422 });
        await expect(card({ orders }).pay(ME, true, { diamonds: 200, method: 'zarinpal' })).rejects.toMatchObject({ code: 'diamonds-minor' });
        await expect(card({ orders: fakeOrders(null).orders }).pay(ME, false, { diamonds: 200, method: 'zarinpal' })).rejects.toMatchObject({ code: 'diamonds-wallet' });
        expect(rows.size).toBe(0);
    });

    it('opens a Zarinpal payment in rials, keeps the wallet to credit, and sends the buyer to its page', async () =>
    {
        const { orders, rows } = fakeOrders();
        const { fetchFn, asked } = answering(OPENED);

        const paid = await card({ orders, fetchFn }).pay(ME, false, { diamonds: 500, method: 'zarinpal' });
        const order = [...rows.values()][0];

        expect(paid.url).toBe(`https://sandbox.zarinpal.com/pg/StartPay/${ AUTHORITY }`);
        expect(asked[0].body).toMatchObject({ merchant_id: 'merchant', amount: 500_000, currency: 'IRR', callback_url: `https://play.example.com/app/diamonds?order=${ order.id }` });
        expect(order).toMatchObject({ state: 'open', providerRef: AUTHORITY, buyerAddress: WALLET.toLowerCase() });
    });

    it('opens a Zibal payment in rials, with the test merchant outside production', async () =>
    {
        const { orders, rows } = fakeOrders();
        const { fetchFn, asked } = answering(ZIBAL_OPENED);

        const paid = await viaZibal({ orders, fetchFn }).pay(ME, false, { diamonds: 1200, method: 'zibal' });
        const order = [...rows.values()][0];

        expect(paid.url).toBe(`https://gateway.zibal.ir/start/${ TRACK }`);
        expect(asked[0].url).toBe('https://gateway.zibal.ir/v1/request');
        expect(asked[0].body).toEqual({
            merchant: 'zibal', amount: 1_200_000, callbackUrl: `https://play.example.com/app/diamonds?order=${ order.id }`,
            description: '1260 Diamonds, Baziche', orderId: order.id
        });
        expect(order).toMatchObject({ state: 'open', providerRef: TRACK });
    });

    it('uses the merchant written in production', async () =>
    {
        const { fetchFn, asked } = answering(ZIBAL_OPENED);

        await viaZibal({ fetchFn, sandbox: false }).pay(ME, false, { diamonds: 200, method: 'zibal' });

        expect(asked[0].body.merchant).toBe('live-merchant');
    });

    it('gives the order up and says nothing was charged when the provider opens no payment', async () =>
    {
        const { orders, rows } = fakeOrders();

        await expect(card({ orders, fetchFn: answering([401, { errors: { code: -11 } }]).fetchFn }).pay(ME, false, { diamonds: 200, method: 'zarinpal' }))
            .rejects.toMatchObject({ status: 502 });
        expect([...rows.values()][0]).toMatchObject({ state: 'failed', failure: 'not-opened' });
    });
});

describe('the buyer coming back from Zarinpal', () =>
{
    const opened = async (verify: [number, unknown]) =>
    {
        const { orders, rows } = fakeOrders();
        const { fetchFn, asked } = answering(OPENED, verify);
        const diamonds = card({ orders, fetchFn });
        const { order } = await diamonds.pay(ME, false, { diamonds: 200, method: 'zarinpal' });

        return { diamonds, order, row: () => rows.get(order)!, asked };
    };

    it('pays the order when Zarinpal verifies the amount it was opened at', async () =>
    {
        const { diamonds, order, row, asked } = await opened([200, { data: { code: 100, ref_id: 201 }, errors: [] }]);

        const view = await diamonds.settle(ME, order, { ref: AUTHORITY, ok: true });

        expect(asked[1].url).toBe('https://sandbox.zarinpal.com/pg/v4/payment/verify.json');
        expect(asked[1].body).toEqual({ merchant_id: 'merchant', amount: 200_000, authority: AUTHORITY });
        expect(view?.state).toBe('paid');
        expect(row().paidRef).toBe('201');
    });

    it('ends the order on a cancel, without asking Zarinpal', async () =>
    {
        const { diamonds, order, asked } = await opened([200, {}]);

        expect((await diamonds.settle(ME, order, { ref: AUTHORITY, ok: false }))?.state).toBe('failed');
        expect(asked).toHaveLength(1);
    });

    it('ends the order when Zarinpal refuses to verify it', async () =>
    {
        const { diamonds, order, row } = await opened([422, { data: [], errors: { code: -51, message: 'Session is not valid' } }]);

        expect((await diamonds.settle(ME, order, { ref: AUTHORITY, ok: true }))?.state).toBe('failed');
        expect(row().failure).toBe('zarinpal -51');
    });

    it('leaves the order open for the sweep when Zarinpal cannot be reached', async () =>
    {
        const { diamonds, order } = await opened([503, {}]);

        expect((await diamonds.settle(ME, order, { ref: AUTHORITY, ok: true }))?.state).toBe('open');
    });

    it('moves nothing for another authority, and shows nobody else the order', async () =>
    {
        const { diamonds, order, asked } = await opened([200, { data: { code: 100, ref_id: 1 } }]);

        expect((await diamonds.settle(ME, order, { ref: 'A99999999999999999', ok: true }))?.state).toBe('open');
        expect(await diamonds.settle('someone-else', order, { ref: AUTHORITY, ok: true })).toBeNull();
        expect(await diamonds.order(ME, 'not-an-id')).toBeNull();
        expect(asked).toHaveLength(1);
    });
});

describe('the buyer coming back from Zibal', () =>
{
    const opened = async (verify: [number, unknown]) =>
    {
        const { orders, rows } = fakeOrders();
        const { fetchFn, asked } = answering(ZIBAL_OPENED, verify);
        const diamonds = viaZibal({ orders, fetchFn });
        const { order } = await diamonds.pay(ME, false, { diamonds: 200, method: 'zibal' });

        return { diamonds, order, row: () => rows.get(order)!, asked };
    };

    it('pays the order when Zibal verifies it at the amount it was opened at', async () =>
    {
        const { diamonds, order, row, asked } = await opened([200, { result: 100, amount: 200_000, refNumber: 4455, status: 1 }]);

        expect((await diamonds.settle(ME, order, { ref: TRACK, ok: true }))?.state).toBe('paid');
        expect(asked[1].url).toBe('https://gateway.zibal.ir/v1/verify');
        expect(asked[1].body).toEqual({ merchant: 'zibal', trackId: Number(TRACK) });
        expect(row().paidRef).toBe('4455');
    });

    it('takes an already verified payment as paid too', async () =>
    {
        const { diamonds, order } = await opened([200, { result: 201, amount: 200_000 }]);

        expect((await diamonds.settle(ME, order, { ref: TRACK, ok: true }))?.state).toBe('paid');
    });

    it('does not pay an order Zibal says was paid at another amount', async () =>
    {
        const { diamonds, order, row } = await opened([200, { result: 100, amount: 1000 }]);

        expect((await diamonds.settle(ME, order, { ref: TRACK, ok: true }))?.state).toBe('failed');
        expect(row().failure).toBe('zibal paid 1000');
    });

    it('ends the order when Zibal says it was not paid, and on a cancel without asking', async () =>
    {
        const unpaid = await opened([200, { result: 202 }]);

        expect((await unpaid.diamonds.settle(ME, unpaid.order, { ref: TRACK, ok: true }))?.state).toBe('failed');
        expect(unpaid.row().failure).toBe('zibal 202');

        const cancelled = await opened([200, {}]);

        expect((await cancelled.diamonds.settle(ME, cancelled.order, { ref: TRACK, ok: false }))?.state).toBe('failed');
        expect(cancelled.asked).toHaveLength(1);
    });

    it('leaves the order open when Zibal answers something it cannot read as a verdict', async () =>
    {
        const { diamonds, order } = await opened([200, { result: -1, message: 'processing' }]);

        expect((await diamonds.settle(ME, order, { ref: TRACK, ok: true }))?.state).toBe('open');
    });
});

describe('the sweep', () =>
{
    /** A paid order for 200 (210 Diamonds), and the sweep that credits it. */
    const paidOrder = async (stock?: bigint) =>
    {
        const { orders, rows } = fakeOrders();
        const ledger = fakeChain(stock);
        const { fetchFn } = answering(OPENED, [200, { data: { code: 100, ref_id: 1 } }]);
        const diamonds = card({ orders, fetchFn, chain: ledger.chain });
        const { order } = await diamonds.pay(ME, false, { diamonds: 200, method: 'zarinpal' });

        await diamonds.settle(ME, order, { ref: AUTHORITY, ok: true });

        return { diamonds, ledger, row: () => rows.get(order)! };
    };

    it('sends a paid order its Diamonds and the bonus, signed and kept before it is broadcast, then credits it once mined', async () =>
    {
        const { diamonds, ledger, row } = await paidOrder();

        expect(await diamonds.sweep(1_000)).toMatchObject({ credited: 0, faults: [] });
        expect(ledger.sent).toEqual([{ to: WALLET, amount: 210n * UNIT, nonce: 0 }]);
        expect(row()).toMatchObject({ state: 'paid', txNonce: 0, txRaw: '0xraw1' });
        expect(ledger.broadcasts).toEqual(['0xraw1']);

        ledger.receipts.set(row().txHash!, 'success');

        expect(await diamonds.sweep(1_000)).toMatchObject({ credited: 1 });
        expect(row().state).toBe('credited');
        expect(ledger.sent).toHaveLength(1);
    });

    it('sends the same transfer again while it is not mined, never a second one', async () =>
    {
        const { diamonds, ledger } = await paidOrder();

        await diamonds.sweep(1_000);
        await diamonds.sweep(1_000);
        await diamonds.sweep(1_000);

        expect(ledger.sent).toHaveLength(1);
        expect(ledger.broadcasts).toEqual(['0xraw1', '0xraw1', '0xraw1']);
    });

    it('signs again when another transfer took the nonce and this one can never be mined', async () =>
    {
        const { diamonds, ledger, row } = await paidOrder();

        await diamonds.sweep(1_000);
        ledger.state.mined = 1;
        await diamonds.sweep(1_000);
        expect(row().txHash).toBeNull();

        await diamonds.sweep(1_000);
        expect(ledger.sent.map((one) => one.nonce)).toEqual([0, 1]);
    });

    it('stops crediting, without paying gas, while the treasury holds too few Diamonds', async () =>
    {
        const { diamonds, ledger, row } = await paidOrder(100n * UNIT);

        const pass = await diamonds.sweep(1_000);

        expect(pass.faults).toEqual([{ order: row().id, error: 'the treasury holds too few Diamonds' }]);
        expect(ledger.sent).toEqual([]);
        expect(row().state).toBe('paid');
    });

    it('leaves a reverted transfer to the staff', async () =>
    {
        const { diamonds, ledger, row } = await paidOrder();

        await diamonds.sweep(1_000);
        ledger.receipts.set(row().txHash!, 'reverted');

        expect(await diamonds.sweep(1_000)).toMatchObject({ reverted: 1 });
        expect(row()).toMatchObject({ state: 'failed', failure: 'credit-reverted' });
    });

    it('asks the gateway about a payment nobody came back from, and gives up on one open too long', async () =>
    {
        const { orders, rows } = fakeOrders();
        let clock = 0;
        const { fetchFn } = answering(OPENED, OPENED, [200, { data: { code: 100, ref_id: 7 } }]);
        const diamonds = card({ orders, fetchFn, now: () => clock });
        const first = (await diamonds.pay(ME, false, { diamonds: 200, method: 'zarinpal' })).order;
        const second = (await diamonds.pay(ME, false, { diamonds: 500, method: 'zarinpal' })).order;

        rows.get(first)!.createdAt = new Date(0);
        rows.get(second)!.createdAt = new Date(-2 * 60 * 60_000);
        clock = 2 * 60_000;

        expect(await diamonds.sweep(1_000)).toMatchObject({ paid: 1, expired: 1 });
        expect(rows.get(first)!.state).toBe('paid');
        expect(rows.get(second)!).toMatchObject({ state: 'failed', failure: 'expired' });
    });
});
