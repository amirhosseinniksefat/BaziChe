import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ShopItem } from './shop-item.entity.ts';
import { User } from '../../auth/index.ts';

import type { OrderState } from '../shop.policy.ts';

/**
 * One order: a look or a bundle priced in coins for one buyer and one recipient (the buyer, or a
 * friend), paid for at once from the buyer's coin balance and delivered in the same transaction.
 * There is no quote, no wallet and no transaction hash any more: `paid_at` is the payment.
 *
 * paid -> refunded when the staff give it back (the coins returned with the looks). `failed` is
 * for an order the staff mark failed by hand; a purchase that cannot be paid never writes a row.
 */
@Check('shop_orders_state_known', `state in ('paid', 'failed', 'refunded')`)
@Check('shop_orders_price_positive', `price > 0`)
@Check('shop_orders_paid_when', `(state in ('paid', 'refunded')) = (paid_at is not null)`)
@Check('shop_orders_delivered_when', `(state in ('paid', 'refunded')) = (delivered is not null)`)
@Check('shop_orders_refunded_when', `(state = 'refunded') = (refunded_at is not null)`)
@Check('shop_orders_failure_when', `(state = 'failed') = (failure is not null)`)
@Index('shop_orders_buyer', ['buyerId', 'createdAt'])
@Entity('shop_orders')
export class ShopOrder
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'buyer_id', type: 'uuid' })
    buyerId!: string;

    @Column({ name: 'recipient_id', type: 'uuid' })
    recipientId!: string;

    @Column({ name: 'item_id', type: 'varchar', length: 40 })
    itemId!: string;

    /** Whole coins, as paid. */
    @Column({ type: 'integer' })
    price!: number;

    @Column({ type: 'varchar', length: 16 })
    state!: OrderState;

    /** The word the shop refused the purchase with. */
    @Column({ type: 'varchar', length: 48, nullable: true })
    failure!: string | null;

    /** Whether the sale gave the recipient anything: a look they already owned by then gives nothing. */
    @Column({ type: 'boolean', nullable: true })
    delivered!: boolean | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
    paidAt!: Date | null;

    @Column({ name: 'refunded_at', type: 'timestamptz', nullable: true })
    refundedAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'buyer_id', referencedColumnName: 'id' })
    buyer!: Relation<User>;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'recipient_id', referencedColumnName: 'id' })
    recipient!: Relation<User>;

    @ManyToOne(() => ShopItem)
    @JoinColumn({ name: 'item_id', referencedColumnName: 'id' })
    item!: Relation<ShopItem>;
}
