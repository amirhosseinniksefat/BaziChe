import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn, type Relation } from 'typeorm';

import { User } from '../../auth/index.ts';
import type { DiamondOrderState, PayCurrency, PayMethod } from '../diamonds.policy.ts';

/**
 * One pack someone set out to pay for, written before the provider is asked, so a payment the
 * provider takes always has a row to land on. `providerRef` is the provider's own id for it (a
 * Zarinpal authority, a Zibal trackId), what a confirmation is matched by.
 *
 * open -> paid (the provider confirmed the money) -> credited (the Diamonds were mined into the
 * buyer's wallet); open -> failed when the payment did not happen, paid -> failed only when the
 * transfer itself reverted, which the staff look at by hand.
 */
@Check('diamond_orders_state_known', `state in ('open', 'paid', 'credited', 'failed')`)
@Check('diamond_orders_method_known', `method in ('zarinpal', 'zibal')`)
@Check('diamond_orders_amount_positive', `amount > 0 and diamonds > 0 and bonus >= 0`)
@Index('diamond_orders_buyer', ['buyerId', 'createdAt'])
@Check('diamond_orders_paid_when', `state not in ('paid', 'credited') or paid_at is not null`)
@Check('diamond_orders_credited_when', `(state = 'credited') = (credited_at is not null and tx_hash is not null)`)
@Check('diamond_orders_failure_when', `(state = 'failed') = (failure is not null)`)
@Check('diamond_orders_hash_shape', `tx_hash is null or tx_hash ~ '^0x[0-9a-f]{64}$'`)
@Index('diamond_orders_ref', ['method', 'providerRef'], { unique: true, where: 'provider_ref is not null' })
@Index('diamond_orders_due', ['state', 'createdAt'], { where: `state in ('open', 'paid')` })
@Entity('diamond_orders')
export class DiamondOrder
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'buyer_id', type: 'uuid' })
    buyerId!: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'buyer_id' })
    buyer!: Relation<User>;

    /** The Diamonds paid for. */
    @Column({ type: 'integer' })
    diamonds!: number;

    /** The free Diamonds on top, as the pack was sold. */
    @Column({ type: 'integer' })
    bonus!: number;

    @Column({ type: 'varchar', length: 16 })
    method!: PayMethod;

    /** The price, in the currency's smallest unit the provider takes (rials, cents). */
    @Column({ type: 'numeric', precision: 24, scale: 0 })
    amount!: string;

    @Column({ type: 'varchar', length: 3 })
    currency!: PayCurrency;

    @Column({ type: 'varchar', length: 16, default: 'open' })
    state!: DiamondOrderState;

    @Column({ name: 'provider_ref', type: 'varchar', length: 64, nullable: true })
    providerRef!: string | null;

    /** The wallet the Diamonds go to, as it was when the order was opened. */
    @Column({ name: 'buyer_address', type: 'varchar', length: 42, nullable: true })
    buyerAddress!: string | null;

    /** The provider's proof the money arrived: Zarinpal's `ref_id`, NOWPayments' `payment_id`. */
    @Column({ name: 'paid_ref', type: 'varchar', length: 64, nullable: true })
    paidRef!: string | null;

    @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
    paidAt!: Date | null;

    /**
     * The transfer that credits the order, signed before it is sent and kept whole, so a pass that
     * dies after signing sends this same transfer again instead of a second one.
     */
    @Column({ name: 'tx_hash', type: 'varchar', length: 66, nullable: true })
    txHash!: string | null;

    @Column({ name: 'tx_raw', type: 'text', nullable: true })
    txRaw!: string | null;

    @Column({ name: 'tx_nonce', type: 'integer', nullable: true })
    txNonce!: number | null;

    @Column({ name: 'credited_at', type: 'timestamptz', nullable: true })
    creditedAt!: Date | null;

    /** Why the order stopped: the buyer cancelled, the provider refused, the transfer reverted. */
    @Column({ type: 'varchar', length: 48, nullable: true })
    failure!: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;
}
