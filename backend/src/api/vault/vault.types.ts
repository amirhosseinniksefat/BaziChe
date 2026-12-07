import type { Infer } from '@azerothjs/schema';
import type { vaultGames, vaultGame, vaultState, stakeQuote } from './vault.schema.ts';
import type { BreakDays } from './vault.policy.ts';

export type VaultState = Infer<typeof vaultState>;

export type VaultGame = Infer<typeof vaultGame>;

export type VaultGames = Infer<typeof vaultGames>;

export type StakeQuote = Infer<typeof stakeQuote>;

export interface VaultPort
{
    state(me: string): Promise<VaultState>;

    accept(me: string): Promise<VaultState>;

    rest(me: string, days: BreakDays): Promise<VaultState>;

    games(me: string, cursor: string | null): Promise<VaultGames>;
}
