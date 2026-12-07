import { createResource, createSignal, createStore, untrack, type Getter } from 'azerothjs';

import { ApiError, client, type VaultState, type WalletCall } from '../../../shared/api/api.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { whyRefused } from '../../games/lib/open-table.ts';
import { REFUSAL_OF, readyToSend, type SendRefusal } from '../lib/wallet-call.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useAccount } from '../../account/stores/account.store.ts';
import { useRealtime } from '../../../shared/api/realtime.store.ts';
import { useWallet } from './wallet.store.ts';

export type VaultOutcome = SendRefusal | 'reverted' | 'pending';

export const VAULT_COPY: Record<VaultOutcome, MessageKey> = {
    rejected: 'vault.rejected',
    reverted: 'vault.reverted',
    pending: 'vault.pending',
    unavailable: 'vault.unavailable',
    'wrong-chain': 'vault.wrongChain',
    locked: 'vault.locked',
    asking: 'vault.asking',
    'no-wallet': 'vault.noWallet',
    'wrong-account': 'vault.wrongAccount',
    'wallet-failed': 'vault.walletFailed',
    'no-funds': 'wallet.error.funds'
};

const RECEIPT_WAIT_MS = 1_500;
const RECEIPT_TRIES = 40;

export interface VaultApi
{
    state: Getter<VaultState | null>;
    open: Getter<boolean>;
    loading: Getter<boolean>;
    failed: Getter<boolean>;
    error: Getter<unknown>;
    unreached: Getter<boolean>;
    busy: Getter<boolean>;
    moved: Getter<number>;
    refresh(): Promise<void>;
    listen(): () => void;
    accept(): Promise<MessageKey | null>;
    rest(days: 1 | 7 | 30): Promise<MessageKey | null>;
    send(compose: () => Promise<WalletCall>, onHash?: (hash: string) => Promise<unknown>): Promise<MessageKey | null>;
    reset(): void;
}

const refusedBy = (error: unknown) =>
    error instanceof ApiError && error.code === 'chain-unreachable' ? 'vault.unreached' : whyRefused(error, 'vault.unavailable');

export const useVault = createStore((): VaultApi =>
{
    const account = useAccount();
    const wallet = useWallet();

    const [busy, setBusy] = createSignal(false);

    const [moved, setMoved] = createSignal(0);

    let waits: (() => void)[] = [];

    let holds = 0;

    let age = 0;

    let unring: (() => void) | null = null;

    const quiet = () =>
    {
        unring?.();
        unring = null;
        holds = 0;
        age += 1;
    };

    const state = createResource(
        () => account.user()?.id ?? null,
        () => client.vault.state(),
        { name: 'vault.state' }
    );

    const settled = (hash: string): Promise<boolean | null> =>
        new Promise((resolve) =>
        {
            let left = RECEIPT_TRIES;

            const look = () =>
            {
                void wallet.settled(hash).then((status) =>
                {
                    if (status !== null)
                    {
                        resolve(status);
                        return;
                    }

                    left -= 1;

                    if (left === 0)
                    {
                        resolve(null);
                        return;
                    }

                    waits.push(runtime().clock.after(RECEIPT_WAIT_MS, look));
                });
            };

            look();
        });

    const ours = (call: WalletCall) => readyToSend(wallet, call.from, call.chainId);

    const sent = async (compose: () => Promise<WalletCall>, onHash?: (hash: string) => Promise<unknown>): Promise<MessageKey | null> =>
    {
        if (busy())
        {
            return VAULT_COPY.asking;
        }

        setBusy(true);

        try
        {
            const call = await compose();
            const blocked = await ours(call);

            if (blocked !== null)
            {
                return VAULT_COPY[blocked];
            }

            const hash = await wallet.send(call.to, call.data, {
                value: call.value,
                ...(call.gasPrice === undefined ? {} : { gasPrice: call.gasPrice })
            });

            if (hash === null)
            {
                return VAULT_COPY[REFUSAL_OF[wallet.failure() ?? 'unknown']];
            }

            await onHash?.(hash).catch(() => undefined);

            const ok = await settled(hash);

            await state.refetch();

            if (ok === null)
            {
                return VAULT_COPY.pending;
            }

            return ok ? null : VAULT_COPY.reverted;
        }
        catch (error)
        {
            return refusedBy(error);
        }
        finally
        {
            setBusy(false);
        }
    };

    const answered = async (ask: () => Promise<unknown>): Promise<MessageKey | null> =>
    {
        try
        {
            await ask();
            await state.refetch();
            return null;
        }
        catch (error)
        {
            return refusedBy(error);
        }
    };

    return {
        state: () => state.data() ?? null,
        open: () => state.data()?.configured === true,
        loading: () => state.loading(),
        failed: () => state.error() !== null,
        error: state.error,
        unreached: () =>
        {
            const error = state.error();
            return error instanceof ApiError && error.code === 'chain-unreachable';
        },
        busy,
        moved,

        async refresh()
        {
            setMoved((count) => count + 1);
            await state.refetch();
        },

        listen()
        {
            holds += 1;

            if (unring === null && untrack(() => state.data()) !== undefined && !untrack(() => state.loading()))
            {
                void state.refetch();
            }

            unring ??= useRealtime().onNudge((scope, id) =>
            {
                if (scope === 'me' && (id === undefined || id === 'vault') && untrack(() => account.user()) !== null)
                {
                    setMoved((count) => count + 1);
                    void state.refetch();
                }
            });

            const from = age;
            let held = true;

            return () =>
            {
                if (!held || from !== age)
                {
                    return;
                }

                held = false;
                holds -= 1;

                if (holds === 0)
                {
                    quiet();
                }
            };
        },

        accept: () => answered(() => client.vault.accept({ input: { adult: true } })),

        rest: (days) => answered(() => client.vault.rest({ input: { days } })),

        send: sent,

        reset()
        {
            for (const cancel of waits)
            {
                cancel();
            }
            waits = [];
            quiet();
            setBusy(false);
        }
    };
});
