import { untrack, createSignal, createMemo, createEffect, onMount, h, Show, For, componentScope } from 'azerothjs';

import CardFace from './card-face.component.ts';
import TableResult, { RESULT_OUT, RESULT_WAIT } from './table-result.component.ts';
import HokmSeat, { SIDE_TONE } from './hokm-seat.component.ts';
import type { SeatMark } from './hokm-mark.component.ts';
import { missesOf, plateTag, withMisses } from './plate-tag.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { FACE_KEY, SUITS, SUIT_ICON, arrangeHand, rankOf, suitOf, type Suit } from '../data/cards.ts';
import { aroundTable, type Chair } from './table-seats.ts';
import { hokmOf } from '../../../engine/core/match.ts';
import { outcomeOf } from '../../../engine/hokm/helpers/hokm.ts';
import { handRows } from '../../../engine/hokm/hokm-hand.ts';
import { crossedSlop, insideRect, primaryPress } from '../../../engine/core/pointer.ts';
import { BANNER_IN, BANNER_LEAST, BANNER_OUT, CARRY, COLLECT_GAP, DRAW_GAP, LIFT, NAMING, PLUS, SHUFFLE, TURN, TURN_GAP, dealGap, dealtIn, gatherOrder, openingPackets, restPackets, spanOf, type Packet } from '../../../engine/hokm/hokm-beats.ts';
import { EMPTY, HISTORY, before, feltOf, sameAs, step, type Felt, type Laid, type Told } from '../../../engine/hokm/hokm-felt.ts';
import { cardsOf, dressCards, lean, playAt, unlean } from '../../../engine/looks/cards.ts';
import { celebrationOf, cheerAt } from '../../../engine/looks/celebrations.ts';
import { enterAt, entranceOf } from '../../../engine/looks/entrances.ts';
import { heardAt, wornOf } from '../../../engine/looks/table.ts';
import { EASE, TIMING, centreOf, flightFrames, outside, rectIn, type Rect } from '../../../engine/core/motion.ts';
import { PAUSES } from '../../../../../backend/src/contract.ts';
import { createSound, endCue, type SoundHandle } from '../../../engine/core/sound.ts';
import { anchor, cardAt, cardNode, drawn, stackNode, turnNode } from '../../../engine/core/stage/cards.ts';
import { hashOf } from '../../../engine/core/stage/curves.ts';
import type { Ctx } from '../../../engine/core/stage/director.ts';
import type { Act } from '../../../engine/core/stage/feed.ts';
import { launch, put, turn } from '../../../engine/core/stage/flight.ts';
import { createPresenter, type Presenter, type Sight, type Table } from '../../../engine/core/stage/presenter.ts';
import { createStage, type Run, type Stage } from '../../../engine/core/stage/stage.ts';
import { lazyVfx } from '../../../engine/core/vfx/lazy.ts';
import { haptic } from '../../../shared/lib/haptics.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';

type Side = 'bottom' | 'top' | 'left' | 'right' | 'top-left' | 'top-right';

const FOUR: readonly Side[] = ['bottom', 'right', 'top', 'left'];

const REACH: Record<Side, readonly [number, number]> = {
    'bottom': [0, 1],
    'top': [0, -1],
    'left': [-1, 0],
    'right': [1, 0],
    'top-left': [-0.8, -0.6],
    'top-right': [0.8, -0.6]
};

const RED_SUITS: readonly Suit[] = ['hearts', 'diamonds'];

const FAN_TILT = 6;

const FAN_PIVOT = 0.9;

const FAN_MS = 320;

const BACKS_SHOWN = 10;

const BACK_W = 30;

const DEALT_CAP = 2000;

const REST_CAP = 2500;

const HURRY_MS = 8000;

const GLIMPSE_TILT = 9;

const FLICK = 0.5;

const FLICK_REACH = 36;

const FLICK_SPAN = 120;

const CARRIED: Run = { done: Promise.resolve(), length: 0, cancel: () => undefined, finish: () => undefined };

const SIGN_IN: Keyframe[] = [{ opacity: 0, scale: '0.8' }, { opacity: 1, scale: '1' }];

const KOT_IN: Keyframe[] = [{ opacity: 0, scale: '1.6', rotate: '-8deg' }, { opacity: 1, scale: '1', rotate: '0deg' }];

const SIGN_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

const STRUCK: Keyframe[] = [{ scale: '1.2' }, { scale: '1' }];

const STRUCK_MS = 220;

const PLUS_GAP = 14;

const PLUS_DRIFT = 22;

const tiltOf = (card: number) => ((card * 37) % 11) - 5;

const suitNamed = (said: string | null) => SUITS.find((suit) => suit === said) ?? null;

const markOf = (seat: number, hakem: number, dealer: number): SeatMark => (seat === hakem ? 'hakem' : (seat === dealer ? 'dealer' : null));

const noPlate = (seat: number) => ({ row: { seat, side: 0, held: 0, tricks: 0, out: false }, side: 'top' as Side, mark: null, backs: 0 });

const shownAll = (view: ReturnType<typeof hokmOf>) => ({
    round: view?.round ?? 0,
    cards: new Set([...(view?.hand ?? []), ...(view?.glimpse === undefined ? [] : [view.glimpse])]),
    offer: view?.offer ?? null
});

const pileOf = (felt: Felt, lifted: boolean) => (felt.stock === null ? null : felt.stock + (felt.phase === 'draw' && !lifted ? 1 : 0));

interface Pledge
{
    verb: 'keep' | 'reject' | 'discard';
    cards: readonly number[];
    keyed: boolean;
}

const pledgedHand = (hand: readonly number[], pledge: Pledge | null) =>
{
    if (pledge === null || pledge.verb === 'reject')
    {
        return hand;
    }

    return pledge.verb === 'keep'
        ? [...new Set([...hand, ...pledge.cards])].sort((one, other) => one - other)
        : hand.filter((card) => !pledge.cards.includes(card));
};

export default function HokmBoard(props: { match: MatchView; events: EventBatch; stake?: Staked; speech?: Record<string, string>; turnMs?: number; onPresenting?: (busy: boolean) => void; onResult?: (id: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const board = useBoard();
        const device = useDevice();
        const people = usePeople();
        const settings = useSettings();
        const [sorted, setSorted] = createSignal(false);
        const [picked, setPicked] = createSignal<number | null>(null);
        const [blocked, setBlocked] = createSignal(false);
        const [carrying, setCarrying] = createSignal(false);
        const [shown, setShown] = createSignal<Felt | null>(null);
        const [lying, setLying] = createSignal<{ cards: readonly Laid[]; took: number } | null>(null);
        const [landing, setLanding] = createSignal<readonly number[]>([]);
        const [banner, setBanner] = createSignal<{ points: number; kot: boolean; ours: boolean } | null>(null);
        const [homing, setHoming] = createSignal<number | null>(null);
        const [lifted, setLifted] = createSignal<{ card: number; at: number; keyed: boolean } | null>(null);
        const [sliding, setSliding] = createSignal(false);
        const [kept, setKept] = createSignal<number | null>(null);
        const [seen, setSeen] = createSignal<{ round: number; cards: ReadonlySet<number>; offer: number | null }>(untrack(() => shownAll(hokmOf(props.match))));
        const [dealing, setDealing] = createSignal<{ counts: readonly number[]; won: readonly number[] | null; deck: number | null; stock: number | null } | null>(null);
        const [stale, setStale] = createSignal<readonly number[]>(untrack(() => hokmOf(props.match)?.hand ?? []));
        const [carried, setCarried] = createSignal<{ hakem: boolean; dealer: boolean }>({ hakem: false, dealer: false });
        const [ghost, setGhost] = createSignal(false);
        const [token, setToken] = createSignal<{ suit: Suit; pledged: boolean } | null>(null);
        const [presenting, setPresenting] = createSignal(false);
        const [missed, setMissed] = createSignal(untrack(() => missesOf(props.match.players)));
        const [result, setResult] = createSignal(untrack(() => props.match.finishedAt !== undefined));
        const [away, setAway] = createSignal<readonly number[]>([]);
        const [pledge, setPledge] = createSignal<Pledge | null>(null);
        const [returning, setReturning] = createSignal(false);
        const game = createMemo(() => props.match);
        const view = createMemo(() => hokmOf(game()));
        const over = createMemo(() => game().finishedAt !== undefined);
        const mine = createMemo(() => game().mine);
        const current = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && viewNow.round === seen().round;
        });
        const offering = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.phase === 'draw' && viewNow.turn === mine() && viewNow.offer !== undefined
                ? viewNow.offer
                : null;
        });
        const lain = createMemo(() => current() && !over() ? seen().offer : null);
        const unseen = createMemo(() => new Set((view()?.hand ?? []).filter((card) => !current() || !seen().cards.has(card))));
        const veiled = createMemo(() =>
        {
            const offeringNow = offering();
            return unseen().size > 0 || (offeringNow !== null && offeringNow !== lain() && pledge() === null);
        });
        const outOfStock = createMemo(() => lain() !== null || returning() || pledge() !== null);
        const capped = createMemo(() => veiled() && current());
        const whoAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.who ?? '');
        const nameOf = createMemo(() => (seat: number) =>
        {
            const who = whoAt()(seat);

            if (who === '')
            {
                return '';
            }

            if (seat === mine())
            {
                return locale.t('match.you');
            }

            const person = people.byHandle(who);

            return person === null ? who : locale.text(person.displayName);
        });
        const says = createMemo(() => ((): string =>
        {
            if (view() === null)
            {
                return '';
            }

            if (view()!.phase === 'trump')
            {
                return view()!.hakem === mine()
                    ? (veiled() ? '' : locale.t('hokm.trump.yours'))
                    : locale.t('hokm.trump.theirs', { name: nameOf()(view()!.hakem) });
            }

            if (view()!.phase === 'discard')
            {
                return view()!.turn === mine()
                    ? (veiled() ? '' : locale.t('hokm.discard.yours', { count: locale.n(view()!.discard ?? 0) }))
                    : locale.t('hokm.discard.theirs', { name: nameOf()(view()!.turn) });
            }

            if (view()!.phase === 'draw')
            {
                return view()!.turn === mine()
                    ? (veiled() ? '' : locale.t('hokm.draw.yours'))
                    : locale.t('hokm.draw.theirs', { name: nameOf()(view()!.turn) });
            }

            return view()!.turn === mine()
                ? locale.t('match.turn.yours')
                : locale.t('match.turn.theirs', { name: nameOf()(view()!.turn) });
        })());
        const needed = createMemo(() => view()?.needed);
        const chairs = createMemo(() => aroundTable(game().seats, mine() ?? null));
        const sideOf = (chair: Chair): Side =>
        {
            if (chair.place === 0)
            {
                return 'bottom';
            }

            if (game().seats === 2)
            {
                return 'top';
            }

            if (game().seats === 3)
            {
                return chair.place === 1 ? 'top-right' : 'top-left';
            }

            return FOUR[chair.place] ?? 'top';
        };
        const felt = createMemo(() =>
        {
            const viewNow = view();
            return shown() ?? (viewNow === null ? EMPTY : feltOf(viewNow, game().seats));
        });
        const plates = createMemo(() => felt().chairs.map((row) =>
        {
            const chair = chairs()[row.seat];
            const held = dealing()?.counts[row.seat] ?? row.held;
            const tricks = dealing()?.won?.[row.seat] ?? row.tricks;
            const mark = markOf(row.seat, felt().hakem, felt().dealer);

            return {
                row: { ...row, held, tricks },
                side: sideOf(chair),
                mark: mark !== null && carried()[mark] ? null : mark,
                backs: row.seat === mine() ? 0 : Math.min(held, BACKS_SHOWN)
            };
        }));
        const seated = createMemo(() => plates().map((plate) => plate.row.seat));
        const plateAt = createMemo(() => (seat: number) => plates().find((plate) => plate.row.seat === seat) ?? noPlate(seat));
        const deckAt = createMemo(() =>
        {
            const dealingNow = dealing();
            const feltNow = felt();
            return dealingNow !== null
                ? dealingNow.deck
                : feltNow.phase === 'trump' && feltNow.seats > 2 && feltNow.round > 0 ? feltNow.dealer : null;
        });
        const decked = createMemo(() => deckAt() !== null);
        const deckReach = createMemo(() => REACH[plateAt()(deckAt() ?? 0).side]);
        const teamed = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && new Set(viewNow.seats.map((row) => row.side)).size < viewNow.seats.length;
        });
        const home = createMemo(() => view()?.seats.find((row) => row.seat === mine())?.side);
        const teamOf = (row: { seat: number; side: number }) =>
        {
            if (!teamed())
            {
                return undefined;
            }

            if (row.seat === mine())
            {
                return { side: row.side };
            }

            return {
                side: row.side,
                says: home() === undefined
                    ? locale.t('team.n', { n: locale.n(row.side + 1) })
                    : locale.t(row.side === home() ? 'card.partner' : 'card.opponent')
            };
        };
        const laid = createMemo(() => { const lyingNow = lying(); return ({
            cards: (lyingNow ?? felt()).cards.map((one: Laid) => ({ ...one, side: sideOf(chairs()[one.seat]) })),
            took: lyingNow?.took ?? null
        }); });
        const turnAt = createMemo(() => result() ? null : (lying()?.took ?? laid().cards.find((one) => landing().includes(one.card))?.seat ?? felt().turn));
        const legal = createMemo(() =>
        {
            const viewNow = view();
            return new Set(viewNow === null || over() ? [] : viewNow.plays);
        });
        const myTurn = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.phase === 'tricks' && viewNow.turn === mine();
        });
        const owed = createMemo(() =>
        {
            const viewNow = view();
            const mineNow = mine();
            return viewNow !== null && !over() && mineNow !== undefined && (viewNow.phase === 'trump' ? viewNow.hakem === mineNow : viewNow.turn === mineNow);
        });
        const acting = createMemo(() =>
        {
            const viewNow = view();
            return owed() && !(viewNow !== null && viewNow.phase !== 'tricks' && veiled());
        });
        const shownYours = createMemo(() =>
        {
            const viewNow = view();
            const mineNow = mine();
            return viewNow !== null && mineNow !== undefined && felt().round === viewNow.round && turnAt() === mineNow;
        });
        const spare = createMemo(() => veiled() && owed() ? game().remainingMs : undefined);
        const chosen = createMemo(() =>
        {
            const pickedNow = picked();
            return pickedNow !== null && myTurn() && legal().has(pickedNow) ? pickedNow : null;
        });
        const choosing = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.phase === 'trump' && viewNow.hakem === mine() && !veiled() && token() === null;
        });
        const due = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.phase === 'discard' && viewNow.turn === mine() && !veiled() && pledge() === null
                ? viewNow.discard ?? 0
                : 0;
        });
        const discarding = createMemo(() => due() > 0);
        const picks = createMemo(() => discarding() && view() !== null ? away().filter((card) => view()!.hand.includes(card)) : []);
        const offered = createMemo(() =>
        {
            const lainNow = lain();
            return lainNow === null ? null : { card: lainNow };
        });
        const drawing = createMemo(() =>
        {
            const offeringNow = offering();
            return offeringNow !== null && offeringNow === lain();
        });
        const glimpsed = createMemo(() =>
        {
            const viewNow = view();
            return viewNow !== null && !over() && viewNow.glimpse !== undefined && current() && seen().cards.has(viewNow.glimpse)
                ? { card: viewNow.glimpse }
                : null;
        });
        const putting = createMemo(() => discarding() && picks().length === due());
        const stocked = createMemo(() => felt().stock !== null);
        const dealt = createMemo(() => view() !== null);
        const trump = createMemo(() => suitNamed(felt().trump));
        const last = createMemo(() => felt().took);
        const stockLive = createMemo(() => putting() || drawing());
        const piled = createMemo(() => stocked() || (dealing() !== null && felt().seats === 2));
        const stockLeft = createMemo(() => dealing()?.stock ?? pileOf(felt(), outOfStock()));
        const counted = createMemo(() => stockLeft() !== null);
        const stockBacks = createMemo(() => [0, 1, 2].slice(0, Math.min(3, stockLeft() ?? (piled() ? 3 : 0))));
        const tagOf = createMemo(() => (seat: number) =>
        {
            const seated = game().players.find((one) => one.seat === seat);
            const player = seated === undefined ? undefined : withMisses(seated, missed());

            if (player === undefined || !over() || result())
            {
                return plateTag(locale, player, over());
            }

            const { result: _unshown, ...playing } = player;

            return plateTag(locale, playing, over());
        });
        const hints = createMemo(() => settings.settings());
        const outcomeFor = createMemo(() => (card: number) =>
        {
            const says = hints().hintOutcome && myTurn() && legal().has(card) && view() !== null ? outcomeOf(card, view()!, game().seats) : null;

            return says === null ? null : locale.t(says.key);
        });
        const following = createMemo(() => myTurn() && legal().size < (view()?.hand.length ?? 0));
        const sortable = createMemo(() => (view()?.hand.length ?? 0) > 1 && !veiled());
        const inHand = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null ? [] : pledgedHand(viewNow.hand, pledge());
        });
        const holds = createMemo(() =>
        {
            const viewNow = view();
            const inHandNow = inHand();
            return viewNow === null ? [] : sorted() ? arrangeHand(inHandNow, viewNow.trump) : [...inHandNow];
        });
        const fresh = createMemo(() => { const liftedNow = lifted(); const holdsNow = holds(); return liftedNow === null || holdsNow.includes(liftedNow.card)
            ? holdsNow
            : [...holdsNow.slice(0, liftedNow.at), liftedNow.card, ...holdsNow.slice(liftedNow.at)]; });
        const hand = createMemo(() => current() ? fresh() : stale());
        const handed = createMemo(() => view() !== null && !result() && (hand().length > 0 || mine() !== undefined));
        const footed = createMemo(() => view() !== null && !result());
        const [room, setRoom] = createSignal({ width: 0, height: 0 });
        const rowed = createMemo(() => (cards: readonly number[]) => { const roomNow = room(); return handRows(cards, roomNow.width, roomNow.height, device.coarse()); });
        const rows = createMemo(() => rowed()(hand()));
        const roomy = createMemo(() =>
        {
            const feltNow = felt();
            return Math.max(
                1,
                rows().length,
                feltNow.phase === 'trump' ? rowed()(Array.from({ length: feltNow.full }, (_, nth) => nth)).length : 0
            );
        });
        const stop = createMemo(() =>
        {
            const keptNow = kept();
            const handNow = hand();
            return keptNow !== null && handNow.includes(keptNow)
                ? keptNow
                : handNow.find((card) => legal().has(card)) ?? handNow[0] ?? null;
        });
        const handTricks = createMemo(() => felt().points.map((_, side) =>
            felt().chairs.filter((row) => row.side === side).reduce((sum, row) => sum + row.tricks, 0)));
        const sides = createMemo(() => felt().points.map((points, index) => ({
            index,
            points,
            tricks: handTricks()[index] ?? 0,
            names: locale.list(felt().chairs.filter((row) => row.side === index).map((row) => nameOf()(row.seat)))
        })));
        const fan = (index: number, count: number) =>
        {
            const middle = (count - 1) / 2;
            const tilt = middle === 0 ? 0 : (index - middle) / middle;

            return `--i: ${ index }; --n: ${ count }; --t: ${ tilt.toFixed(3) }`;
        };

        const rankSays = (card: number) =>
        {
            const rank = rankOf(card);

            return FACE_KEY[rank] === undefined ? locale.n(Number(rank)) : locale.t(FACE_KEY[rank]);
        };

        const cardSays = (card: number) =>
            locale.t('hokm.card', { rank: rankSays(card), suit: locale.t(`hokm.suit.${ suitOf(card) }` as never) });

        const cardLabel = (card: number) =>
        {
            const play = locale.t('hokm.play', { card: cardSays(card) });
            const says = outcomeFor()(card);

            return says === null ? play : `${ play }. ${ says }`;
        };

        const playCard = async (card: number, keyed: boolean) =>
        {
            if (!myTurn() || !legal().has(card) || board.busy())
            {
                return;
            }

            const face = find(`.card-hold[data-card="${ card }"] .card-face`);
            const id = game().id;
            const pickup = { card, at: hand().indexOf(card), keyed };

            if (layer !== null && face !== null)
            {
                origins.set(card, rectIn(layer, face));
            }

            setPicked.set(null);
            haptic('select');

            // The pickup stays in hand until an authoritative card event starts its flight.
            setLifted.set(pickup);
            const outcome = await board.play({ kind: 'hokm', verb: 'card', card });

            if ((outcome === 'stale' || outcome === 'failed') && game().id === id && lifted() === pickup)
            {
                setLifted.set(null);
                origins.delete(card);
                sendHome(card);
                sound?.play('deny');
                haptic('deny');
            }
        };

        const touchCard = (card: number, event: MouseEvent) =>
        {
            if (!myTurn() || board.busy())
            {
                return;
            }

            if (!legal().has(card))
            {
                setPicked.set(null);
                setBlocked.set(true);
                haptic('deny');
                return;
            }

            setBlocked.set(false);
            const pointer = event.detail === 0 ? '' : lastPointer || (event as PointerEvent).pointerType;
            const touch = pointer ? pointer === 'touch' || pointer === 'pen' : device.coarse();
            if (!touch || chosen() === card)
            {
                void playCard(card, event.detail === 0);
                return;
            }

            setPicked.set(card);
            haptic('tick');
        };

        const tapFelt = (event: MouseEvent) =>
        {
            const target = event.target;
            if (chosen() !== null && event.detail > 0 && target instanceof Element && target.closest('.hokm-imprint') !== null)
            {
                void playCard(chosen()!, false);
            }
        };

        const press = (event: MouseEvent, card: number) =>
        {
            if ((event as PointerEvent).pointerId === secondaryPointer || (grip !== null && grip.card !== card))
            {
                return;
            }

            if (slipped === card && event.detail !== 0)
            {
                slipped = null;

                return;
            }

            if (discarding())
            {
                toggleAway(card);
            }
            else
            {
                touchCard(card, event);
            }
        };

        const hold = (event: PointerEvent, card: number) =>
        {
            const face = find(`.card-hold[data-card="${ card }"] .card-face`);

            if (!event.isPrimary) secondaryPointer = event.pointerId;
            else if (secondaryPointer === event.pointerId) secondaryPointer = null;
            if (!primaryPress(event) || grip !== null)
            {
                return;
            }

            slipped = null;
            lastPointer = event.pointerType;
            if (!myTurn() || !legal().has(card) || board.busy() || layer === null || face === null)
            {
                return;
            }

            grip = { id: event.pointerId, card, x: event.clientX, y: event.clientY, from: rectIn(layer, face), clone: null, trail: [] };
            (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        };

        const drag = (event: PointerEvent) =>
        {
            const held = grip;

            if (held === null || held.id !== event.pointerId || layer === null)
            {
                return;
            }

            const dx = event.clientX - held.x;
            const dy = event.clientY - held.y;
            const now = runtime().clock.now();

            if (held.clone === null)
            {
                if (!crossedSlop(event, held))
                {
                    return;
                }

                held.clone = dressed(cardNode(held.card, held.from.width), mine());
                held.clone.classList.add('hokm-carried');
                put(layer, held.clone, held.from);
                setHoming.set(held.card);
                homeward = { clone: held.clone, run: CARRIED };
                setPicked.set(null);
                setBlocked.set(false);
                setCarrying.set(true);
                haptic('tick');
            }

            held.clone.style.translate = `${ dx }px ${ dy }px`;
            held.trail = [...held.trail.filter((one) => now - one.at < FLICK_SPAN), { y: event.clientY, at: now }];
        };

        const sendHome = (card: number) =>
        {
            const from = recalled(card);
            const to = slotOf(card);
            const stage = rig;

            if (from === null || to === null || layer === null || stage === null)
            {
                return;
            }

            const clone = dressed(cardNode(card, to.width), mine());

            setHoming.set(card);
            homeward = { clone, run: launch(stage, layer, clone, from, to, { duration: TIMING.FLY, easing: EASE.fly, landed: unhome }) };
        };

        const letGo = (event: PointerEvent) =>
        {
            const held = grip;

            if (held === null || held.id !== event.pointerId)
            {
                return;
            }

            grip = null;

            if (held.clone === null)
            {
                return;
            }

            const table = find('.hokm-table')?.getBoundingClientRect();
            const now = runtime().clock.now();
            const since = held.trail[0];
            const over = table !== undefined && insideRect(event, table);
            const flicked = event.pointerType === 'mouse' && table !== undefined && event.clientX >= table.left && event.clientX <= table.right && event.clientY >= table.bottom && since !== undefined && now > since.at && (since.y - event.clientY) / (now - since.at) >= FLICK && held.y - event.clientY >= FLICK_REACH;

            slipped = held.card;
            setCarrying.set(false);

            if (event.type === 'pointerup' && (over || flicked) && legal().has(held.card) && !board.busy())
            {
                void playCard(held.card, false);
            }
            else
            {
                sendHome(held.card);
            }
        };

        const struck = (stage: Stage) =>
        {
            sound?.play('trump');

            for (const one of [find('.hokm-medal'), find('.hokm-token')])
            {
                if (one !== null)
                {
                    stage.animate(one, STRUCK, { duration: STRUCK_MS, easing: EASE.pop, quiet: 'skip' });
                }
            }
        };

        const name = (from: Rect | null, stage: Stage) =>
        {
            const disc = find('.hokm-token');
            const to = spotOf(disc);

            if (disc === null || from === null || to === null)
            {
                struck(stage);

                return Promise.resolve();
            }

            return stage.animate(disc, flightFrames(from, to), { duration: NAMING, easing: EASE.fly, landed: () => struck(stage) }).done;
        };

        const unname = () =>
        {
            if (token() === null || !token()!.pledged)
            {
                return;
            }

            presenter?.predict(null);
            setToken.set(null);
            sound?.play('deny');
            haptic('deny');
        };

        const callTrump = async (suit: Suit, event: MouseEvent) =>
        {
            const rev = untrack(() => game().rev);
            const from = spotOf(find(`.hokm-choose-suit[data-suit="${ suit }"]`));
            const keyed = event.detail === 0;
            const next = stop();

            haptic('select');

            if (presenter !== null && rig !== null)
            {
                setToken.set({ suit, pledged: true });
                presenter.predict({ rev, covers: (moves) => (moves[0]?.e === 'trump' ? 0 : null) });
                named = name(from, rig);

                if (keyed && next !== null)
                {
                    stand(next);
                }
            }

            const outcome = await board.play({ kind: 'hokm', verb: 'trump', suit });

            if (outcome === 'stale' || outcome === 'failed')
            {
                unname();
            }
        };

        const toggleAway = (card: number) =>
        {
            if (!discarding() || board.busy())
            {
                return;
            }

            if (!picks().includes(card) && picks().length >= due())
            {
                sound?.play('deny');
                haptic('deny');
                return;
            }

            setAway.set(picks().includes(card) ? picks().filter((one) => one !== card) : [...picks(), card]);
            haptic('tick');
        };

        const putDown = async (keyed: boolean) =>
        {
            if (picks().length !== due())
            {
                return;
            }

            const cards = [...picks()].sort((a, b) => a - b);
            const rev = untrack(() => game().rev);
            const asked: Pledge = { verb: 'discard', cards, keyed };
            const stage = rig;

            setAway.set([]);
            haptic('select');

            if (presenter !== null && stage !== null)
            {
                const faces = facesOf(cards);
                const from = handSpot();

                setPledge.set(asked);
                presenter.predict({ rev, covers: (moves) => (moves[0]?.e === 'discard' ? 0 : null) });
                pledged = (from === null ? Promise.resolve() : fold(stage, faces, from))
                    .then(() => setDown(stage, from, cards.length, 1, mine()))
                    .then(() =>
                    {
                        sound?.play('card-place', { gain: 0.5 });
                    });

                if (keyed && stop() !== null)
                {
                    stand(stop());
                }
            }

            const outcome = await board.play({ kind: 'hokm', verb: 'discard', cards });

            if (outcome === 'stale' || outcome === 'failed')
            {
                unput(asked);
            }
        };

        const draw = async (verb: 'keep' | 'reject', keyed: boolean) =>
        {
            const card = untrack(() => lain());
            const rev = untrack(() => game().rev);
            const asked: Pledge | null = card === null ? null : { verb, cards: [card], keyed };
            const stage = rig;
            const next = stop();

            haptic('select');

            if (asked !== null && card !== null && presenter !== null && stage !== null)
            {
                const from = spotOf(find('.hokm-lift'));

                setPledge.set(asked);
                setSeen.set({ ...seen(), offer: null });
                presenter.predict({ rev, covers: (moves) => (moves[0]?.e === 'draw' ? 0 : null) });
                pledged = verb === 'keep' ? keepIt(stage, card, from, keyed) : passIt(stage, card, from);

                if (keyed && verb === 'reject' && next !== null)
                {
                    stand(next);
                }
            }

            const outcome = await board.play({ kind: 'hokm', verb });

            if (asked !== null && (outcome === 'stale' || outcome === 'failed'))
            {
                undraw(asked);
            }
        };

        const pressStock = (event: MouseEvent) =>
        {
            void (drawing() ? draw('reject', event.detail === 0) : putDown(event.detail === 0));
        };

        let arena: HTMLElement | null = null;
        let layer: HTMLElement | null = null;
        let bursts: HTMLElement | null = null;
        let sound: SoundHandle | null = null;
        let presenter: Presenter<Told> | null = null;
        let resultStands = false;
        let rig: Stage | null = null;
        let steady: () => void = () => undefined;
        let held: Felt = EMPTY;
        let wasActing = untrack(() => acting());
        let chimedDraw = -1;
        let pledged: Promise<void> | null = null;
        let grip: { id: number; card: number; x: number; y: number; from: Rect; clone: HTMLElement | null; trail: { y: number; at: number }[] } | null = null;
        let slipped: number | null = null;
        let secondaryPointer: number | null = null;
        let lastPointer = '';
        const origins = new Map<number, Rect>();
        createEffect(() => {
            void game().id;
            void game().rev;
            untrack(() =>
            {
                setPicked.set(null);
                setBlocked.set(false);
                setCarrying.set(false);
                if (grip !== null)
                {
                    slipped = grip.card;
                    grip.clone?.remove();
                    if (grip.clone !== null) unhome();
                    grip = null;
                }
            });
        });
        const viewFelt = () => { const viewNow = view(); return viewNow === null ? EMPTY : feltOf(viewNow, game().seats); };

        const sightNow = (): Sight<Felt> | null =>
        {
            if (view() === null)
            {
                return null;
            }

            const now = feltOf(view()!, game().seats);

            return {
                id: game().id,
                rev: game().rev,
                seat: mine() ?? null,
                view: now
            };
        };

        const find = (selector: string) => arena?.querySelector<HTMLElement>(selector) ?? null;

        let effects: ReturnType<typeof lazyVfx> | null = null;

        /**
         * A card's burst is drawn in a layer of the felt, under the cards, so it springs out from under
         * the one laid. The felt is drawn inside a branch, so the engine is made for the layer it is given.
         */
        const burstsIn = (element: HTMLElement) =>
        {
            bursts = element;
            effects?.dispose();
            effects = lazyVfx(element, { quiet: () => device.reducedMotion() });
        };

        const lookAt = (seat: number) => game().players.find((player) => player.seat === seat)?.look;

        const facesAt = (seat: number | undefined) => (seat === undefined ? null : cardsOf(lookAt(seat)).faces);

        const backsAt = (seat: number) => cardsOf(lookAt(seat)).backs;

        /** The collection of the mat in front of a seat, or null for Classic. */
        const matAt = (seat: number) => wornOf('felt', lookAt(seat)?.felt);
        const matted = createMemo(() => seated().filter((seat) => matAt(seat) !== null));
        /** A card in flight, in the look of whoever it belongs to; none for the house's stock and deck. */
        const dressed = (node: HTMLElement, seat: number | undefined) =>
        {
            if (seat === undefined)
            {
                return node;
            }

            if (facesAt(seat) !== null)
            {
                effects?.warm();
            }

            node.toggleAttribute('data-hand-face', seat === mine());
            return dressCards(node, lookAt(seat));
        };

        /** Where a card in its owner's look lands on the felt, that look's voice and its signature. */
        const sparkAt = (seat: number, card: HTMLElement) =>
        {
            const worn = facesAt(seat);

            if (worn === null)
            {
                return;
            }

            sound?.play(`${ worn }.card`);

            if (bursts === null)
            {
                return;
            }

            const { steps, at, tune } = playAt(worn, rectIn(bursts, card));

            effects?.play((vfx) => vfx.signature(steps, at, tune));
        };

        const moved = (event: PointerEvent) =>
        {
            if (facesAt(mine()) !== null)
            {
                lean(event);
            }

            drag(event);
        };

        const panOf = (rect: Rect | null) =>
        {
            const width = layer?.clientWidth ?? 0;

            return rect === null || width === 0 ? 0 : Math.max(-0.5, Math.min(0.5, centreOf(rect).x / width - 0.5));
        };

        const plateOf = (seat: number) => find(`.hokm-seat[data-seat="${ seat }"] .table-plate`);

        const seatRect = (seat: number) =>
            (layer === null ? null : anchor(layer, [find(`.hokm-seat[data-seat="${ seat }"] .hokm-pile`), plateOf(seat)]));

        const handOr = (seat: number) =>
        {
            const own = seat === mine() ? find('.hokm-hand') : null;

            return own !== null && layer !== null ? rectIn(layer, own) : seatRect(seat);
        };

        const sideAt = (seat: number) => held.chairs.find((chair) => chair.seat === seat)?.side ?? seat % 2;

        const heldAt = (felt: Felt) => Array.from({ length: felt.seats }, (_, seat) => felt.chairs.find((chair) => chair.seat === seat)?.held ?? 0);

        const wonAt = (felt: Felt) => Array.from({ length: felt.seats }, (_, seat) => felt.chairs.find((chair) => chair.seat === seat)?.tricks ?? 0);

        const withMe = (side: number | undefined) => { const mineNow = mine(); return mineNow !== undefined && side !== undefined && sideAt(mineNow) === side; };

        /** Each winner's celebration in its look, risen from their seat at the table, with its voice. */
        const cheer = (side: number | undefined) =>
        {
            for (const seat of untrack(() => seated()).filter((one) => sideAt(one) === side))
            {
                const worn = celebrationOf(lookAt(seat));
                const chair = find(`.hokm-seat[data-seat="${ seat }"]`);

                if (worn === null)
                {
                    continue;
                }

                sound?.play(`${ worn }.victory`);

                if (bursts === null || chair === null)
                {
                    continue;
                }

                const place = rectIn(bursts, chair);
                const { steps, at, tune } = cheerAt(worn, { x: place.x + place.width / 2, y: place.y + place.height / 2 }, place.width);

                effects?.play((vfx) => vfx.signature(steps, at, tune));
            }
        };

        /** Each seat's entrance in the look of its felt, risen from its chair as the game opens, with its voice. */
        const enter = () =>
        {
            for (const seat of untrack(() => seated()))
            {
                const entrance = entranceOf('hokm', lookAt(seat));
                const chair = find(`.hokm-seat[data-seat="${ seat }"]`);

                if (entrance === null)
                {
                    continue;
                }

                sound?.play(`${ entrance.collection }.spawn`);

                if (bursts === null || chair === null)
                {
                    continue;
                }

                const place = rectIn(bursts, chair);
                const { steps, at, tune } = enterAt(entrance, { x: place.x + place.width / 2, y: place.y + place.height / 2 }, place.width);

                effects?.play((vfx) => vfx.signature(steps, at, tune));
            }
        };

        /** The reader's own result in the match on the page, else what the end said it was, or nothing for somebody watching. */
        const ownResult = (won: boolean) => untrack(() => mine() === undefined ? undefined : game().players.find((player) => player.seat === mine())?.result ?? (won ? 'won' : 'lost'));

        const unhome = () =>
        {
            setHoming.set(null);
            homeward = null;
        };

        const recalled = (card: number) =>
        {
            if (homing() !== card || homeward === null)
            {
                return null;
            }

            const { clone, run } = homeward;
            const at = layer === null ? null : rectIn(layer, clone);

            run.cancel();
            clone.remove();
            unhome();

            return at;
        };

        const originOf = (card: number) =>
        {
            const face = find(`.card-hold[data-card="${ card }"] .card-face`);
            const from = recalled(card) ?? (face === null || layer === null ? origins.get(card) : rectIn(layer, face));

            origins.delete(card);

            return from ?? null;
        };

        const places = () => new Map([...(arena?.querySelectorAll<HTMLElement>('.hokm-hand > li') ?? [])].map((slot) =>
        {
            const box = slot.getBoundingClientRect();
            const tilt = Number(slot.style.getPropertyValue('--t'));
            const swung = Math.sin(tilt * FAN_TILT * Math.PI / 180) * FAN_PIVOT * slot.offsetHeight;

            return [slot.querySelector<HTMLElement>('.card-hold')?.dataset.card ?? '', { slot, tilt, x: box.left + box.width / 2 - swung, y: box.top + box.height / 2 }] as const;
        }));

        const follow = (before: ReturnType<typeof places>) =>
        {
            for (const [card, now] of places())
            {
                const was = before.get(card);
                const dx = (was?.x ?? now.x) - now.x;
                const dy = (was?.y ?? now.y) - now.y;

                if (rig === null || was === undefined || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5))
                {
                    continue;
                }

                rig.animate(now.slot, [
                    { translate: `${ dx }px ${ dy }px`, rotate: `${ (was.tilt - now.tilt) * FAN_TILT }deg`, composite: 'add' },
                    { translate: '0px 0px', rotate: '0deg', composite: 'add' }
                ], { duration: FAN_MS, easing: EASE.snap, quiet: 'skip' });
            }
        };

        const rearrange = (change: () => void) =>
        {
            const before = places();

            steady();
            setSliding.set(true);
            steady = runtime().clock.after(FAN_MS, () => setSliding.set(false));
            change();
            follow(before);
        };

        const resort = () => rearrange(() => setSorted.set(!sorted()));

        const stand = (card: number) => find(`.card-hold[data-card="${ card }"]`)?.focus({ preventScroll: true });

        const walk = (event: KeyboardEvent, card: number) =>
        {
            const flat = rows().flat();
            const at = flat.indexOf(card);
            const row = rows().findIndex((one) => one.includes(card));
            const across = rows()[row]?.indexOf(card) ?? 0;
            const facing = (line: number[] | undefined) => (line === undefined ? undefined : line[Math.min(across, line.length - 1)]);
            const to = new Map([
                ['ArrowRight', flat[(at + 1) % flat.length]],
                ['ArrowLeft', flat[(at - 1 + flat.length) % flat.length]],
                ['ArrowDown', facing(rows()[row + 1])],
                ['ArrowUp', facing(rows()[row - 1])],
                ['Home', flat[0]],
                ['End', flat[flat.length - 1]]
            ]).get(event.key);

            if (to === undefined || event.altKey || event.ctrlKey || event.metaKey)
            {
                return;
            }

            event.preventDefault();
            stand(to);
        };

        const backSpot = (seat: number) =>
        {
            const top = find(`.hokm-seat[data-seat="${ seat }"] .hokm-pile > .card-back:last-child`);
            const around = seatRect(seat);

            return layer !== null && drawn(top) ? rectIn(layer, top) : (around === null ? null : cardAt(around, BACK_W));
        };

        const lay = (stage: Stage, seat: number, card: number, own: Rect | null) =>
        {
            const back = seat === mine() || stage.quiet() ? null : backSpot(seat);

            if (seat === mine())
            {
                setStale.set(stale().filter((one) => one !== card));
            }

            if (seat === mine() && lifted() !== null && lifted()!.card === card)
            {
                const free = () => setLifted.set(null);
                const flat = rows().flat();
                const next = flat[flat.indexOf(card) + 1] ?? flat[flat.indexOf(card) - 1];
                const here = find(`.card-hold[data-card="${ card }"]`);
                const stood = lifted()!.keyed && here !== null && document.activeElement === here;

                if (rowed()(hand().filter((one) => one !== card)).length === rows().length)
                {
                    free();
                }
                else
                {
                    rearrange(free);
                }

                if (next !== undefined && stood)
                {
                    stand(next);
                }
            }

            held = step(held, { e: 'card', seat, card });
            setLanding.set([...landing(), card]);
            setShown.set(held);

            const target = find(`.hokm-trick[data-card="${ card }"]`);

            if (layer === null || target === null)
            {
                setLanding.set(landing().filter((one) => one !== card));

                return Promise.resolve();
            }

            const to = rectIn(layer, target);
            const from = own ?? back ?? cardAt(seatRect(seat) ?? to, to.width * 0.6);
            const landed = () =>
            {
                setLanding.set(landing().filter((one) => one !== card));
                sound?.play('card-place', { gain: 0.9 });
                sparkAt(seat, target);
            };

            sound?.play('card-slide', { pan: panOf(from) });

            return back === null
                ? launch(stage, layer, dressed(cardNode(card, to.width), seat), from, to, {
                    duration: seat === mine() ? TIMING.FLY : TIMING.FLY_THEIRS,
                    easing: EASE.fly,
                    toRotate: tiltOf(card),
                    fromOpacity: own === null ? 0 : 1,
                    landed
                }).done
                : turn(stage, layer, dressed(turnNode(card, to.width), seat), back, to, { duration: TIMING.FLY_THEIRS, easing: EASE.fly, flip: EASE.flip, toRotate: tiltOf(card), landed }).done;
        };

        const tally = (stage: Stage, seat: number) =>
        {
            const place = find(`.hokm-seat[data-seat="${ seat }"]`);
            const cloth = find('.hokm-table');

            if (layer === null || place === null || cloth === null || stage.quiet())
            {
                return;
            }

            const spot = outside(rectIn(layer, place), centreOf(rectIn(layer, cloth)), PLUS_GAP);
            const drifted = (by: number) => `calc(-50% + ${ spot.dx * by }px) calc(-50% + ${ spot.dy * by }px)`;
            const plus = document.createElement('span');

            plus.className = 'hokm-plus tally';
            plus.dir = 'ltr';
            plus.textContent = `+${ locale.n(1) }`;
            plus.style.left = `${ spot.x }px`;
            plus.style.top = `${ spot.y }px`;
            layer.append(plus);
            stage.animate(plus, [
                { opacity: 0, translate: drifted(-PLUS_DRIFT / 2), offset: 0 },
                { opacity: 1, translate: drifted(0), offset: 0.2 },
                { opacity: 1, translate: drifted(PLUS_DRIFT / 2), offset: 0.7 },
                { opacity: 0, translate: drifted(PLUS_DRIFT), offset: 1 }
            ], { duration: PLUS, easing: 'ease-out', fill: 'both', landed: () => plus.remove() });
        };

        const take = async (seat: number, ctx: Ctx) =>
        {
            const cards = gatherOrder(held.cards, seat);
            const ours = withMe(sideAt(seat));

            setLying.set({ cards: held.cards, took: seat });

            if (ours)
            {
                haptic('select');
            }

            await ctx.linger(TIMING.HOLD, TIMING.HOLD_MIN, true);

            const plate = plateOf(seat);
            const to = plate === null || layer === null ? null : rectIn(layer, plate);
            const from = cards.map((one) =>
            {
                const real = find(`.hokm-trick[data-card="${ one.card }"]`);

                return real === null || layer === null ? null : rectIn(layer, real);
            });

            sound?.play('card-gather', { pan: panOf(to) });
            setLying.set({ cards: [], took: seat });

            await Promise.all(cards.map((one, nth) =>
            {
                const start = from[nth];

                return layer === null || to === null || start === null
                    ? Promise.resolve()
                    : launch(ctx.stage, layer, dressed(cardNode(one.card, start.width), one.seat), start, cardAt(to, start.width), {
                        duration: TIMING.GATHER,
                        easing: EASE.gather,
                        delay: nth * TIMING.GATHER_GAP,
                        fromRotate: tiltOf(one.card),
                        toScale: 0.45,
                        toOpacity: 0,
                        fadeFrom: 0.6,
                        quiet: 'skip'
                    }).done;
            }));

            if (!ctx.live())
            {
                return;
            }

            held = step(held, { e: 'trick', seat });
            setShown.set(held);
            setLying.set(null);

            if (ours)
            {
                sound?.play('trick', { pan: panOf(to) });
            }

            tally(ctx.stage, seat);
        };

        const call = async (move: Told, ends: boolean, ctx: Ctx) =>
        {
            const ours = withMe(move.side);
            const kot = move.kot === true;

            held = step(held, move);
            setShown.set(held);
            setBanner.set({ points: move.points ?? 0, kot, ours });

            // The match's own end follows the hand that ends it, so a kot there is called as any hand is.
            if (ours)
            {
                sound?.play(kot && !ends ? 'win' : 'hand-won');
            }

            if (ours)
            {
                haptic(kot ? 'kot' : 'hand');
            }

            const sign = find('.hokm-banner');

            if (sign !== null)
            {
                ctx.stage.animate(sign, kot ? KOT_IN : SIGN_IN, { duration: BANNER_IN, easing: EASE.pop });
            }

            await ctx.linger(TIMING.BANNER - BANNER_OUT, BANNER_LEAST - BANNER_OUT, true);

            if (sign !== null)
            {
                ctx.stage.animate(sign, SIGN_OUT, { duration: BANNER_OUT, easing: 'ease-in', fill: 'forwards', quiet: 'out' });
            }

            await ctx.stage.wait(BANNER_OUT);
            setBanner.set(null);
        };

        const slide = (stage: Stage, from: Rect | null, around: Rect | null, rate: number, seat: number) =>
        {
            const to = around === null ? null : cardAt(around, BACK_W);

            sound?.play('card-slide', { pan: panOf(to), rate });

            return layer === null || from === null || to === null
                ? Promise.resolve()
                : launch(stage, layer, dressed(cardNode(null, BACK_W), seat), from, to, { duration: TIMING.DEAL_FLY, easing: EASE.fly, toOpacity: 0, fadeFrom: 0.8, quiet: 'skip' }).done;
        };

        const show = (cards: readonly number[]) =>
        {
            if (current())
            {
                setSeen.set({ ...seen(), cards: new Set([...seen().cards, ...cards]) });
            }
        };

        const deckSpot = () =>
        {
            const top = find('.hokm-deck > .card-back:last-child') ?? find('.hokm-stock-pile > .card-back:last-child');
            const dealer = seatRect(held.dealer);

            return top !== null && layer !== null ? rectIn(layer, top) : (dealer === null ? null : cardAt(dealer, BACK_W));
        };

        const handSpot = () =>
        {
            const row = find('.hokm-hands');
            const face = find('.hokm-hand .card-face');

            return row === null || layer === null ? null : cardAt(rectIn(layer, row), face?.offsetWidth || BACK_W);
        };

        const open = (stage: Stage, cards: readonly number[], from: Rect | null) => Promise.all([...cards]
            .sort((one, other) => { const handNow = hand(); return handNow.indexOf(one) - handNow.indexOf(other); })
            .map((card, nth) =>
            {
                const face = find(`.card-hold[data-card="${ card }"] .card-face`);
                const to = face === null || layer === null ? null : rectIn(layer, face);

                if (layer === null || from === null || to === null)
                {
                    show([card]);

                    return Promise.resolve();
                }

                return turn(stage, layer, dressed(turnNode(card, to.width), mine()), from, to, { duration: TURN, delay: nth * TURN_GAP, easing: EASE.snap, landed: () => show([card]) }).done;
            }));

        const send = (stage: Stage, packet: Packet, cards: readonly number[] | null, rate: number) =>
        {
            const from = deckSpot();
            const pile = seatRect(packet.seat);
            const to = cards === null ? (pile === null ? null : cardAt(pile, BACK_W)) : handSpot();
            let opened: Promise<unknown> = Promise.resolve();
            const landed = () =>
            {
                if (dealing() !== null)
                {
                    setDealing.set({ ...dealing()!, counts: dealing()!.counts.map((count, seat) => (seat === packet.seat ? count + packet.count : count)) });
                }

                if (cards !== null)
                {
                    opened = open(stage, cards, to);
                }
            };

            if (dealing() !== null && dealing()!.stock !== null)
            {
                setDealing.set({ ...dealing()!, stock: dealing()!.stock! - packet.count });
            }

            sound?.play('card-slide', { pan: panOf(to), rate });

            if (layer === null || from === null || to === null)
            {
                landed();

                return opened;
            }

            return launch(stage, layer, dressed(stackNode(packet.count, to.width), packet.seat), from, to, {
                duration: TIMING.DEAL_FLY,
                easing: EASE.fly,
                toOpacity: cards === null ? 0 : 1,
                fadeFrom: cards === null ? 0.8 : undefined,
                quiet: 'skip',
                landed
            }).done.then(() => opened);
        };

        const markOn = (seat: number) => find(`.hokm-seat[data-seat="${ seat }"] .table-plate-marker`);

        const spotOf = (place: Element | null) => (place === null || layer === null ? null : rectIn(layer, place));

        const facesOf = (cards: readonly number[]) => cards.map((card) =>
        {
            const face = find(`.card-hold[data-card="${ card }"] .card-face`);

            return { card, at: face === null || layer === null ? null : cardAt(rectIn(layer, face), face.offsetWidth || BACK_W) };
        });

        const fold = (stage: Stage, faces: readonly { card: number; at: Rect | null }[], to: Rect) => Promise.all(faces.map((one) => (layer === null || one.at === null
            ? Promise.resolve()
            : turn(stage, layer, dressed(turnNode(one.card, to.width), mine()), one.at, to, { duration: TURN, easing: EASE.snap, down: true }).done)));

        const collect = async (had: readonly number[], won: readonly number[], ctx: Ctx) =>
        {
            const flown: Promise<void>[] = [];
            const to = deckSpot();
            const left = had.map((count, seat) => ({ seat, count: count + won[seat] * had.length }))
                .filter((one) => one.count > 0)
                .sort((one, other) => { const mineNow = mine(); return Number(other.seat === mineNow) - Number(one.seat === mineNow); });

            const leave = async (one: { seat: number; count: number }) =>
            {
                const fanned = one.seat === mine() && !current() && stale().length > 0;
                const pile = seatRect(one.seat);
                const from = fanned ? handSpot() : (pile === null ? null : cardAt(pile, BACK_W));
                const closed = fanned && from !== null ? fold(ctx.stage, facesOf(stale()), from) : null;

                if (dealing() !== null)
                {
                    setDealing.set({
                        ...dealing()!,
                        counts: dealing()!.counts.map((count, seat) => (seat === one.seat ? 0 : count)),
                        won: dealing()!.won === null ? null : dealing()!.won!.map((count, seat) => (seat === one.seat ? 0 : count))
                    });
                }

                if (fanned)
                {
                    setStale.set([]);
                }

                if (closed !== null)
                {
                    await closed;
                }

                if (!ctx.live() || layer === null || from === null || to === null)
                {
                    return;
                }

                await launch(ctx.stage, layer, dressed(stackNode(one.count, to.width), one.seat), from, to, {
                    duration: TIMING.DEAL_FLY,
                    easing: EASE.gather,
                    quiet: 'skip',
                    landed: () =>
                    {
                        setGhost.set(false);
                    }
                }).done;
            };

            if (left.length === 0)
            {
                return;
            }

            sound?.play('card-gather');

            for (const [nth, one] of left.entries())
            {
                if (!ctx.live())
                {
                    return;
                }

                flown.push(leave(one));

                if (nth < left.length - 1)
                {
                    await ctx.stage.wait(COLLECT_GAP);
                }
            }

            await Promise.all(flown);
        };

        const carry = (mark: 'hakem' | 'dealer', from: Rect | null, stage: Stage) =>
        {
            const seat = mark === 'hakem' ? held.hakem : held.dealer;
            const drawn = markOn(seat)?.firstElementChild?.cloneNode(true);
            const to = spotOf(markOn(seat));
            const clone = document.createElement('div');

            if (stage.quiet() || layer === null || from === null || to === null || !(drawn instanceof Element))
            {
                return Promise.resolve();
            }

            clone.append(drawn);
            setCarried.set({ ...carried(), [mark]: true });

            return launch(stage, layer, clone, from, to, {
                duration: CARRY,
                easing: EASE.fly,
                landed: () =>
                {
                    setCarried.set({ ...carried(), [mark]: false });
                }
            }).done;
        };

        const pass = async (from: { hakem: number; dealer: number; crown: Rect | null; hand: Rect | null; deck: Rect | null }, stage: Stage) =>
        {
            const deck = find('.hokm-deck');
            const to = spotOf(deck);
            const moved: Promise<void>[] = [];

            if (from.dealer !== held.dealer && deck !== null && from.deck !== null && to !== null)
            {
                moved.push(stage.animate(deck, [
                    { translate: `${ centreOf(from.deck).x - centreOf(to).x }px ${ centreOf(from.deck).y - centreOf(to).y }px`, composite: 'add' },
                    { translate: '0px 0px', composite: 'add' }
                ], { duration: CARRY, easing: EASE.fly }).done);
            }

            if (from.dealer !== held.dealer)
            {
                moved.push(carry('dealer', from.hand, stage));
            }

            if (from.hakem !== held.hakem)
            {
                moved.push(carry('hakem', from.crown, stage));
            }

            await Promise.all(moved);
        };

        const dealOut = async (packets: readonly Packet[], shuffled: boolean, ctx: Ctx) =>
        {
            const gap = dealGap(packets.length);
            const flown: Promise<unknown>[] = [];
            const own = dealtIn([...unseen()], packets.filter((one) => one.seat === mine()).map((one) => one.count), hashOf(game().id, held.round, shuffled ? 'deal' : 'rest'));

            if (shuffled)
            {
                sound?.play('card-shuffle', { gain: 0.7 });
                await ctx.stage.wait(SHUFFLE);
            }

            for (const [nth, packet] of packets.entries())
            {
                if (!ctx.live())
                {
                    return;
                }

                flown.push(send(ctx.stage, packet, packet.seat === mine() ? (own.shift() ?? []) : null, 0.97 + (nth % 3) * 0.04));

                if (nth < packets.length - 1)
                {
                    await ctx.stage.wait(gap);
                }
                else if (dealing() !== null && held.phase !== 'trump')
                {
                    setDealing.set({ ...dealing()!, deck: null });
                }
            }

            await Promise.all(flown);
        };

        const lessStock = () =>
        {
            if (dealing() !== null && dealing()!.stock !== null)
            {
                setDealing.set({ ...dealing()!, stock: dealing()!.stock! - 1 });
            }
        };

        const moreHeld = (seat: number, by: number) =>
        {
            if (dealing() !== null)
            {
                setDealing.set({ ...dealing()!, counts: dealing()!.counts.map((count, at) => (at === seat ? count + by : count)) });
            }
        };

        const faceUp = (stage: Stage, card: number, from: Rect | null, to: Rect | null, tilt: number, landed: () => void) =>
        {
            sound?.play('card-slide', { pan: panOf(to) });

            if (layer === null || from === null || to === null)
            {
                landed();

                return Promise.resolve();
            }

            return turn(stage, layer, turnNode(card, to.width), from, to, { duration: LIFT, easing: EASE.fly, flip: EASE.flip, toRotate: tilt, landed }).done;
        };

        const setDown = (stage: Stage, from: Rect | null, count: number, rate: number, seat?: number) =>
        {
            const to = spotOf(find('.hokm-down'));

            sound?.play('card-slide', { pan: panOf(to), rate });

            return layer === null || from === null || to === null
                ? Promise.resolve()
                : launch(stage, layer, dressed(count === 1 ? cardNode(null, to.width) : stackNode(count, to.width), seat), from, to, { duration: TIMING.DEAL_FLY, easing: EASE.fly, toRotate: GLIMPSE_TILT, toOpacity: 0, fadeFrom: 0.8, quiet: 'skip' }).done;
        };

        const slotOf = (card: number) => spotOf(find(`.card-hold[data-card="${ card }"] .card-face`));

        const latest = (felt: Felt) => { const viewNow = view(); return viewNow !== null && felt.round === viewNow.round && felt.phase === viewNow.phase && felt.turn === viewNow.turn && felt.stock === (viewNow.stock ?? null); };

        const lift = (stage: Stage, stock: Rect | null) =>
        {
            const card = latest(held) ? offering() : null;

            if (card === null)
            {
                return Promise.resolve();
            }

            lessStock();

            return faceUp(stage, card, stock, spotOf(find('.hokm-lift')), 0, () => setSeen.set({ ...seen(), offer: card }));
        };

        const aside = async (seat: number, count: number, ctx: Ctx) =>
        {
            const stock = deckSpot();
            const pile = seatRect(seat);
            const from = seat === mine() ? handSpot() : (pile === null ? null : cardAt(pile, BACK_W));
            const done = seat === mine() && pledge() !== null && pledge()!.verb === 'discard' ? pledged : null;

            if (done !== null)
            {
                setPledge.set(null);
                pledged = null;
            }

            moreHeld(seat, -count);
            await (done ?? setDown(ctx.stage, from, count, 1, seat));

            if (!ctx.live())
            {
                return;
            }

            if (done === null)
            {
                sound?.play('card-place', { gain: 0.5 });
            }

            await lift(ctx.stage, stock);
        };

        const drawBlind = async (seat: number, stock: Rect | null, ctx: Ctx) =>
        {
            const lying = seat === mine() && lain() !== null;

            if (lying)
            {
                setSeen.set({ ...seen(), offer: null });
            }
            else
            {
                lessStock();
            }

            const taken = slide(ctx.stage, lying ? spotOf(find('.hokm-lift')) : stock, handOr(seat), 1, seat).then(() => moreHeld(seat, 1));

            await ctx.stage.wait(DRAW_GAP);

            if (!ctx.live())
            {
                return;
            }

            lessStock();
            await Promise.all([taken, setDown(ctx.stage, stock, 1, 1.06)]);

            if (seat === mine())
            {
                show([...unseen()]);
            }
        };

        const keepIt = (stage: Stage, card: number, from: Rect | null, keyed: boolean) =>
        {
            const to = slotOf(card);
            const home = () =>
            {
                unhome();
                show([card]);

                if (keyed)
                {
                    stand(card);
                }
            };

            sound?.play('card-slide', { pan: panOf(to) });

            if (layer === null || from === null || to === null)
            {
                home();

                return Promise.resolve();
            }

            const clone = dressed(cardNode(card, to.width), mine());

            setHoming.set(card);
            homeward = { clone, run: launch(stage, layer, clone, from, to, { duration: TIMING.FLY, easing: EASE.fly, landed: home }) };

            return homeward.run.done;
        };

        const passIt = async (stage: Stage, card: number, from: Rect | null) =>
        {
            if (layer !== null && from !== null)
            {
                await turn(stage, layer, turnNode(card, from.width), from, from, { duration: TURN, easing: EASE.snap, down: true }).done;
            }

            await setDown(stage, from, 1, 1.06);
        };

        const drawMine = async (seat: number, offer: number, stock: Rect | null, done: Promise<void> | null, ctx: Ctx) =>
        {
            const from = spotOf(find('.hokm-lift'));
            const second = view()?.glimpse;

            setSeen.set({ ...seen(), offer: null });

            if (view()?.hand.includes(offer) === true)
            {
                const taken = (done ?? keepIt(ctx.stage, offer, from, false)).then(() => moreHeld(seat, 1));

                if (done === null)
                {
                    await ctx.stage.wait(DRAW_GAP);
                }

                if (!ctx.live())
                {
                    return;
                }

                lessStock();
                await Promise.all([taken, second === undefined ? setDown(ctx.stage, stock, 1, 1.06) : faceUp(ctx.stage, second, stock, spotOf(find('.hokm-down')), GLIMPSE_TILT, () => show([second]))]);

                return;
            }

            const passed = done ?? passIt(ctx.stage, offer, from);

            if (done === null)
            {
                await ctx.stage.wait(TURN);
            }

            if (!ctx.live())
            {
                return;
            }

            lessStock();
            await Promise.all([passed, ...[...unseen()].map((card) => faceUp(ctx.stage, card, stock, slotOf(card), 0, () => show([card])))]);
            moreHeld(seat, 1);
        };

        const drawCard = async (seat: number, ctx: Ctx) =>
        {
            const stock = deckSpot();
            const asked = seat === mine() && pledge() !== null && pledge()!.verb !== 'discard' ? pledge() : null;
            const offer = asked === null ? lain() : (asked.cards[0] ?? null);
            const done = asked === null ? null : pledged;

            if (asked !== null)
            {
                setPledge.set(null);
                pledged = null;
            }

            if (seat === mine() && offer !== null && (asked !== null || latest(held)))
            {
                await drawMine(seat, offer, stock, done, ctx);
            }
            else
            {
                await drawBlind(seat, stock, ctx);
            }

            if (ctx.live())
            {
                await lift(ctx.stage, stock);
            }
        };

        const undraw = (asked: Pledge) =>
        {
            const card = asked.cards[0];
            const stage = rig;

            if (pledge() !== asked || card === undefined)
            {
                return;
            }

            const to = spotOf(find('.hokm-lift'));
            const from = asked.verb === 'keep' ? (recalled(card) ?? slotOf(card)) : spotOf(find('.hokm-down'));
            const back = () =>
            {
                setReturning.set(false);
                setSeen.set({ ...seen(), offer: card });

                if (asked.keyed)
                {
                    find('button.hokm-offer')?.focus({ preventScroll: true });
                }
            };

            setPledge.set(null);
            pledged = null;
            setReturning.set(true);
            setSeen.set({ ...seen(), cards: new Set([...seen().cards].filter((one) => one !== card)) });
            presenter?.predict(null);
            sound?.play('deny');
            haptic('deny');

            if (stage === null || layer === null || from === null || to === null)
            {
                back();
            }
            else if (asked.verb === 'keep')
            {
                launch(stage, layer, cardNode(card, to.width), from, to, { duration: TIMING.FLY, easing: EASE.fly, landed: back });
            }
            else
            {
                void faceUp(stage, card, from, to, 0, back);
            }
        };

        const unput = (asked: Pledge) =>
        {
            if (pledge() !== asked)
            {
                return;
            }

            setPledge.set(null);
            pledged = null;
            setSeen.set({ ...seen(), cards: new Set([...seen().cards].filter((card) => !asked.cards.includes(card))) });
            presenter?.predict(null);
            sound?.play('deny');
            haptic('deny');

            if (rig !== null)
            {
                void open(rig, asked.cards, spotOf(find('.hokm-down')));
            }
        };

        const play = async (acts: readonly Act<Told>[], ctx: Ctx) =>
        {
            const moves = acts.flatMap((act) => act.moves);
            let flying: Promise<void>[] = [];

            const down = () =>
            {
                const landed = Promise.all(flying);

                flying = [];

                return landed;
            };

            await Promise.resolve();

            for (const [index, move] of moves.entries())
            {
                const next = moves[index + 1];

                if (!ctx.live())
                {
                    return;
                }

                if (move.e === 'card' && move.seat !== undefined && move.card !== undefined)
                {
                    flying.push(lay(ctx.stage, move.seat, move.card, move.seat === mine() ? originOf(move.card) : null));

                    if (next?.e === 'card')
                    {
                        await ctx.stage.wait(TIMING.SEQ_GAP);
                    }

                    continue;
                }

                await down();

                if (!ctx.live())
                {
                    return;
                }

                if (move.e === 'trick' && move.seat !== undefined)
                {
                    await ctx.stage.wait(TIMING.SETTLE);
                    await take(move.seat, ctx);

                    continue;
                }

                if (move.e === 'hand')
                {
                    await call(move, next?.e === 'finish', ctx);

                    continue;
                }

                if (move.e === 'finish')
                {
                    const sting = endCue(ownResult(withMe(move.side)));

                    if (sting !== null)
                    {
                        sound?.play(sting);
                    }

                    if (withMe(move.side))
                    {
                        haptic('win');
                    }

                    cheer(move.side);
                    await ctx.linger(PAUSES.end, BANNER_LEAST, true);

                    continue;
                }

                const had = heldAt(held);
                const won = wonAt(held);

                if (move.e === 'deal' && [...had, ...won].some((count) => count > 0))
                {
                    setGhost.set(!ctx.stage.quiet());
                    setDealing.set({ counts: had, won, deck: held.seats === 2 ? null : held.dealer, stock: null });
                    await collect(had, won, ctx);

                    if (!ctx.live())
                    {
                        return;
                    }
                }

                const leaving = move.e === 'deal'
                    ? { hakem: held.hakem, dealer: held.dealer, crown: spotOf(markOn(held.hakem)), hand: spotOf(markOn(held.dealer)), deck: spotOf(find('.hokm-deck')) }
                    : null;
                const pile = pileOf(held, outOfStock());

                held = step(held, move);

                if (leaving !== null)
                {
                    const packets = openingPackets(held.seats, held.hakem);

                    setGhost.set(false);
                    setSeen.set(seen().round === held.round ? seen() : { round: held.round, cards: new Set(), offer: null });
                    setDealing.set({
                        counts: had.map(() => 0),
                        won: null,
                        deck: held.seats === 2 ? null : held.dealer,
                        stock: held.stock === null ? null : held.stock + packets.reduce((sum, one) => sum + one.count, 0)
                    });
                    setShown.set(held);
                    await pass(leaving, ctx.stage);
                    await dealOut(packets, true, ctx);
                }
                else if (move.e === 'trump')
                {
                    const suit = suitNamed(move.suit ?? null);

                    if (suit !== null && (token() === null || !token()!.pledged || token()!.suit !== suit))
                    {
                        setToken.set({ suit, pledged: false });
                        named = name(spotOf(markOn(held.hakem)), ctx.stage);
                    }

                    await named;

                    if (!ctx.live())
                    {
                        return;
                    }

                    setDealing.set(held.seats === 2 ? null : { counts: had, won: null, deck: held.dealer, stock: null });
                    setShown.set(held);
                    setToken.set(null);
                    await ctx.stage.wait(TIMING.FADE);
                    await dealOut(restPackets(held.seats, held.full, held.hakem), false, ctx);
                }
                else if ((move.e === 'draw' || move.e === 'discard') && move.seat !== undefined)
                {
                    setDealing.set({ counts: had, won: null, deck: null, stock: pile });

                    if (move.e === 'draw')
                    {
                        await drawCard(move.seat, ctx);
                    }
                    else
                    {
                        await aside(move.seat, had[move.seat] - heldAt(held)[move.seat], ctx);
                    }

                    if (!ctx.live())
                    {
                        return;
                    }

                    setShown.set(held);
                }
                else
                {
                    setShown.set(held);
                }

                if (ctx.live())
                {
                    setDealing.set(null);
                }
            }

            await down();
        };

        const reset = (sight: Sight<Felt>) =>
        {
            layer?.replaceChildren();
            origins.clear();
            held = sight.view;
            setDealing.set(null);
            setGhost.set(false);
            setCarried.set({ hakem: false, dealer: false });
            setToken.set(null);
            setPledge.set(null);
            pledged = null;
            setReturning.set(false);
            grip = null;
            setCarrying.set(false);
            unhome();
            setSeen.set(heldAt(held)[mine() ?? -1] === 0 ? { round: view()?.round ?? 0, cards: new Set(), offer: null } : shownAll(view()));
            setShown.set(held);
            setLying.set(null);
            setLanding.set([]);
            setBanner.set(null);
            setLifted.set(null);
        };

        const rest = () =>
        {
            setResult.set(over());
            setMissed.set(missesOf(game().players));
            setSeen.set(shownAll(view()));

            held = viewFelt();
            setShown.set(held);
        };

        const mend = () =>
        {
            const sight = sightNow();

            if (!over())
            {
                setResult.set(false);
            }

            if (presenter?.presenting() === true)
            {
                return;
            }

            setResult.set(over());
            setMissed.set(missesOf(game().players));

            if (presenter !== null && sight !== null && !sameAs(held, sight.view))
            {
                reset(sight);
            }
        };

        const staging: Table<Felt, Told> = {
            kind: 'hokm',
            history: HISTORY,
            before: (sight) => ({ ...sight, view: before(sight.view) }),
            reset,
            same: (sight) => sameAs(held, sight.view),
            settle: reset,
            play: (acts, _sight, ctx) => play(acts, ctx),
            estimate: (acts) => spanOf(acts.flatMap((act) => act.moves), game().seats, mine() ?? null)
        };

        let named: Promise<void> = Promise.resolve();

        let homeward: { clone: HTMLElement; run: Run } | null = null;

        let uncap: () => void = () => undefined;
        createEffect(() => {
            const hidden = capped();

            untrack(() =>
            {
                uncap();
                uncap = hidden ? runtime().clock.after(view()?.phase === 'trump' ? DEALT_CAP : REST_CAP, () => setSeen.set(shownAll(view()))) : () => undefined;
            });
        });
        let unhurry: () => void = () => undefined;
        createEffect(() => {
            const left = spare();

            untrack(() =>
            {
                const all = () =>
                {
                    setSeen.set(shownAll(view()));
                };

                unhurry();
                unhurry = () => undefined;

                if (left !== undefined && left < HURRY_MS)
                {
                    all();
                }
                else if (left !== undefined)
                {
                    unhurry = runtime().clock.after(left - HURRY_MS, all);
                }
            });
        });
        createEffect(() => {
            const mirrored = fresh();
            const on = current();

            untrack(() =>
            {
                if (on)
                {
                    setStale.set(mirrored);
                }
            });
        });
        createEffect(() => {
            const batch = props.events;

            void game().id;
            void game().rev;

            untrack(() =>
            {
                presenter?.see(batch);
                mend();
            });
        });
        // A hidden page plays nothing until it is seen, so there the turn is rung as the server says it.
        createEffect(() => {
            const told = acting();
            const shown = acting() && shownYours();

            untrack(() =>
            {
                const yours = typeof document !== 'undefined' && document.visibilityState === 'hidden' ? told : shown;
                const now = hokmOf(props.match);
                const drawn = now !== null && now.phase === 'draw';

                if (yours && !wasActing && !(drawn && chimedDraw === now.round))
                {
                    sound?.play('turn', { urgent: true });
                    haptic('ready');
                }

                if (yours && drawn)
                {
                    chimedDraw = now.round;
                }

                wasActing = yours;
            });
        });
        createEffect(() => {
            const on = settings.settings().sound;

            untrack(() => sound?.setEnabled(on));
        });
        const heard = createMemo(() => heardAt(game().players.map((player) => player.look), ['face', 'felt']));
        const cheered = createMemo(() => heardAt(game().players.map((player) => player.look), ['celebration']));
        createEffect(() => {
            const collections = heard();
            const cheering = cheered();

            untrack(() => sound?.wear(collections, cheering));
        });
        const [cramped, setCramped] = createSignal(false);
        let judging = 0;

        let judgedAt = '';

        let feltWatch: ResizeObserver | null = null;

        let watchedFelt: Element | null = null;

        const judgeFelt = () =>
        {
            judging = 0;

            const table = arena?.querySelector<HTMLElement>('.hokm-table') ?? null;

            if (table !== watchedFelt && feltWatch !== null)
            {
                if (watchedFelt !== null)
                {
                    feltWatch.unobserve(watchedFelt);
                }

                if (table !== null)
                {
                    feltWatch.observe(table);
                }

                watchedFelt = table;
            }

            if (table === null)
            {
                return;
            }

            const size = `${ Math.round(room().width) }x${ Math.round(room().height) }`;
            const solids = [...table.querySelectorAll('.hokm-seat .table-plate, .hokm-seat .hokm-pile')]
                .map((one) => one.getBoundingClientRect())
                .filter((box) => box.width > 0 && box.height > 0);
            const clash = [...table.querySelectorAll('.hokm-felt-info > .hokm-chip')].some((chip) =>
            {
                const box = chip.getBoundingClientRect();

                return box.width > 0 && solids.some((other) => box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom);
            });
            const next = clash || (size === judgedAt && cramped());

            judgedAt = size;

            if (next !== cramped())
            {
                setCramped.set(next);
            }
        };

        const judgeSoon = () =>
        {
            if (judging === 0 && typeof requestAnimationFrame !== 'undefined')
            {
                judging = requestAnimationFrame(judgeFelt);
            }
        };
        createEffect(() => {
            void room();
            void plates();

            untrack(judgeSoon);
        });
        onMount(() => {
            let unwatch: () => void = () => undefined;

            sound = createSound(untrack(() => settings.settings().sound), 'hokm');
            sound.wear(untrack(() => heard()), untrack(() => cheered()));

            if (layer !== null)
            {
                const clock = runtime().clock;
                const report = (error: unknown) => console.error(error);
                rig = createStage({ clock, quiet: () => device.reducedMotion(), report });
                presenter = createPresenter<Felt, Told>({ stage: rig, clock, table: staging, sight: () => untrack(sightNow), report, lead: () => (resultStands ? RESULT_OUT : 0), due: () => (over() ? RESULT_WAIT : null), opening: enter });
                presenter.frame(arena);
                unwatch = presenter.watch((busy) =>
                {
                    setPresenting.set(busy);
                    props.onPresenting?.(busy);

                    if (!busy)
                    {
                        untrack(rest);
                    }
                });

                untrack(() => presenter!.see(props.events));
            }

            void document.fonts?.ready.then(judgeSoon);

            feltWatch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(judgeSoon);

            const watcher = typeof ResizeObserver === 'undefined' || arena === null
                ? null
                : new ResizeObserver(([entry]) =>
                {
                    const { width, height } = entry.contentRect;

                    if (Math.abs(width - room().width) > 1 || Math.abs(height - room().height) > 1)
                    {
                        setRoom.set({ width, height });
                    }
                });

            if (watcher !== null && arena !== null)
            {
                watcher.observe(arena);
            }

            return () =>
            {
                watcher?.disconnect();
                feltWatch?.disconnect();

                if (judging !== 0)
                {
                    cancelAnimationFrame(judging);
                }

                unwatch();
                props.onPresenting?.(false);
                presenter?.dispose();
                presenter = null;
                rig = null;
                effects?.dispose();
                effects = null;
                steady();
                uncap();
                unhurry();
                sound?.dispose();
                sound = null;
            };
        });

        return h('div',
            {
                class: 'table-stage hokm-stage',
                'data-rev': () => props.match.rev,
                'data-presenting': () => presenting() ? 'true' : undefined,
                'data-felt': () => cramped() ? 'cramped' : undefined,
                ref: (element: HTMLDivElement) => arena = element
            },
            h('div', { class: 'table-grid hokm-grid' },
                Show({
                    get when() { return dealt(); },
                    children: () => h('div', { class: 'table-fit' },
                        h('div',
                            {
                                class: 'table-surface hokm-table',
                                onClick: tapFelt,
                                'data-drop': () => carrying() ? 'true' : undefined
                            },
                            h('div', { class: 'felt-mats', 'aria-hidden': 'true' },
                                For({
                                    get each() { return matted(); },
                                    key: (seat) => seat,
                                    children: (seat) => h('span',
                                        {
                                            class: 'felt-mat',
                                            'data-seat': () => seat(),
                                            'data-side': () => plateAt()(seat()).side,
                                            'data-mat': () => matAt(seat()) ?? undefined,
                                            'data-turn': () => seat() === turnAt() ? 'true' : undefined
                                        }
                                    )
                                })
                            ),
                            h('div', { class: 'hokm-burst', 'aria-hidden': 'true', ref: burstsIn }),
                            h('div',
                                {
                                    class: 'hokm-medal',
                                    'data-theme': 'dark',
                                    'aria-hidden': 'true',
                                    'data-set': () => trump() === null ? undefined : 'true'
                                },
                                Show({
                                    get when() { return trump(); },
                                    fallback: () => Icon({ name: 'crest-crown', get size() { return 20; }, class: 'text-gold' }),
                                    children: (suit) => Icon({
                                        get name() { return SUIT_ICON[suit()]; },
                                        get size() { return 20; },
                                        get class()
                                        {
                                            return RED_SUITS.includes(suit()) ? 'text-danger-fill' : 'text-bright-ink';
                                        }
                                    })
                                })
                            ),
                            Show({
                                get when() { return token(); },
                                children: (call) => h('span',
                                    {
                                        class: 'hokm-token',
                                        'data-theme': 'dark',
                                        'aria-hidden': 'true',
                                        'data-suit': () => call().suit
                                    },
                                    Icon({
                                        get name() { return SUIT_ICON[call().suit]; },
                                        get size() { return 20; },
                                        get class()
                                        {
                                            return RED_SUITS.includes(call().suit)
                                                ? 'text-danger-fill'
                                                : 'text-bright-ink';
                                        }
                                    })
                                )
                            }),
                            h('div', { class: 'hokm-felt-info', 'aria-hidden': 'true' },
                                h('span', { class: 'hokm-chip' },
                                    Show({
                                        get when() { return trump(); },
                                        fallback: () => Icon({
                                            name: 'crest-crown',
                                            get size() { return 12; },
                                            class: 'shrink-0 text-gold'
                                        }),
                                        children: (suit) => h('span',
                                            {
                                                class: 'flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-text'
                                            },
                                            Icon({
                                                get name() { return SUIT_ICON[suit()]; },
                                                get size() { return 12; },
                                                get class()
                                                {
                                                    return RED_SUITS.includes(suit())
                                                        ? 'text-danger-fill'
                                                        : 'text-bright-ink';
                                                }
                                            })
                                        )
                                    }),
                                    h('span', {}, () => locale.t('hokm.round', { n: locale.n(felt().round) }))
                                ),
                                h('span', { class: 'hokm-chip' },
                                    For({
                                        get each() { return sides(); },
                                        key: (side) => side.index,
                                        children: (side) => h('span', { class: 'flex items-center gap-1' },
                                            h('span',
                                                {
                                                    class: () => [
                                                        'h-2 w-2 rounded-full bg-current',
                                                        SIDE_TONE[side().index % SIDE_TONE.length]
                                                    ].join(' ')
                                                }
                                            ),
                                            h('span', { class: 'tally font-bold text-white' },
                                                () => locale.n(side().points)
                                            )
                                        )
                                    }),
                                    h('span', { class: 'tally text-white/60' }, '/', () => locale.n(view()!.target))
                                )
                            ),
                            For({
                                get each() { return seated(); },
                                key: (seat) => seat,
                                children: (seat) => h('div',
                                    {
                                        class: 'hokm-seat',
                                        'data-side': () => plateAt()(seat()).side,
                                        'data-seat': () => seat(),
                                        'data-backs': () => backsAt(seat()) ?? undefined
                                    },
                                    HokmSeat({
                                        get side() { return plateAt()(seat()).side; },
                                        get who() { return whoAt()(seat()); },
                                        get ai() { return game().players.find((player) => player.seat === seat())?.ai; },
                                        get look() { return lookAt(seat()); },
                                        get name() { return nameOf()(seat()); },
                                        get turn() { return seat() === turnAt(); },
                                        get yours() { return seat() === mine(); },
                                        get remainingMs() { return game().remainingMs; },
                                        get turnMs() { return props.turnMs; },
                                        get out() { return plateAt()(seat()).row.out; },
                                        get team() { return teamOf(plateAt()(seat()).row); },
                                        get tag() { return tagOf()(seat())?.text; },
                                        get tone() { return tagOf()(seat())?.tone; },
                                        get bubble() { return props.speech?.[whoAt()(seat())]; },
                                        get mark() { return plateAt()(seat()).mark; },
                                        get colour() { return plateAt()(seat()).row.side; },
                                        get tricks() { return plateAt()(seat()).row.tricks; },
                                        get held() { return plateAt()(seat()).row.held; },
                                        get backs() { return plateAt()(seat()).backs; }
                                    })
                                )
                            }),
                            Show({
                                get when() { return decked(); },
                                children: () => h('span',
                                    {
                                        class: 'hokm-deck',
                                        'aria-hidden': 'true',
                                        'data-ghost': () => ghost() ? 'true' : undefined,
                                        style: () =>
                                        {
                                            const deckReachNow = deckReach();
                                            return `--dx: ${ deckReachNow[0] }; --dy: ${ deckReachNow[1] }`;
                                        }
                                    },
                                    h('span', { class: 'card-back', style: '--i: 0' }),
                                    h('span', { class: 'card-back', style: '--i: 1' }),
                                    h('span', { class: 'card-back', style: '--i: 2' })
                                )
                            }),
                            Show({
                                get when() { return piled(); },
                                children: () => h('div',
                                    {
                                        class: 'hokm-stock',
                                        'data-live': () => stockLive() ? 'true' : undefined,
                                        'data-ghost': () => ghost() ? 'true' : undefined
                                    },
                                    h('span', { class: 'hokm-stock-pile', 'aria-hidden': 'true' },
                                        For({
                                            get each() { return stockBacks(); },
                                            key: (back) => back,
                                            children: (back) => h('span', { class: 'card-back', style: () => `--i: ${ back() }` })
                                        })
                                    ),
                                    h('span',
                                        {
                                            class: 'hokm-chip hokm-stock-count',
                                            'aria-hidden': 'true',
                                            'data-idle': () => counted() ? undefined : 'true'
                                        },
                                        h('span', { class: 'tally' }, () => locale.n(stockLeft() ?? 0))
                                    ),
                                    Show({
                                        get when() { return discarding(); },
                                        children: () => h('span',
                                            {
                                                class: 'hokm-stock-due',
                                                'aria-hidden': 'true',
                                                'data-full': () => putting() ? 'true' : undefined
                                            },
                                            h('span', { class: 'tally' },
                                                () => locale.n(picks().length),
                                                '/',
                                                () => locale.n(due())
                                            )
                                        )
                                    }),
                                    Show({
                                        get when() { return stockLive(); },
                                        children: () => h('button',
                                            {
                                                type: 'button',
                                                class: 'hokm-stock-press',
                                                'aria-label': () => drawing()
                                                    ? locale.t('hokm.draw.next')
                                                    : locale.t('hokm.discard.put', { count: locale.n(due()) }),
                                                disabled: () => board.busy(),
                                                onClick: pressStock
                                            }
                                        )
                                    })
                                )
                            }),
                            Show({
                                get when() { return piled(); },
                                children: () => h('span', { class: 'contents', 'aria-hidden': 'true' },
                                    h('span', { class: 'hokm-lift' }),
                                    h('span', { class: 'hokm-down' })
                                )
                            }),
                            Show({
                                get when() { return choosing(); },
                                children: () => h('div', { class: 'hokm-choose', dir: () => locale.dir() },
                                    h('p', { class: 'hokm-choose-title' }, () => locale.t('hokm.trump.choose')),
                                    h('ul', { class: 'hokm-choose-suits' },
                                        For({
                                            get each() { return [...SUITS]; },
                                            key: (suit) => suit,
                                            children: (suit) => h('li', { class: 'flex min-w-0' },
                                                h('button',
                                                    {
                                                        type: 'button',
                                                        class: 'flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-tile border border-white/15 bg-void/85 px-2 text-ui-sm font-semibold text-text shadow-2 transition hover:border-accent hover:bg-lifted disabled:cursor-not-allowed disabled:opacity-50',
                                                        disabled: () => board.busy(),
                                                        onClick: (event: MouseEvent) => void callTrump(suit(), event)
                                                    },
                                                    h('span',
                                                        {
                                                            class: 'hokm-choose-suit flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-text',
                                                            'data-suit': () => suit()
                                                        },
                                                        Icon({
                                                            get name() { return SUIT_ICON[suit()]; },
                                                            get size() { return 16; },
                                                            get class()
                                                            {
                                                                return RED_SUITS.includes(suit())
                                                                    ? 'text-danger-fill'
                                                                    : 'text-bright-ink';
                                                            }
                                                        })
                                                    ),
                                                    h('span', { class: 'hokm-choose-name truncate' },
                                                        () => locale.t(`hokm.suit.${ suit() }` as never)
                                                    )
                                                )
                                            )
                                        })
                                    )
                                )
                            }),
                            Show({
                                get when() { return offered(); },
                                children: (drawn) => h('button',
                                    {
                                        type: 'button',
                                        class: 'hokm-offer',
                                        'aria-label': () => locale.t('hokm.draw.keep', { card: cardSays(drawn().card) }),
                                        disabled: () => board.busy() || !drawing(),
                                        onClick: (event: MouseEvent) => void draw('keep', event.detail === 0)
                                    },
                                    CardFace({ get card() { return drawn().card; } })
                                )
                            }),
                            Show({
                                get when() { return glimpsed(); },
                                children: (seen) => h('span', { class: 'hokm-glimpse', 'aria-hidden': 'true' },
                                    CardFace({ get card() { return seen().card; } })
                                )
                            }),
                            Show({
                                get when() { return chosen() !== null && !carrying(); },
                                children: () => h('span',
                                    {
                                        class: 'hokm-imprint',
                                        'data-hand-face': '',
                                        'aria-hidden': 'true',
                                        'data-faces': () => facesAt(mine()) ?? undefined
                                    },
                                    CardFace({ get card() { return chosen()!; } })
                                )
                            }),
                            For({
                                get each() { return laid().cards; },
                                key: (one) => one.card,
                                children: (one) => h('div',
                                    {
                                        class: 'hokm-trick',
                                        'aria-hidden': 'true',
                                        'data-card': () => one().card,
                                        'data-hand-face': () => one().seat === mine() ? 'true' : undefined,
                                        'data-faces': () => facesAt(one().seat) ?? undefined,
                                        'data-landing': () => landing().includes(one().card) ? 'true' : undefined,
                                        'data-took': () => one().seat === laid().took ? 'true' : 'false',
                                        style: () =>
                                        {
                                            const oneNow = one();
                                            return `--dx: ${ REACH[oneNow.side][0] }; --dy: ${ REACH[oneNow.side][1] }; --tilt: ${ tiltOf(oneNow.card) }deg`;
                                        }
                                    },
                                    CardFace({ get card() { return one().card; } })
                                )
                            }),
                            Show({
                                get when() { return last(); },
                                children: (taken) => h('div', { class: 'hokm-last-tile', 'aria-hidden': 'true' },
                                    h('span', { class: 'hokm-last-title' }, () => locale.t('hokm.lastTrick')),
                                    h('ul', { class: 'hokm-last' },
                                        For({
                                            get each() { return taken().cards; },
                                            key: (card) => card,
                                            children: (card) => h('li', {}, CardFace({ get card() { return card(); } }))
                                        })
                                    )
                                )
                            }),
                            Show({
                                get when() { return banner(); },
                                children: (called) => h('div',
                                    {
                                        class: 'hokm-banner',
                                        'aria-hidden': 'true',
                                        'data-kot': () => called().kot ? 'true' : 'false',
                                        'data-ours': () => called().ours ? 'true' : 'false',
                                        dir: () => locale.dir()
                                    },
                                    Show({
                                        get when() { return called().kot; },
                                        fallback: () => h('span', { class: 'tally' },
                                            '+',
                                            () => locale.n(called().points)
                                        ),
                                        children: () => h('span', {}, () => locale.t('hokm.kot'))
                                    })
                                )
                            }),
                            h('ul', { class: 'sr-only' },
                                For({
                                    get each() { return laid().cards; },
                                    key: (one) => one.card,
                                    children: (one) => h('li', {},
                                        () =>
                                        {
                                            const oneNow = one();
                                            return locale.t(
                                                'hokm.played',
                                                { name: nameOf()(oneNow.seat), card: cardSays(oneNow.card) }
                                            );
                                        }
                                    )
                                })
                            ),
                            h('aside', { class: 'hokm-side sr-only', 'aria-label': () => locale.t('hokm.summary') },
                                h('section', {},
                                    h('h3', {}, () => locale.t('hokm.trump')),
                                    h('p', {},
                                        () =>
                                        {
                                            const trumpNow = trump();
                                            return trumpNow === null
                                                ? locale.t('hokm.trump.none')
                                                : locale.t(`hokm.suit.${ trumpNow }` as never);
                                        }
                                    ),
                                    h('p', {},
                                        () =>
                                        {
                                            const feltNow = felt();
                                            return feltNow.hakem === mine()
                                                ? locale.t('hokm.hakem.you')
                                                : locale.t('hokm.hakem', { name: nameOf()(feltNow.hakem) });
                                        }
                                    ),
                                    Show({
                                        get when() { return stocked(); },
                                        children: () => h('p', {}, () => locale.plural('hokm.stock', stockLeft() ?? 0))
                                    })
                                ),
                                h('section', {},
                                    h('h3', {}, () => locale.t('hokm.score')),
                                    h('p', {}, () => locale.t('hokm.round', { n: locale.n(felt().round) })),
                                    Show({
                                        get when() { return needed() !== undefined; },
                                        fallback: () => h('p', {}, () => locale.t('hokm.needed.triple')),
                                        children: () => h('p', {},
                                            () => locale.n(needed()!),
                                            ' ',
                                            () => locale.plural('hokm.needed', needed()!)
                                        )
                                    }),
                                    h('dl', {},
                                        For({
                                            get each() { return sides(); },
                                            key: (side) => side.index,
                                            children: (side) => h('div', {},
                                                h('dt', {}, () => side().names),
                                                h('dd', {},
                                                    h('span', {},
                                                        () => locale.t(
                                                            'hokm.points',
                                                            {
                                                                points: locale.n(side().points),
                                                                target: locale.n(view()!.target)
                                                            }
                                                        )
                                                    ),
                                                    h('span', {}, () => locale.plural('hokm.tricks', side().tricks))
                                                )
                                            )
                                        })
                                    )
                                ),
                                h('section', {},
                                    h('h3', {}, () => locale.t('hokm.lastTrick')),
                                    h('p', {},
                                        () =>
                                        {
                                            const lastNow = last();
                                            return lastNow === null
                                                ? locale.t('hokm.lastTrick.none')
                                                : locale.t('hokm.table.took', { name: nameOf()(lastNow.seat) });
                                        }
                                    )
                                )
                            )
                        )
                    )
                }),
                Show({
                    get when() { return footed(); },
                    children: () => h('div',
                        {
                            class: 'table-hand hokm-foot',
                            'data-touch': () => device.coarse() ? 'true' : undefined,
                            'data-tools': () => mine() !== undefined ? 'true' : undefined
                        },
                        h('section', { class: 'table-bar hokm-rail' },
                            h('p', { class: 'sr-only', 'aria-live': 'polite' }, () => says()),
                            Show({
                                get when() { return following(); },
                                children: () => h('p', { class: 'sr-only' }, () => locale.t('hokm.follow'))
                            }),
                            Show({
                                get when() { return glimpsed(); },
                                children: (seen) => h('p', { class: 'sr-only' },
                                    () => locale.t('hokm.draw.glimpse', { card: cardSays(seen().card) })
                                )
                            }),
                            Show({
                                get when()
                                {
                                    return myTurn() && (blocked() || chosen() !== null || (device.coarse() && legal().size > 0));
                                },
                                children: () => h('span', { class: 'hokm-hand-hint', role: 'status', dir: () => locale.dir() },
                                    () => locale.t(
                                        blocked()
                                            ? 'hokm.follow'
                                            : chosen() !== null ? 'helpers.hokm.tapAgain' : 'helpers.hokm.touchPick'
                                    )
                                )
                            }),
                            h('span', { class: 'hokm-rail-end' },
                                Show({
                                    get when() { return sortable(); },
                                    children: () => IconButton({
                                        icon: 'sort',
                                        get label() { return locale.t('hokm.sort'); },
                                        variant: 'secondary',
                                        get pressed() { return sorted(); },
                                        class: 'hokm-sort',
                                        get onClick() { return resort; }
                                    })
                                }),
                                h('span', { class: 'hokm-chip hokm-bar-trump', 'aria-hidden': 'true' },
                                    Show({
                                        get when() { return trump(); },
                                        fallback: () => Icon({
                                            name: 'crest-crown',
                                            get size() { return 12; },
                                            class: 'shrink-0 text-gold'
                                        }),
                                        children: (suit) => h('span',
                                            {
                                                class: 'flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-text'
                                            },
                                            Icon({
                                                get name() { return SUIT_ICON[suit()]; },
                                                get size() { return 12; },
                                                get class()
                                                {
                                                    return RED_SUITS.includes(suit())
                                                        ? 'text-danger-fill'
                                                        : 'text-bright-ink';
                                                }
                                            })
                                        )
                                    })
                                )
                            ),
                            h('span', { class: 'hokm-rail-end' },
                                h('span', { class: 'hokm-chip hokm-bar-score', 'aria-hidden': 'true' },
                                    For({
                                        get each() { return sides(); },
                                        key: (side) => side.index,
                                        children: (side) => h('span', { class: 'flex items-center gap-1' },
                                            h('span',
                                                {
                                                    class: () => [
                                                        'h-2 w-2 rounded-full bg-current',
                                                        SIDE_TONE[side().index % SIDE_TONE.length]
                                                    ].join(' ')
                                                }
                                            ),
                                            h('span', { class: 'tally font-bold text-white' },
                                                () => locale.n(side().points)
                                            )
                                        )
                                    })
                                )
                            )
                        ),
                        Show({
                            get when() { return handed(); },
                            children: () => h('div',
                                {
                                    class: 'hokm-hands',
                                    'data-hand-face': '',
                                    'data-sliding': () => sliding() ? 'true' : undefined,
                                    'data-faces': () => facesAt(mine()) ?? undefined,
                                    style: () => `--rows: ${ roomy() }; --across: ${ rows()[0]?.length || 1 }`
                                },
                                For({
                                    get each() { return rows(); },
                                    key: (_, index) => index,
                                    children: (row) => h('ul',
                                        {
                                            class: 'hokm-hand',
                                            style: () => `--n: ${ row().length }`,
                                            'aria-label': () => locale.t('hokm.hand')
                                        },
                                        For({
                                            get each() { return row(); },
                                            key: (card) => card,
                                            children: (card, index) => h('li',
                                                {
                                                    style: () => fan(index(), row().length),
                                                    'data-dealt': () => current() && unseen().has(card())
                                                        ? 'false'
                                                        : undefined,
                                                    'data-back': () => homing() === card() ? 'true' : undefined
                                                },
                                                h('button',
                                                    {
                                                        type: 'button',
                                                        class: 'card-hold',
                                                        'data-card': () => card(),
                                                        'data-legal': () => discarding()
                                                            ? 'true'
                                                            : myTurn()
                                                                ? hints().hintMoves
                                                                    ? legal().has(card()) ? 'true' : 'false'
                                                                    : 'hidden'
                                                                : 'idle',
                                                        'data-picked': () =>
                                                        {
                                                            const cardNow = card();
                                                            return chosen() === cardNow || picks().includes(cardNow) || lifted()?.card === cardNow
                                                                ? 'true'
                                                                : undefined;
                                                        },
                                                        'data-go': () => chosen() === card() ? 'true' : undefined,
                                                        tabindex: () => stop() === card() ? 0 : -1,
                                                        'aria-disabled': () => board.busy() || (!discarding() && !legal().has(card()))
                                                            ? 'true'
                                                            : undefined,
                                                        'aria-label': () =>
                                                        {
                                                            const cardNow = card();
                                                            return discarding() ? cardSays(cardNow) : cardLabel(cardNow);
                                                        },
                                                        'aria-pressed': () =>
                                                        {
                                                            const cardNow = card();
                                                            return discarding()
                                                                ? picks().includes(cardNow)
                                                                : device.coarse() ? chosen() === cardNow : undefined;
                                                        },
                                                        onFocus: () => setKept.set(card()),
                                                        onKeydown: (event: KeyboardEvent) => walk(event, card()),
                                                        onPointerdown: (event: PointerEvent) => hold(event, card()),
                                                        onPointermove: moved,
                                                        onPointerleave: unlean,
                                                        onPointerup: letGo,
                                                        onPointercancel: letGo,
                                                        onLostpointercapture: letGo,
                                                        onClick: (event: MouseEvent) => press(event, card())
                                                    },
                                                    CardFace({ get card() { return card(); } })
                                                )
                                            )
                                        })
                                    )
                                })
                            )
                        })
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
            }),
            h('div',
                {
                    class: 'board-flight',
                    'aria-hidden': 'true',
                    inert: true,
                    ref: (element: HTMLDivElement) => layer = element
                }
            )
        );
    });
}
