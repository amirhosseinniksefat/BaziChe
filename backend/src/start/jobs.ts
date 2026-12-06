import type { Logger } from '@azerothjs/logger';

import type { createChatService } from '../api/chat/index.ts';
import type { Services } from '../core/compose.ts';
import type { createOps } from '../core/http/ops.ts';
import { SAMPLE_MS } from '../core/ops/measures.ts';
import type { createMonitor } from '../core/ops/monitor.ts';

export interface JobsStart
{
    ports: Services;
    chat: ReturnType<typeof createChatService>;
    monitor: ReturnType<typeof createMonitor>;
    ops: ReturnType<typeof createOps>;
    log: Logger;
}

/**
 * A pass run `firstMs` after the start and then `everyMs` after each pass ENDS, never on a clock:
 * a slow pass is never overlapped by the next. `unref` so it never holds the process open; the pass
 * catches its own failure, because one that cannot run is a housekeeping problem, and taking the
 * server down over it would turn a growing table into an outage. Answers how to stop it.
 */
function repeating(firstMs: number, everyMs: number, pass: () => Promise<unknown>)
{
    let timer: NodeJS.Timeout | null = null;

    const run = () =>
    {
        void pass().finally(() =>
        {
            if (timer !== null)
            {
                timer = setTimeout(run, everyMs);
                timer.unref();
            }
        });
    };

    timer = setTimeout(run, firstMs);
    timer.unref();

    return () =>
    {
        if (timer !== null)
        {
            clearTimeout(timer);
            timer = null;
        }
    };
}

/**
 * The faults of this pass that were not already told in the same words last pass, which are told
 * once each until they change or clear; `told` becomes this pass's.
 */
function newlyFailed<T>(told: Map<string, string>, now: Map<string, T>, error: (fault: T) => string)
{
    const fresh = [...now].filter(([key, fault]) => told.get(key) !== error(fault));

    told.clear();
    now.forEach((fault, key) => told.set(key, error(fault)));

    return fresh;
}

/** Every pass the server runs by itself, started; answers how to stop them all, in the order a shutdown needs. */
export function startJobs({ ports, chat, monitor, ops, log }: JobsStart)
{
    /**
     * Deletes what has run out.
     *
     * Every minute, because the finest grain the product offers is an hour and a message that outlives
     * its moment by under a minute in the DATABASE has already stopped being served - the read filters
     * on `expires_at` so nobody ever sees one. This is the pass that actually empties the rows.
     */
    const expiries = setInterval(() =>
    {
        void chat.sweepExpired()
            .then((gone) => { if (gone > 0) { log.info('expired messages swept', { gone }); } })
            .catch((error: unknown) => log.error('expiry sweep failed', { error }))
            .then(() => chat.sweepVoice())
            .then((gone) => { if (gone > 0) { log.info('voice files let go', { gone }); } })
            .catch((error: unknown) => log.error('voice sweep failed', { error }))
            .then(() => chat.sweepFiles())
            .then((gone) => { if (gone > 0) { log.info('chat files let go', { gone }); } })
            .catch((error: unknown) => log.error('file sweep failed', { error }));
    }, 60_000);

    expiries.unref();

    const suspensions = setInterval(() =>
    {
        void ports.jobs.liftSuspensions()
            .then((lifted) => { if (lifted > 0) { log.info('suspensions ran out', { lifted }); } })
            .catch((error: unknown) => log.error('suspension sweep failed', { error }));
    }, 60_000);

    suspensions.unref();

    const TIDY_MS = 24 * 60 * 60 * 1000;

    const tidyNow = () =>
    {
        void ports.jobs.tidy()
            .then((gone) => log.info('housekeeping', gone))
            .catch((error: unknown) => log.error('housekeeping failed', { error }));
    };

    const housekeeping = setInterval(tidyNow, TIDY_MS);

    housekeeping.unref();
    setTimeout(tidyNow, 60_000).unref();

    const stopTurns = repeating(5_000, 5_000, () => ports.jobs.sweepTurns(4_000)
        .then(({ played, stuck }) =>
        {
            if (played > 0)
            {
                log.info('expired turns played', { played });
            }

            for (const one of stuck)
            {
                log.error('unplayable match', one);
            }
        })
        .catch((error: unknown) => log.error('turn sweep failed', { error })));

    const stopFills = repeating(2_000, 2_000, () => ports.jobs.fillSeats(1_500)
        .then(({ seated, started, stood, closed, failed }) =>
        {
            if (seated + started + stood > 0)
            {
                log.info('system seats', { seated, started, stood, closed });
            }

            for (const one of failed)
            {
                log.error('system seat failed', one);
            }
        })
        .catch((error: unknown) => log.error('seat fill failed', { error })));

    const stopDriving = repeating(3_000, 3_000, () => ports.jobs.driveSeats(2_000)
        .then(({ errors }) =>
        {
            for (const one of errors)
            {
                log.error('system player failed', one);
            }
        })
        .catch((error: unknown) => log.error('seat drive failed', { error })));

    let crowded = false;

    const stopTables = repeating(30_000, 30_000, () => ports.jobs.sweepTables()
        .then(({ stoodUp, closed, idle, failed }) =>
        {
            if (stoodUp > 0)
            {
                log.info('absent players stood up', { stoodUp, closed });
            }

            if (idle > 0)
            {
                log.info('idle tables closed', { idle });
            }

            for (const one of failed)
            {
                log.error('chair not freed', one);
            }
        })
        .then(async () =>
        {
            const games = await ports.jobs.waiting();

            if (games.length > 0)
            {
                log.info('waiting for a game', { games });
            }

            const others = await ports.jobs.otherServers();

            if (others > 0 && !crowded)
            {
                log.warn('another server is using this database, and players on two servers cannot find, hear or reach each other: run one server per database', { others });
            }

            crowded = others > 0;
        })
        .catch((error: unknown) => log.error('table sweep failed', { error })));

    const stopCalls = repeating(5_000, 5_000, () => ports.jobs.sweepCalls()
        .then(({ missed, ended }) =>
        {
            if (missed + ended > 0)
            {
                log.info('calls ended by time', { missed, ended });
            }
        })
        .catch((error: unknown) => log.error('call sweep failed', { error })));

    const stakesTold = new Map<string, string>();

    const stopStakes = repeating(2_000, 2_000, () => ports.jobs.sweepStakes(4_000)
        .then(({ begun, closed, failed, faults }) =>
        {
            monitor.passed('stakes', { faults: faults.map((one) => one.escrow), failed });

            if (begun + closed + failed > 0)
            {
                log.info('stakes moved', { begun, closed, failed });
            }

            for (const [escrow, error] of newlyFailed(stakesTold, new Map(faults.map((one) => [one.escrow, one.error])), (said) => said))
            {
                log.warn('stake step failed', { escrow, error });
            }
        })
        .catch((error: unknown) => log.error('stake sweep failed', { error })));

    const shopTold = new Map<string, string>();

    const stopShop = repeating(3_000, 3_000, () => ports.jobs.sweepShop(4_000)
        .then(({ paid, refunded, failed, expired, faults }) =>
        {
            monitor.passed('shop', { faults: faults.map((one) => one.order) });

            if (paid + refunded + failed + expired > 0)
            {
                log.info('shop orders moved', { paid, refunded, failed, expired });
            }

            for (const [order, error] of newlyFailed(shopTold, new Map(faults.map((one) => [one.order, one.error])), (said) => said))
            {
                log.warn('shop order step failed', { order, error });
            }
        })
        .catch((error: unknown) => log.error('shop sweep failed', { error })));

    const givingTold = new Map<string, string>();

    const stopDonations = repeating(3_000, 3_000, () => ports.jobs.sweepDonations(4_000)
        .then(({ confirmed, reverted, expired, failed, faults }) =>
        {
            monitor.passed('gifts', { faults: faults.map((one) => one.donation) });

            if (confirmed + reverted + expired + failed > 0)
            {
                log.info('donations moved', { confirmed, reverted, expired, failed });
            }

            for (const [donation, error] of newlyFailed(givingTold, new Map(faults.map((one) => [one.donation, one.error])), (said) => said))
            {
                log.warn('donation step failed', { donation, error });
            }
        })
        .catch((error: unknown) => log.error('donation sweep failed', { error })));

    const marketsTold = new Map<string, string>();

    const stopMarkets = repeating(3_000, 3_000, () => ports.jobs.sweepMarkets(4_000)
        .then(({ faults, ...moved }) =>
        {
            monitor.passed('markets', { faults: faults.map((one) => one.market), moves: moved });

            if (Object.values(moved).some((count) => count > 0))
            {
                log.info('markets moved', moved);
            }

            for (const [market, error] of newlyFailed(marketsTold, new Map(faults.map((one) => [one.market, one.error])), (said) => said))
            {
                log.warn('market step failed', { market, error });
            }
        })
        .catch((error: unknown) => log.error('market sweep failed', { error })));

    const diamondsTold = new Map<string, string>();

    // Diamonds bought with money: card payments nobody came back from are asked about, stale ones
    // given up on, and paid ones credited from the treasury. Every 15 s, not 3: Zarinpal is asked
    // over the internet about each waiting card payment, and a buyer waits on a receipt anyway.
    const stopDiamonds = repeating(15_000, 15_000, () => ports.jobs.sweepDiamonds(10_000)
        .then(({ faults, ...moved }) =>
        {
            monitor.passed('diamonds', { faults: faults.map((one) => one.order) });

            if (Object.values(moved).some((count) => count > 0))
            {
                log.info('diamond orders moved', moved);
            }

            for (const [order, error] of newlyFailed(diamondsTold, new Map(faults.map((one) => [one.order, one.error])), (said) => said))
            {
                log.warn('diamond order step failed', { order, error });
            }
        })
        .catch((error: unknown) => log.error('diamond sweep failed', { error })));

    const reconcileTold = new Map<string, string>();

    const stopReconcile = repeating(30_000, 60_000, () => ports.jobs.reconcile(20_000)
        .then(({ faults, reached }) =>
        {
            monitor.reconciled(reached);

            for (const [, one] of newlyFailed(reconcileTold, new Map(faults.map((one) => [`${ one.family } ${ one.record }`, one])), (fault) => fault.error))
            {
                log.warn('reconcile step failed', { family: one.family, record: one.record, error: one.error });
            }
        })
        .catch((error: unknown) => log.error('reconcile pass failed', { error })));

    /** What the monitor reads from the database, then every alert judged against it: `ops/monitor.ts`. */
    const stopSampling = repeating(SAMPLE_MS, SAMPLE_MS, () => monitor.sample()
        .catch((error: unknown) => log.error('monitor sample failed', { error })));

    return {
        /** Every pass stopped, the AI runtime's work cancelled on the way, as a shutdown needs before it closes anything. */
        async stop()
        {
            clearInterval(expiries);
            clearInterval(suspensions);
            clearInterval(housekeeping);
            ops.stop();
            stopTurns();
            stopFills();
            stopDriving();
            await ports.jobs.stopSeats().catch((error: unknown) => log.error('seat drive stop failed', { error }));
            stopTables();
            stopCalls();
            stopStakes();
            stopShop();
            stopDonations();
            stopMarkets();
            stopDiamonds();
            stopReconcile();
            stopSampling();
        }
    };
}
