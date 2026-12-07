import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { Escrow } from './escrow.entity.ts';
import { User } from '../../auth/index.ts';

@Check('escrow_seats_seat_range', `seat between 0 and 8`)
@Check('escrow_seats_address_shape', `address ~ '^0x[0-9a-f]{40}$'`)
@Check('escrow_seats_nonce_shape', `nonce ~ '^0x[0-9a-f]{64}$'`)
@Check('escrow_seats_commitment_shape', `commitment ~ '^0x[0-9a-f]{64}$'`)
@Check('escrow_seats_secret_shape', `secret ~ '^0x[0-9a-f]{64}$'`)
@Index('escrow_seats_nonce', ['nonce'], { unique: true })
@Index('escrow_seats_user', ['userId'])
@Entity('escrow_seats')
export class EscrowSeat
{
    @PrimaryColumn({ name: 'escrow_id', type: 'uuid' })
    escrowId!: string;

    @PrimaryColumn({ type: 'smallint' })
    seat!: number;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    /**
     * The wallet address this seat staked from. Coin games have no wallet, so theirs is null;
     * the column stays for the test-era rows, and the shape check passes on null.
     */
    @Column({ type: 'varchar', length: 42, nullable: true })
    address!: string | null;

    @Column({ type: 'varchar', length: 66 })
    nonce!: string;

    @Column({ type: 'varchar', length: 66 })
    commitment!: string;

    @Column({ type: 'varchar', length: 66 })
    secret!: string;

    @Column({ type: 'timestamptz' })
    deadline!: Date;

    /**
     * The wallet's signature over the stake. Coin stakes are consented by the signed-in account
     * pressing ready, so there is no signature and this is null. The column stays for the
     * test-era rows.
     */
    @Column({ type: 'text', nullable: true })
    signature!: string | null;

    @ManyToOne(() => Escrow, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'escrow_id', referencedColumnName: 'id' })
    escrow!: Relation<Escrow>;

    @ManyToOne(() => User)
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: Relation<User>;
}
