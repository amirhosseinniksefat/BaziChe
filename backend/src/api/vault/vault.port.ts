import type { createStakeService } from './vault.service.ts';
import type { VaultPort } from './vault.types.ts';

/** What createVaultPort is given by the composition root. */
export interface VaultPortDeps
{
    stakes: ReturnType<typeof createStakeService>;
}

/** Vault: staking coins on tables, escrows and the terms people accept: the port the routes call. */
export function createVaultPort({ stakes }: VaultPortDeps): VaultPort
{
    return {
        state: (me) => stakes.state(me),
        accept: (me) => stakes.accept(me),
        rest: (me, days) => stakes.rest(me, days),
        games: (me, cursor) => stakes.games(me, cursor)
    };
}
