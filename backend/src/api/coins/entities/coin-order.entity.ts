import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn, type Relation } from 'typeorm';

import { User } from '../../auth/index.ts';
import type { CoinOrderState } from '../coins.policy.ts';

/**
 * One pack someone set out to buy from Myket, written before Myket is asked, so a payment Myket
 * takes always has a row to land on. `purchase_token` is Myket's own id for it: what a callback
 * and a verification are matched by, and what a second delivery of the same purchase is refused by.
 *
 * open -> paid (Myket verified the purchase) -> credited (the coins reached the balance);
 * open -> failed when the purchase did not happen. The product is consumed after the credit, so a
 * credited order with no `consumed_at` is one the sweep still owes a consume to.
 */
@Check('coin_orders_state_known', `state in ('open', 'paid', 'credited', 'failed')`)
@Check('coin_orders_amount_positive', `coins > 0 and bonus >= 0 and price > 0`)
@Check('coin_orders_paid_when', `state not in ('paid', 'credited') or paid_at is not null`)
@Check('coin_orders_credited_when', `(state = 'credited') = (credited_at is not null)`)
@Check('coin_orders_failure_when', `(state = 'failed') = (failure is not null)`)
@Index('coin_orders_buyer', ['buyerId', 'createdAt'])
@Index('coin_orders_token', ['purchaseToken'], { unique: true, where: 'purchase_token is not null' })
@Index('coin_orders_due', ['state', 'createdAt'], { where: `state in ('open', 'paid')` })
@Index('coin_orders_unconsumed', ['state', 'createdAt'], { where: `state = 'credited' and consumed_at is null` })
@Entity('coin_orders')
export class CoinOrder
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'buyer_id', type: 'uuid' })
    buyerId!: string;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'buyer_id' })
    buyer!: Relation<User>;

    /** The pack's SKU, exactly as each store's panel spells it. The same id on Myket and on Bazaar. */
    @Column({ type: 'varchar', length: 32 })
    sku!: string;

    /** Which store sold it: Myket, through its web payment page, or Bazaar, through its app. */
    @Column({ type: 'varchar', length: 16, default: 'myket' })
    store!: string;

    /** The coins paid for. */
    @Column({ type: 'integer' })
    coins!: number;

    /** The free coins on top, as the pack was sold. */
    @Column({ type: 'integer' })
    bonus!: number;

    /** The price, in toman, as the pack was sold. */
    @Column({ type: 'integer' })
    price!: number;

    /** The discount code used for this order, upper-cased, or null when no code was used: the use it took is given back if the order fails. */
    @Column({ type: 'varchar', length: 32, nullable: true })
    code!: string | null;

    @Column({ type: 'varchar', length: 16, default: 'open' })
    state!: CoinOrderState;

    /** Myket's purchase token for this purchase, once there is one. */
    @Column({ name: 'purchase_token', type: 'varchar', length: 64, nullable: true })
    purchaseToken!: string | null;

    @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
    paidAt!: Date | null;

    @Column({ name: 'credited_at', type: 'timestamptz', nullable: true })
    creditedAt!: Date | null;

    /** When Myket accepted the consume of this purchase, so it may be bought again. */
    @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
    consumedAt!: Date | null;

    /** Why the order stopped: the buyer cancelled, Myket refused, or it ran out of time. */
    @Column({ type: 'varchar', length: 48, nullable: true })
    failure!: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;
}
