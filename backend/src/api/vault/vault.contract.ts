/**
 * What the vault module lets the browser and other modules' schemas see: its schemas, the types
 * they infer, its port and its rules. Nothing here reaches the database; another module's schemas,
 * types and routes import this file rather than `index.ts`, so the browser's typecheck never meets
 * a decorated entity.
 */
export {
    stakeQuote,
    vaultAmountInput,
    vaultBreakInput,
    vaultGame,
    vaultGames,
    vaultGamesQuery,
    vaultState,
    vaultTermsInput
} from './vault.schema.ts';
export {
    type StakeQuote,
    type VaultGame,
    type VaultGames,
    type VaultPort,
    type VaultState
} from './vault.types.ts';
export {
    BREAK_DAYS,
    type BreakDays,
    coinOf,
    ELIGIBILITIES,
    type Eligibility,
    eligibilityOf,
    ESCROW_STATES,
    type EscrowState,
    fitsVault,
    GAME_PRIZE_PER_PLAYER,
    houseOf,
    LADDER_COINS,
    maskOf,
    MAX_FEE_BPS,
    MAX_STAKE_COINS,
    MAX_STAKE_NURA,
    MAX_STAKE_WEI,
    MIN_FEE_BPS,
    MIN_TABLE_STAKE,
    onLadder,
    potOf,
    prizeFor,
    prizeOf,
    prizeShareOf,
    prizeTotalOf,
    seatsOfMask,
    STAKE_LADDER,
    STAKE_STEP_WEI,
    type Standing as VaultStanding,
    TABLE_ENTRY_FEE,
    TABLE_PRIZE_MIN,
    TABLE_PRIZE_PER_PLAYER,
    WEI_PER_NURA,
    weiOf,
    winnerShareOf
} from './vault.policy.ts';
