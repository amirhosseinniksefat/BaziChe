import { untrack, createMemo, createSignal, createEffect, onMount, h, For, Show, componentScope } from 'azerothjs';

import BoardCanvas from './board-canvas.component.ts';
import TableResult, { RESULT_WAIT } from './table-result.component.ts';
import DieFace from './die-face.component.ts';
import YardBadge from './yard-badge.component.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';
import { missesOf, withMisses } from './plate-tag.ts';
import type { BoardGoal, BoardHandle, BoardOptions, Facts } from '../../../engine/core/bridge.ts';
import { chairsOf, ludoOf, type LudoSeat, type MatchPlayer } from '../../../engine/core/match.ts';
import { seatsFor } from './seats.ts';
import { turnChime } from './table-cues.ts';
import { FINISHED, YARD } from '../../../engine/core/path.ts';
import { CELL, FRAME_ROUND, MARGIN } from '../../../engine/core/layout.ts';
import { HISTORY, feltOf, keyOf, type Felt, type Told } from '../../../engine/ludo/ludo-felt.ts';
import { heardAt } from '../../../engine/looks/table.ts';
import { createSound, endCue, type SoundHandle } from '../../../engine/core/sound.ts';
import { createPresenter, type Sight, type Table } from '../../../engine/core/stage/presenter.ts';
import { createStage } from '../../../engine/core/stage/stage.ts';
import { goalsOf, pieceFor } from '../../../engine/ludo/helpers/ludo.ts';
import { haptic } from '../../../shared/lib/haptics.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { TOKENS_PER_PLAYER } from '../../../../../backend/src/contract.ts';
import { partnerOf, variantOf } from '../../../../../backend/src/contract.ts';

const STAGE = `--cell-cq: ${ (CELL * 100).toFixed(4) }cqi; --margin-cq: ${ (MARGIN * 100).toFixed(4) }cqi; border-radius: ${ (FRAME_ROUND * 100).toFixed(3) }%`;

const HURRY_MS = 8000;

const NOTHING: ReadonlySet<string> = new Set();

const NO_GOALS: readonly BoardGoal[] = [];

const SPENT = { 'no-move': 'match.stuck', 'three-sixes': 'match.sixes' } as const;

export default function MatchBoard(props: { match: MatchView; events: EventBatch; stake?: Staked; speech?: Record<string, string>; turnMs?: number; onPresenting?: (busy: boolean) => void; onResult?: (id: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const board = useBoard();
        const device = useDevice();
        const people = usePeople();
        const settings = useSettings();
        const game = createMemo(() => props.match);
        const help = createMemo(() => settings.settings());
        const ludo = createMemo(() => ludoOf(game()) ?? { kind: 'ludo' as const, die: undefined, moves: [], controls: 0, seats: [] });
        const chairs = createMemo(() => chairsOf(game()));
        const mine = createMemo(() => game().mine);
        const over = createMemo(() => game().finishedAt !== undefined);
        const turnOf = createMemo(() => game().players.find((player) => player.seat === game().turn));
        const sided = createMemo(() =>
        {
            const ludoNow = ludo();
            return new Set(ludoNow.seats.map((seat) => seat.side)).size < ludoNow.seats.length;
        });
        const partner = createMemo(() =>
        {
            const mineNow = mine();
            return mineNow === undefined
                ? null
                : partnerOf(mineNow, { seats: game().seats, variant: variantOf(sided()) });
        });
        const helping = createMemo(() =>
        {
            const gameNow = game();
            return !over() && gameNow.turn !== undefined && ludo().controls !== gameNow.turn;
        });
        const nameFor = (seat: number | undefined) =>
        {
            const player = game().players.find((one) => one.seat === seat);

            if (player === undefined)
            {
                return '';
            }

            return people.byHandle(player.who)?.displayName ?? player.who;
        };
        const nameOf = createMemo(() => nameFor(turnOf()?.seat));
        const owner = createMemo(() => nameFor(ludo().controls));
        const says = createMemo(() => (() =>
        {
            if (mine() !== undefined && mine() === game().turn)
            {
                if (ludo().die !== undefined)
                {
                    return locale.t('match.turn.rolled', { die: locale.n(ludo().die!) });
                }

                return helping() ? locale.t('match.turn.helping', { name: owner() }) : locale.t('match.turn.yours');
            }

            if (!helping())
            {
                return locale.t('match.turn.theirs', { name: nameOf() });
            }

            return mine() === ludo().controls
                ? locale.t('match.turn.helpingYours', { name: nameOf() })
                : locale.t('match.turn.helpingTheirs', { name: nameOf(), partner: owner() });
        })());
        const [preview, setPreview] = createSignal<{ id: string; rev: number; key: string } | null>(null);
        const [facts, setFacts] = createSignal<Facts | null>(null);
        const [presenting, setPresenting] = createSignal(false);
        const [missed, setMissed] = createSignal(untrack(() => missesOf(props.match.players)));
        const [rigged, setRigged] = createSignal(false);
        const [said, setSaid] = createSignal('');
        const [passed, setPassed] = createSignal('');
        const [shownRev, setShownRev] = createSignal(0);
        const [handed, setHanded] = createSignal(false);
        const tokens = createMemo(() =>
        {
            const mineNow = mine();
            return seatsFor(ludo(), mineNow === game().turn && !over() ? mineNow : undefined);
        });
        const movable = createMemo(() => new Set(tokens().filter((token) => token.playable).map((token) => token.key)));
        const tokenSays = (goal: ReturnType<typeof goalsOf>[number]) =>
        {
            if (goal.from === YARD)
            {
                return locale.t(goal.takes > 0 ? 'match.token.out.takes' : 'match.token.out');
            }

            const vars = { n: locale.n(goal.piece + 1) };
            const squares = goal.to - goal.from;

            if (goal.to === FINISHED)
            {
                return locale.plural('match.token.move.home', squares, vars);
            }

            return locale.plural(goal.takes > 0 ? 'match.token.move.takes' : 'match.token.move', squares, vars);
        };
        const goals = createMemo(() => movable().size === 0 ? NO_GOALS : goalsOf(ludo()).map((goal) => ({ key: keyOf(ludo().controls, goal.piece), to: goal.to, takes: goal.takes, says: tokenSays(goal) })));
        const result = createMemo(() => over() && !presenting());
        const yours = createMemo(() =>
        {
            const mineNow = mine();
            return !over() && mineNow !== undefined && mineNow === game().turn;
        });
        const hurried = createMemo(() =>
        {
            const gameNow = game();
            return gameNow.remainingMs !== undefined && gameNow.remainingMs < HURRY_MS;
        });
        const landed = createMemo(() => hurried() || shownRev() >= game().rev);
        const chosen = createMemo(() =>
        {
            const previewNow = preview();
            const gameNow = game();
            return previewNow !== null && previewNow.id === gameNow.id && previewNow.rev === gameNow.rev && yours() && landed() && movable().has(previewNow.key)
                ? previewNow.key
                : null;
        });
        const goalForPawn = (key: string) =>
        {
            const piece = pieceFor(ludo(), Number(key.split('-')[1]));

            return piece === null ? undefined : goals().find((goal) => goal.key === keyOf(ludo().controls, piece));
        };
        const chosenGoal = createMemo(() =>
        {
            const chosenNow = chosen();
            return chosenNow === null ? undefined : goalForPawn(chosenNow);
        });
        const showTouchStatus = createMemo(() => !over() && mine() !== undefined && (device.coarse() || !rigged() || chosen() !== null));
        const touchStatus = createMemo(() => chosenGoal() !== undefined ? locale.t('helpers.ludo.touch.land')
            : passed() || (yours() && landed() && goals().length > 0 ? locale.t('helpers.ludo.touch.pick') : said()));
        const homeAt = createMemo(() => (seat: number, told: number) => facts()?.home[seat] ?? told);
        const gone = createMemo(() => (seat: LudoSeat) => { const factsNow = facts(); return factsNow === null ? seat.out : factsNow.out.includes(seat.seat); });
        const seatAt = createMemo(() => (seat: LudoSeat): LudoSeat => { const goneNow = gone(); return seat.out === goneNow(seat) ? seat : { ...seat, out: goneNow(seat) }; });
        const playerAt = createMemo(() => (seated: MatchPlayer, seat: LudoSeat): MatchPlayer =>
        {
            const player = withMisses(seated, missed());

            if (player.result === undefined || result() || gone()(seat))
            {
                return player;
            }

            const { result: _unshown, exit: _how, ...playing } = player;

            return playing;
        });
        const shownTurn = createMemo(() =>
        {
            const factsNow = facts();
            return factsNow === null ? game().turn : factsNow.turn ?? undefined;
        });
        const shownYours = createMemo(() =>
        {
            const mineNow = mine();
            return !over() && mineNow !== undefined && mineNow === shownTurn();
        });
        const shownControls = createMemo(() => { const factsNow = facts(); const shownTurnNow = shownTurn(); return factsNow === null || shownTurnNow === undefined
            ? ludo().controls
            : ((factsNow.home[shownTurnNow] ?? 0) === TOKENS_PER_PLAYER ? (partnerOf(shownTurnNow, { seats: game().seats, variant: variantOf(sided()) }) ?? shownTurnNow) : shownTurnNow); });
        const dieAt = createMemo(() => (seat: number) =>
        {
            if (facts() === null)
            {
                return seat === game().turn ? ludo().die : undefined;
            }

            return facts()!.die !== null && facts()!.plate && facts()!.die!.roller === seat ? facts()!.die!.face : undefined;
        });
        const CORNER: Record<string, string> = {
            red: 'top-left',
            green: 'top-right',
            blue: 'bottom-left',
            yellow: 'bottom-right'
        };
        const seatCards = createMemo(() => chairs().map((chair) => ({
            player: chair.player,
            seat: chair.seat,
            corner: CORNER[chair.seat.colour] ?? 'top-left',
            colours: ludo().seats.filter((one) => one.side === chair.seat.side).map((one) => one.colour)
        })));
        const winners = createMemo(() => ludo().seats
            .filter((seat) => game().players.some((player) => player.seat === seat.seat && player.result === 'won'))
            .map((seat) => seat.colour));
        let table: BoardHandle | null = null;
        let entering = false;
        let sound: SoundHandle | null = null;
        let keyed = false;
        let rollButton: HTMLButtonElement | null = null;
        let root: HTMLElement | null = null;

        let boardNode: HTMLElement | null = null;

        const inReach = () =>
        {
            const on = document.activeElement;

            return on === null || on === document.body || boardNode?.contains(on) === true;
        };

        const report = (error: unknown) => console.error(error);

        const stage = createStage({ clock: runtime().clock, quiet: () => device.reducedMotion(), report });

        const sightNow = (): Sight<Felt> => { const gameNow = game(); return ({ id: gameNow.id, rev: gameNow.rev, seat: mine() ?? null, view: feltOf(ludo(), gameNow.turn, winners()) }); };

        const proxy: Table<Felt, Told> = {
            kind: 'ludo',
            history: HISTORY,
            reset: (sight) => table?.reset(sight),
            same: (sight) => table?.same(sight) ?? true,
            settle: (sight, ctx) => table?.settle(sight, ctx),
            play: (acts, sight, ctx) => table?.play(acts, sight, ctx),
            estimate: (acts) => table?.estimate(acts) ?? 0
        };

        const presenter = createPresenter<Felt, Told>({ stage, clock: runtime().clock, table: proxy, sight: () => untrack(sightNow), report, due: () => (over() ? RESULT_WAIT : null), opening: () => enter() });

        const level = () =>
        {
            if (!presenter.presenting())
            {
                setShownRev.set(untrack(() => game().rev));
                setMissed.set(missesOf(untrack(() => game().players)));
            }
        };

        const unwatch = presenter.watch((busy) =>
        {
            setPresenting.set(busy);
            props.onPresenting?.(busy);

            if (!busy)
            {
                setPassed.set('');
                level();
            }
        });

        const chime = turnChime(() => sound);

        const offering = () => (handed() ? mine() ?? null : null);

        /** The entrances of a game opening here, played once the board has arrived: its chunk can come after the opening does. */
        const enter = () =>
        {
            entering = table === null;
            table?.enter();
        };

        const attach = (made: BoardHandle | null) =>
        {
            table = made;

            setRigged.set(made !== null);

            if (made === null)
            {
                setFacts.set(null);

                return;
            }

            made.reset(untrack(sightNow));

            if (entering)
            {
                entering = false;
                made.enter();
            }

            made.offer(untrack(offering));
            made.lit(untrack(() => (landed() ? movable() : NOTHING)), untrack(() => help().hintMoves), untrack(() => goals()), untrack(() => chosen()));
        };
        createEffect(() => {
            const batch = props.events;

            void game().id;
            void game().rev;

            untrack(() =>
            {
                presenter.see(batch);
                level();
            });
        });
        createEffect(() => {
            const keys = landed() && !board.busy() ? movable() : NOTHING;
            const selected = chosen();
            void game().rev;
            const marks = goals();
            const hints = help().hintMoves;

            untrack(() =>
            {
                table?.lit(keys, hints, marks, selected);

                if (keyed && keys.size > 0 && inReach())
                {
                    table?.focus();
                }
            });
        });
        createEffect(() => {
            const pressable = board.canRoll() && !board.busy();

            untrack(() =>
            {
                if (pressable && keyed && inReach())
                {
                    queueMicrotask(() => rollButton?.focus({ preventScroll: true }));
                }
            });
        });
        createEffect(() => {
            const can = board.canRoll();
            const told = landed();

            untrack(() =>
            {
                if (!can)
                {
                    setHanded.set(false);
                }
                else if (told)
                {
                    setHanded.set(true);
                }
            });
        });
        createEffect(() => {
            const seat = offering();

            untrack(() => table?.offer(seat));
        });
        createEffect(() => {
            const next = says();
            const told = landed();

            if (told)
            {
                setSaid.set(next);
            }
        });
        // A hidden page plays nothing until it is seen, so there the turn is rung as the server says it.
        createEffect(() => {
            const told = yours();
            const shown = shownYours();

            untrack(() => chime(typeof document !== 'undefined' && document.visibilityState === 'hidden' ? told : shown));
        });
        createEffect(() => {
            const on = help().sound;

            untrack(() => sound?.setEnabled(on));
        });
        const heard = createMemo(() => heardAt(game().players.map((player) => player.look), ['dice', 'pawns', 'yard']));
        const cheered = createMemo(() => heardAt(game().players.map((player) => player.look), ['celebration']));
        createEffect(() => {
            const collections = heard();
            const cheering = cheered();

            untrack(() => sound?.wear(collections, cheering));
        });
        onMount(() => {
            sound = createSound(untrack(() => help().sound), 'ludo');
            sound.wear(untrack(() => heard()), untrack(() => cheered()));
            presenter.frame(root);

            return () =>
            {
                unwatch();
                props.onPresenting?.(false);
                presenter.dispose();
                sound?.dispose();
                sound = null;
            };
        });
        const previewPawn = (key: string | null) =>
        {
            if (key === null || !untrack(() => yours() && landed()) || !untrack(() => movable()).has(key) || untrack(board.busy))
            {
                setPreview.set(null);
                return;
            }

            setPreview.set({ key, id: untrack(() => game().id), rev: untrack(() => game().rev) });
            haptic('select');
        };

        const pick = async (key: string) =>
        {
            const [seat, piece] = key.split('-').map(Number);
            const held = untrack(() => ludo());
            const reader = untrack(() => mine());
            const moving = reader !== undefined && reader === untrack(() => game().turn) && seat === held.controls;
            const legal = moving ? pieceFor(held, piece) : null;

            if (legal === null || !untrack(() => landed()) || untrack(board.busy) || !board.moves().includes(legal))
            {
                return;
            }

            if (legal !== piece)
            {
                table?.swap(key, keyOf(seat, legal));
            }

            setPreview.set(null);
            await board.move(legal);
        };

        const rollBy = (event: MouseEvent) =>
        {
            keyed = event.detail === 0;
            void roll();
        };

        const roll = async () =>
        {
            table?.rattle(true);

            if (presenter.presenting())
            {
                presenter.act(() => undefined);
            }

            const outcome = await board.roll();

            if (outcome === 'stale' || outcome === 'failed')
            {
                table?.rattle(false);
            }
        };

        const gear: Omit<BoardOptions, 'host' | 'plate'> = {
            stage,
            sound: () => sound,
            ending: () => untrack(() => endCue(mine() === undefined ? undefined : game().players.find((player) => player.seat === mine())?.result)),
            feel: (kind) =>
            {
                if (untrack(() => mine()) !== undefined)
                {
                    haptic(kind);
                }
            },
            looks: (seat) => untrack(() => game().players.find((player) => player.seat === seat)?.look),
            onPreview: previewPawn,
            onPick: (key, byKey) =>
            {
                keyed = byKey;
                void pick(key);
            },
            onFacts: (next) =>
            {
                setFacts.set(next);
            },
            onPass: (roller, face, fate) =>
            {
                const whose = untrack(() => mine()) === roller ? 'you' : 'them';

                setPassed.set(locale.t(`${ SPENT[fate] }.${ whose }`, { name: untrack(() => nameFor(roller)), die: locale.n(face) }));
            }
        };

        return h('div',
            {
                class: 'table-stage p-2.5 rounded-hero [background:radial-gradient(ellipse_70%_60%_at_50%_42%,rgb(255_184_110/0.16),transparent_70%),radial-gradient(ellipse_85%_80%_at_50%_50%,transparent_52%,rgb(6_3_1/0.62)_100%),#3A2110_url(\'/board/ludo-table.webp\')_center/cover_no-repeat] [box-shadow:inset_0_1px_0_rgb(255_255_255/0.07),inset_0_0_0_1px_rgb(0_0_0/0.45),0_24px_48px_-28px_rgb(0_0_0/0.9)] slim:mx-[calc(0.375rem_-_var(--page-pad,1rem))]',
                'data-rev': () => props.match.rev,
                'data-presenting': () => presenting() ? 'true' : undefined,
                ref: (element: HTMLDivElement) => root = element
            },
            h('div', { class: 'table-grid ludo-grid' },
                h('div', { class: 'table-fit' },
                    h('div',
                        {
                            class: 'ludo-frame relative [--plate-row:3rem] [--plate-col:9.5rem] [--foot:0rem] [--tabs:0.75rem] [direction:ltr] [margin-block-end:var(--foot)] grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [grid-template-areas:\'tl_tr\'_\'board_board\'_\'bl_br\'] items-center gap-2 inline-[min(100cqw,100cqh_-_2_*_var(--plate-row)_-_1rem_-_var(--foot)_-_var(--tabs))] fit-wide:grid-cols-[var(--plate-col)_auto_var(--plate-col)] fit-wide:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] fit-wide:[grid-template-areas:\'tl_board_tr\'_\'bl_board_br\'] fit-wide:inline-auto fit-wide:gap-x-3 fit-wide:[--plate-col:6.5rem] fit-short:[--plate-col:5.75rem] fit-short:[--plate-row:2.75rem]'
                        },
                        For({
                            get each() { return seatCards(); },
                            key: (entry) => entry.player.seat,
                            children: (entry) => h('div', { class: 'contents' },
                                YardBadge({
                                    get player()
                                    {
                                        const entryNow = entry();
                                        return playerAt()(entryNow.player, entryNow.seat);
                                    },
                                    get seat() { return seatAt()(entry().seat); },
                                    get home()
                                    {
                                        const entryNow = entry();
                                        return homeAt()(entryNow.player.seat, entryNow.seat.home);
                                    },
                                    get corner() { return entry().corner; },
                                    get mine() { return mine(); },
                                    get active() { return entry().player.seat === shownTurn(); },
                                    get controls() { return shownControls(); },
                                    get colours() { return entry().colours; },
                                    get partner() { return entry().player.seat === partner(); },
                                    get die() { return dieAt()(entry().player.seat); },
                                    get finished() { return over(); },
                                    get bubble() { return props.speech?.[entry().player.who]; },
                                    get remainingMs() { return game().remainingMs; },
                                    get turnMs() { return props.turnMs; }
                                })
                            )
                        }),
                        h('div',
                            {
                                class: 'board-stage table-surface isolate @container [box-shadow:0_26px_40px_-20px_rgb(0_0_0/0.85),0_3px_8px_rgb(0_0_0/0.45)] [grid-area:board]',
                                style: STAGE,
                                ref: (element: HTMLDivElement) => boardNode = element
                            },
                            BoardCanvas({
                                get game() { return game().game; },
                                get rev() { return game().rev; },
                                get tokens() { return tokens(); },
                                get active() { return yours() && landed() && !board.busy(); },
                                get selected() { return chosen(); },
                                get goalForPawn() { return goalForPawn; },
                                get rig() { return gear; },
                                get onTable() { return attach; }
                            }),
                            Show({
                                get when() { return board.canRoll(); },
                                children: () => h('button',
                                    {
                                        type: 'button',
                                        class: 'board-roll group/roll absolute z-[6] left-[50%] top-[50%] grid place-items-center inline-[max(3.5rem,calc(var(--cell-cq)*3.2))] block-[max(3.5rem,calc(var(--cell-cq)*3.2))] [translate:-50%_-50%] rounded-[calc(var(--cell-cq)*0.8)] cursor-pointer [-webkit-tap-highlight-color:transparent] disabled:cursor-progress focus-visible:[outline:3px_solid_var(--accent)] focus-visible:outline-offset-2',
                                        'aria-label': () => locale.t('match.roll'),
                                        disabled: () => board.busy(),
                                        onClick: rollBy,
                                        ref: (element: HTMLButtonElement) => rollButton = element
                                    },
                                    Show({
                                        get when() { return !rigged(); },
                                        children: () => h('span',
                                            {
                                                class: 'inline-[70%] block-[70%] [filter:drop-shadow(0_8px_10px_rgb(0_0_0/0.55))] motion-safe:animate-[roll-bob_1.4s_ease-in-out_infinite] group-active/roll:[scale:0.92] motion-safe:group-disabled/roll:animate-[roll-shake_0.45s_linear_infinite]',
                                                'aria-hidden': 'true'
                                            },
                                            DieFace({
                                                get value() { return 5; },
                                                size: 'fill',
                                                get label() { return locale.t('match.roll'); }
                                            })
                                        )
                                    })
                                )
                            })
                        )
                    )
                ),
                Show({
                    get when() { return !over(); },
                    children: () => h('section', { class: 'table-bar ludo-bar' },
                        h('p', { class: 'sr-only', 'aria-live': 'polite' },
                            () =>
                            {
                                const passedNow = passed();
                                return passedNow === '' ? said() : passedNow;
                            }
                        ),
                        Show({
                            get when() { return showTouchStatus(); },
                            children: () => h('p', { class: 'board-touch-status', role: 'status' }, () => touchStatus())
                        })
                    )
                })
            ),
            TableResult({
                get match() { return game(); },
                get shown() { return result(); },
                get onShown() { return props.onResult; },
                get mine() { return mine(); },
                get stake() { return props.stake; }
            })
        );
    });
}
