import { NotFoundError, type HttpError } from '@azerothjs/http';
import { In, IsNull, Not, type DataSource } from 'typeorm';

import { commitOf, freshBytes } from '../../core/chain/vault.ts';
import type { CoinService } from '../coins/coins.service.ts';
import { createCoinEscrow, type CoinEscrow } from '../coins/coins.escrow.ts';
import { CoinLedger } from '../coins/entities/coin-ledger.entity.ts';
import { EscrowSeat } from './entities/escrow-seat.entity.ts';
import { Escrow } from './entities/escrow.entity.ts';
import { Match } from '../matches/index.ts';
import { PaidAccount } from './entities/paid-account.entity.ts';
import { TableSeat } from '../tables/index.ts';
import { TableStake } from '../tables/index.ts';
import { Table } from '../tables/index.ts';
import { User } from '../auth/index.ts';
import { cursorOf, keyOf, keysetAfter, olderThan, type Keyed } from '../../core/lib/keyset.ts';
import type { VaultState } from './vault.types.ts';
import { audited, AUDIT_PAGE, RECENT, type AuditAsk, type Finding } from '../reconcile/reconcile.contract.ts';
import { gameOff, gameOn, lockTable, lockingAt, stillLocking, tableRefusal } from '../tables/index.ts';
import { eligibilityOf, GAME_PRIZE_PER_PLAYER, MAX_STAKE_COINS, onLadder, prizeFor, STAKE_LADDER, TABLE_ENTRY_FEE, TABLE_PRIZE_PER_PLAYER, fitsVault, seatsOfMask, winnerShareOf, type BreakDays, type Eligibility, type EscrowState } from './vault.policy.ts';

interface StandingRow
{
    minor: boolean;
    address: string | null;
    accepted: boolean;
    resting: boolean;
    break_until: Date | null;
}

interface EscrowRow
{
    id: string;
    table_id: string;
    match_id: string | null;
    game: string;
    amount: string;
    state: EscrowState;
    winners: number | null;
}

export interface StakeHooks
{
    begin(escrowId: string): Promise<string | null>;
    began(matchId: string): Promise<void>;
    changed(tableId: string, players: readonly string[]): Promise<void>;
}

export interface StakeSweep
{
    begun: number;
    sent: number;
    closed: number;
    failed: number;
    faults: { escrow: string; error: string }[];
}

/** How long a locked stake's randomness material stays valid, for the fairness proof. */
const STAKE_MS = 30 * 60 * 1000;

const SWEEP_MAX = 32;

const LIVE = `e.state in ('locking', 'open', 'settling', 'refunding')`;

const REFUSED = {
    'paid-wallet': () => tableRefusal('paid-wallet', 'Playing for coins needs a wallet account.'),
    'paid-minor': () => tableRefusal('paid-minor', 'Playing for coins is for adults only.'),
    'paid-terms': () => tableRefusal('paid-terms', 'Confirm the terms of playing for coins first.'),
    'paid-break': () => tableRefusal('paid-break', 'You asked for a break from playing for coins.')
} satisfies Record<Exclude<Eligibility, 'yes'>, () => HttpError>;

const notStake = () => tableRefusal('paid-stake', 'That is not a stake a table can be played for.');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GAMES_PAGE = 20;

interface PlayedRow extends Keyed
{
    id: string;
    game: string;
    amount: string;
    state: EscrowState;
    winners: number | null;
    created_at: Date;
    match_id: string | null;
    seat: number;
    seats: number;
}

interface AuditRow extends Keyed
{
    game: string;
    amount: string;
    state: EscrowState;
    winners: number | null;
    handles: string[] | null;
}

/**
 * The stakes a table is played for, in coins: the escrow locks every seat's entry when the
 * table fills, pays the winner when the match ends, and gives the entries back when the table
 * falls apart. There is no chain any more — the lock, the prize and the refund are ledger rows
 * under the escrow's own id, inside the caller's transaction, so a table settled twice still
 * pays once. The randomness material is still a commit per seat (a secret the server draws at
 * lock time, committed before the match is dealt, revealed on the fairness page), but nobody
 * signs anything: the signed-in account pressing ready is the consent.
 */
export function createStakeService(db: DataSource, coins: CoinService, hooks: StakeHooks)
{
    const escrow: CoinEscrow = createCoinEscrow(coins);

    const standingOf = async (me: string) =>
    {
        const row = await db.getRepository(User).createQueryBuilder('u')
            .select('u.is_minor', 'minor')
            .addSelect('(select w.address from wallets w where w.user_id = u.id order by w.last_used_at desc nulls last limit 1)', 'address')
            .addSelect('p.user_id is not null', 'accepted')
            .addSelect('coalesce(p.break_until > now(), false)', 'resting')
            .addSelect('p.break_until', 'break_until')
            .leftJoin(PaidAccount, 'p', 'p.user_id = u.id')
            .where('u.id = :me', { me })
            .getRawOne<StandingRow>();

        return {
            address: row?.address ?? null,
            minor: row?.minor ?? false,
            accepted: row?.accepted ?? false,
            onBreak: row?.resting ?? false,
            breakUntil: row?.resting === true ? row.break_until : null
        };
    };

    /**
     * Whether this account may sit at a coin table: age, terms, break — but never a wallet.
     * A password account has none, and a missing wallet must not lock every coin table for it.
     * The donations and the forecast markets still ask the wallet question themselves, through
     * the standing's address, because they still settle on a chain.
     */
    const playerOf = async (me: string) =>
    {
        const may = eligibilityOf(await standingOf(me), { wallet: false });

        if (may !== 'yes')
        {
            throw REFUSED[may]();
        }

        return me;
    };

    const seatsOf = async (escrowId: string) => await db.getRepository(EscrowSeat).find({
        where: { escrowId },
        order: { seat: 'ASC' }
    });

    const playersOf = async (escrowId: string) => (await seatsOf(escrowId)).map((seat) => seat.userId);

    const auditQuery = () => db.getRepository(Escrow).createQueryBuilder('e')
        .select('e.id', 'id')
        .addSelect('e.game', 'game')
        .addSelect('e.amount::text', 'amount')
        .addSelect('e.state', 'state')
        .addSelect('e.winners', 'winners')
        .addSelect('(select array_agg(u.handle::text order by s.seat) from escrow_seats s join users u on u.id = s.user_id where s.escrow_id = e.id)', 'handles')
        .addSelect(keyOf('e.created_at'), 'at_key');

    /**
     * One paid game against the coin ledger: the escrow's state, and whether the ledger holds
     * the moves that state promises. A lock is the worker's whatever the ledger says; a game
     * being paid is the sweep's. Anything else that disagrees is a person's to look at.
     */
    const compared = async (row: AuditRow) =>
    {
        if (row.state === 'locking' || row.state === 'settling' || row.state === 'failed')
        {
            return null;
        }

        const entry = Number(row.amount);
        const prizePerPlayer = prizeFor(row.game);
        const seats = await db.getRepository(EscrowSeat).find({ where: { escrowId: row.id }, order: { seat: 'ASC' } });
        const entries = await db.getRepository(CoinLedger).find({ where: { refId: row.id } });
        const byKey = new Map(entries.map((entryRow) => [entryRow.idempotencyKey, entryRow]));
        const handles = row.handles ?? [];
        const about = { game: row.game, amount: row.amount, who: handles.join(', ') };
        const found: Finding[] = [];

        const moved = (reason: string, userId: string) =>
            byKey.get(`${ reason }:${ row.id }:${ userId }`) ?? null;

        for (const seat of seats)
        {
            const debit = moved('table-entry', seat.userId);

            if (debit === null || debit.amount !== -entry)
            {
                found.push({
                    record: row.id,
                    kind: 'escrow-stakes',
                    db: { state: row.state, seats: String(seats.length), amount: row.amount },
                    chain: { entries: String(entries.length) },
                    about
                });

                return found;
            }
        }

        if (row.state === 'settled' && row.winners !== null)
        {
            const winners = seatsOfMask(row.winners);
            const share = winnerShareOf(seats.length, winners.length, prizePerPlayer);
            const named = (mask: number) => ({ seats: seatsOfMask(mask).join(','), winners: seatsOfMask(mask).map((seat) => handles[seat] ?? '').join(', ') });

            for (const seat of seats)
            {
                const won = winners.includes(seat.seat);
                const credit = moved('table-win', seat.userId);

                if (won && (credit === null || credit.amount !== share))
                {
                    found.push({ record: row.id, kind: 'escrow-winners', db: named(row.winners), chain: { winners: winners.join(',') }, about });

                    return found;
                }

                if (!won && credit !== null)
                {
                    found.push({ record: row.id, kind: 'escrow-winners', db: named(row.winners), chain: { winners: winners.join(',') }, about });

                    return found;
                }
            }
        }

        if (row.state === 'refunded')
        {
            for (const seat of seats)
            {
                const credit = moved('table-refund', seat.userId);

                if (credit === null || credit.amount !== entry)
                {
                    found.push({
                        record: row.id,
                        kind: 'escrow-stakes',
                        db: { state: row.state, seats: String(seats.length), amount: row.amount },
                        chain: { entries: String(entries.length) },
                        about
                    });

                    return found;
                }
            }
        }

        return found;
    };

    let running: Promise<StakeSweep> | null = null;
    let again = false;

    const begin = async (row: EscrowRow) =>
    {
        const matchId = await hooks.begin(row.id);

        if (matchId !== null)
        {
            await hooks.began(matchId);
        }

        await hooks.changed(row.table_id, await playersOf(row.id));

        return matchId === null ? 'closed' as const : 'begun' as const;
    };

    /**
     * Locks a full table's entries: one transaction inserts the escrow, debits every seat and
     * writes the seats' randomness material, then the match is dealt. A seat short on coins
     * fails the whole lock — nothing is debited — and the short seats are stood down instead,
     * so the table waits for a player who can pay.
     */
    const lockIfReady = async (tableId: string) =>
    {
        const locked = await db.transaction(async (tx) =>
        {
            await lockTable(tx, tableId);

            const table = await tx.getRepository(Table).findOne({ select: { id: true, game: true, status: true, seats: true }, where: { id: tableId } });
            const stake = await tx.getRepository(TableStake).findOne({ where: { tableId } });

            if (table === null || stake === null || table.status === 'closed' || !await gameOn(tx, tableId))
            {
                return null;
            }

            const busy = await tx.getRepository(Escrow).createQueryBuilder('e')
                .where('e.table_id = :tableId', { tableId })
                .andWhere(LIVE)
                .getExists();

            if (busy || await tx.getRepository(Match).existsBy({ tableId, finishedAt: IsNull() }))
            {
                return null;
            }

            const chairs = await tx.getRepository(TableSeat).find({ where: { tableId }, order: { seat: 'ASC' } });

            if (chairs.length !== table.seats || chairs.some((chair) => chair.userId === null || !chair.ready))
            {
                return null;
            }

            const entry = Number(stake.amount);
            const deadline = new Date(Date.now() + STAKE_MS);
            const opened = await tx.getRepository(Escrow).insert({
                tableId,
                game: table.game,
                amount: String(entry),
                feeBps: null,
                state: 'locking'
            });
            const escrowId = opened.identifiers[0].id as string;

            await escrow.lock(tx, escrowId, chairs.map((chair) => ({ userId: chair.userId as string, entry })));

            await tx.getRepository(EscrowSeat).insert(chairs.map((chair) =>
            {
                const secret = freshBytes();
                return {
                    escrowId,
                    seat: chair.seat,
                    userId: chair.userId as string,
                    address: null,
                    nonce: freshBytes(),
                    commitment: commitOf(secret),
                    secret,
                    deadline,
                    signature: null
                };
            }));

            return escrowId;
        }).catch(async (error: unknown) =>
        {
            if ((error as { code?: string }).code !== 'coins-funds')
            {
                throw error;
            }

            return null;
        });

        if (locked !== null)
        {
            const row = await db.getRepository(Escrow).findOne({ where: { id: locked } });

            if (row !== null)
            {
                const done = await begin({
                    id: row.id,
                    table_id: row.tableId,
                    match_id: row.matchId,
                    game: row.game,
                    amount: row.amount,
                    state: row.state,
                    winners: row.winners
                });

                return { locked, dropped: [] as string[], begun: done === 'begun' };
            }

            return { locked, dropped: [] as string[], begun: false };
        }

        // The lock failed for funds: nothing was debited. Stand down the seats that cannot pay.
        const table = await db.getRepository(Table).findOne({ select: { id: true }, where: { id: tableId } });
        const stake = table === null ? null : await db.getRepository(TableStake).findOne({ where: { tableId } });

        if (stake === null)
        {
            return { locked: null, dropped: [] as string[], begun: false };
        }

        const entry = Number(stake.amount);
        const chairs = await db.getRepository(TableSeat).find({ where: { tableId }, order: { seat: 'ASC' } });
        const shortSeats: string[] = [];

        for (const chair of chairs)
        {
            if (chair.userId !== null && (await coins.balanceOf(chair.userId)).coins < entry)
            {
                shortSeats.push(chair.userId);
            }
        }

        if (shortSeats.length > 0)
        {
            await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);
                await tx.getRepository(TableSeat).update({ tableId, userId: In(shortSeats) }, { ready: false });
            });
        }

        return { locked: null, dropped: shortSeats, begun: false };
    };

    const settleRow = async (row: EscrowRow) =>
    {
        const done = await db.transaction(async (tx) =>
        {
            const held = await tx.getRepository(Escrow).findOne({ where: { id: row.id, state: 'settling' }, lock: { mode: 'pessimistic_write' } });

            if (held === null)
            {
                return false;
            }

            const seats = await tx.getRepository(EscrowSeat).find({ where: { escrowId: row.id }, order: { seat: 'ASC' } });
            const winners = seatsOfMask(held.winners ?? 0).map((seat) => seats[seat]?.userId).filter((userId): userId is string => userId !== undefined);
            const entry = Number(held.amount);

            await escrow.settle(tx, held.id, winners, entry, seats.length, prizeFor(held.game));
            await tx.getRepository(Escrow).update({ id: held.id }, { state: 'settled', error: null, updatedAt: () => 'now()' });

            return true;
        });

        if (done)
        {
            await hooks.changed(row.table_id, await playersOf(row.id));
        }

        return done ? 'closed' as const : 'waiting' as const;
    };

    const refundRow = async (row: EscrowRow) =>
    {
        const done = await db.transaction(async (tx) =>
        {
            const held = await tx.getRepository(Escrow).findOne({ where: { id: row.id, state: 'refunding' }, lock: { mode: 'pessimistic_write' } });

            if (held === null)
            {
                return false;
            }

            const seats = await tx.getRepository(EscrowSeat).find({ where: { escrowId: row.id }, order: { seat: 'ASC' } });
            const entry = Number(held.amount);

            await escrow.refund(tx, held.id, seats.map((seat) => ({ userId: seat.userId, entry })));
            await tx.getRepository(Escrow).update({ id: held.id }, { state: 'refunded', winners: null, error: null, updatedAt: () => 'now()' });

            return true;
        });

        if (done)
        {
            await hooks.changed(row.table_id, await playersOf(row.id));
        }

        return done ? 'closed' as const : 'waiting' as const;
    };

    const sweepOnce = async (budgetMs: number) =>
    {
        const began = performance.now();
        const tally: StakeSweep = { begun: 0, sent: 0, closed: 0, failed: 0, faults: [] };

        const rows = await db.getRepository(Escrow).createQueryBuilder('e')
            .select('e.id', 'id')
            .addSelect('e.table_id', 'table_id')
            .addSelect('e.match_id', 'match_id')
            .addSelect('e.game', 'game')
            .addSelect('e.amount::text', 'amount')
            .addSelect('e.state', 'state')
            .addSelect('e.winners', 'winners')
            .where(`e.state in ('locking', 'settling', 'refunding')`)
            .orderBy('e.updated_at', 'ASC')
            .limit(SWEEP_MAX)
            .getRawMany<EscrowRow>();

        for (const row of rows)
        {
            if (performance.now() - began > budgetMs)
            {
                break;
            }

            try
            {
                const step = row.state === 'locking'
                    ? await begin(row)
                    : row.state === 'settling'
                        ? await settleRow(row)
                        : await refundRow(row);

                // Every step but a wait is counted under its own name.
                if (step !== 'waiting')
                {
                    tally[step] += 1;
                }
            }
            catch (error)
            {
                tally.faults.push({ escrow: row.id, error: error instanceof Error ? error.message : String(error) });
            }
        }

        const idle = await db.getRepository(Table).createQueryBuilder('t')
            .innerJoin(TableStake, 'k', 'k.table_id = t.id')
            .select('t.id', 'id')
            .where(`t.status <> 'closed'`)
            .andWhere('not exists (select 1 from matches m where m.table_id = t.id and m.finished_at is null)')
            .andWhere(`not exists (select 1 from escrows e where e.table_id = t.id and ${ LIVE })`)
            .andWhere('(select count(*) from table_seats s where s.table_id = t.id and s.user_id is not null and s.ready) = t.seats')
            .limit(SWEEP_MAX)
            .getRawMany<{ id: string }>();

        for (const { id } of idle)
        {
            try
            {
                const done = await lockIfReady(id);

                if (done.locked !== null)
                {
                    tally.sent += 1;

                    if (done.begun)
                    {
                        tally.begun += 1;
                    }
                }

                if (done.dropped.length > 0)
                {
                    tally.failed += done.dropped.length;
                    await hooks.changed(id, []);
                }
            }
            catch (error)
            {
                tally.faults.push({ escrow: id, error: error instanceof Error ? error.message : String(error) });
            }
        }

        return tally;
    };

    const sweep = (budgetMs: number): Promise<StakeSweep> =>
    {
        if (running !== null)
        {
            again = true;
            return running;
        }

        running = (async () =>
        {
            try
            {
                let tally = await sweepOnce(budgetMs);

                while (again)
                {
                    again = false;
                    tally = await sweepOnce(budgetMs);
                }

                return tally;
            }
            finally
            {
                running = null;
            }
        })();

        return running;
    };

    const kick = () =>
    {
        void sweep(4000).catch((error: unknown) =>
        {
            process.stderr.write(`stake sweep failed: ${ error instanceof Error ? error.message : String(error) }\n`);
        });
    };

    return {
        standingOf,

        playerOf,

        lockIfReady,

        sweep,

        kick,

        /**
         * Every paid game no worker is moving, against the coin ledger: one being played or being
         * paid whatever its age, any other made in the last week, and those with a disagreement open.
         */
        async audit({ ids, after, deadline }: AuditAsk)
        {
            const known = ids.filter((id) => UUID.test(id));
            const again = known.length === 0 ? [] : await auditQuery().where('e.id = any(:ids::uuid[])', { ids: known }).getRawMany<AuditRow>();
            const from = keysetAfter(after);
            const page = auditQuery()
                .where(`e.state <> 'locking'`)
                .andWhere(`(e.state in ('open', 'settling', 'refunding') or e.created_at > now() - ${ RECENT })`);

            if (from !== null)
            {
                page.andWhere(olderThan('e.created_at', 'e.id'), from);
            }

            const rows = await page.orderBy('e.created_at', 'DESC').addOrderBy('e.id', 'DESC').limit(AUDIT_PAGE + 1).getRawMany<AuditRow>();

            return await audited({ again, page: rows, after }, deadline, compared);
        },

        async state(me: string): Promise<VaultState>
        {
            const standing = await standingOf(me);
            const held = await coins.balanceOf(me);
            const locked = await db.getRepository(Escrow).createQueryBuilder('e')
                .innerJoin(EscrowSeat, 's', 's.escrow_id = e.id and s.user_id = :me', { me })
                .select('coalesce(sum(e.amount), 0)::int', 'locked')
                .where(`e.state in ('locking', 'open', 'settling', 'refunding')`)
                .getRawOne<{ locked: number }>();

            return {
                configured: true,
                entry: TABLE_ENTRY_FEE,
                prizePerPlayer: TABLE_PRIZE_PER_PLAYER,
                games: GAME_PRIZE_PER_PLAYER,
                maxStake: MAX_STAKE_COINS,
                reclaimAfter: 0,
                paused: false,
                ladder: STAKE_LADDER.filter((amount) => onLadder(amount, MAX_STAKE_COINS)),
                may: eligibilityOf(standing, { wallet: false }),
                ...(standing.breakUntil === null ? {} : { breakUntil: standing.breakUntil.toISOString() }),
                balances: { coins: held.coins, locked: locked?.locked ?? 0 }
            };
        },

        async accept(me: string)
        {
            const may = eligibilityOf(await standingOf(me), { wallet: false });

            if (may === 'paid-minor')
            {
                throw REFUSED[may]();
            }

            await db.getRepository(PaidAccount).createQueryBuilder()
                .insert()
                .into(PaidAccount)
                .values({ userId: me, acceptedAt: () => 'now()' })
                .orIgnore()
                .execute();

            return this.state(me);
        },

        async rest(me: string, days: BreakDays)
        {
            const may = eligibilityOf(await standingOf(me), { wallet: false });

            if (may === 'paid-minor' || may === 'paid-terms')
            {
                throw REFUSED[may]();
            }

            await db.getRepository(PaidAccount).createQueryBuilder()
                .update(PaidAccount)
                .set({ breakUntil: () => 'greatest(coalesce(break_until, now()), now() + make_interval(days => :days))' })
                .where('user_id = :me', { me })
                .setParameter('days', days)
                .execute();

            return this.state(me);
        },

        async games(me: string, cursor: string | null)
        {
            const after = keysetAfter(cursor);
            const query = db.getRepository(Escrow).createQueryBuilder('e')
                .innerJoin(EscrowSeat, 'mine', 'mine.escrow_id = e.id and mine.user_id = :me', { me })
                .select('e.id', 'id')
                .addSelect('e.game', 'game')
                .addSelect('e.amount::text', 'amount')
                .addSelect('e.state', 'state')
                .addSelect('e.winners', 'winners')
                .addSelect('e.created_at', 'created_at')
                .addSelect(keyOf('e.created_at'), 'at_key')
                .addSelect('e.match_id', 'match_id')
                .addSelect('mine.seat', 'seat')
                .addSelect('(select count(*)::int from escrow_seats s where s.escrow_id = e.id)', 'seats')
                .where(`e.state <> 'failed'`);

            if (after !== null)
            {
                query.andWhere(olderThan('e.created_at', 'e.id'), after);
            }

            const rows = await query
                .orderBy('e.created_at', 'DESC')
                .addOrderBy('e.id', 'DESC')
                .limit(GAMES_PAGE + 1)
                .getRawMany<PlayedRow>();
            const page = rows.slice(0, GAMES_PAGE);

            return {
                games: page.map((row) =>
                {
                    const prizePerPlayer = prizeFor(row.game);
                    const won = row.winners !== null && seatsOfMask(row.winners).includes(row.seat);

                    return {
                        id: row.id,
                        game: row.game,
                        amount: Number(row.amount),
                        prizePerPlayer,
                        seats: row.seats,
                        seat: row.seat,
                        state: row.state,
                        ...(row.winners === null ? {} : { won }),
                        ...(won && row.state === 'settled'
                            ? { share: winnerShareOf(row.seats, seatsOfMask(row.winners as number).length, prizePerPlayer) }
                            : {}),
                        ...(row.match_id === null ? {} : { match: row.match_id }),
                        at: row.created_at.toISOString()
                    };
                }),
                ...cursorOf(rows, GAMES_PAGE)
            };
        },

        /**
         * The stake a finished match was played for, for the fairness page: the entry, the
         * prize per player, the state, and every seat's commitment, revealed secret and nonce —
         * enough to recompute the match id and the seed. No chain, no wallet, no signature:
         * the material is the server's, drawn at lock time.
         */
        async proofOf(matchId: string)
        {
            const escrow = await db.getRepository(Escrow).findOne({ where: { matchId, match: { finishedAt: Not(IsNull()) } } });

            if (escrow === null)
            {
                return null;
            }

            const seats = await db.getRepository(EscrowSeat).find({ where: { escrowId: escrow.id }, order: { seat: 'ASC' } });

            return {
                amount: Number(escrow.amount),
                prizePerPlayer: prizeFor(escrow.game),
                state: escrow.state,
                seats: seats.map((seat) => ({
                    seat: seat.seat,
                    userId: seat.userId,
                    commit: seat.commitment,
                    secret: seat.secret,
                    nonce: seat.nonce,
                    deadline: Math.floor(seat.deadline.getTime() / 1000)
                }))
            };
        },

        /**
         * Whether this account may open a table at `stake`: a stake is required — free
         * tables are gone, every table costs the entry — and only a live table can be
         * played for coins. Answers the stake, so the caller never sees a free table.
         */
        async mayOpen(me: string, stake: string | undefined, mode: string)
        {
            if (stake === undefined)
            {
                throw notStake();
            }

            if (mode !== 'live')
            {
                throw tableRefusal('paid-pace', 'Only a live table can be played for coins.');
            }

            await playerOf(me);

            if (!fitsVault(stake, MAX_STAKE_COINS))
            {
                throw notStake();
            }

            return stake;
        },

        /**
         * What a table's stake is, for the client to show before anybody presses ready: the
         * entry, the prize per player of its game, and the caller's balance. Nothing is locked
         * here — the lock happens when every chair is ready.
         */
        async prepare(me: string, tableId: string)
        {
            const player = await playerOf(me);

            if (!UUID.test(tableId))
            {
                throw new NotFoundError('No table there.');
            }

            const table = await db.getRepository(Table).createQueryBuilder('t')
                .innerJoin(TableSeat, 's', 's.table_id = t.id and s.user_id = :me', { me })
                .innerJoin(TableStake, 'k', 'k.table_id = t.id')
                .select('t.game', 'game')
                .addSelect('t.status', 'status')
                .addSelect('k.amount::text', 'amount')
                .where('t.id = :tableId', { tableId })
                .getRawOne<{ game: string; status: string; amount: string }>();

            if (table === undefined)
            {
                throw new NotFoundError('No table there.');
            }

            if (table.status === 'closed')
            {
                throw tableRefusal('table-closed', 'That table has closed.');
            }

            if (!await gameOn(db.manager, tableId))
            {
                throw gameOff();
            }

            if (!fitsVault(table.amount, MAX_STAKE_COINS))
            {
                throw notStake();
            }

            const balance = (await coins.balanceOf(player)).coins;

            return { stake: Number(table.amount), prizePerPlayer: prizeFor(table.game), balance };
        },

        async prepareSearch(me: string, game: string, amount: string)
        {
            await playerOf(me);

            if (!onLadder(amount, MAX_STAKE_COINS))
            {
                throw notStake();
            }

            const balance = (await coins.balanceOf(me)).coins;

            return { stake: Number(amount), prizePerPlayer: prizeFor(game), balance };
        },

        /**
         * Marks this seat ready at a staked table. The lock itself runs after, once every chair
         * is ready, through lockIfReady.
         */
        async ready(me: string, tableId: string)
        {
            await playerOf(me);

            await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                if (await lockingAt(tx, tableId))
                {
                    throw stillLocking();
                }

                if (await tx.getRepository(Match).existsBy({ tableId, finishedAt: IsNull() }))
                {
                    throw tableRefusal('playing', 'A game is being played at that table.');
                }

                if (!await gameOn(tx, tableId))
                {
                    throw gameOff();
                }

                await tx.getRepository(TableSeat).update({ tableId, userId: me }, { ready: true });
            });
        },

        async unready(me: string, tableId: string)
        {
            await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                if (await lockingAt(tx, tableId))
                {
                    throw stillLocking();
                }

                await tx.getRepository(TableSeat).update({ tableId, userId: me }, { ready: false });
            });
        }
    };
}
