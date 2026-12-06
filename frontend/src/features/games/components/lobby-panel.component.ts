import { createResource, createSignal, createMemo, h, Show, For, componentScope } from 'azerothjs';

import { sideOf } from '../../../../../backend/src/contract.ts';
import { feeFor, potOf, shareOf } from '../../../../../backend/src/contract.ts';
import type { TableSummary } from '../../../shared/api/api.ts';
import { client } from '../../../shared/api/api.ts';
import { HEIGHT, WIDTH } from '../../../engine/backgammon/backgammon-layout.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { attempt } from '../../../shared/lib/attempt.ts';
import { explorerTx, nuraOf } from '../../wallet/lib/nura.ts';
import { looking } from '../lib/looking.ts';
import { whyRefused } from '../lib/open-table.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { useVault } from '../../wallet/stores/vault.store.ts';
import ConfirmSheet from '../../../shared/ui/confirm-sheet.ts';
import Button from '../../../shared/ui/button.ts';
import { stakedOf } from './boards.ts';
import { lobbySeats } from './lobby-seats.ts';
import MatchResult from './match-result.component.ts';
import SeatCard from './seat-card.component.ts';

const LUDO_INK: readonly string[] = ['red', 'green', 'yellow', 'blue'];

const CROWD = 6;

/**
 * The table, as it stands.
 *
 * Every chair here is a row somebody claimed. Nothing arrives on a timer, nothing is filled with
 * a practice partner to make the grid look busy, and the panel never counts anybody down: the
 * furthest a table goes is every chair taken, because there is no game behind it yet and the one
 * thing this screen must not do is imply there is.
 */
export default function LobbyPanel(props: {
    table: TableSummary;
    starting?: boolean;
    removed?: boolean;
    paused?: boolean;
    onStart?: () => void;
    onSit?: () => void;
    onInvite: () => void;
    onCopyLink: () => void;
    onLeave: () => void;
})
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const lobby = useLobby();
        const people = usePeople();
        const overlay = useOverlay();
        const toasts = useToasts();
        const vaults = useVault();
        const [signing, setSigning] = createSignal(false);
        const [filling, setFilling] = createSignal(false);
        const me = createMemo(() => lobby.me());
        const mine = createMemo(() => props.table.mine === undefined
            ? null
            : (props.table.chairs.find((chair) => chair.seat === props.table.mine) ?? null));
        const seated = createMemo(() => mine() !== null);
        const amHost = createMemo(() => mine()?.host === true);
        const removing = createMemo(() => amHost() && props.table.quick !== true);
        const empty = createMemo(() => props.table.seats - props.table.taken);
        const full = createMemo(() => empty() === 0);
        const waitingOn = createMemo(() => props.table.chairs
            .filter((chair) => chair.who !== undefined && chair.who !== me() && !chair.ready)
            .map((chair) => people.byHandle(chair.who!))
            .map((person) => (person === null ? '' : person.displayName.split(' ')[0]))
            .filter(Boolean));
        /**
         * Whether the READER is the one holding it up, which is a different sentence from anybody else
         * being.
         *
         * `waitingOn` names everybody but you - correctly, because "Waiting for Ludo Two" read back to
         * Ludo Two is not a sentence anybody writes. What was missing is that the same exclusion made
         * the line fall through to "Everyone is ready" when you were the only one not ready, while your
         * own seat card two inches below said "Not ready". The status line is the thing a person reads
         * to find out why the game has not started, so on the one occasion they can fix it themselves
         * it has to say so.
         */
        const meNotReady = createMemo(() =>
        {
            const mineNow = mine();
            return mineNow !== null && mineNow.who !== undefined && !mineNow.ready;
        });
        const searching = createMemo(() => looking(props.table));
        const startable = createMemo(() => props.onStart !== undefined);
        const paused = createMemo(() => props.paused === true);
        const ludo = createMemo(() => props.table.game === 'ludo');
        const nard = createMemo(() => props.table.game === 'backgammon');
        const chess = createMemo(() => props.table.game === 'chess');
        const status = createMemo(() => { const emptyNow = empty(); const waitingOnNow = waitingOn(); return !seated()
            ? locale.t(props.removed === true ? 'play.table.removed' : 'play.table.watching')
            : (paused()
                ? locale.t('play.lobby.paused')
                : (startable()
                    ? locale.t('match.startHint')
                    : (searching()
                        ? locale.t('play.lobby.looking', { here: locale.n(props.table.taken), seats: locale.n(props.table.seats) })
                        : (emptyNow > 0
                            ? locale.plural('play.lobby.emptySeats', emptyNow)
                            : (meNotReady()
                                ? locale.t('play.lobby.youNotReady')
                                : (waitingOnNow.length > 0
                                    ? locale.t('play.lobby.waiting', { names: locale.list(waitingOnNow) })
                                    : locale.t('play.lobby.allReady'))))))); });
        const room = createMemo(() =>
        {
            const emptyNow = empty();
            return !seated() && emptyNow > 0 ? locale.plural('play.lobby.emptySeats', emptyNow) : '';
        });
        const held = createMemo(() => vaults.state());
        const vaultFee = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && heldNow.configured ? feeFor(heldNow, props.table.game) : 0;
        });
        const chainId = createMemo(() =>
        {
            const heldNow = held();
            return heldNow !== null && heldNow.configured ? heldNow.chainId : 0;
        });
        const staked = createMemo(() =>
        {
            const heldNow = held();
            return stakedOf(
                props.table,
                vaultFee(),
                chainId(),
                heldNow !== null && heldNow.configured ? heldNow.balances?.free : undefined
            );
        });
        const paid = createMemo(() => props.table.stake !== undefined);
        const short = createMemo(() => seated() && mine()?.ready !== true && staked()?.short !== undefined);
        const shortLine = createMemo(() => locale.t('play.stake.short', { free: locale.n(nuraOf(staked()?.short ?? '0'), { maximumFractionDigits: 4 }) }));
        const stakeLine = createMemo(() => (() =>
        {
            const wei = BigInt(props.table.stake ?? '0');
            const share = shareOf(potOf(wei, props.table.seats), staked()?.fee ?? vaultFee(), props.table.teams ? 2 : 1);

            return locale.t(props.table.teams ? 'play.stake.eachTeams' : 'play.stake.each', {
                stake: locale.n(nuraOf(wei), { maximumFractionDigits: 4 }),
                share: locale.n(nuraOf(share), { maximumFractionDigits: 4 })
            });
        })());
        const locking = createMemo(() => props.table.money?.state === 'locking');
        const lockTx = createMemo(() => props.table.money?.openTx ?? null);
        const lockLink = createMemo(() =>
        {
            const lockTxNow = lockTx();
            return locking() && lockTxNow !== null ? explorerTx(chainId(), lockTxNow) : null;
        });
        const lockFailed = createMemo(() => props.table.money?.state === 'failed' && props.table.matchId === undefined);
        const failedLine = createMemo(() => (() =>
        {
            const blame = props.table.money?.blame;

            if (blame === undefined)
            {
                return locale.t('play.stake.failed.all');
            }

            if (blame === me())
            {
                return locale.t('play.stake.failed.you');
            }

            const person = people.byHandle(blame);

            return locale.t('play.stake.failed.them', { name: person === null ? blame : person.displayName.split(' ')[0] });
        })());
        const sideAt = (seat: number) => sideOf(seat, { seats: props.table.seats, variant: 'teams' });
        const home = createMemo(() => props.table.mine === undefined ? null : sideAt(props.table.mine));
        const sided = createMemo(() => props.table.teams);
        const teamOf = (seat: number) =>
        {
            if (!sided())
            {
                return undefined;
            }

            const side = sideAt(seat);

            return side === home() ? locale.t('team.yours') : locale.t('team.n', { n: locale.n(side + 1) });
        };
        const spots = createMemo(() => lobbySeats(props.table.game, props.table.seats, props.table.mine));
        const placed = (seat: number) =>
        {
            const spot = spots().find((one) => one.seat === seat);

            return spot === undefined ? undefined : `--x: ${ spot.x.toFixed(4) }; --y: ${ spot.y.toFixed(4) }`;
        };

        const inkOf = (seat: number) => (props.table.game === 'ludo'
            ? `var(--ludo-${ LUDO_INK[(props.table.seats === 2 ? seat * 2 : seat) % LUDO_INK.length] })`
            : undefined);

        const takeOut = async (handle: string | undefined) =>
        {
            if (handle === undefined)
            {
                return;
            }

            const tableId = props.table.id;
            const title = locale.t('play.remove.title', { name: people.byHandle(handle)?.displayName ?? handle });
            const yes = await overlay.open(
                ConfirmSheet,
                {
                    title,
                    lead: locale.t('play.remove.lead'),
                    confirm: locale.t('play.remove.confirm'),
                    destructive: true
                },
                { label: title }
            ).closed;

            if (yes === true && !await attempt(lobby.remove(tableId, handle), undefined, (error) => whyRefused(error, 'common.actionFailed', 'play.remove.started')))
            {
                void lobby.refresh();
            }
        };
        const ended = createMemo(() => props.table.lastMatchId ?? null);
        const last = createResource(
            () => ended(),
            (id) => client.matches.view({ params: { id } }),
            { name: 'matches.last' }
        );
        const read = createMemo(() => last.data() ?? null);
        const lastGame = createMemo(() =>
        {
            const readNow = read();
            return readNow !== null && readNow.id === ended() ? readNow : null;
        });
        const sayReady = async () =>
        {
            const ready = mine()?.ready !== true;

            if (!ready || props.table.stake === undefined)
            {
                void attempt(lobby.ready(props.table.id, ready), undefined, (error) => whyRefused(error, 'common.actionFailed'));
                return;
            }

            if (signing())
            {
                return;
            }

            if (staked()?.short !== undefined)
            {
                toasts.show({ kind: 'warning', text: locale.t('tables.refused.paid-funds'), dedupe: 'paid-funds' });
                return;
            }

            setSigning.set(true);

            const signed = await vaults.signStake(props.table.id);

            setSigning.set(false);

            if ('said' in signed)
            {
                toasts.show({ kind: 'warning', text: locale.t(signed.said) });
                return;
            }

            void attempt(lobby.ready(props.table.id, true, signed.signature), undefined, (error) => whyRefused(error, 'common.actionFailed'));
        };

        return h('section', { class: 'lobby -mb-4 flex min-h-0 flex-1 flex-col gap-4', 'aria-label': () => locale.t('play.title.lobby') },
            h('div',
                {
                    // The board's own room: backgammon's runs edge to edge, its players on the bar;
                    // ludo's leaves only the corners' chairs a strip above and below.
                    class: () => [
                        'lobby-table min-h-80 flex-1',
                        nard() ? '[--board-inset:0px]' : '',
                        ludo() ? '[--board-inset:calc(var(--chair-h)_-_0.25rem)_0]' : ''
                    ].filter(Boolean).join(' '),
                    'data-game': () => props.table.game,
                    'data-crowd': () => props.table.seats > CROWD ? 'true' : undefined
                },
                h('div',
                    {
                        'aria-hidden': 'true',
                        class: () => props.table.game === 'poker'
                            ? 'lobby-top poker-table'
                            : props.table.game === 'hokm' ? 'lobby-top hokm-table' : 'lobby-top'
                    },
                    Show({ get when() { return ludo(); }, children: () => h('span', { class: 'lobby-board' }) }),
                    Show({
                        get when() { return chess(); },
                        children: () => h('span', { class: 'lobby-board', 'data-board': 'chess' })
                    }),
                    Show({
                        get when() { return nard(); },
                        // Stood on end, so the board takes the phone's height and its bar runs across the
                        // middle, where the two players sit.
                        children: () => h('svg', { class: 'lobby-board', viewBox: () => `0 0 ${ HEIGHT } ${ WIDTH }` },
                            h('image', { href: '/board/backgammon-table.svg', width: WIDTH, height: HEIGHT, transform: `translate(${ HEIGHT } 0) rotate(90)` })
                        )
                    })
                ),
                h('ul', { class: 'lobby-ring', 'aria-label': () => locale.t('create.seats') },
                    For({
                        get each() { return props.table.chairs; },
                        key: (chair) => chair.seat,
                        children: (chair) => h('li', { class: 'lobby-seat', style: () => placed(chair().seat) },
                            SeatCard({
                                get seat() { return chair(); },
                                get me() { return me(); },
                                get team() { return teamOf(chair().seat); },
                                get side() { return sided() ? sideAt(chair().seat) : undefined; },
                                get ink() { return inkOf(chair().seat); },
                                get canInvite() { return amHost(); },
                                get canRemove() { return removing(); },
                                onInvite: () => props.onInvite(),
                                onRemove: () => void takeOut(chair().who)
                            })
                        )
                    })
                ),
                // Where the table stands, written on the table itself so the board keeps the height a
                // line under it would take: in the middle of a felt, and along the bottom edge where a
                // board fills the middle (ludo between its two lower chairs, backgammon on its rail).
                h('div',
                    {
                        class: () => ludo()
                            ? 'pointer-events-none absolute inset-x-0 bottom-[calc(var(--chair-h)/2)] z-10 flex translate-y-1/2 justify-center'
                            : nard()
                                ? 'pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center'
                                : 'pointer-events-none absolute inset-0 z-10 flex items-center justify-center'
                    },
                    h('p',
                        {
                            class: 'flex items-center justify-center gap-2 rounded-full bg-void/85 px-3 py-1 text-ui-sm text-text shadow-2 backdrop-blur-sm',
                            'aria-live': 'polite'
                        },
                        Show({
                            get when() { return seated() && full() && !paused(); },
                            fallback: () => Icon({ name: 'clock', get size() { return 14; }, class: 'shrink-0 text-muted' }),
                            children: () => h('span', { class: 'live-dot h-2.5 w-2.5 shrink-0 rounded-full', 'aria-hidden': 'true' })
                        }),
                        h('span', {}, () => status())
                    )
                )
            ),
            h('div', { class: 'flex flex-col items-center gap-1 text-center empty:hidden' },
                Show({
                    get when()
                    {
                        return searching() && props.table.quick === true && !paid() && props.table.privacy === 'public';
                    },
                    children: () => h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('quickMatch.aiSeats'))
                }),
                Show({
                    get when() { return room() !== ''; },
                    children: () => h('p', { class: 'text-ui-sm text-faint' }, () => room())
                }),
                Show({
                    get when() { return paid(); },
                    children: () => h('p',
                        {
                            class: 'flex items-center justify-center gap-1.5 text-ui-sm font-semibold text-madder',
                            'data-stake': true
                        },
                        Icon({ name: 'coins', get size() { return 14; }, class: 'shrink-0' }),
                        h('span', {}, () => stakeLine())
                    )
                }),
                Show({
                    get when() { return locking(); },
                    children: () => h('p',
                        {
                            class: 'flex flex-wrap items-center justify-center gap-x-2 text-ui-sm text-muted',
                            role: 'status'
                        },
                        h('span', {}, () => locale.t('play.stake.locking')),
                        Show({
                            get when() { return lockLink(); },
                            children: (href) => h('a',
                                {
                                    class: 'font-semibold text-accent hover:underline',
                                    target: '_blank',
                                    rel: 'noopener noreferrer',
                                    href: () => href()
                                },
                                () => locale.t('vault.tx')
                            )
                        })
                    )
                }),
                Show({
                    get when() { return lockFailed(); },
                    children: () => h('p', { class: 'text-ui-sm text-danger', role: 'alert' }, () => failedLine())
                }),
                Show({
                    get when() { return short(); },
                    children: () => h('div', { class: 'flex flex-col items-center', 'data-short': true },
                        h('p', { class: 'text-ui-sm font-semibold text-gold' }, () => shortLine())
                    )
                })
            ),
            h('div', { class: 'lobby-acts' },
                Show({
                    get when() { return startable(); },
                    children: () => Button({
                        variant: 'primary',
                        size: 'lg',
                        block: true,
                        leading: 'play',
                        get loading() { return props.starting === true; },
                        onClick: () => props.onStart?.(),
                        children: () => locale.t('match.start')
                    })
                }),
                Show({
                    get when() { return seated(); },
                    children: () => Button({
                        get variant() { return mine()?.ready === true ? 'live' : 'primary'; },
                        size: 'lg',
                        block: true,
                        get leading() { return mine()?.ready === true ? 'check-circle' : 'zap'; },
                        get loading() { return signing(); },
                        onClick: () => void sayReady(),
                        children: () => mine()?.ready === true
                            ? locale.t('play.lobby.readyTag')
                            : locale.t('play.lobby.ready')
                    })
                }),
                // The host need not wait for people: every free chair is taken by an AI player and the
                // game starts. Not at a staked table, where every seat is someone's money.
                Show({
                    get when() { return amHost() && !full() && !paid(); },
                    children: () => Button({
                        variant: 'outline',
                        size: 'lg',
                        block: true,
                        leading: 'bot',
                        get loading() { return filling(); },
                        onClick: () =>
                        {
                            setFilling.set(true);
                            void attempt(lobby.fillAi(props.table.id), undefined, (error) => whyRefused(error, 'common.actionFailed'))
                                .finally(() => setFilling.set(false));
                        },
                        children: () => locale.t('play.lobby.fillAi')
                    })
                }),
                Show({
                    get when() { return !seated() && props.onSit !== undefined; },
                    children: () => Button({
                        variant: 'primary',
                        size: 'lg',
                        block: true,
                        leading: 'seat',
                        get disabled() { return full(); },
                        onClick: () => props.onSit?.(),
                        children: () => locale.t('play.table.sitDown')
                    })
                }),
                h('div', { class: 'flex flex-wrap gap-2' },
                    Button({
                        variant: 'outline',
                        size: 'lg',
                        leading: 'copy',
                        class: 'grow basis-[9rem] whitespace-nowrap',
                        onClick: () => props.onCopyLink(),
                        children: () => locale.t('play.lobby.copyLink')
                    }),
                    Show({
                        get when() { return seated(); },
                        children: () => Button({
                            variant: 'destructive',
                            size: 'lg',
                            leading: 'sign-out',
                            class: 'grow basis-[9rem] whitespace-nowrap',
                            onClick: () => props.onLeave(),
                            children: () => locale.t('play.lobby.leave')
                        })
                    })
                )
            ),
            Show({
                get when() { return lastGame(); },
                children: (game) => h('div', { class: 'flex flex-col gap-2', 'data-last-game': true },
                    h('p', { class: 'label text-ui-xs text-faint' }, () => locale.t('play.lobby.last')),
                    MatchResult({
                        get match() { return game(); },
                        get mine() { return game().mine; },
                        get stake() { return staked(); }
                    })
                )
            })
        );
    });
}
