import type { CoinPort } from './coins.types.ts';

/**
 * Myket's callback, posted by the buyer's browser as a form after the payment page: `status`,
 * the raw `invoice` string, and its `signature`. No session is expected on it — the browser
 * comes from Myket's page, so its cookie does not travel — and none is needed: the signed
 * invoice names the order, and `handleCallback` verifies the purchase with Myket before a coin
 * moves. The buyer is then sent back to the coins page, where the order is read.
 *
 * A raw route in `app.ts`, not a feature route: the body is a form, not JSON, and the write
 * comes from another site, so `sameSiteWrites` exempts exactly this path (see `origin.ts`).
 */
export function coinCallback(coins: CoinPort, origin: string)
{
    return async (context: { request: Request }) =>
    {
        let form: FormData;

        try
        {
            form = await context.request.formData();
        }
        catch
        {
            return new Response(null, { status: 400 });
        }

        const text = (value: unknown) => typeof value === 'string' ? value : undefined;

        const done = await coins.handleCallback({
            status: text(form.get('status')),
            invoice: text(form.get('invoice')),
            signature: text(form.get('signature'))
        });

        const next = new URL('/app/coins', origin);

        if (done.order !== null)
        {
            next.searchParams.set('order', done.order);
        }

        next.searchParams.set('result', done.result);

        return Response.redirect(next.toString(), 303);
    };
}
