package com.amirsefat.baziche.billing

import android.content.pm.PackageManager
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray

/**
 * The native side of store billing, for the web app running in this Capacitor shell.
 *
 * The web code talks to this plugin through `window.Capacitor.Plugins.StoreBilling` (see
 * `frontend/src/features/coins/lib/store-billing.ts`); nothing here is ever imported by the web
 * build. One plugin serves two stores, and the device decides which: the store that installed
 * this app — Google Play (`com.android.vending`) or Bazaar (`com.farsitel.bazaar`) — names the
 * billing engine. Myket needs no engine here: it pays on the web, and the web code falls back to
 * that whenever this plugin answers `none`.
 *
 * That routing is also a policy rule, not just convenience: an app installed from Google Play
 * must sell its coins through Play Billing and must not offer another store's checkout, so a
 * Play install never sees the Myket web flow. The web code asks `getStore()` first and only
 * offers the store the device names.
 *
 * The purchase token this plugin returns is handed straight to the server (`/coins/bazaar/verify`
 * or `/coins/googleplay/verify`), and the server asks the store itself before a coin moves — the
 * device never decides a purchase is paid.
 *
 * BEFORE BUILDING, CHECK THE POOLAKEY CALL SITES AGAINST THE POOLAKEY WIKI
 * ("Construction and Connection", "Purchase", "Consume" — github.com/cafebazaar/Poolakey/wiki):
 * the dependency, the manifest entries and the shape of this file are as the README documents
 * them; the exact `purchase` / `consumePurchase` / `getPurchasedProducts` callback shapes are
 * marked VERIFY below, because the wiki pages did not render in the check that wrote this file.
 * The Play Billing calls use Billing Library 7.0.0 (`com.android.billingclient:billing:7.0.0`);
 * check for a newer version at build time, and read its changelog before moving: 8.x changes
 * how pending purchases are enabled. The server side
 * (`backend/src/api/coins/internal/bazaar.ts`, `googleplay.ts`) is complete and does not depend
 * on these lines.
 */

// TODO(setup): paste the RSA public key from the Pishkhan panel (app settings, in-app billing).
private const BAZAAR_RSA_PUBLIC_KEY = "PASTE_BAZAAR_RSA_PUBLIC_KEY_HERE"

private const BAZAAR_PACKAGE = "com.farsitel.bazaar"
private const PLAY_PACKAGE = "com.android.vending"
private const MYKET_PACKAGE = "ir.mservices.market"

@CapacitorPlugin(name = "StoreBilling")
class StoreBillingPlugin : Plugin(), PurchasesUpdatedListener
{
    // ---- Bazaar, through Poolakey (Bazaar's own billing SDK) ----
    // VERIFY: `Payment(activity, rsaKey)` and the connect call before first use (wiki,
    // "Construction and Connection").
    private val bazaarPayment by lazy { com.phelat.poolakey.Payment(activity, BAZAAR_RSA_PUBLIC_KEY) }

    // ---- Google Play, through the Play Billing Library ----
    private val playClient: BillingClient by lazy {
        BillingClient.newBuilder(context)
            .setListener(this)
            .enablePendingPurchases()
            .build()
    }

    private var playConnected = false
    private var playConnecting = false
    private val playWaiting = mutableListOf<() -> Unit>()

    /** The purchase call waiting on Play's answer to a billing flow, if one is open. */
    private var playPurchaseCall: PluginCall? = null
    private var playPurchaseProduct: String? = null

    private fun installerPackage(): String?
    {
        return try
        {
            context.packageManager.getInstallerPackageName(context.packageName)
        }
        catch (error: IllegalArgumentException)
        {
            null
        }
    }

    private fun isInstalled(packageName: String): Boolean
    {
        return try
        {
            context.packageManager.getPackageInfo(packageName, 0)
            true
        }
        catch (error: PackageManager.NameNotFoundException)
        {
            false
        }
    }

    /**
     * Which store this device pays through. The installer names it first: an app Play installed
     * pays through Play, one Bazaar installed through Bazaar. A sideloaded app on a phone with
     * the Bazaar app still pays through Bazaar; anything else answers `none` and the web code
     * falls back to Myket's web purchase.
     */
    private fun store(): String
    {
        return when (installerPackage())
        {
            PLAY_PACKAGE -> "googleplay"
            BAZAAR_PACKAGE -> "bazaar"
            MYKET_PACKAGE -> "none"
            else -> if (isInstalled(BAZAAR_PACKAGE)) "bazaar" else "none"
        }
    }

    @PluginMethod
    fun getStore(call: PluginCall)
    {
        val result = JSObject()
        result.put("store", store())
        call.resolve(result)
    }

    // ---- Purchases ----

    /**
     * Buys `productId` through the store this device names, with `payload` attached — the order
     * id, as `order=<uuid>`, which the server checks when the token comes back (Bazaar carries
     * it; Play has no payload, and the server binds the purchase by the order instead). Resolves
     * with the purchase only when the store reports it paid; a cancelled or failed purchase
     * rejects.
     */
    @PluginMethod
    fun purchase(call: PluginCall)
    {
        val productId = call.getString("productId") ?: return call.reject("A product id is required.")
        val payload = call.getString("payload") ?: ""

        when (store())
        {
            "bazaar" -> purchaseBazaar(call, productId, payload)
            "googleplay" -> purchasePlay(call, productId)
            else -> call.reject("No store billing is available on this device.")
        }
    }

    // VERIFY: the `purchase` signature and the result type against the Poolakey wiki page "Purchase".
    private fun purchaseBazaar(call: PluginCall, productId: String, payload: String)
    {
        bazaarPayment.purchase(productId, payload) { result ->
            val resultObject = JSObject()
            resultObject.put("productId", productId)
            resultObject.put("purchaseToken", result.purchaseToken)
            resultObject.put("orderId", result.orderId)
            call.resolve(resultObject)
        }
    }

    private fun purchasePlay(call: PluginCall, productId: String)
    {
        withPlayConnection {
            val detailsParams = QueryProductDetailsParams.newBuilder()
                .setProductList(
                    listOf(
                        QueryProductDetailsParams.Product.newBuilder()
                            .setProductId(productId)
                            .setProductType(BillingClient.ProductType.INAPP)
                            .build()
                    )
                )
                .build()

            playClient.queryProductDetailsAsync(detailsParams) { result, details ->
                if (result.responseCode != BillingClient.BillingResponseCode.OK)
                {
                    call.reject("Google Play could not list that product.")
                    return@queryProductDetailsAsync
                }

                val product = details.productDetailsList.firstOrNull()
                    ?: return@queryProductDetailsAsync call.reject("That product is not on sale on Google Play.")

                playPurchaseCall = call
                playPurchaseProduct = productId

                val flowParams = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(
                        listOf(
                            BillingFlowParams.ProductDetailsParams.newBuilder()
                                .setProductDetails(product)
                                .build()
                        )
                    )
                    .build()

                playClient.launchBillingFlow(activity, flowParams)
            }
        }
    }

    /**
     * Play answers a billing flow here, not in the `launchBillingFlow` call: a paid purchase
     * resolves the waiting `purchase` call with its token; anything else rejects it. The server
     * consumes the purchase after crediting it, so this listener never consumes.
     */
    override fun onPurchasesUpdated(result: BillingResult, purchases: MutableList<Purchase>?)
    {
        val call = playPurchaseCall ?: return
        playPurchaseCall = null
        val productId = playPurchaseProduct
        playPurchaseProduct = null

        if (result.responseCode != BillingClient.BillingResponseCode.OK)
        {
            call.reject("The purchase did not go through.")
            return
        }

        val paid = purchases?.firstOrNull { it.products.contains(productId) && it.purchaseState == Purchase.PurchaseState.PURCHASED }
            ?: return call.reject("The purchase did not go through.")

        val resultObject = JSObject()
        resultObject.put("productId", productId)
        resultObject.put("purchaseToken", paid.purchaseToken)
        resultObject.put("orderId", paid.orderId)
        call.resolve(resultObject)
    }

    // ---- Consuming ----

    /**
     * Consumes a purchase on the device, so the product can be bought again. The server consumes
     * too, through its own API; either side consuming is enough, and both tolerate a purchase
     * that is already consumed. Play's consume also acknowledges the purchase, which is what
     * stops Play refunding it after three days.
     */
    @PluginMethod
    fun consume(call: PluginCall)
    {
        val token = call.getString("purchaseToken") ?: return call.reject("A purchase token is required.")

        when (store())
        {
            // VERIFY: the `consumePurchase` signature against the Poolakey wiki page "Consume".
            "bazaar" -> bazaarPayment.consumePurchase(token) {
                val result = JSObject()
                result.put("consumed", true)
                call.resolve(result)
            }
            "googleplay" -> withPlayConnection {
                val params = ConsumeParams.newBuilder().setPurchaseToken(token).build()
                playClient.consumePurchaseAsync(params) { result, _ ->
                    if (result.responseCode == BillingClient.BillingResponseCode.OK)
                    {
                        val resolved = JSObject()
                        resolved.put("consumed", true)
                        call.resolve(resolved)
                    }
                    else
                    {
                        call.reject("Google Play would not consume that purchase.")
                    }
                }
            }
            else -> call.reject("No store billing is available on this device.")
        }
    }

    // ---- Recovery ----

    /**
     * Purchases the store still holds for this device. The coins page calls this on open: a
     * purchase paid but never verified — the app died between the payment and the verify call —
     * is found here and sent to the matching verify route, so it is never lost.
     */
    @PluginMethod
    fun queryPurchases(call: PluginCall)
    {
        when (store())
        {
            // VERIFY: the `getPurchasedProducts` callback form and the purchased product's field
            // names (`productId`, `purchaseToken`, `orderId`) against the wiki; the README
            // documents the reactive form (`getPurchasedProducts().subscribe { ... }`).
            "bazaar" -> bazaarPayment.getPurchasedProducts { purchased ->
                val purchases = JSONArray()
                for (product in purchased)
                {
                    val one = JSObject()
                    one.put("productId", product.productId)
                    one.put("purchaseToken", product.purchaseToken)
                    one.put("orderId", product.orderId)
                    purchases.put(one)
                }
                val result = JSObject()
                result.put("purchases", purchases)
                call.resolve(result)
            }
            "googleplay" -> withPlayConnection {
                val params = QueryPurchasesParams.newBuilder()
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build()
                playClient.queryPurchasesAsync(params) { _, purchases ->
                    val found = JSONArray()
                    for (purchase in purchases)
                    {
                        if (purchase.purchaseState != Purchase.PurchaseState.PURCHASED)
                        {
                            continue
                        }
                        for (productId in purchase.products)
                        {
                            val one = JSObject()
                            one.put("productId", productId)
                            one.put("purchaseToken", purchase.purchaseToken)
                            one.put("orderId", purchase.orderId)
                            found.put(one)
                        }
                    }
                    val result = JSObject()
                    result.put("purchases", found)
                    call.resolve(result)
                }
            }
            else ->
            {
                val result = JSObject()
                result.put("purchases", JSONArray())
                call.resolve(result)
            }
        }
    }

    // ---- Play connection ----

    /** Runs `work` once Play Billing is connected, connecting first when it is not. */
    private fun withPlayConnection(work: () -> Unit)
    {
        if (playConnected)
        {
            work()
            return
        }

        playWaiting.add(work)

        if (playConnecting)
        {
            return
        }

        playConnecting = true
        playClient.startConnection(object : BillingClientStateListener
        {
            override fun onBillingSetupFinished(result: BillingResult)
            {
                playConnecting = false
                playConnected = result.responseCode == BillingClient.BillingResponseCode.OK
                val waiting = playWaiting.toList()
                playWaiting.clear()
                // Run them even when the setup failed: each action answers its own call with
                // the failure (a disconnected client reports it), so no call is left hanging.
                waiting.forEach { it() }
            }

            override fun onBillingServiceDisconnected()
            {
                playConnected = false
            }
        })
    }

    @Suppress("unused")
    private fun acknowledgePlay(token: String)
    {
        // Consuming acknowledges, so this is only for a purchase the server asks to keep: not
        // used by coin packs, which are consumable. Kept because a non-consumable would need it.
        val params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build()
        playClient.acknowledgePurchaseAsync(params) { _, _ -> }
    }
}
