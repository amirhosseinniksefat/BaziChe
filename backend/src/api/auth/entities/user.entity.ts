import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Check('users_handle_shape', `length(handle) between 2 and 32 and handle !~ '[[:space:][:cntrl:]]' and handle !~ '^[._-]' and handle !~ '[._-]$' and handle !~ '[/?#@!$&''()*+,;=:%<>"|{}^~]' and strpos(handle, '[') = 0 and strpos(handle, ']') = 0 and strpos(handle, chr(92)) = 0`)
@Check('users_hue_range', `hue between 0 and 359`)
@Check('users_minor_no_strangers', `not (is_minor and allow_stranger_messages)`)
@Check('users_email_shape', `email is null or email ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$'`)
@Check('users_phone_shape', `phone is null or phone ~ '^\\+98[0-9]{10}$'`)
@Entity('users')
export class User
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    /**
     * The @handle. Unique, case-insensitively.
     *
     * The uniqueness lives in a `citext` column with a unique index, not in application code:
     * two people claiming the same handle in the same millisecond is a race a `select` then
     * `insert` cannot win, and the only thing that can arbitrate it is the database.
     *
     * The handle is also the username a player signs in with, so it is claimed at registration
     * and never auto-generated for a password account.
     */
    @Column({ type: 'citext', unique: true })
    handle!: string;

    @Column({ name: 'display_name', type: 'text' })
    displayName!: string;

    @Column({ type: 'text', default: '' })
    bio!: string;

    @Column({ type: 'text', nullable: true })
    avatar!: string | null;

    /** The avatar hue, 0-359. Derived once at creation so a face does not change colour later. */
    @Column({ type: 'smallint' })
    hue!: number;

    /**
     * Teen safety. Enforced by the SERVER - it gates stranger DMs, invites and discovery - and
     * not by the badge the profile renders. A flag that only draws a badge is decoration.
     */
    @Column({ name: 'is_minor', type: 'boolean', default: false })
    isMinor!: boolean;

    @Column({ name: 'is_suspended', type: 'boolean', default: false })
    isSuspended!: boolean;

    /**
     * Whether somebody nobody has befriended may write to this account.
     *
     * `users_minor_no_strangers` is a CHECK over this and `is_minor` together, so a minor who
     * allows stranger messages is not a row this database can hold whoever writes it.
     */
    @Column({ name: 'allow_stranger_messages', type: 'boolean', default: true })
    allowStrangerMessages!: boolean;

    /** Whether presence is published at all. Invisible means invisible to everyone but friends. */
    @Column({ name: 'show_online', type: 'boolean', default: true })
    showOnline!: boolean;

    /**
     * The password's scrypt hash, `scrypt$<salt hex>$<hash hex>`. Null for a guest, who has no
     * password until registration sets one. Never the password itself, and never read back out
     * of this column except to check a sign-in.
     */
    @Column({ name: 'password_hash', type: 'text', nullable: true })
    passwordHash!: string | null;

    /**
     * The email address, normalized to lower case. Unique when set, so one address names one
     * account and the activation code can never be confused between two accounts sharing an
     * address. Null for a guest, who has no email until registration sets one.
     */
    @Column({ type: 'citext', nullable: true, unique: true })
    email!: string | null;

    /** When the address was proven by the activation code. Null until then: unverified is not verified. */
    @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
    emailVerifiedAt!: Date | null;

    /**
     * When the player confirmed they are 18 or older, at registration. The stores require the
     * confirmation for a casino-style app, so the answer is stored rather than trusted to the
     * form that asked it. Null for a guest, who was never asked.
     */
    @Column({ name: 'adult_confirmed_at', type: 'timestamptz', nullable: true })
    adultConfirmedAt!: Date | null;

    /**
     * The Iranian mobile number, normalized to `+98…`. Unique when set, so one number names one
     * account and a purchase can never be confused between two accounts sharing a number. Null
     * for a guest, who has no number until registration sets one. Collected at registration,
     * never verified by SMS at signup — the activation code goes to the email instead.
     */
    @Column({ type: 'text', nullable: true, unique: true })
    phone!: string | null;

    /** When the number was proven by a code. Null until then: unverified is not verified. */
    @Column({ name: 'phone_verified_at', type: 'timestamptz', nullable: true })
    phoneVerifiedAt!: Date | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt!: Date;

    /**
     * Coarse, and deliberately so: written at most once a minute on activity. Live presence is
     * the WebSocket's business and never touches Postgres - a write per heartbeat per user is
     * how a presence system becomes the database's biggest table.
     */
    @Column({ name: 'last_seen_at', type: 'timestamptz', nullable: true })
    lastSeenAt!: Date | null;
}
