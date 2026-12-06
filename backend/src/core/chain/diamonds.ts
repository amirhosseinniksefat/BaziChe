import {
    BaseError,
    defineChain,
    encodeFunctionData,
    getAddress,
    isAddress,
    keccak256,
    parseAbi,
    TransactionReceiptNotFoundError,
    type Address,
    type Hex
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { boundedClient, refusedByContract } from './client.ts';
import { gasFloorOf } from './vault.ts';

/** `ArcadeDiamonds` (BZDMD): an ERC-20 the treasury holds stock of and sends to buyers. */
export const DIAMONDS_ABI = parseAbi([
    'function transfer(address to, uint256 amount) returns (bool)',
    'function balanceOf(address owner) view returns (uint256)'
]);

/** A transfer signed but maybe not yet seen by the network: kept whole, so a retry sends the very same one. */
export interface SignedCredit
{
    hash: Hex;
    raw: Hex;
    nonce: number;
}

export interface DiamondsChainSettings
{
    rpcUrl: string;
    chainId: string;
    token: string;
    treasuryKey: string;
}

/**
 * What the server does with the Diamonds token: send a buyer what they paid for, from the treasury.
 *
 * A send is signed first and kept on its order, then broadcast, so a pass that dies between the two
 * leaves a transfer the next pass sends again rather than a second one. The nonce is the chain's
 * own count for the treasury, read each time: the credit sweep is the treasury's only sender, and
 * runs one order at a time under a lock, so two transfers never take the same nonce.
 */
export interface DiamondsChain
{
    configured: boolean;
    /** Whether the treasury could send this now: false when the token would refuse it (too little stock). */
    sendable(to: Address, amount: bigint): Promise<boolean>;
    /** The next nonce the network will take from the treasury, counting what it already holds. */
    nextNonce(): Promise<number>;
    /** The nonce of the last transfer the chain has mined from the treasury, plus one. */
    minedNonce(): Promise<number>;
    sign(to: Address, amount: bigint, nonce: number): Promise<SignedCredit>;
    /** Sends a signed transfer; one the network already has is not an error. */
    broadcast(raw: Hex): Promise<void>;
    mined(hash: Hex): Promise<'success' | 'reverted' | 'pending'>;
}

const ALREADY_SENT = /already known|known transaction|already imported|nonce too low/i;

export function createDiamondsChain(settings: DiamondsChainSettings): DiamondsChain
{
    const chainId = Number(settings.chainId);
    const configured = settings.rpcUrl !== ''
        && isAddress(settings.token)
        && Number.isSafeInteger(chainId)
        && chainId > 0
        && /^0x[0-9a-fA-F]{64}$/.test(settings.treasuryKey);
    const token = configured ? getAddress(settings.token) : null;
    const account = configured ? privateKeyToAccount(settings.treasuryKey as Hex) : null;
    const floor = gasFloorOf(chainId);
    const chain = defineChain({
        id: configured ? chainId : 1,
        name: 'NuraChain',
        nativeCurrency: { name: 'Nura', symbol: 'NURA', decimals: 18 },
        rpcUrls: { default: { http: [configured ? settings.rpcUrl : 'http://127.0.0.1'] } }
    });
    const reader = () => boundedClient(settings.rpcUrl);

    const ready = () =>
    {
        if (token === null || account === null)
        {
            throw new Error('The Diamonds token is not configured.');
        }

        return { token, account };
    };

    const transferData = (to: Address, amount: bigint) => encodeFunctionData({ abi: DIAMONDS_ABI, functionName: 'transfer', args: [to, amount] });

    return {
        configured,

        async sendable(to, amount)
        {
            const { token: at, account: from } = ready();

            try
            {
                await reader().call({ account: from.address, to: at, data: transferData(to, amount) });
                return true;
            }
            catch (error)
            {
                if (refusedByContract(error))
                {
                    return false;
                }

                throw error;
            }
        },

        nextNonce: () => reader().getTransactionCount({ address: ready().account.address, blockTag: 'pending' }),

        minedNonce: () => reader().getTransactionCount({ address: ready().account.address, blockTag: 'latest' }),

        async sign(to, amount, nonce)
        {
            const { token: at, account: from } = ready();
            const data = transferData(to, amount);
            const [gas, live] = await Promise.all([
                reader().estimateGas({ account: from.address, to: at, data }),
                reader().getGasPrice()
            ]);
            const raw = await from.signTransaction({
                chainId: chain.id,
                type: 'legacy',
                to: at,
                data,
                nonce,
                gas: gas + gas / 5n,
                gasPrice: live > floor ? live : floor
            });

            return { hash: keccak256(raw), raw, nonce };
        },

        async broadcast(raw)
        {
            try
            {
                await reader().sendRawTransaction({ serializedTransaction: raw });
            }
            catch (error)
            {
                if (error instanceof BaseError && ALREADY_SENT.test(error.message))
                {
                    return;
                }

                throw error;
            }
        },

        async mined(hash)
        {
            try
            {
                const receipt = await reader().getTransactionReceipt({ hash });
                return receipt.status === 'success' ? 'success' : 'reverted';
            }
            catch (error)
            {
                if (error instanceof BaseError && error.walk((cause) => cause instanceof TransactionReceiptNotFoundError) !== null)
                {
                    return 'pending';
                }

                throw error;
            }
        }
    };
}
