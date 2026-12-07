import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';

import { User } from '../../auth/index.ts';
import type { LedgerReason } from '../coins.policy.ts';

/**
 * One move of coins, written in the same transaction as the balance it leaves: what moved, what
 * it left, why, and what it was for. `idempotency_key` is the move's own name (`pack:<token>`,
 * `table-win:<match>:<user>`): the unique index on it makes a second try of the same move a
 * no-op instead of a second payment.
 */
@Check('coin_ledger_reason_known', `reason in ('signup', 'daily', 'pack', 'table-entry', 'table-win', 'table-refund', 'shop', 'shop-refund', 'gift', 'grant', 'admin')`)
@Check('coin_ledger_balance_after', `balance_after >= 0`)
@Index('coin_ledger_user', ['userId', 'createdAt'])
@Index('coin_ledger_key', ['idempotencyKey'], { unique: true, where: 'idempotency_key is not null' })
@Entity('coin_ledger')
export class CoinLedger
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id' })
    user!: Relation<User>;

    /** What moved: positive in, negative out. Never zero. */
    @Column({ type: 'integer' })
    amount!: number;

    /** The balance after this move: the row's own proof the balance never went below zero. */
    @Column({ name: 'balance_after', type: 'integer' })
    balanceAfter!: number;

    @Column({ type: 'varchar', length: 16 })
    reason!: LedgerReason;

    /** The order, match or shop order the move was for, when there is one. */
    @Column({ name: 'ref_id', type: 'varchar', length: 64, nullable: true })
    refId!: string | null;

    /** The move's own name, unique when set: a second try of the same move is refused by the index. */
    @Column({ name: 'idempotency_key', type: 'varchar', length: 96, nullable: true })
    idempotencyKey!: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;
}
