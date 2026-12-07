import { Check, Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn, type Relation } from 'typeorm';

import { User } from '../../auth/index.ts';

/**
 * One account's coins: the balance itself, and the daily claim's place in it. The row is made the
 * first time the account is looked at, holding the starting coins; there is no row for an account
 * that never asked. The balance is the only number the game trusts: every move of it writes a
 * `coin_ledger` row in the same transaction.
 */
@Check('coin_balances_non_negative', `balance >= 0 and daily_streak >= 0`)
@Entity('coin_balances')
export class CoinBalance
{
    @PrimaryColumn({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @OneToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id' })
    user!: Relation<User>;

    /** The coins held: never below zero, never a fraction. */
    @Column({ type: 'integer', default: 0 })
    balance!: number;

    /** When the daily claim was last taken, in Tehran's day; null when never. */
    @Column({ name: 'last_daily_at', type: 'timestamptz', nullable: true })
    lastDailyAt!: Date | null;

    /** Days in a row the claim was taken, up to `STREAK_DAYS`. */
    @Column({ name: 'daily_streak', type: 'integer', default: 0 })
    dailyStreak!: number;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;
}
