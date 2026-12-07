import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A single-use phone verification code.
 *
 * The same three properties as a phone code's sibling, the email code: unpredictable (six digits from
 * `crypto.randomInt`, not a sequence), short-lived (ten minutes), and consumed exactly once — the
 * conditional UPDATE that burns it only matches an unconsumed, unexpired row, so two requests
 * replaying one code race in the database and exactly one wins. The code itself is never stored:
 * only its SHA-256, so a database read does not hand out live codes.
 */
@Index('phone_codes_expires_at_idx', ['expiresAt'])
@Entity('phone_codes')
export class PhoneCode
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    /** A normalized `+98…` number. */
    @Column({ type: 'text' })
    phone!: string;

    /** SHA-256 of the six digits, hex. */
    @Column({ name: 'code_hash', type: 'text' })
    codeHash!: string;

    @Column({ name: 'issued_at', type: 'timestamptz', default: () => 'now()' })
    issuedAt!: Date;

    @Column({ name: 'expires_at', type: 'timestamptz' })
    expiresAt!: Date;

    @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
    consumedAt!: Date | null;
}
