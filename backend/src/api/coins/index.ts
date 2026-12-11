/** Coins: the virtual currency. Packs bought from Myket, a database balance and ledger, a daily claim, and the escrow paid tables use. The module's public surface. */
import { CoinBalance } from './entities/coin-balance.entity.ts';
import { CoinLedger } from './entities/coin-ledger.entity.ts';
import { CoinOrder } from './entities/coin-order.entity.ts';
import { DiscountCode } from './entities/discount-code.entity.ts';

export * from './coins.contract.ts';
export { coinCallback } from './coins.callback.ts';
export { createCoinEscrow, type CoinEscrow } from './coins.escrow.ts';
export { createCoins, type Coins, type CoinsDeps, type CoinSweep } from './coins.payments.ts';
export { createCoinPort, type CoinPortDeps } from './coins.port.ts';
export { createCoinService, type CoinService } from './coins.service.ts';
export { createDiscountService, type DiscountCodeInput, type DiscountCodeView, type DiscountService } from './discounts.ts';
export { createBazaar, BazaarError, type Bazaar, type BazaarConfig, type BazaarPurchase } from './internal/bazaar.ts';
export { createGooglePlay, GooglePlayError, type GooglePlay, type GooglePlayConfig, type GooglePlayPurchase } from './internal/googleplay.ts';
export { createMyket, MyketError, type Myket, type MyketConfig, type MyketConsume, type MyketVerdict } from './internal/myket.ts';
export { CoinBalance, CoinLedger, CoinOrder, DiscountCode };

/** The module's entities, for the data source. */
export const COIN_ENTITIES = [CoinBalance, CoinLedger, CoinOrder, DiscountCode];
