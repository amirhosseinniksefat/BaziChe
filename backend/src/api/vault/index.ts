/** Vault: staking coins on tables, escrows and the terms people accept. The module's public surface. */
import { EscrowSeat } from './entities/escrow-seat.entity.ts';
import { Escrow } from './entities/escrow.entity.ts';
import { PaidAccount } from './entities/paid-account.entity.ts';

export * from './vault.contract.ts';
export { createVaultAdmin, stuckOf } from './vault.admin.ts';
export { createVaultPort, type VaultPortDeps } from './vault.port.ts';
export { rateOf, setUsdRate, usdRate } from './vault.rate.ts';
/** The chain modules (donations, markets, admin money) still build wallet calls through this. */
export { wireCall } from '../../core/chain/vault.ts';
export {
    createStakeService,
    type StakeHooks,
    type StakeSweep
} from './vault.service.ts';
export { EscrowSeat, Escrow, PaidAccount };

/** The module's entities, for the data source. */
export const VAULT_ENTITIES = [EscrowSeat, Escrow, PaidAccount];
