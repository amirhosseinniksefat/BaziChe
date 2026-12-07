# Google Play purchases — exact setup steps

Google Play is the THIRD store, after Myket and Bazaar. It is required, not optional — but it
ships last, because it needs a Play Console account, a service account, and a Play review, none
of which Myket or Bazaar need. Nothing here is needed for the Myket launch.

Play has no web purchase page: a Play purchase happens in the Play Store app on the device,
through the Play Billing Library, and the server verifies it through the Google Play Developer
API. Two parts: the console, and the Android shell. The server part is done
(`backend/src/api/coins/internal/googleplay.ts`, `verifyGooglePlay` in `coins.payments.ts`).

## 1. What Play Billing is — and is not

- Play Billing is **native only**. There is no redirect-to-web checkout for in-app products, the
  way Myket has. A Capacitor web app reaches it only through a native bridge — the
  `StoreBilling` plugin (`capacitor-android/StoreBillingPlugin.kt`), which wraps the Play
  Billing Library. The web code never talks to Play directly.
- Play Billing is **mandatory** for coin purchases in an app installed from Play: digital goods
  must be sold through it. An app installed from Play must never offer the Myket web checkout or
  any other payment path for coins. The plugin enforces this by installer: a Play install answers
  `googleplay` from `getStore()` and the web code offers only that store.
- One APK serves all three stores. The plugin detects the installer at runtime
  (`com.android.vending` → Play, `com.farsitel.bazaar` → Bazaar, anything else → Myket web).
  Do not build separate APKs per store for billing: one build, three installers.

## 2. Play Console (play.google.com/console)

1. A Google account and a **developer account** — a one-time **$25** registration fee, paid once
   when the account is created. Nothing in this integration costs anything before that, and the
   fee is not needed to build or test the plugin (a debug APK talks to Play Billing in a test
   track only after the app exists in the console).
2. Create the app with package name `com.amirsefat.baziche` — the same id as the Myket/Bazaar
   builds. Complete the store listing, privacy policy URL, and the content rating questionnaire
   (see §5 — simulated gambling).
3. Monetize → In-app products → create the four products with EXACTLY these ids (the same SKUs
   as Myket and Bazaar, so one server catalogue serves all three stores):
   `coins_10000`, `coins_30000`, `coins_80000`, `coins_200000`.
   Each is a **consumable** (one-time product, consumable). Price each in the console to match
   the server catalogue (`coins.policy.ts`: 19,000 / 49,000 / 119,000 / 269,000 تومان) — the
   console price is what the buyer pays; the server price is what the pack is recorded as.
   Prices are set per currency in the console; set the IRR price to the تومان price above.
4. Setup → API access → create a **service account** (this opens Google Cloud): note the
   service account email. Download its **JSON key** — it holds `client_email` and `private_key`.
   Grant the service account access to the app in Play Console (same API-access page) with
   permission to view financial data / manage orders — the Developer API needs it, or every
   verification answers 403.
5. Server env (Railway → BaziChe service → Variables):
   `GOOGLEPLAY_CLIENT_EMAIL` (the `client_email` from the JSON key),
   `GOOGLEPLAY_PRIVATE_KEY` (the `private_key` — paste it with real newlines, or with literal
   `\n` sequences; the code accepts both),
   `GOOGLEPLAY_PACKAGE_NAME=com.amirsefat.baziche`.
   Both are secrets, like passwords: never in the repo, never in the app. Leave all three empty
   until the console steps above are done — an empty value switches Play off, and the coins page
   offers Myket/Bazaar only.

## 3. Android shell (the Capacitor project, `~/workspace/baziche-android/`)

The fork has no `android/` directory: Capacitor generates it at build time (`npx cap add android`
in `android-build.yml`). These go into the generated project.

1. `frontend/android/app/src/main/java/com/amirsefat/baziche/billing/StoreBillingPlugin.kt` —
   copy `StoreBillingPlugin.kt` from `~/workspace/baziche-coins/files/capacitor-android/` (the
   unified plugin: Bazaar + Play in one file). The Play half uses Billing Library **7.0.0**;
   check for a newer version at build time and read its changelog before moving (8.x changes
   how pending purchases are enabled).
2. `frontend/android/app/build.gradle` — dependencies, next to the Poolakey line:
   ```gradle
   dependencies {
       implementation "com.github.cafebazaar.Poolakey:poolakey:2.2.0"
       implementation "com.android.billingclient:billing:7.0.0"
       // …the rest stays as Capacitor generated it
   }
   ```
   The `jitpack` repository for Poolakey is in `BAZAAR_SETUP.md`; Play Billing comes from
   Google's Maven repository, which the generated project already has.
3. `android-build.yml` — the step that copies `StoreBillingPlugin.kt` in after `cap add android`
   covers both stores at once (one file). No extra step for Play.
4. Build the APK, install it from a Play test track (internal testing) on a phone signed into a
   licensed test account, and buy the cheapest pack (`coins_10000`). The coins page must show
   the purchase under the signed-in username, and the ledger must show one credit, once. Play
   license testers pay nothing — test purchases are free and clearly marked.

## 4. How a purchase flows (for the test)

1. Coins page → a pack → `POST /coins/packs { sku, store: 'googleplay' }` (session user) →
   the server opens the order and answers `{ order }` — no URL.
2. The app calls `StoreBilling.purchase({ productId: sku, payload: 'order=<id>' })` → the Play
   billing sheet takes the payment → the plugin resolves with
   `{ productId, purchaseToken, orderId }`.
3. The app calls `POST /coins/googleplay/verify { order, purchaseToken }` (same session) → the
   server checks the order is the caller's, asks Play (purchaseState must be 0), credits the
   order's buyer, consumes at Play (consuming also acknowledges it).
4. If step 3 never happens (the app died), the next coins-page open calls
   `StoreBilling.queryPurchases()` and verifies anything still unpaid-for there. The sweep also
   consumes credited-but-unconsumed orders. An unacknowledged Play purchase is refunded after
   three days, so the consume must never be left to the client alone.

## 5. Compliance — read before submitting to Play

This app is a **social casino**: virtual coins only, no real-money gambling, no cash-out. That
is the whole basis of its Play listing, and every line below protects it:

- **No cash-out, anywhere.** Coins can never be withdrawn, exchanged for money, or spent on
  anything outside the app. No withdrawal page, no "redeem" flow, no second currency that
  converts to prizes. The moment anything won can leave the app for value, the app becomes a
  real-money gambling app and needs a gambling licence per country, Google's gambling
  application, an Adults Only rating, no Play Billing, and geo-blocking — a different product.
- **Simulated gambling, not real-money gambling.** Play classes social casino apps as simulated
  gambling. That is allowed, with no gambling licence and no gambling application — but the app
  must not promote or direct users to real-money casinos, and must not carry ads for real-money
  gambling. There are no such links or ads in the app; keep it that way.
- **Coins are sold through Play Billing, and only through Play Billing** (in the Play build).
  No link, button or web page inside the Play-installed app may sell coins outside Play Billing
  — including the Myket web checkout. The store detection in the plugin is what enforces this.
- **Content rating.** Answer the IARC questionnaire truthfully: simulated gambling is in the
  app. Expect a Teen (12+) or higher rating depending on the region; the rating is Play's to
  give, and the listing must carry it.
- **Target audience: adults.** Set the target age group to 18+ in Play Console (Target audience
  and content). The app's own registration is username + password + phone, and coin purchases
  are refused for accounts marked under age (`coins-minor`) — say so in the listing's
  description if asked.
- **No random-reward disclosure problem — yet.** The daily coins are fixed amounts (2,000,
  streak to 5,000), not random. If a random reward (a wheel, a loot box) is ever added, Play
  requires the odds to be disclosed in the app before the player pays.
- **Account deletion.** Play requires apps with sign-up to offer account deletion. Registration
  creates the account; a delete-account path (sign-out-everywhere exists, deletion does not yet)
  must be added before the Play submission — flagged in `COINS_IMPLEMENTATION.md`.
- **Privacy policy + data safety.** A privacy policy URL is required for the listing, and the
  data-safety form must name what the app collects (username, phone number, purchase history).
  The phone number is collected at registration and used for the account only.

## 6. Iran — the honest limit

Google Play does not serve Iranian users: paid apps and in-app purchases are not available to
them, and Play Billing will not complete a purchase from an Iranian account. The Play build is
for players outside Iran. Iranian players use Myket and Bazaar — which is why the publish order
is Myket first, Bazaar second, Play third, and why the server keeps all three stores behind the
same coin catalogue. Do not promise the user Play purchases in Iran; they will not work there.

## 7. What to confirm in the console before the first real purchase

- That the four product ids exist on Play with the same spelling as on Myket and Bazaar, as
  consumables.
- That the service account is granted access to the app (a 403 on verify almost always means
  the grant is missing, not the key).
- That a license-tester purchase credits once and consumes (check the ledger and Play Console →
  Order management).
- That the Play-installed app never shows the Myket checkout (install from the test track and
  look at the coins page).
