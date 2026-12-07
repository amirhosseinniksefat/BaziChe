/**
 * The native store billing bridge: the Capacitor plugin the Android shell registers as
 * `StoreBilling` (`capacitor-android/StoreBillingPlugin.kt`).
 *
 * No static import of `@capacitor/core` here on purpose: the web build has no Capacitor, and the
 * plugin is only there inside the Android shell, where Capacitor injects `window.Capacitor`. On
 * the web this file answers `null` for everything and the caller falls back to Myket's web
 * purchase. The plugin serves two native stores — Bazaar (through its app) and Google Play
 * (through the Play Billing Library) — and the device decides which by the store that installed
 * the app. Myket pays on the web and needs no native code.
 *
 * The purchase token is never trusted here: it is handed straight to the matching verify route
 * (`POST /coins/bazaar/verify` or `/coins/googleplay/verify`) with the order id, and the server
 * asks the store itself before a coin moves.
 */

export type NativeStore = 'bazaar' | 'googleplay' | 'none';

export interface StorePurchase
{
    productId: string;
    purchaseToken: string;
    orderId: string;
}

export interface StoreBillingPlugin
{
    /** Which store this device can pay through: the store that installed the app, else none. */
    getStore(): Promise<{ store: NativeStore }>;
    /**
     * Buys `productId` through the device's store, with `payload` attached (the order id, as
     * `order=<uuid>` — Bazaar carries it; Play has no payload and the server binds the purchase
     * by the order instead). Resolves only when the store reports the purchase paid.
     */
    purchase(options: { productId: string; payload: string }): Promise<StorePurchase>;
    /** Consumes a purchase on the device, so the product can be bought again. */
    consume(options: { purchaseToken: string }): Promise<{ consumed: boolean }>;
    /** Purchases the store still holds for this device, paid but unconsumed among them. */
    queryPurchases(): Promise<{ purchases: StorePurchase[] }>;
}

type CapacitorWindow = Window & { Capacitor?: { Plugins?: Record<string, unknown> } };

/** The native plugin, or null on the web and in any shell without it. */
export function storeBilling(): StoreBillingPlugin | null
{
    const plugins = (window as CapacitorWindow).Capacitor?.Plugins;
    const found = plugins?.['StoreBilling'];

    if (found === undefined || found === null || typeof found !== 'object')
    {
        return null;
    }

    const plugin = found as Partial<StoreBillingPlugin>;

    return typeof plugin.getStore === 'function'
        && typeof plugin.purchase === 'function'
        && typeof plugin.consume === 'function'
        && typeof plugin.queryPurchases === 'function'
        ? plugin as StoreBillingPlugin
        : null;
}

/** Which native store this device pays through, or `none` on the web. */
export async function nativeStore(): Promise<NativeStore>
{
    const billing = storeBilling();

    if (billing === null)
    {
        return 'none';
    }

    try
    {
        return (await billing.getStore()).store;
    }
    catch
    {
        return 'none';
    }
}

/** Whether this device can pay through Bazaar's app. False on the web. */
export async function bazaarAvailable(): Promise<boolean>
{
    return (await nativeStore()) === 'bazaar';
}

/** Whether this device can pay through Google Play Billing. False on the web. */
export async function playAvailable(): Promise<boolean>
{
    return (await nativeStore()) === 'googleplay';
}
