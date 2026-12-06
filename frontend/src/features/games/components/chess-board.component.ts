import { onCleanup, untrack, createSignal, createMemo, createEffect, onMount, h, Show, For, componentScope } from 'azerothjs';

import TableResult, { RESULT_OUT, RESULT_WAIT } from './table-result.component.ts';
import ChessRail, { type TrayGroup } from './chess-rail.component.ts';
import { missesOf, plateTag, withMisses } from './plate-tag.ts';
import { turnChime } from './table-cues.ts';
import Button from '../../../shared/ui/button.ts';
import { chessOf } from '../../../engine/core/match.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useReview } from '../../admin/stores/review.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { crossedSlop, primaryPress } from '../../../engine/core/pointer.ts';
import { haptic } from '../../../shared/lib/haptics.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { chessLegalMoves as legalMoves, type Move } from '../../../../../backend/src/contract.ts';
import { EMPTY, colourOf, kindOf, nameOf as squareName, type Colour, type Kind, type Promotion } from '../../../../../backend/src/contract.ts';
import { sanOf } from '../../../../../backend/src/contract.ts';
import { feltOf, leadOf, takenBy, type Told } from '../../../engine/chess/chess-felt.ts';
import { replayOf, type Replayed } from '../../../engine/chess/chess-replay.ts';
import { costOf, createChessTable, type ChessFacts, type ChessTable, type Lay } from '../../../engine/chess/chess-table.ts';
import { SIZE, boxOf, cellOf, placeOf, squareAt } from '../../../engine/chess/chess-layout.ts';
import { createSound, type SoundHandle } from '../../../engine/core/sound.ts';
import { celebrationOf } from '../../../engine/looks/celebrations.ts';
import { dressOf } from '../../../engine/chess/looks/chess.ts';
import { entranceOf } from '../../../engine/looks/entrances.ts';
import { heardAt, wornOf } from '../../../engine/looks/table.ts';
import type { Ctx } from '../../../engine/core/stage/director.ts';
import { createPresenter, type Presenter, type Sight } from '../../../engine/core/stage/presenter.ts';
import { createStage } from '../../../engine/core/stage/stage.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';

interface Picked
{
    at: string;
    square: number;
}

interface Asking
{
    at: string;
    from: number;
    to: number;
}

interface Drag
{
    revision: string;
    source: boolean;
    moved: boolean;
    id: number;
    square: number;
    x: number;
    y: number;
    carried: boolean;
    was: boolean;
}

interface Stop
{
    key: string;
    says: string;
    place: string;
}

const NOWHERE: ReadonlyMap<number, boolean> = new Map();

const NO_STOPS: Stop[] = [];

const NO_REPLAY: readonly Replayed[] = [];

const PROMOTIONS: readonly Promotion[] = ['q', 'r', 'b', 'n'];

const TRAY_ORDER: readonly Kind[] = ['q', 'r', 'b', 'n', 'p'];

const WALKS: Record<string, number | undefined> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const FINGER = 60;

const CLAIM_SLACK = 150;

const CLAIM_AGAIN = 1000;

const CLAIMS_MOST = 4;

const toldOf = (move: Move, seat: number, legal: readonly Move[]): Told => ({
    e: 'move',
    seat,
    from: move.from,
    to: move.to,
    piece: move.piece,
    ...(move.captured === undefined ? {} : { captured: move.captured }),
    ...(move.promotion === undefined ? {} : { promotion: move.promotion }),
    ...(move.castle === undefined ? {} : { castle: move.castle }),
    ...(move.enPassant === undefined ? {} : { enPassant: true }),
    san: sanOf(move, legal)
});

export default function ChessBoard(props: { match: MatchView; events: EventBatch; stake?: Staked; speech?: Record<string, string>; turnMs?: number; onPresenting?: (busy: boolean) => void; onResult?: (id: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const board = useBoard();
        const device = useDevice();
        const people = usePeople();
        const settings = useSettings();
        const review = useReview();
        const [picked, setPicked] = createSignal<Picked | null>(null);
        const [asking, setAsking] = createSignal<Asking | null>(null);
        const [denied, setDenied] = createSignal<Picked | null>(null);
        const [touchSelection, setTouchSelection] = createSignal(false);
        const [facts, setFacts] = createSignal<ChessFacts | null>(null);
        const [presenting, setPresenting] = createSignal(false);
        const [says, setSays] = createSignal('');
        const [rover, setRover] = createSignal('');
        const [carrying, setCarrying] = createSignal(false);
        const [missed, setMissed] = createSignal(untrack(() => missesOf(props.match.players)));
        const game = createMemo(() => props.match);
        const at = createMemo(() =>
        {
            const gameNow = game();
            return `${ gameNow.id }:${ gameNow.rev }`;
        });
        const view = createMemo(() => chessOf(game()));
        const over = createMemo(() => game().finishedAt !== undefined);
        const gameId = createMemo(() => game().id);
        const mine = createMemo(() => game().mine);
        const whiteSeat = createMemo(() => view()?.white ?? 0);
        const colour = createMemo(() =>
        {
            const mineNow = mine();
            return mineNow === undefined ? null : mineNow === whiteSeat() ? 'w' : 'b';
        });
        const foot = createMemo(() => colour() ?? 'w');
        const viewer = createMemo(() => mine() ?? whiteSeat());
        const live = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.over === undefined;
        });
        const position = createMemo(() => { const viewNow = view(); return viewNow === null
            ? null
            : { board: viewNow.board, turn: viewNow.turn, castling: viewNow.castling, ep: viewNow.ep ?? null, halfmove: viewNow.halfmove, fullmove: viewNow.fullmove }; });
        const myTurn = createMemo(() =>
        {
            const colourNow = colour();
            const viewNow = view();
            return live() && colourNow !== null && viewNow !== null && viewNow.turn === colourNow;
        });
        const waiting = createMemo(() => board.busy());
        const legal = createMemo(() =>
        {
            const positionNow = position();
            return myTurn() && !waiting() && positionNow !== null ? legalMoves(positionNow) : [];
        });
        const movable = createMemo(() => new Set(legal().map((move) => move.from)));
        const chosen = createMemo(() =>
        {
            const pickedNow = picked();
            return pickedNow !== null && pickedNow.at === at() && movable().has(pickedNow.square)
                ? pickedNow.square
                : null;
        });
        const reach = createMemo(() => ((): ReadonlyMap<number, boolean> =>
        {
            if (chosen() === null)
            {
                return NOWHERE;
            }

            const out = new Map<number, boolean>();

            for (const move of legal())
            {
                if (move.from === chosen())
                {
                    out.set(move.to, move.captured !== undefined);
                }
            }

            return out;
        })());
        const hints = createMemo(() => settings.settings().hintMoves);
        const aimed = createMemo(() => hints() || touchSelection() ? reach() : NOWHERE);
        const refused = createMemo(() =>
        {
            const deniedNow = denied();
            return deniedNow?.at === at() ? deniedNow.square : null;
        });
        const promoting = createMemo(() =>
        {
            const askingNow = asking();
            return askingNow !== null && askingNow.at === at() ? askingNow : null;
        });
        const chooser = createMemo(() => promoting() !== null);
        const offer = createMemo(() => view()?.offer ?? null);
        const ply = createMemo(() => view()?.ply ?? 0);
        const clocked = createMemo(() => view()?.clock !== undefined);
        const shownMen = createMemo(() =>
        {
            const viewNow = view();
            return facts()?.men ?? (viewNow === null ? [] : feltOf(viewNow).men);
        });
        const shownTurn = createMemo(() =>
        {
            const viewNow = view();
            return live() && viewNow !== null ? facts()?.turn ?? viewNow.turn : null;
        });
        const inCheck = createMemo(() =>
        {
            const factsNow = facts();
            return factsNow?.check !== null && factsNow?.check !== undefined;
        });
        const [stepped, setStepped] = createSignal(false);
        const replay = createMemo(() =>
        {
            const viewNow = view();
            return over() && viewNow !== null ? replayOf(viewNow.notation) : NO_REPLAY;
        });
        /** How many moves of a finished game the reader has stepped back to, or nothing for the game as it ended. */
        const looked = createMemo(() => (() =>
        {
            const now = review.looking();

            return now !== null && now.match === game().id && now.ply < replay().length - 1 ? now.ply : null;
        })());
        const result = createMemo(() => over() && (!presenting() || stepped()));
        const barOpen = createMemo(() => view() !== null && !result());
        const ready = createMemo(() => view() !== null);
        const lead = createMemo(() => leadOf(shownMen()));
        const seats = createMemo(() =>
        {
            const viewerNow = viewer();
            return [1 - viewerNow, viewerNow];
        });
        const colourAt = (seat: number): Colour => (seat === whiteSeat() ? 'w' : 'b');

        const movesBy = (seat: number) => { const plyNow = ply(); return colourAt(seat) === 'w' ? Math.ceil(plyNow / 2) : Math.floor(plyNow / 2); };
        const answering = createMemo(() =>
        {
            const mineNow = mine();
            const offerNow = offer();
            return live() && mineNow !== undefined && offerNow !== null && offerNow !== mineNow && !waiting();
        });
        const offerable = createMemo(() =>
        {
            const mineNow = mine();
            const viewNow = view();
            return live() && mineNow !== undefined && offer() === null && viewNow !== null && movesBy(mineNow) > 0 && (viewNow.offered[mineNow] ?? -1) < movesBy(mineNow);
        });
        const whoAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.who ?? '');
        const lookAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.look);
        const setAt = createMemo(() => (seat: number) => wornOf('pieces', game().players.find((one) => one.seat === seat)?.look?.pieces));
        const cheerOf = createMemo(() => (seat: number) => celebrationOf(game().players.find((one) => one.seat === seat)?.look));
        const dress = createMemo(() => dressOf({ w: setAt()(whiteSeat()), b: setAt()(1 - whiteSeat()) }));
        const nameOf = createMemo(() => (seat: number) =>
        {
            if (seat === mine())
            {
                return locale.t('match.you');
            }

            const who = whoAt()(seat);
            const person = people.byHandle(who);

            return person === null ? who : locale.text(person.displayName);
        });
        const pieceName = (piece: string) => locale.t(`chess.piece.${ kindOf(piece) }` as never);

        const sightNow = (): Sight<Lay> | null =>
        {
            if (view() === null)
            {
                return null;
            }

            const back = looked() === null ? undefined : replay()[looked()!];

            if (back !== undefined)
            {
                const moved = back.move === null ? {} : { last: { from: back.move.from, to: back.move.to } };

                return { id: game().id, rev: game().rev, seat: mine() ?? null, view: { ...feltOf({ board: back.position.board, turn: back.position.turn, ...moved }), foot: foot(), mated: null } };
            }

            return {
                id: game().id,
                rev: game().rev,
                seat: mine() ?? null,
                view: { ...feltOf(view()!), foot: foot(), mated: view()!.over?.reason === 'checkmate' ? view()!.turn : null }
            };
        };

        let root: HTMLElement | null = null;
        let layer: HTMLElement | null = null;
        let cursor: HTMLElement | null = null;
        let table: ChessTable | null = null;
        let presenter: Presenter<Told> | null = null;
        let resultStands = false;
        let sound: SoundHandle | null = null;
        let drag: Drag | null = null;
        let byKey = false;
        let stopClaim: () => void = () => undefined;

        const chime = turnChime(() => sound, () => document.visibilityState === 'hidden');

        const caughtUp = () =>
        {
            if (presenter?.presenting() !== true)
            {
                setMissed.set(missesOf(untrack(() => game().players)));
            }
        };
        createEffect(() => {
            const batch = props.events;

            void game().id;
            void game().rev;

            untrack(() =>
            {
                presenter?.see(batch);
                caughtUp();
            });
        });
        createEffect(() => {
            const yours = myTurn();

            untrack(() => chime(yours));
        });
        createEffect(() => {
            const spot = chosen();

            untrack(() => table?.hold(spot));
        });
        createEffect(() => {
            const targets = aimed();

            untrack(() => table?.aim(targets));
        });
        createEffect(() => {
            const on = settings.settings().sound;

            untrack(() => sound?.setEnabled(on));
        });
        const sayMove = (move: Told, check: boolean) =>
        {
            if (move.e !== 'move' || move.from === undefined || move.to === undefined || move.piece === undefined || move.seat === undefined)
            {
                return '';
            }

            const name = nameOf()(move.seat);
            const from = squareName(move.from);
            const to = squareName(move.to);
            let line: string;

            if (move.castle !== undefined)
            {
                line = locale.t(move.castle === 'k' ? 'chess.said.castle.k' : 'chess.said.castle.q', { name });
            }
            else if (move.promotion !== undefined)
            {
                line = locale.t('chess.said.promote', { name, to, piece: locale.t(`chess.piece.${ move.promotion }` as never) });
            }
            else
            {
                line = locale.t(move.captured === undefined ? 'chess.said.move' : 'chess.said.take', { name, piece: pieceName(move.piece), from, to });
            }

            if (move.mate === true)
            {
                return `${ line } ${ locale.t('chess.said.mate') }`;
            }

            return check ? `${ line } ${ locale.t('chess.said.check') }` : line;
        };
        createEffect(() => {
            const now = facts();

            if (now?.played !== null && now?.played !== undefined)
            {
                const line = sayMove(now.played, now.check !== null);

                untrack(() =>
                {
                    setSays.set(line);
                });
            }
        });
        const heard = createMemo(() => heardAt(game().players.map((player) => player.look), ['pieces']));
        const cheered = createMemo(() => heardAt(game().players.map((player) => player.look), ['celebration']));
        createEffect(() => {
            const collections = heard();
            const cheering = cheered();

            untrack(() => sound?.wear(collections, cheering));
        });
        onMount(() => {
            let unwatch: () => void = () => undefined;

            sound = createSound(untrack(() => settings.settings().sound), 'chess');
            sound.wear(untrack(() => heard()), untrack(() => cheered()));

            if (layer !== null)
            {
                const clock = runtime().clock;
                const report = (error: unknown) => console.error(error);
                const rig = createStage({ clock, quiet: () => device.reducedMotion(), report });

                table = createChessTable({
                    host: layer,
                    stage: rig,
                    sound: () => sound,
                    animals: () => untrack(() => settings.settings().animalSounds),
                    feel: (kind) =>
                    {
                        if (untrack(() => mine()) !== undefined)
                        {
                            haptic(kind);
                        }
                    },
                    onFacts: (now) =>
                    {
                        setFacts.set(now);
                    },
                    sets: () => untrack(() => ({ w: setAt()(whiteSeat()), b: setAt()(1 - whiteSeat()) })),
                    cheers: () => untrack(() => { const whiteSeatNow = whiteSeat(); const cheerOfNow = cheerOf(); return ({ w: { seat: whiteSeatNow, worn: cheerOfNow(whiteSeatNow) }, b: { seat: 1 - whiteSeatNow, worn: cheerOfNow(1 - whiteSeatNow) } }); }),
                    entrances: () => untrack(() => { const lookAtNow = lookAt(); const whiteSeatNow = whiteSeat(); return ({ w: entranceOf('chess', lookAtNow(whiteSeatNow)), b: entranceOf('chess', lookAtNow(1 - whiteSeatNow)) }); })
                });
                presenter = createPresenter<Lay, Told>({ stage: rig, clock, table, sight: () => untrack(sightNow), report, lead: () => (resultStands ? RESULT_OUT : 0), due: () => (untrack(() => over()) ? RESULT_WAIT : null), opening: () => table?.enter() });
                presenter.frame(root);
                unwatch = presenter.watch((busy) =>
                {
                    setPresenting.set(busy);
                    props.onPresenting?.(busy);

                    if (!busy)
                    {
                        caughtUp();
                    }
                });

                untrack(() =>
                {
                    presenter!.see(props.events);
                    table!.hold(chosen());
                    table!.aim(aimed());
                });
            }

            return () =>
            {
                unwatch();
                props.onPresenting?.(false);
                presenter?.dispose();
                table?.dispose();
                presenter = null;
                table = null;
                sound?.dispose();
                sound = null;
            };
        });
        const claim = (key: string, tries: number) =>
        {
            if (untrack(() => at()) !== key || !untrack(() => live()))
            {
                return;
            }

            void board.play({ kind: 'chess', verb: 'flag' }, true).then((outcome) =>
            {
                if (outcome === 'failed' && tries + 1 < CLAIMS_MOST)
                {
                    stopClaim = runtime().clock.after(CLAIM_AGAIN, () => claim(key, tries + 1));
                }
            });
        };
        createEffect(() => {
            const due = live() && clocked() && colour() !== null && !myTurn() && game().remainingMs !== undefined ? game().remainingMs! : null;
            const key = at();

            untrack(() =>
            {
                stopClaim();
                stopClaim = due === null ? () => undefined : runtime().clock.after(due + CLAIM_SLACK, () => claim(key, 0));
            });
        });
        onCleanup(() => stopClaim());

        const mend = async (ctx: Ctx) =>
        {
            const sight = untrack(sightNow);

            if (table !== null && sight !== null)
            {
                await table.settle(sight, ctx);
            }
        };

        let lookedAt: number | null = null;
        createEffect(() => {
            const now = looked();

            untrack(() =>
            {
                const before = lookedAt;

                lookedAt = now;

                if (now !== null)
                {
                    setStepped.set(true);
                }

                if (presenter === null || now === before)
                {
                    return;
                }

                const end = replay().length - 1;
                const next = replay()[now ?? end];
                const move = next?.move ?? null;

                if (move === null || (now ?? end) !== (before ?? end) + 1)
                {
                    presenter.act((ctx) => mend(ctx));

                    return;
                }

                const told = toldOf(move, colourOf(move.piece) === 'w' ? whiteSeat() : 1 - whiteSeat(), next.legal);

                presenter.act(async (ctx) =>
                {
                    if (table === null || !(await table.advance(told)) || now === null)
                    {
                        await mend(ctx);
                    }
                }, costOf(told));
            });
        });
        createEffect(() => {
            const id = gameId();

            untrack(() =>
            {
                setStepped.set(false);
                lookedAt = null;

                if (review.looking() !== null && review.looking()?.match !== id)
                {
                    review.end();
                }
            });
        });
        onCleanup(() =>
        {
            if (untrack(review.looking)?.match === untrack(() => gameId()))
            {
                review.end();
            }
        });

        const send = async (move: Move) =>
        {
            if (!untrack(() => myTurn()) || untrack(board.busy))
            {
                return;
            }

            const key = untrack(() => at());

            setPicked.set(null);
            setAsking.set(null);
            setDenied.set(null);
            haptic('tick');

            const outcome = await board.play({ kind: 'chess', verb: 'move', from: move.from, to: move.to, ...(move.promotion === undefined ? {} : { promotion: move.promotion }) });

            if ((outcome === 'stale' || outcome === 'failed') && untrack(() => at()) === key)
            {
                table?.release(false);
                setDenied.set({ at: key, square: move.to });
                sound?.play('deny', { gain: 0.5 });
                haptic('deny');
            }
        };

        const go = (from: number, to: number) =>
        {
            const ways = untrack(() => legal()).filter((move) => move.from === from && move.to === to);

            if (ways.length === 0)
            {
                return false;
            }

            if (ways.length > 1)
            {
                setAsking.set({ at: untrack(() => at()), from, to });
                haptic('tick');

                return true;
            }

            void send(ways[0]);

            return true;
        };

        const promote = (promotion: Promotion) =>
        {
            const open = untrack(() => promoting());
            const move = open === null ? undefined : untrack(() => legal()).find((one) => one.from === open.from && one.to === open.to && one.promotion === promotion);

            if (move !== undefined)
            {
                void send(move);
            }
        };

        let promotionButton: HTMLButtonElement | null = null;

        // A touch that opens the chooser can dispatch its compatibility click over a newly mounted button.
        const pressPromotion = (event: PointerEvent) =>
        {
            promotionButton = primaryPress(event) && event.target instanceof HTMLButtonElement ? event.target : null;
        };

        const answerPromotion = (event: MouseEvent, choice: Promotion | null) =>
        {
            const confirmed = event.detail === 0 || promotionButton === event.currentTarget;

            promotionButton = null;

            if (confirmed)
            {
                if (choice === null)
                {
                    cancelPromotion();
                }
                else
                {
                    promote(choice);
                }
            }
        };

        const cancelPromotion = () =>
        {
            promotionButton = null;
            setAsking.set(null);
            setPicked.set(null);
        };

        const choose = (square: number | null) =>
        {
            if (square === null || untrack(board.busy))
            {
                setPicked.set(null);

                return;
            }

            const current = untrack(() => chosen());

            if (current !== null && current !== square && go(current, square))
            {
                return;
            }

            if (untrack(() => movable()).has(square))
            {
                setPicked.set({ at: untrack(() => at()), square });
                haptic('select');

                return;
            }

            if (current !== null)
            {
                setDenied.set({ at: untrack(() => at()), square });
                sound?.play('deny', { gain: 0.5 });
                haptic('deny');
            }
        };

        const boardAt = (event: PointerEvent) =>
        {
            const box = (event.currentTarget as HTMLElement).getBoundingClientRect();

            return { x: (event.clientX - box.left) / box.width * SIZE, y: (event.clientY - box.top) / box.height * SIZE };
        };

        const handAt = (event: PointerEvent) =>
        {
            const point = boardAt(event);

            return event.pointerType === 'touch' ? { x: point.x, y: point.y - FINGER } : point;
        };

        const squareOf = (point: { x: number; y: number }) => squareAt(point.x, point.y, untrack(() => foot()));

        const cancelDrag = () =>
        {
            if (drag?.carried)
            {
                table?.release(false);
            }

            drag = null;
            setCarrying.set(false);
        };

        const press = (event: PointerEvent) =>
        {
            if (!primaryPress(event) || drag !== null || untrack(() => chooser() || !myTurn() || waiting()))
            {
                return;
            }

            const square = squareOf(boardAt(event));

            if (square === null)
            {
                setPicked.set(null);
                setDenied.set(null);
                return;
            }

            byKey = false;
            setTouchSelection.set(event.pointerType !== 'mouse');
            setDenied.set(null);
            const source = untrack(() => movable()).has(square);
            const was = untrack(() => chosen()) === square;

            if (source)
            {
                setPicked.set({ at: untrack(() => at()), square });
                if (!was)
                {
                    haptic('select');
                }
            }

            drag = { revision: untrack(() => at()), source, moved: false, id: event.pointerId, square, x: event.clientX, y: event.clientY, carried: false, was };
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        };

        const carry = (event: PointerEvent) =>
        {
            if (drag === null || drag.id !== event.pointerId)
            {
                return;
            }

            if (drag.revision !== untrack(() => at()))
            {
                cancelDrag();
                return;
            }

            drag.moved ||= crossedSlop(event, drag);

            if (!drag.carried)
            {
                if (!drag.source || !drag.moved || table?.grab(drag.square) !== true)
                {
                    return;
                }

                drag.carried = true;
                setCarrying.set(true);
                haptic('tick');
            }

            const hand = handAt(event);

            table?.drag(hand.x, hand.y);
            table?.hover(squareOf(boardAt(event)));
        };

        const lift = (event: PointerEvent) =>
        {
            const held = drag;

            if (held === null || held.id !== event.pointerId)
            {
                return;
            }

            if (held.revision !== untrack(() => at()) || untrack(() => waiting() || !myTurn()))
            {
                cancelDrag();
                return;
            }

            const square = squareOf(boardAt(event));

            drag = null;
            setCarrying.set(false);

            if (!held.carried)
            {
                if (!held.moved && !crossedSlop(event, held) && square === held.square)
                {
                    if (!held.source)
                    {
                        choose(square);
                    }
                    else if (held.was)
                    {
                        setPicked.set(null);
                    }
                }
                return;
            }

            if (square !== null && untrack(() => reach()).has(square))
            {
                if (go(held.square, square) && untrack(() => chooser()))
                {
                    table?.release(false);
                }
                return;
            }

            table?.release(square !== null && square !== held.square);
            if (square !== null && square !== held.square)
            {
                setDenied.set({ at: held.revision, square });
            }
        };

        const quit = (event: PointerEvent) =>
        {
            if (drag?.id === event.pointerId)
            {
                cancelDrag();
                setPicked.set(null);
            }
        };
        createEffect(() => {
            const key = at();
            untrack(() =>
            {
                if (drag !== null && drag.revision !== key)
                {
                    cancelDrag();
                }
            });
        });
        const answer = async (verb: 'accept' | 'decline') =>
        {
            haptic('select');
            await board.play({ kind: 'chess', verb });
        };

        const offerDraw = async () =>
        {
            haptic('select');

            if (await board.play({ kind: 'chess', verb: 'offer' }) === 'now')
            {
                setSays.set(locale.t('chess.offer.sent'));
            }
        };
        const stops = createMemo(() => ((): Stop[] =>
        {
            if (!myTurn() || waiting() || chooser() || view() === null)
            {
                return NO_STOPS;
            }

            const order = (one: number, two: number) =>
            {
                const a = cellOf(one, foot());
                const b = cellOf(two, foot());

                return a.row - b.row || a.col - b.col;
            };

            if (chosen() === null)
            {
                return [...movable()].sort(order).map((square) => ({
                    key: `at-${ square }`,
                    says: locale.t('chess.stop.lift', { piece: pieceName(view()!.board[square]), square: squareName(square) }),
                    place: placeOf(square, foot())
                }));
            }

            const piece = pieceName(view()!.board[chosen()!]);
            const lifted = chosen()!;

            return [...new Set([...reach().keys(), lifted])].sort(order).map((square) =>
            {
                const victim = view()!.board[square];
                const takes = reach().get(square) === true;
                const says = square === lifted
                    ? locale.t('chess.stop.back', { piece, square: squareName(square) })
                    : (takes && victim !== EMPTY
                        ? locale.t('chess.stop.take', { piece, square: squareName(square), victim: pieceName(victim) })
                        : locale.t(takes ? 'chess.stop.passing' : 'chess.stop.move', { piece, square: squareName(square) }));

                return { key: `at-${ square }`, says, place: placeOf(square, foot()) };
            });
        })());
        const roving = createMemo(() =>
        {
            const stopsNow = stops();
            return stopsNow.some((stop) => stop.key === rover()) ? rover() : stopsNow[0]?.key ?? '';
        });
        const bound = createMemo(() =>
        {
            const rovingNow = roving();
            return chosen() === null
                ? rovingNow
                : stops().find((stop) => stop.key !== `at-${ chosen() }`)?.key ?? rovingNow;
        });
        const stopAt = (key: string) => cursor?.querySelector<HTMLElement>(`[data-stop="${ key }"]`) ?? null;

        const stopOf = (target: EventTarget | null) => (target instanceof HTMLElement ? target.closest<HTMLElement>('.chess-stop')?.dataset.stop ?? null : null);

        const refocus = () =>
        {
            const held = document.activeElement;
            const free = held === null || held === document.body || cursor?.contains(held) === true;
            const question = root?.querySelector<HTMLElement>('.chess-promote, .chess-ask') ?? null;

            if (question !== null)
            {
                if (free)
                {
                    (question.querySelector<HTMLElement>('.chess-promote-piece, button') ?? question).focus({ preventScroll: true });
                }

                return;
            }

            if (free)
            {
                stopAt(untrack(() => bound()))?.focus({ preventScroll: true });
            }
        };

        const use = (key: string) =>
        {
            const square = Number(key.slice(3));

            byKey = true;
            setTouchSelection.set(false);
            setDenied.set(null);

            if (untrack(() => chosen()) === square)
            {
                setPicked.set(null);
            }
            else
            {
                choose(square);
            }
        };

        const onKey = (event: KeyboardEvent) =>
        {
            const key = stopOf(event.target);

            if (key === null)
            {
                return;
            }

            if (event.repeat && (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape'))
            {
                event.preventDefault();

                return;
            }

            if (event.key === 'Enter' || event.key === ' ')
            {
                event.preventDefault();
                use(key);

                return;
            }

            if (event.key === 'Escape' && untrack(() => chosen()) !== null)
            {
                event.preventDefault();
                byKey = true;
                setPicked.set(null);

                return;
            }

            const keys = untrack(() => stops()).map((stop) => stop.key);
            const walk = WALKS[event.key];
            const ends = event.key === 'Home' ? keys[0] : (event.key === 'End' ? keys[keys.length - 1] : undefined);
            const next = ends ?? (walk === undefined ? undefined : keys[(keys.indexOf(key) + walk + keys.length) % keys.length]);

            if (next !== undefined)
            {
                event.preventDefault();
                stopAt(next)?.focus({ preventScroll: true });
            }
        };

        const onFocus = (event: FocusEvent) =>
        {
            const key = stopOf(event.target);

            if (key !== null)
            {
                setRover.set(key);
            }
        };

        const onClick = (event: MouseEvent) =>
        {
            const key = stopOf(event.target);

            if (key !== null && event.detail === 0)
            {
                use(key);
            }
        };

        const onAskKey = (event: KeyboardEvent) =>
        {
            byKey = true;

            if (event.key === 'Escape' && untrack(() => chooser()))
            {
                event.preventDefault();
                cancelPromotion();
            }
        };
        createEffect(() => {
            void stops();
            void chooser();
            void answering();

            untrack(() =>
            {
                if (byKey)
                {
                    queueMicrotask(refocus);
                }
            });
        });
        const tagOf = (seat: number) =>
        {
            const seated = game().players.find((one) => one.seat === seat);
            const player = seated === undefined ? undefined : withMisses(seated, missed());

            if (player !== undefined && (!over() || result()))
            {
                const tag = plateTag(locale, player, over());

                if (tag !== null)
                {
                    return tag;
                }
            }

            return live() && offer() === seat ? { text: locale.t('chess.offered'), tone: 'gold' as const } : null;
        };

        const trayOf = (side: Colour) =>
        {
            const taken = takenBy(shownMen(), side);
            const theirs = side === 'w' ? 'b' : 'w';

            return TRAY_ORDER
                .map((kind) => ({ key: kind, name: `${ theirs }${ kind }`, count: taken.filter((piece) => kindOf(piece) === kind).length }))
                .filter((group) => group.count > 0)
                .map((group): TrayGroup => ({ key: group.key, name: group.name, nth: Array.from({ length: group.count }, (_, index) => index) }));
        };

        const aheadOf = (seat: number) =>
        {
            const by = colourAt(seat) === 'w' ? lead() : -lead();

            return by > 0 ? by : 0;
        };

        const runningAt = (seat: number) => { const viewNow = view(); return live() && viewNow !== null && viewNow.turn === colourAt(seat); };

        const firstAt = (seat: number) => runningAt(seat) && view()?.moved[seat] !== true;

        const msAt = (seat: number) => { const gameNow = game(); return runningAt(seat) && !firstAt(seat) && gameNow.remainingMs !== undefined ? gameNow.remainingMs : (view()?.clock?.left[seat] ?? 0); };
        const promotions = createMemo(() => promoting() === null
            ? []
            : PROMOTIONS.map((promotion, index) =>
            {
                const { col, row } = cellOf(promoting()!.to, foot());
                const toward = row < 4 ? 1 : -1;

                return { promotion, name: `${ colour() ?? 'w' }${ promotion }`, place: boxOf(col, row + toward * index) };
            }));
        const turnSaid = createMemo(() => ((): string =>
        {
            if (view() === null || !live())
            {
                return '';
            }

            if (myTurn())
            {
                return locale.t(inCheck() ? 'chess.check.you' : 'chess.turn.you');
            }

            return locale.t('match.turn.theirs', { name: nameOf()(view()!.turn === 'w' ? whiteSeat() : 1 - whiteSeat()) });
        })());
        const touchStatus = createMemo(() => { const chosenNow = chosen(); return chooser() ? locale.t('chess.promote.title')
            : refused() !== null ? locale.t('match.refused.illegal-move')
            : chosenNow !== null ? locale.t('helpers.chess.touch.place', { square: squareName(chosenNow) })
            : myTurn() && !inCheck() && !waiting() ? locale.t('helpers.chess.touch.pick') : turnSaid(); });

        return h('div',
            {
                class: 'table-stage chess-stage',
                'data-rev': () => props.match.rev,
                'data-presenting': () => presenting() ? 'true' : undefined,
                style: () => dress(),
                ref: (element: HTMLDivElement) => root = element
            },
            h('div', { class: 'table-grid chess-grid' },
                Show({
                    get when() { return ready(); },
                    children: () => h('span', { class: 'contents' },
                        h('div', { class: 'table-fit' },
                            h('div', { class: 'table-surface chess-board' },
                                h('div',
                                    {
                                        class: () =>
                                        {
                                            const myTurnNow = myTurn();
                                            return [ 'chess-wood', carrying() ? 'cursor-grabbing' : (myTurnNow ? 'cursor-pointer' : ''), myTurnNow ? 'touch-none' : 'touch-manipulation' ].filter(Boolean).join(' ');
                                        },
                                        'data-drags': () => myTurn() ? 'true' : undefined,
                                        onPointerdown: press,
                                        onPointermove: carry,
                                        onPointerup: lift,
                                        onPointercancel: quit,
                                        onLostpointercapture: quit
                                    },
                                    h('div',
                                        {
                                            class: 'chess-layer',
                                            'aria-hidden': 'true',
                                            ref: (element: HTMLDivElement) => layer = element
                                        }
                                    )
                                ),
                                Show({
                                    get when() { return mine() !== undefined; },
                                    children: () => h('div',
                                        {
                                            class: 'chess-cursor',
                                            role: 'group',
                                            'data-sources': () => device.coarse() && hints() && chosen() === null
                                                ? 'true'
                                                : undefined,
                                            'aria-label': () => locale.t('chess.board'),
                                            ref: (element: HTMLDivElement) => cursor = element,
                                            onKeydown: onKey,
                                            onFocusin: onFocus,
                                            onClick: onClick
                                        },
                                        For({
                                            get each() { return stops(); },
                                            key: (stop) => stop.key,
                                            children: (stop) => h('span',
                                                {
                                                    class: 'chess-stop',
                                                    role: 'button',
                                                    tabindex: () => stop().key === roving() ? 0 : -1,
                                                    'aria-label': () => stop().says,
                                                    'data-stop': () => stop().key,
                                                    style: () => stop().place
                                                }
                                            )
                                        })
                                    )
                                }),
                                Show({
                                    get when() { return refused() !== null; },
                                    children: () => h('span',
                                        {
                                            'aria-hidden': 'true',
                                            class: 'chess-refused',
                                            style: () => placeOf(refused()!, foot())
                                        }
                                    )
                                }),
                                Show({
                                    get when() { return chooser(); },
                                    children: () => h('div',
                                        {
                                            class: 'chess-promote',
                                            role: 'group',
                                            'aria-label': () => locale.t('chess.promote.title'),
                                            'data-touch': () => device.coarse() || touchSelection() ? 'true' : undefined,
                                            onPointerdown: pressPromotion,
                                            onPointercancel: () => promotionButton = null,
                                            onKeydown: onAskKey
                                        },
                                        h('button',
                                            {
                                                type: 'button',
                                                class: 'chess-promote-veil',
                                                tabindex: '-1',
                                                'aria-label': () => locale.t('common.cancel'),
                                                onClick: (event: PointerEvent) => answerPromotion(event, null)
                                            }
                                        ),
                                        For({
                                            get each() { return promotions(); },
                                            key: (one) => one.promotion,
                                            children: (one) => h('button',
                                                {
                                                    type: 'button',
                                                    class: 'chess-promote-piece',
                                                    'data-piece': () => one().name,
                                                    style: () => device.coarse() || touchSelection()
                                                        ? undefined
                                                        : one().place,
                                                    'aria-label': () => locale.t(
                                                        `chess.promote.${ one().promotion }` as never
                                                    ),
                                                    onClick: (event: PointerEvent) => answerPromotion(
                                                        event,
                                                        one().promotion
                                                    )
                                                }
                                            )
                                        })
                                    )
                                }),
                                Show({
                                    get when() { return answering(); },
                                    children: () => h('div',
                                        {
                                            class: 'chess-ask',
                                            role: 'group',
                                            'aria-labelledby': 'chess-ask-title',
                                            tabindex: '-1',
                                            dir: () => locale.dir(),
                                            onKeydown: onAskKey
                                        },
                                        h('p', { class: 'chess-ask-title', id: 'chess-ask-title' },
                                            () => locale.t('chess.offer.ask', { name: nameOf()(1 - viewer()) })
                                        ),
                                        h('div', { class: 'flex flex-wrap justify-center gap-2' },
                                            Button({
                                                variant: 'primary',
                                                size: 'md',
                                                get loading() { return board.busy(); },
                                                onClick: () => void answer('accept'),
                                                children: () => locale.t('chess.offer.accept')
                                            }),
                                            Button({
                                                variant: 'secondary',
                                                size: 'md',
                                                get disabled() { return board.busy(); },
                                                onClick: () => void answer('decline'),
                                                children: () => locale.t('chess.offer.decline')
                                            })
                                        )
                                    )
                                })
                            ),
                            For({
                                get each() { return seats(); },
                                key: (seat) => seat,
                                children: (seat) => h('div', { class: 'contents' },
                                    ChessRail({
                                        get who() { return whoAt()(seat()); },
                                        get ai() { return game().players.find((player) => player.seat === seat())?.ai; },
                                        get look() { return lookAt()(seat()); },
                                        get name() { return nameOf()(seat()); },
                                        get side() { return colourAt(seat()); },
                                        get me() { return seat() === viewer(); },
                                        get turn() { return shownTurn() === colourAt(seat()); },
                                        get tag() { return tagOf(seat())?.text; },
                                        get tone() { return tagOf(seat())?.tone; },
                                        get bubble() { return props.speech?.[whoAt()(seat())]; },
                                        get tray() { return trayOf(colourAt(seat())); },
                                        get ahead() { return aheadOf(seat()); },
                                        get offerable() { return seat() === mine() && offerable(); },
                                        get busy() { return board.busy(); },
                                        onOffer: () => void offerDraw(),
                                        get clocked() { return clocked(); },
                                        get running() { return runningAt(seat()); },
                                        get first() { return firstAt(seat()); },
                                        get ms() { return msAt(seat()); },
                                        get remainingMs() { return game().remainingMs; },
                                        get over() { return over(); },
                                        get yours() { return seat() === mine(); }
                                    })
                                )
                            })
                        )
                    )
                }),
                Show({
                    get when() { return barOpen(); },
                    children: () => h('section', { class: 'table-bar chess-bar' },
                        h('p', { class: 'sr-only', 'aria-live': 'polite' }, () => says()),
                        h('p', { class: 'sr-only' }, () => turnSaid()),
                        Show({
                            get when() { return device.coarse() && mine() !== undefined; },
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
                get fold() { return looked() !== null; },
                get stake() { return props.stake; },
                onStand: (stands) => resultStands = stands
            })
        );
    });
}
