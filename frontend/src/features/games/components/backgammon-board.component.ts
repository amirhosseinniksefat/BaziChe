import { untrack, createSignal, createMemo, createEffect, onMount, h, Show, For, componentScope } from 'azerothjs';

import TableResult, { RESULT_OUT, RESULT_WAIT } from './table-result.component.ts';
import TurnClock from './turn-clock.component.ts';
import TablePlate from './table-plate.component.ts';
import { missesOf, plateTag, withMisses } from './plate-tag.ts';
import Button from '../../../shared/ui/button.ts';
import { backgammonOf } from '../../../engine/core/match.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { haptic } from '../../../shared/lib/haptics.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { turnChime } from './table-cues.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import { diceOf, stage } from '../../../../../backend/src/contract.ts';
import { BAR, OFF, type Hop } from '../../../../../backend/src/contract.ts';
import { hits, outcomeOf, reachOf } from '../../../engine/backgammon/helpers/backgammon.ts';
import { createBackgammonTable, HOP_MS, type BackgammonTable, type Facts, type Invite } from '../../../engine/backgammon/backgammon-table.ts';
import { feltOf, seedOf, type Felt, type Told } from '../../../engine/backgammon/backgammon-felt.ts';
import { heardAt, wornOf } from '../../../engine/looks/table.ts';
import { createSound, type SoundHandle } from '../../../engine/core/sound.ts';
import { primaryPress, crossedSlop } from '../../../engine/core/pointer.ts';
import type { Ctx } from '../../../engine/core/stage/director.ts';
import { createPresenter, type Presenter, type Sight } from '../../../engine/core/stage/presenter.ts';
import { createStage } from '../../../engine/core/stage/stage.ts';
import {
    BAR_LEFT,
    BAR_WIDTH,
    BOTTOM,
    CUBE,
    DICE_X,
    HEIGHT,
    RADIUS,
    TOP,
    TRAY,
    TRAY_LEFT,
    WIDTH,
    cubeY,
    patchOf,
    inputSpotAt,
    type Patch
} from '../../../engine/backgammon/backgammon-layout.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';

type Tone = 'light' | 'dark';

const PEGS_MOST = 9;

interface Stop
{
    key: string;
    says: string;
    place: string;
}

const NO_STOPS: Stop[] = [];

const WALKS: Record<string, number | undefined> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

const placed = (patch: Patch) =>
    `left: ${ (patch.x / WIDTH * 100).toFixed(3) }%; top: ${ (patch.y / HEIGHT * 100).toFixed(3) }%; width: ${ (patch.w / WIDTH * 100).toFixed(3) }%; height: ${ (patch.h / HEIGHT * 100).toFixed(3) }%`;

const DICE_PLACE = `left: ${ (DICE_X / WIDTH * 100).toFixed(3) }%; top: 50%`;

interface Staged
{
    at: string;
    hops: readonly Hop[];
}

interface Picked
{
    at: string;
    spot: number;
}

interface Rolled
{
    seed: number;
    faces: string;
    landed: boolean;
}

interface Drag
{
    at: string;
    id: number;
    moved: boolean;
    spot: number;
    x: number;
    y: number;
    carried: boolean;
}

const NONE: readonly Hop[] = [];

const NOWHERE: ReadonlyMap<number, Hop[]> = new Map();

const FINGER = RADIUS * 2.2;

const HURRY_MS = 8000;

const POINTS = Array.from({ length: 24 }, (_, index) => index + 1);

const covered = (moves: readonly Told[], mine: readonly Hop[]) =>
    (mine.every((hop, index) => moves[index]?.e === 'move' && moves[index].from === hop.from && moves[index].to === hop.to) ? mine.length : null);

export default function BackgammonBoard(props: { match: MatchView; events: EventBatch; stake?: Staked; speech?: Record<string, string>; turnMs?: number; onPresenting?: (busy: boolean) => void; onResult?: (id: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const board = useBoard();
        const device = useDevice();
        const people = usePeople();
        const [staged, setStaged] = createSignal<Staged>({ at: '', hops: NONE });
        const [picked, setPicked] = createSignal<Picked | null>(null);
        const [doubling, setDoubling] = createSignal('');
        const [carrying, setCarrying] = createSignal(false);
        const [overPoint, setOverPoint] = createSignal<number | null>(null);
        const [rigged, setRigged] = createSignal(false);
        const [touchPicked, setTouchPicked] = createSignal(false);
        const [refusedAt, setRefusedAt] = createSignal('');
        const [rolled, setRolled] = createSignal<Rolled>({ seed: -1, faces: '', landed: true });
        const [says, setSays] = createSignal('');
        const [passed, setPassed] = createSignal('');
        const [facts, setFacts] = createSignal<Facts | null>(null);
        const [presenting, setPresenting] = createSignal(false);
        const [missed, setMissed] = createSignal(untrack(() => missesOf(props.match.players)));
        const [rover, setRover] = createSignal('');
        const game = createMemo(() => props.match);
        const at = createMemo(() =>
        {
            const gameNow = game();
            return `${ gameNow.id }:${ gameNow.rev }`;
        });
        const hops = createMemo(() =>
        {
            const stagedNow = staged();
            return stagedNow.at === at() ? stagedNow.hops : NONE;
        });
        const chosen = createMemo(() =>
        {
            const pickedNow = picked();
            return pickedNow !== null && pickedNow.at === at() ? pickedNow.spot : null;
        });
        const view = createMemo(() => backgammonOf(game()));
        const over = createMemo(() => game().finishedAt !== undefined);
        const mine = createMemo(() => game().mine);
        const viewer = createMemo(() => mine() ?? 0);
        const toneOf = (seat: number): Tone => (seat === 0 ? 'light' : 'dark');
        const rowOf = createMemo(() => (seat: number): readonly number[] =>
            view()?.seats.find((row) => row.seat === seat)?.checkers ?? []);
        const whoAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.who ?? '');
        const lookAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.look);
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
        const myTurn = createMemo(() =>
        {
            const viewNow = view();
            const mineNow = mine();
            return viewNow !== null && !over() && mineNow !== undefined && viewNow.turn === mineNow;
        });
        const throwing = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && mine() !== undefined && viewNow.phase === 'opening' && !(viewNow.opening ?? []).some((one) => one.seat === mine());
        });
        const sameGame = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && (facts()?.round ?? viewNow.round) === viewNow.round;
        });
        const onTurn = createMemo(() => { const viewNow = view(); const factsNow = facts(); const viewerNow = viewer(); return viewNow === null || over()
            ? -1
            : (factsNow === null ? viewNow.turn : (factsNow.turn === null ? -1 : (factsNow.turn === 'near' ? viewerNow : 1 - viewerNow))); });
        const settings = useSettings();
        const hints = createMemo(() => settings.settings().hintMoves);
        let root: HTMLElement | null = null;

        let layer: HTMLElement | null = null;
        let men: BackgammonTable | null = null;
        let presenter: Presenter<Told> | null = null;
        let resultStands = false;
        let sound: SoundHandle | null = null;
        let drag: Drag | null = null;
        let cursor: HTMLElement | null = null;
        let byKey = false;

        const chime = turnChime(() => sound);

        // A hidden page plays nothing until it is seen, so there the turn is rung as the server says it.
        createEffect(() => {
            const told = (myTurn() || throwing()) && props.match.mine !== undefined;
            const shown = told && sameGame() && (onTurn() === mine() || throwing());

            untrack(() => chime(typeof document !== 'undefined' && document.visibilityState === 'hidden' ? told : shown));
        });
        const wanted = createMemo(() =>
        {
            const viewNow = view();
            const gameNow = game();
            return viewNow !== null && !over() && viewNow.dice.length > 0 ? seedOf(gameNow.id, gameNow.rev) : -1;
        });
        const faced = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null ? '' : viewNow.dice.slice(0, 2).join();
        });
        const hurried = createMemo(() =>
        {
            const gameNow = game();
            return gameNow.remainingMs !== undefined && gameNow.remainingMs < HURRY_MS;
        });
        const opening = createMemo(() => !rigged() && props.events.opens !== undefined && props.events.id === game().id);
        const landed = createMemo(() =>
        {
            const wantedNow = wanted();
            const rolledNow = rolled();
            return !opening() && (!rigged() || wantedNow === -1 || hurried() || (rolledNow.landed && (rolledNow.seed === wantedNow || (!presenting() && rolledNow.faces === faced()))));
        });
        const plan = createMemo(() => { const viewNow = view(); const rowOfNow = rowOf(); const viewerNow = viewer(); return landed() && myTurn() && viewNow!.phase === 'move' && viewNow!.dice.length === 2
            ? stage({ me: [...rowOfNow(viewerNow)], them: [...rowOfNow(1 - viewerNow)] }, viewNow!.dice, hops())
            : null; });
        const near = createMemo(() => plan()?.at.me ?? rowOf()(viewer()));
        const far = createMemo(() => plan()?.at.them ?? rowOf()(1 - viewer()));
        const thumb = createMemo(() => device.coarse() || touchPicked());
        const origins = createMemo(() => [...new Set((plan()?.next ?? []).map((hop) => hop.from))]);
        const sources = createMemo(() => new Set(chosen() === null && hints() ? origins() : []));
        const reach = createMemo(() => { const chosenNow = chosen(); const rowOfNow = rowOf(); const viewerNow = viewer(); return plan() === null || chosenNow === null
            ? NOWHERE
            : reachOf({ me: [...rowOfNow(viewerNow)], them: [...rowOfNow(1 - viewerNow)] }, view()!.dice, hops(), chosenNow); });
        const targets = createMemo(() => hints() || thumb() ? [...reach().keys()] : []);
        const lights = createMemo(() =>
        {
            const chosenNow = chosen();
            const sourcesNow = sources();
            return new Set<number>(chosenNow === null ? [...sourcesNow] : [...sourcesNow, chosenNow]);
        });
        const aimed = createMemo(() => new Set(targets().filter((to) => to !== 0)));
        const trayLit = createMemo(() => targets().includes(0));
        const dice = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null || viewNow.dice.length < 2 ? [] : diceOf(viewNow.dice);
        });
        const eitherDie = createMemo(() => plan()?.left === null ? locale.list(dice().map((face) => locale.n(face)), { type: 'disjunction' }) : '');
        const spent = createMemo(() => (() =>
        {
            const left = [...(plan()?.left ?? dice())];
            const used = dice().map(() => false);

            // Match identical dice from the end so the first copy dims after the first hop.
            for (let index = dice().length - 1; index >= 0; index -= 1)
            {
                const slot = left.indexOf(dice()[index]);

                if (slot === -1)
                {
                    used[index] = true;
                }
                else
                {
                    left.splice(slot, 1);
                }
            }

            return used;
        })());
        const diceSaid = createMemo(() => { const viewNow = view(); return viewNow === null || over() || viewNow.dice.length === 0 || !landed()
            ? ''
            : locale.t('backgammon.dice', { dice: locale.list(viewNow.dice.map((face) => locale.n(face))) }); });
        const saying = createMemo(() => ((): string =>
        {
            if (view() === null || over())
            {
                return '';
            }

            if (view()!.phase === 'double')
            {
                const offered = locale.n(view()!.cube * 2);

                if (view()!.turn === mine())
                {
                    return locale.t('backgammon.doubled.you', { name: nameOf()(1 - view()!.turn), cube: offered });
                }

                return mine() === undefined
                    ? locale.t('backgammon.doubled.watch', { name: nameOf()(1 - view()!.turn), cube: offered })
                    : locale.t('backgammon.doubled.them', { name: nameOf()(view()!.turn), cube: offered });
            }

            if (view()!.phase === 'opening')
            {
                if (mine() === undefined)
                {
                    return locale.t('backgammon.opening.watch');
                }

                return throwing() ? locale.t('backgammon.opening.throw') : locale.t('backgammon.opening.wait', { name: nameOf()(1 - mine()!) });
            }

            if (!myTurn())
            {
                return locale.t('match.turn.theirs', { name: nameOf()(view()!.turn) });
            }

            if (view()!.phase === 'roll')
            {
                return locale.t('backgammon.turn.roll');
            }

            if (plan()?.done === true && hops().length > 0)
            {
                return locale.t('backgammon.turn.confirm');
            }

            return locale.t('backgammon.turn.move', { dice: locale.list(view()!.dice.map((face) => locale.n(face))) });
        })());
        const stacksSaid = createMemo(() => (seat: number) =>
        {
            const row = seat === viewer() ? near() : far();
            const own = seat === viewer();
            const parts = POINTS
                .map((point) => ({ point: own ? point : 25 - point, count: row[own ? point : 25 - point] ?? 0 }))
                .filter((entry) => entry.count > 0)
                .map((entry) => locale.t('backgammon.stack', { count: locale.n(entry.count), point: locale.n(own ? entry.point : 25 - entry.point) }));

            if ((row[25] ?? 0) > 0)
            {
                parts.push(locale.t('backgammon.stack.bar', { count: locale.n(row[25]) }));
            }

            if ((row[0] ?? 0) > 0)
            {
                parts.push(locale.t('backgammon.stack.off', { count: locale.n(row[0]) }));
            }

            return `${ nameOf()(seat) }: ${ locale.list(parts) }`;
        });
        const ready = createMemo(() => view() !== null);
        const result = createMemo(() => over() && !presenting());
        const barOpen = createMemo(() => view() !== null && !result());
        const rolling = createMemo(() => (myTurn() && view()!.phase === 'roll') || throwing());
        const mayDouble = createMemo(() => rolling() && view()!.doubling);
        const answering = createMemo(() => myTurn() && view()!.phase === 'double');
        const staging = createMemo(() => plan() !== null);
        const whole = createMemo(() => plan()?.done === true && hops().length > 0);
        const cubed = createMemo(() => view()?.cubed === true);
        const crawford = createMemo(() => view()?.crawford === true);
        const diceTold = createMemo(() => diceSaid() !== '');
        const asked = createMemo(() => mayDouble() && doubling() === at());
        const raised = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null ? 0 : viewNow.cube * 2;
        });
        const last = createMemo(() =>
        {
            const hopsNow = hops();
            return hopsNow.length === 0 ? null : hopsNow[hopsNow.length - 1];
        });
        const onward = createMemo(() => (plan()?.next ?? []).some((hop) => hop.from === last()?.to));
        const taken = createMemo(() =>
        {
            const lastNow = last();
            return staging() && lastNow !== null && !onward() ? lastNow.to : null;
        });
        const home = createMemo(() =>
        {
            const chosenNow = chosen();
            const lastNow = last();
            return chosenNow !== null && lastNow !== null && chosenNow === lastNow.to ? lastNow.from : null;
        });
        const invite = createMemo(() => ((): Invite =>
        {
            if (throwing())
            {
                return 'throw';
            }

            if (rolling())
            {
                return 'roll';
            }

            return whole() ? 'done' : null;
        })());
        const sayAt = (spot: number) =>
        {
            const point = locale.n(spot);

            if (chosen() === null)
            {
                if (spot === taken())
                {
                    return locale.t('backgammon.stop.undo', { point });
                }

                const ways = (plan()?.next ?? []).filter((hop) => hop.from === spot);
                const only = !thumb() && spot !== last()?.to && new Set(ways.map((hop) => hop.to)).size === 1 ? ways[0] : null;

                if (only === null)
                {
                    return spot === BAR
                        ? locale.plural('backgammon.stop.lift.bar', near()[BAR] ?? 0)
                        : locale.plural('backgammon.stop.lift', near()[spot] ?? 0, { point });
                }

                const struck = plan() !== null && hits(outcomeOf(plan()!.at, only));
                const to = locale.n(only.to);

                if (spot === BAR)
                {
                    return locale.plural(struck ? 'backgammon.stop.enter.hit' : 'backgammon.stop.enter', near()[BAR] ?? 0, { to });
                }

                if (only.to === OFF)
                {
                    return locale.plural('backgammon.stop.move.off', near()[spot] ?? 0, { point });
                }

                return locale.plural(struck ? 'backgammon.stop.move.hit' : 'backgammon.stop.move', near()[spot] ?? 0, { point, to });
            }

            if (spot === chosen())
            {
                return spot === BAR ? locale.t('backgammon.stop.back.bar') : locale.t('backgammon.stop.back', { point });
            }

            if (spot === home())
            {
                return locale.t('backgammon.stop.undo', { point });
            }

            if (spot === OFF)
            {
                return locale.t('backgammon.stop.off');
            }

            return locale.t(plan() !== null && hits(outcomeOf(plan()!.at, { from: chosen()!, to: spot })) ? 'backgammon.stop.hit' : 'backgammon.stop.put', { point });
        };
        const cubePlace = createMemo(() => placed({
            x: BAR_LEFT + BAR_WIDTH / 2 - CUBE / 2,
            y: cubeY(view()?.owner === undefined ? null : 'near') - CUBE / 2,
            w: CUBE,
            h: CUBE
        }));
        const stops = createMemo(() => ((): Stop[] =>
        {
            if (rolling())
            {
                return [
                    { key: 'dice', says: locale.t('backgammon.stop.roll'), place: DICE_PLACE },
                    ...(mayDouble() ? [{ key: 'cube', says: locale.t('backgammon.stop.double', { cube: locale.n(raised()) }), place: cubePlace() }] : [])
                ];
            }

            if (plan() === null)
            {
                return NO_STOPS;
            }

            const spots = chosen() === null
                ? [...plan()!.next.map((hop) => hop.from), ...(taken() === null ? [] : [taken()!])]
                : [...reach().keys(), chosen()!, ...(home() === null ? [] : [home()!])];

            return [
                ...[...new Set(spots)].sort((one, two) => two - one).map((spot) => ({
                    key: `at-${ spot }`,
                    says: sayAt(spot),
                    place: placed(patchOf(spot))
                })),
                ...(whole() ? [{ key: 'dice', says: locale.t('backgammon.stop.play'), place: DICE_PLACE }] : [])
            ];
        })());
        const roving = createMemo(() =>
        {
            const stopsNow = stops();
            return stopsNow.some((stop) => stop.key === rover()) ? rover() : stopsNow[0]?.key ?? '';
        });
        const resting = createMemo(() => onward() ? `at-${ last()?.to }` : (stops().find((stop) => stop.key !== `at-${ taken() }`)?.key ?? ''));
        const bound = createMemo(() => chosen() === null
            ? resting()
            : (stops().find((stop) => stop.key !== `at-${ chosen() }` && stop.key !== `at-${ home() }`)?.key ?? ''));
        const sightNow = (): Sight<Felt> | null =>
        {
            if (view() === null)
            {
                return null;
            }

            return {
                id: game().id,
                rev: game().rev,
                seat: mine() ?? null,
                view: { ...feltOf(view()!, viewer(), over(), seedOf(game().id, game().rev)), near: near(), far: far(), spent: spent() }
            };
        };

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
            const next = saying();
            const told = landed();

            if (told)
            {
                setSays.set(next);
                setPassed.set('');
            }
        });
        createEffect(() => {
            const spots = lights();

            untrack(() => men?.lit(spots));
        });
        createEffect(() => {
            const spots = aimed();
            const back = home();

            untrack(() => men?.aim(spots, back));
        });
        createEffect(() => {
            const what = invite();

            untrack(() => men?.invite(what));
        });
        createEffect(() => {
            const live = mayDouble();

            untrack(() => men?.cubed(live));
        });
        createEffect(() => {
            const spot = chosen();

            untrack(() => men?.hold(spot));
        });
        createEffect(() => {
            const spot = taken();

            untrack(() => men?.undoes(spot));
        });
        createEffect(() => {
            void locale.locale();

            untrack(() => men?.relabel());
        });
        createEffect(() => {
            const used = spent();
            const seed = seedOf(game().id, game().rev);

            untrack(() => men?.spend(used, seed));
        });
        createEffect(() => {
            const on = settings.settings().sound;

            untrack(() => sound?.setEnabled(on));
        });
        const heard = createMemo(() => heardAt(game().players.map((player) => player.look), ['dice', 'checkers', 'home']));
        const cheered = createMemo(() => heardAt(game().players.map((player) => player.look), ['celebration']));
        createEffect(() => {
            const collections = heard();
            const cheering = cheered();

            untrack(() => sound?.wear(collections, cheering));
        });
        onMount(() => {
            let unwatch: () => void = () => undefined;

            sound = createSound(untrack(() => settings.settings().sound), 'backgammon');
            sound.wear(untrack(() => heard()), untrack(() => cheered()));

            if (layer !== null)
            {
                const clock = runtime().clock;
                const report = (error: unknown) => console.error(error);
                const rig = createStage({ clock, quiet: () => device.reducedMotion(), report });

                men = createBackgammonTable({
                    host: layer,
                    stage: rig,
                    sound: () => sound,
                    feel: (kind) =>
                    {
                        if (mine() !== undefined)
                        {
                            haptic(kind);
                        }
                    },
                    say: (value) => locale.n(value),
                    onDice: () => pressDice(),
                    onCube: () => pressCube(),
                    onRoll: (seed, faces, landed) =>
                    {
                        setRolled.set({ seed, faces: faces.join(), landed });
                    },
                    noMove: () => locale.t('backgammon.pass'),
                    reads: () => locale.dir(),
                    banner: (side, how, points) => calls(side, how, points),
                    onGame: (side, how, points) =>
                    {
                        setPassed.set(calls(side, how, points).map((line) => `${ line }.`).join(' '));
                    },
                    onFacts: (now) =>
                    {
                        setFacts.set(now);
                    },
                    result: () => untrack(() => (mine() === undefined ? undefined : game().players.find((one) => one.seat === mine())?.result)),
                    looks: (seat) => untrack(() => game().players.find((one) => one.seat === seat)?.look),
                    onPass: (side, faces) =>
                    {
                        const dice = locale.list(faces.map((face) => locale.n(face)));

                        setPassed.set(side === 'near' && mine() !== undefined
                            ? locale.t('backgammon.passed.you', { dice })
                            : locale.t('backgammon.passed.them', { name: nameOf()(side === 'near' ? viewer() : 1 - viewer()), dice }));
                    }
                });
                presenter = createPresenter<Felt, Told>({ stage: rig, clock, table: men, sight: () => untrack(sightNow), report, lead: () => (resultStands ? RESULT_OUT : 0), due: () => (over() ? RESULT_WAIT : null), opening: () => men?.enter() });
                presenter.frame(root);
                unwatch = presenter.watch((busy) =>
                {
                    setPresenting.set(busy);
                    props.onPresenting?.(busy);

                    if (!busy)
                    {
                        setPassed.set('');
                        caughtUp();
                    }
                });

                untrack(() =>
                {
                    presenter!.see(props.events);
                    men!.lit(lights());
                    men!.aim(aimed(), home());
                    men!.invite(invite());
                    men!.cubed(mayDouble());
                    men!.hold(chosen());
                    men!.undoes(taken());
                });
                setRigged.set(true);
            }

            const outside = (event: PointerEvent) =>
            {
                if (event.isPrimary && !(event.target instanceof Element && root?.contains(event.target) &&
                    event.target.closest('.bg-board')))
                {
                    lose();
                    setPicked.set(null);
                    setRefusedAt.set('');
                    men?.hold(null);
                }
            };

            document.addEventListener('pointerdown', outside, true);
            return () =>
            {
                document.removeEventListener('pointerdown', outside, true);
                lose();
                unwatch();
                props.onPresenting?.(false);
                presenter?.dispose();
                men?.dispose();
                presenter = null;
                men = null;
                sound?.dispose();
                sound = null;
            };
        });
        const mend = async (ctx: Ctx) =>
        {
            const sight = untrack(sightNow);

            if (men !== null && sight !== null)
            {
                await men.settle(sight, ctx);
            }
        };

        const guess = (next: readonly Hop[]) =>
        {
            const rev = game().rev;

            presenter?.predict(next.length === 0 ? null : { rev, covers: (moves) => covered(moves, next) });
        };

        const add = (hop: Hop, onward = false, first = true) =>
        {
            const hit = plan() === null ? false : hits(outcomeOf(plan()!.at, hop));
            const next = [...hops(), hop];

            setStaged.set({ at: at(), hops: next });
            setPicked.set(null);
            haptic('tick');
            guess(next);

            if (first)
            {
                men?.hold(hop.from);
            }

            presenter?.act(async (ctx) =>
            {
                if (men !== null && !(await men.hop({ side: 'near', from: hop.from, to: hop.to, hit }, onward)))
                {
                    await mend(ctx);
                }
            }, HOP_MS);
        };

        const undo = () =>
        {
            const last = hops()[hops().length - 1];

            if (last === undefined || board.busy())
            {
                return;
            }

            setRefusedAt.set('');
            const next = hops().slice(0, -1);
            const earlier = view() === null ? null : stage({ me: [...rowOf()(viewer())], them: [...rowOf()(1 - viewer())] }, view()!.dice, next);
            const hit = earlier === null ? false : hits(outcomeOf(earlier.at, last));

            setStaged.set({ at: at(), hops: next });
            setPicked.set(null);
            guess(next);
            men?.hold(last.to);
            presenter?.act(async (ctx) =>
            {
                if (men !== null && !(await men.unhop({ side: 'near', from: last.from, to: last.to, hit })))
                {
                    await mend(ctx);
                }
            }, HOP_MS);
        };

        const boardAt = (event: PointerEvent) =>
        {
            const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();

            return { x: (event.clientX - box.left) / box.width * WIDTH, y: (event.clientY - box.top) / box.height * HEIGHT };
        };

        const handAt = (event: PointerEvent) =>
        {
            const at = boardAt(event);

            return event.pointerType === 'touch' ? { x: at.x, y: at.y - FINGER } : at;
        };

        const spotOf = (event: PointerEvent) =>
        {
            const { x, y } = boardAt(event);

            return inputSpotAt(x, y);
        };

        const go = (spot: number) =>
        {
            const way = reach().get(spot);

            if (way !== undefined)
            {
                way.forEach((hop, nth) => add(hop, nth < way.length - 1, nth === 0));

                return true;
            }

            if (spot === home())
            {
                undo();

                return true;
            }

            return false;
        };

        const deny = () =>
        {
            setRefusedAt.set(at());
            sound?.play('deny', { gain: 0.5 });
            haptic('deny');
        };

        const choose = (spot: number | null, explicit = false) =>
        {
            const held = plan();

            if (held === null || board.busy())
            {
                return null;
            }

            setRefusedAt.set('');

            if (spot === null || spot === chosen())
            {
                setPicked.set(null);

                return null;
            }

            if (chosen() !== null)
            {
                const from = chosen();

                if (go(spot))
                {
                    return from;
                }
            }

            const leaving = held.next.filter((one) => one.from === spot);

            if (spot === last()?.to)
            {
                if (leaving.length === 0)
                {
                    undo();

                    return spot;
                }

                setPicked.set(chosen() === spot ? null : { at: at(), spot });

                return null;
            }

            if (leaving.length === 0)
            {
                deny();

                return null;
            }

            if (!explicit && new Set(leaving.map((one) => one.to)).size === 1)
            {
                add(leaving[0]);

                return spot;
            }

            setPicked.set({ at: at(), spot });
            haptic('select');

            return null;
        };

        const putBack = (refused: boolean) =>
        {
            if (refused)
            {
                deny();
            }

            setPicked.set(null);
            men?.release();
        };

        const lose = () =>
        {
            if (drag?.carried === true)
            {
                putBack(false);
            }

            drag = null;
            setCarrying.set(false);
            setOverPoint.set(null);
        };

        const press = (event: PointerEvent) =>
        {
            if (!primaryPress(event) || drag !== null || plan() === null || board.busy())
            {
                return;
            }

            const spot = spotOf(event);

            if (spot === null)
            {
                return;
            }

            byKey = false;
            setTouchPicked.set(event.pointerType !== 'mouse');
            setRefusedAt.set('');
            drag = { at: at(), id: event.pointerId, spot, x: event.clientX, y: event.clientY, moved: false, carried: false };
            (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);

            if (origins().includes(spot) || spot === taken())
            {
                men?.hold(spot);
            }
        };

        const carry = (event: PointerEvent) =>
        {
            if (drag === null || drag.id !== event.pointerId || drag.at !== at())
            {
                return;
            }

            if (!drag.carried)
            {
                if (!crossedSlop(event, drag))
                {
                    return;
                }

                drag.moved = true;
                if ((!origins().includes(drag.spot) && drag.spot !== taken()) || men?.grab(drag.spot) !== true)
                {
                    return;
                }

                drag.carried = true;
                setCarrying.set(true);
                setPicked.set({ at: at(), spot: drag.spot });
                haptic('tick');
            }

            const hand = handAt(event);
            const point = spotOf(event);
            setOverPoint.set(point !== null && reach().has(point) ? point : null);

            men?.drag(hand.x, hand.y);
        };

        const tap = (event: PointerEvent) =>
        {
            const held = drag;

            if (held === null || held.id !== event.pointerId)
            {
                return;
            }

            drag = null;
            setCarrying.set(false);
            setOverPoint.set(null);

            if (held.at !== at() || plan() === null || board.busy())
            {
                men?.release();
                men?.hold(chosen());

                return;
            }

            const spot = spotOf(event);

            if (!held.carried)
            {
                if (!held.moved && !crossedSlop(event, held) && spot === held.spot)
                {
                    choose(spot, event.pointerType !== 'mouse');
                }
            }
            else if (spot === null || spot === held.spot || chosen() !== held.spot || !go(spot))
            {
                putBack(spot !== null && spot !== held.spot);
            }

            men?.hold(chosen());
        };

        const quit = (event: PointerEvent) =>
        {
            if (drag !== null && drag.id === event.pointerId)
            {
                lose();
                men?.hold(chosen());
            }
        };
        createEffect(() => {
            const revision = at();

            untrack(() =>
            {
                if (drag !== null && drag.at !== revision)
                {
                    lose();
                }
            });
        });
        const roll = async () =>
        {
            haptic('select');
            sound?.play('cup-shake', { gain: 0.8 });
            men?.rattle(true);
            await board.play({ kind: 'backgammon', verb: 'roll' });
            men?.rattle(false);
        };

        const answer = async (verb: 'double' | 'take' | 'drop') =>
        {
            haptic('select');
            setDoubling.set('');
            await board.play({ kind: 'backgammon', verb });
        };

        const keep = () =>
        {
            setDoubling.set('');
        };

        const submit = async () =>
        {
            if (!whole())
            {
                return;
            }

            haptic('select');
            await board.play({ kind: 'backgammon', verb: 'move', hops: [...hops()] });
        };

        const pressDice = () =>
        {
            if (board.busy())
            {
                return;
            }

            if (rolling())
            {
                void roll();
            }
            else
            {
                void submit();
            }
        };

        const pressCube = () =>
        {
            if (mayDouble() && !board.busy())
            {
                haptic('tick');
                setDoubling.set(at());
            }
        };

        const use = (key: string) =>
        {
            if (key === 'dice')
            {
                pressDice();
            }
            else if (key === 'cube')
            {
                pressCube();
            }
            else
            {
                const spot = Number(key.slice(3));

                if (choose(spot, thumb()) === null)
                {
                    men?.hold(chosen());
                }
            }
        };

        const stopAt = (key: string) => cursor?.querySelector<HTMLElement>(`[data-stop="${ key }"]`) ?? null;

        const stopOf = (target: EventTarget | null) => (target instanceof HTMLElement ? target.closest<HTMLElement>('.bg-stop')?.dataset.stop ?? null : null);

        const refocus = (must: boolean) =>
        {
            const held = document.activeElement;
            const question = cursor?.parentElement?.querySelector<HTMLElement>('.bg-ask') ?? null;

            if (question !== null)
            {
                if (held === document.body || cursor?.contains(held) === true)
                {
                    question.focus({ preventScroll: true });
                }
            }
            else if (must || held === document.body)
            {
                stopAt(untrack(() => bound()))?.focus({ preventScroll: true });
            }
        };

        const keyed = (act: () => void) =>
        {
            const before = untrack(() => stops());

            byKey = true;
            act();

            if (untrack(() => stops()) !== before)
            {
                queueMicrotask(() => refocus(true));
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
                keyed(() => use(key));

                return;
            }

            if (event.key === 'Escape' && chosen() !== null)
            {
                event.preventDefault();
                keyed(() =>
                {
                    choose(null);
                    men?.hold(null);
                });

                return;
            }

            const keys = stops().map((stop) => stop.key);
            const step = WALKS[event.key];
            const ends = event.key === 'Home' ? keys[0] : (event.key === 'End' ? keys[keys.length - 1] : undefined);
            const next = ends ?? (step === undefined ? undefined : keys[(keys.indexOf(key) + step + keys.length) % keys.length]);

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
                keyed(() => use(key));
            }
        };

        const onAskKey = (event: KeyboardEvent) =>
        {
            byKey = true;

            if (event.key === 'Escape' && asked())
            {
                event.preventDefault();
                keep();
            }
        };

        const onAskPointer = () =>
        {
            byKey = false;
        };
        createEffect(() => {
            void stops();
            void asked();
            void answering();

            untrack(() =>
            {
                if (byKey)
                {
                    queueMicrotask(() => refocus(false));
                }
            });
        });
        const tagOf = (seat: number) =>
        {
            const seated = game().players.find((one) => one.seat === seat);
            const player = seated === undefined ? undefined : withMisses(seated, missed());

            if (player === undefined || !over() || result())
            {
                return plateTag(locale, player, over());
            }

            const { result: _unshown, ...playing } = player;

            return plateTag(locale, playing, over());
        };

        const calls = (side: 'near' | 'far', how: string, points: number) => { const viewerNow = viewer(); return [
            side === 'near' && mine() !== undefined
                ? locale.t('backgammon.game.you')
                : locale.t('backgammon.game.them', { name: nameOf()(side === 'near' ? viewerNow : 1 - viewerNow) }),
            locale.plural(`backgammon.game.${ how }` as never, points)
        ]; };

        const pegsOf = (score: number) =>
            { const viewNow = view(); return Array.from({ length: viewNow === null || viewNow.target > PEGS_MOST ? 0 : viewNow.target }, (_, at) => ({ at, won: at < score })); };
        const plates = createMemo(() => { const viewerNow = viewer(); return [1 - viewerNow, viewerNow].map((seat) =>
        {
            const row = view()?.seats.find((one) => one.seat === seat);
            const side = seat === viewer() ? 'near' : 'far';

            return {
                seat,
                tone: toneOf(seat),
                checkers: wornOf('checkers', game().players.find((one) => one.seat === seat)?.look?.checkers) ?? undefined,
                score: facts()?.score[side] ?? row?.score ?? 0,
                pips: facts()?.pips[side] ?? row?.pips ?? 0,
                pegs: pegsOf(facts()?.score[side] ?? row?.score ?? 0)
            };
        }); });

        return h('div',
            {
                class: 'table-stage bg-stage',
                'data-rev': () => props.match.rev,
                'data-presenting': () => presenting() ? 'true' : undefined,
                'data-staged': () => hops().length,
                ref: (element: HTMLDivElement) => root = element
            },
            h('div', { class: 'table-grid bg-grid' },
                Show({
                    get when() { return ready(); },
                    children: () => h('span', { class: 'contents' },
                        h('div', { class: 'table-fit' },
                            h('div', { class: 'table-surface bg-board' },
                                h('div', { class: 'relative h-full [direction:ltr]' },
                                    h('svg',
                                        {
                                            'aria-hidden': 'true',
                                            viewBox: () => `0 0 ${ WIDTH } ${ HEIGHT }`,
                                            class: () =>
                                            {
                                                const stagingNow = staging();
                                                return [ 'block h-full w-full select-none rounded-panel', carrying() ? 'cursor-grabbing' : (stagingNow ? 'cursor-pointer' : ''), stagingNow ? 'touch-none' : 'touch-manipulation' ].filter(Boolean).join(' ');
                                            },
                                            'data-drags': () => staging() ? 'true' : undefined,
                                            onPointerdown: press,
                                            onPointermove: carry,
                                            onPointerup: tap,
                                            onPointercancel: quit,
                                            onLostpointercapture: quit
                                        },
                                        h('image',
                                            { href: '/board/backgammon-table.svg', width: WIDTH, height: HEIGHT }
                                        ),
                                        h('rect',
                                            {
                                                rx: '8',
                                                fill: 'none',
                                                'stroke-width': '6',
                                                x: () => TRAY_LEFT + 1,
                                                y: () => TOP + 1,
                                                width: () => TRAY - 2,
                                                height: () => BOTTOM - TOP - 2,
                                                stroke: () => trayLit() ? 'var(--accent)' : 'none'
                                            }
                                        )
                                    ),
                                    h('div',
                                        {
                                            class: 'bg-layer',
                                            'aria-hidden': 'true',
                                            ref: (element: HTMLDivElement) => layer = element
                                        }
                                    ),
                                    Show({
                                        get when() { return mine() !== undefined; },
                                        children: () => h('div',
                                            {
                                                class: 'bg-cursor',
                                                role: 'group',
                                                'aria-label': () => locale.t('backgammon.board'),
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
                                                        class: 'bg-stop',
                                                        role: 'button',
                                                        tabindex: () => stop().key === roving() ? 0 : -1,
                                                        'aria-label': () => stop().says,
                                                        'data-stop': () => stop().key,
                                                        'data-landing': () =>
                                                        {
                                                            const overPointNow = overPoint();
                                                            return carrying() && overPointNow !== null && stop().key === `at-${ overPointNow }`
                                                                ? 'true'
                                                                : undefined;
                                                        },
                                                        style: () => stop().place
                                                    }
                                                )
                                            })
                                        )
                                    }),
                                    Show({
                                        get when() { return diceTold(); },
                                        children: () => h('span', { class: 'sr-only', role: 'img', 'aria-label': () => diceSaid() })
                                    }),
                                    Show({
                                        get when() { return asked(); },
                                        children: () => h('div',
                                            {
                                                class: 'bg-ask',
                                                role: 'group',
                                                'aria-labelledby': 'bg-ask-title',
                                                tabindex: '-1',
                                                dir: () => locale.dir(),
                                                onKeydown: onAskKey,
                                                onPointerdown: onAskPointer
                                            },
                                            h('p', { class: 'bg-ask-title', id: 'bg-ask-title' },
                                                () => locale.t('backgammon.double.ask', { cube: locale.n(raised()) })
                                            ),
                                            h('div', { class: 'flex flex-wrap justify-center gap-2' },
                                                Button({
                                                    variant: 'primary',
                                                    size: 'md',
                                                    get loading() { return board.busy(); },
                                                    onClick: () => void answer('double'),
                                                    children: () => locale.t(
                                                        'backgammon.double',
                                                        { cube: locale.n(raised()) }
                                                    )
                                                }),
                                                Button({
                                                    variant: 'secondary',
                                                    size: 'md',
                                                    get disabled() { return board.busy(); },
                                                    get onClick() { return keep; },
                                                    children: () => locale.t('backgammon.double.keep')
                                                })
                                            )
                                        )
                                    }),
                                    Show({
                                        get when() { return answering(); },
                                        children: () => h('div',
                                            {
                                                class: 'bg-ask',
                                                role: 'group',
                                                'aria-labelledby': 'bg-ask-title',
                                                tabindex: '-1',
                                                dir: () => locale.dir(),
                                                onKeydown: onAskKey,
                                                onPointerdown: onAskPointer
                                            },
                                            h('p', { class: 'bg-ask-title', id: 'bg-ask-title' },
                                                () => locale.t(
                                                    'backgammon.doubled.watch',
                                                    { name: nameOf()(1 - viewer()), cube: locale.n(raised()) }
                                                )
                                            ),
                                            h('div', { class: 'flex flex-wrap justify-center gap-2' },
                                                Button({
                                                    variant: 'primary',
                                                    size: 'md',
                                                    get loading() { return board.busy(); },
                                                    onClick: () => void answer('take'),
                                                    children: () => locale.t(
                                                        'backgammon.take',
                                                        { cube: locale.n(raised()) }
                                                    )
                                                }),
                                                Button({
                                                    variant: 'destructive',
                                                    size: 'md',
                                                    get disabled() { return board.busy(); },
                                                    onClick: () => void answer('drop'),
                                                    children: () => locale.t('backgammon.drop')
                                                })
                                            )
                                        )
                                    })
                                ),
                                h('div', { class: 'sr-only' },
                                    h('p', {}, () => stacksSaid()(viewer())),
                                    h('p', {}, () => stacksSaid()(1 - viewer()))
                                )
                            ),
                            For({
                                get each() { return plates(); },
                                key: (plate) => plate.seat,
                                children: (plate) => h('div',
                                    {
                                        class: 'bg-rail',
                                        'data-me': () => plate().seat === viewer() ? 'true' : undefined
                                    },
                                    TablePlate({
                                        get who() { return whoAt()(plate().seat); },
                                        get ai()
                                        {
                                            return game().players.find((player) => player.seat === plate().seat)?.ai;
                                        },
                                        get look() { return lookAt()(plate().seat); },
                                        get name() { return nameOf()(plate().seat); },
                                        get turn() { return plate().seat === onTurn(); },
                                        get remainingMs() { return game().remainingMs; },
                                        get turnMs() { return props.turnMs; },
                                        get tag() { return tagOf(plate().seat)?.text; },
                                        get tone() { return tagOf(plate().seat)?.tone; },
                                        get bubble() { return props.speech?.[whoAt()(plate().seat)]; },
                                        get below() { return plate().seat !== viewer(); },
                                        get anchor() { return plate().seat === viewer() ? 'end' : 'start'; },
                                        get marker()
                                        {
                                            return h('span',
                                                {
                                                    class: 'bg-checker',
                                                    'aria-hidden': 'true',
                                                    'data-tone': () => plate().tone,
                                                    'data-checkers': () => plate().checkers
                                                }
                                            );
                                        },
                                        get facts()
                                        {
                                            return h('span', { class: 'contents' },
                                                h('span', { class: 'bg-score', 'aria-hidden': 'true' },
                                                    For({
                                                        get each() { return plate().pegs; },
                                                        key: (peg) => peg.at,
                                                        children: (peg) => h('i', { 'data-won': () => peg().won ? 'true' : undefined })
                                                    })
                                                ),
                                                h('span',
                                                    {
                                                        class: () => plate().pegs.length > 0
                                                            ? 'sr-only'
                                                            : 'bg-score-says'
                                                    },
                                                    () => locale.t(
                                                        'backgammon.score',
                                                        {
                                                            score: locale.n(plate().score),
                                                            target: locale.n(view()!.target)
                                                        }
                                                    )
                                                ),
                                                Show({
                                                    get when() { return plate().seat === onTurn(); },
                                                    children: () => TurnClock({
                                                        get remainingMs() { return game().remainingMs; },
                                                        get over() { return over(); },
                                                        get yours() { return plate().seat === mine(); },
                                                        brief: true,
                                                        class: 'bg-clock'
                                                    })
                                                })
                                            );
                                        }
                                    }),
                                    h('span', { class: 'bg-pips', 'aria-hidden': 'true' },
                                        h('b', {}, () => locale.n(plate().pips)),
                                        h('small', {}, () => locale.plural('backgammon.pips.word', plate().pips))
                                    ),
                                    h('span', { class: 'sr-only' },
                                        () => locale.plural('backgammon.pips', plate().pips)
                                    )
                                )
                            })
                        )
                    )
                }),
                Show({
                    get when() { return barOpen(); },
                    children: () => h('section',
                        {
                            class: 'table-bar bg-bar',
                            'data-visible': () => thumb() && mine() !== undefined ? 'true' : undefined,
                            dir: () => locale.dir()
                        },
                        h('p',
                            { 'aria-live': 'polite', 'data-refused': () => refusedAt() === at() ? 'true' : undefined },
                            () => !thumb() || !staging() || asked()
                                ? passed() || says()
                                : refusedAt() === at()
                                    ? locale.t('match.refused.illegal-move')
                                    : whole()
                                        ? locale.t('backgammon.turn.confirm')
                                        : chosen() === null
                                            ? locale.t('backgammon.hand.select')
                                            : locale.t('backgammon.hand.to'),
                            () =>
                            {
                                const eitherDieNow = eitherDie();
                                return eitherDieNow === '' ? '' : ` · ${ eitherDieNow }`;
                            }
                        ),
                        h('p', { class: 'sr-only' },
                            h('span', { class: 'block' },
                                () =>
                                {
                                    const viewNow = view();
                                    return locale.t(
                                        'backgammon.match',
                                        {
                                            target: locale.n(viewNow!.target),
                                            round: locale.n(facts()?.round ?? viewNow!.round)
                                        }
                                    );
                                }
                            ),
                            Show({
                                get when() { return cubed(); },
                                children: () => h('span', { class: 'block' },
                                    () =>
                                    {
                                        const viewNow = view();
                                        return viewNow!.owner === undefined
                                            ? locale.t('backgammon.cube.centre', { cube: locale.n(viewNow!.cube) })
                                            : locale.t(
                                                'backgammon.cube.owner',
                                                { cube: locale.n(viewNow!.cube), name: nameOf()(viewNow!.owner) }
                                            );
                                    }
                                )
                            }),
                            Show({
                                get when() { return crawford(); },
                                children: () => h('span', { class: 'block' }, () => locale.t('backgammon.crawford'))
                            })
                        )
                    )
                })
            ),
            TableResult({
                get match() { return game(); },
                get shown() { return result(); },
                get onShown() { return props.onResult; },
                get mine() { return mine(); },
                get stake() { return props.stake; },
                onStand: (stands) => resultStands = stands
            })
        );
    });
}
