import type { Coins } from './coins.payments.ts';
import type { CoinPort } from './coins.types.ts';

/** What createCoinPort is given by the composition root: the one `createCoins` the jobs sweep too. */
export interface CoinPortDeps
{
    coins: Coins;
}

/** Buying coins, as the API sees it: the work itself is `coins.payments.ts`. */
export function createCoinPort({ coins }: CoinPortDeps): CoinPort
{
    return {
        offer: () => coins.offer(),
        balance: (me) => coins.balance(me),
        claimDaily: (me) => coins.claimDaily(me),
        history: (me, cursor) => coins.history(me, cursor),
        buy: (me, minor, input) => coins.buy(me, minor, input),
        preview: (me, input) => coins.preview(me, input),
        order: (me, id) => coins.order(me, id),
        verifyBazaar: (me, input) => coins.verifyBazaar(me, input),
        verifyGooglePlay: (me, input) => coins.verifyGooglePlay(me, input),
        handleCallback: (form) => coins.handleCallback(form)
    };
}
