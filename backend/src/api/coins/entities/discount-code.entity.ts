import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * A discount code an admin made for the coin packs. The code is stored upper-cased and looked up
 * that way, so a code typed in lower case still works. The discount is paid in coins, not in
 * toman — a store charges its fixed panel price for a SKU — so `percent` says how many extra
 * coins the pack gives on top of its own 5% bonus, and at 100% the pack is free: no store
 * payment at all. `maxUses` null means the code never runs out; `usedCount` is taken and given
 * back inside the same transaction as the purchase, so a code is never over-used.
 */
@Check('discount_codes_percent_range', `percent between 1 and 100`)
@Check('discount_codes_uses_known', `used_count >= 0 and (max_uses is null or used_count <= max_uses)`)
@Index('discount_codes_code', ['code'], { unique: true })
@Entity('discount_codes')
export class DiscountCode
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    /** The code itself, upper-cased: what the buyer types and what the server looks up. */
    @Column({ type: 'varchar', length: 32 })
    code!: string;

    /** How much the pack grows, in percent: 1 to 100, where 100 is a free pack. */
    @Column({ type: 'integer' })
    percent!: number;

    /** How many times the code may be used in all, or null for no limit. */
    @Column({ name: 'max_uses', type: 'integer', nullable: true })
    maxUses!: number | null;

    /** How many times the code has been used: taken when an order opens, given back when it fails. */
    @Column({ name: 'used_count', type: 'integer', default: 0 })
    usedCount!: number;

    /** When the code stops working, or null for no end. */
    @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
    expiresAt!: Date | null;

    /** Whether the code works at all: an admin switches a code off without deleting it. */
    @Column({ type: 'boolean', default: true })
    active!: boolean;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;
}
