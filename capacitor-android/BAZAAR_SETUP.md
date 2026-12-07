# Cafe Bazaar purchases — exact setup steps

Bazaar has no web purchase page like Myket's. A Bazaar purchase happens in the Bazaar app on
the device, through Poolakey (Bazaar's own billing SDK), and the server verifies it through
Bazaar's developer API v2. Three parts: the panel, the Android shell, and the server. The server
part is done (`backend/src/api/coins/internal/bazaar.ts`, `verifyBazaar` in
`coins.payments.ts`); this file is the other two.

## 1. Pishkhan panel (cafebazaar.ir, developer panel)

1. Publish the app on Bazaar (or a closed-test track) with package name
   `com.amirsefat.baziche` — the same id as the Myket build.
2. In-app billing → create the four products with EXACTLY these ids (the same SKUs as Myket,
   so one server catalogue serves both stores):
   `coins_10000`, `coins_30000`, `coins_80000`, `coins_200000`.
   Each is a **consumable** (مصرفی). Price each in the panel to match the server catalogue
   (`coins.policy.ts`: 19,000 / 49,000 / 119,000 / 269,000 تومان) — the panel price is what the
   buyer pays; the server price is what the pack is recorded as.
3. Copy the **RSA public key** (in-app billing settings) into `BAZAAR_RSA_PUBLIC_KEY` at the top
   of `StoreBillingPlugin.kt`. It only lets Poolakey check the signature on the device.
4. Developer API → create a client: note the **client id** and **client secret**, and set the
   redirect URI to any URL you control (e.g. `https://baziche-production.up.railway.app/` — it
   only receives the one-time code).
5. Get the refresh token, once, in a browser:
   - Open `https://pardakht.cafebazaar.ir/devapi/v2/auth/authorize/?response_type=code&access_type=offline&redirect_uri=<REDIRECT_URI>&client_id=<CLIENT_ID>`
     (verified from Bazaar's developer API docs).
   - Accept. The browser lands on `<REDIRECT_URI>?code=<CODE>`.
   - Exchange it: `POST https://pardakht.cafebazaar.ir/devapi/v2/auth/token/` with
     `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri`
     (form-encoded). The answer holds `access_token` and `refresh_token`.
   - Save the **refresh token** as the server env var `BAZAAR_REFRESH_TOKEN`. It is a secret,
     like a password: never in the repo, never in the app.
6. Server env (Railway → BaziChe service → Variables):
   `BAZAAR_CLIENT_ID`, `BAZAAR_CLIENT_SECRET`, `BAZAAR_REFRESH_TOKEN`,
   `BAZAAR_PACKAGE_NAME=com.amirsefat.baziche`.
   Leave all four empty until the panel steps above are done — an empty value switches Bazaar
   off, and the coins page offers Myket only.

## 2. Android shell (the Capacitor project, `~/workspace/baziche-android/`)

The fork has no `android/` directory: Capacitor generates it at build time
(`npx cap add android` in `android-build.yml`). These go into the generated project, and the
build workflow must copy them in after `cap add android` (or keep them in a patch the workflow
applies — see step 5).

1. `frontend/android/app/src/main/java/com/amirsefat/baziche/billing/StoreBillingPlugin.kt` —
   copy `StoreBillingPlugin.kt` from this folder. It is the unified plugin (Bazaar + Google Play
   in one file); the Bazaar half is the Poolakey part. Check the three VERIFY call sites against
   the Poolakey wiki before building (see the header of that file). For Play, see
   `GOOGLEPLAY_SETUP.md` in the same folder.
2. `frontend/android/app/build.gradle` — dependencies:
   ```gradle
   dependencies {
       implementation "com.github.cafebazaar.Poolakey:poolakey:2.2.0"
       // …the rest stays as Capacitor generated it
   }
   ```
   And in the root `build.gradle` (or `settings.gradle`, whichever holds the repositories):
   ```gradle
   repositories {
       google()
       mavenCentral()
       maven { url 'https://jitpack.io' }
   }
   ```
   (Dependency and repository lines are as the Poolakey README documents them.)
3. `frontend/android/app/src/main/AndroidManifest.xml` — inside `<manifest>`, next to the other
   permissions and queries:
   ```xml
   <uses-permission android:name="com.farsitel.bazaar.permission.PAY_THROUGH_BAZAAR" />
   <queries>
       <intent>
           <action android:name="ir.cafebazaar.pardakht.InAppBillingService.BIND" />
       </intent>
   </queries>
   ```
   (Permission and bind action are as Bazaar's billing docs list them.)
4. `android-build.yml` — after the `npx cap add android` step, add a step that copies
   `StoreBillingPlugin.kt` into the generated source tree and applies the gradle/manifest edits
   above (a small script kept with the workflow, so a fresh `cap add` never silently drops them).
5. Build the APK, install it on a phone that has the Bazaar app installed and signed in, and buy
   the cheapest pack (`coins_10000`) with a test account. The coins page must show the purchase
   under the signed-in username, and the ledger must show one credit, once.

## 3. How a purchase flows (for the test)

1. Coins page → a pack → `POST /coins/packs { sku, store: 'bazaar' }` (session user) → the
   server opens the order and answers `{ order }` — no URL.
2. The app calls `StoreBilling.purchase({ productId: sku, payload: 'order=<id>' })` → the Bazaar
   app takes the payment → the plugin resolves with `{ productId, purchaseToken, orderId }`.
3. The app calls `POST /coins/bazaar/verify { order, purchaseToken }` (same session) → the
   server checks the order is the caller's, asks Bazaar, checks the payload names the order,
   credits the order's buyer, consumes at Bazaar.
4. If step 3 never happens (the app died), the next coins-page open calls
   `StoreBilling.queryPurchases()` and verifies anything still unpaid-for there. The sweep also
   consumes credited-but-unconsumed orders.

## 4. What to confirm in the panel before the first real purchase

- The consume path (`POST /devapi/v2/api/consume/<pkg>/inapp/<sku>/purchases/<token>/`) and the
  sense of `consumptionState` (0 = consumed, 1 = not) — both are written from Bazaar's client
  libraries, not from Bazaar's own docs page, and are marked in `bazaar.ts`.
- That the four product ids exist on Bazaar with the same spelling as on Myket.
- That the refresh token survives: if Bazaar rotates it, the server log says so and the new one
  must be saved to `BAZAAR_REFRESH_TOKEN` before the next restart.
