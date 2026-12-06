import { batch, untrack, createSignal, createMemo, createEffect, onMount, h, Show, For, componentScope } from 'azerothjs';

import CardFace from './card-face.component.ts';
import PokerSeat from './poker-seat.component.ts';
import TableResult, { RESULT_OUT, RESULT_WAIT } from './table-result.component.ts';
import { missesOf, plateTag, withMisses, type PlateTag } from './plate-tag.ts';
import Button from '../../../shared/ui/button.ts';
import IconButton from '../../../shared/ui/icon-button.ts';
import Slider from '../../../shared/ui/slider.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import { FACE_KEY, rankOf, suitOf } from '../data/cards.ts';
import { seatBets, type Box } from '../../../engine/core/chip-spot.ts';
import { aroundStadium, type Spot } from '../../../engine/poker/poker-seats.ts';
import { pokerOf } from '../../../engine/core/match.ts';
import { cardsOf as worn, dressCards, lean, playAt, unlean } from '../../../engine/looks/cards.ts';
import { celebrationOf, cheerAt } from '../../../engine/looks/celebrations.ts';
import { enterAt, entranceOf } from '../../../engine/looks/entrances.ts';
import { heardAt, wornOf } from '../../../engine/looks/table.ts';
import { handOf, priceOf, type PokerVerb } from '../../../engine/poker/helpers/poker.ts';
import { EASE, centreOf, rectIn, type Rect } from '../../../engine/core/motion.ts';
import { PAUSES } from '../../../../../backend/src/contract.ts';
import { BETWEEN_CAP, BOARD_GAP, BOARD_OUT, CARD_FLY, CARD_GAP, CARD_RISE, CHIP_FLY, COLLECT, DEAL_LEAD, DISC_GAP, GATHER, GATHER_GAP, KNOCK, MUCK, MUCK_GAP, POT_FLY, POT_GAP, POT_SPAN, PUCK, RACK, TURN, WIN_AFTER, collectGap, dealGap, heldBefore, slides, spanOf, tabling } from '../../../engine/poker/poker-beats.ts';
import { EMPTY, HISTORY, STILL, before, dealOrder, dealing, drawnOf, feltOf, flying, inHand, landed, latest, sameAs, sharesOf, staged, swept, through, turned, turning, unturned, winnersOf, type Air, type Felt, type Paid, type Tabled, type Told } from '../../../engine/poker/poker-felt.ts';
import { createSound, endCue, type SoundHandle } from '../../../engine/core/sound.ts';
import { cardAt, cardNode, stackNode, turnNode } from '../../../engine/core/stage/cards.ts';
import { discsFor, pour } from '../../../engine/core/stage/chips.ts';
import { launch, turn, type Launch } from '../../../engine/core/stage/flight.ts';
import type { Ctx } from '../../../engine/core/stage/director.ts';
import type { Act } from '../../../engine/core/stage/feed.ts';
import { createPresenter, type Presenter, type Sight, type Table } from '../../../engine/core/stage/presenter.ts';
import { createStage } from '../../../engine/core/stage/stage.ts';
import { lazyVfx } from '../../../engine/core/vfx/lazy.ts';
import { useBoard, type EventBatch } from '../stores/match.store.ts';
import { useDevice } from '../../../shared/stores/device.store.ts';
import { useSettings } from '../../account/stores/settings.store.ts';
import { haptic } from '../../../shared/lib/haptics.ts';
import { runtime } from '../../../shared/lib/runtime.ts';
import { turnChime } from './table-cues.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import type { MatchView } from '../../../shared/api/api.ts';
import type { Staked } from './boards.ts';

const BOARD_SLOTS = [0, 1, 2, 3, 4];

const POCKETS = [0, 1];

const HOLE = 2;

const DECK = 0.7;

const CHIP_GAP = 4;

const ROUND = 1;

const PUCK_IN = 0.15;

const RACK_OUT = 1.5;

const NO_CARDS: readonly number[] = [];

const UNSEATED = {
    row: { seat: -1, stack: 0, bet: 0, folded: false, allIn: false, out: true },
    x: 50,
    y: 50,
    ux: 0,
    uy: 0,
    lies: 'flat' as Spot['lies'],
    live: false,
    tag: null as PlateTag | null
};

interface Shown
{
    card: number;
    box: Rect;
    tilt?: number;
    seat?: number;
}

interface Lying
{
    faces: readonly Shown[];
    held: readonly Shown[];
    piles: readonly { box: Rect; seat: number }[];
}

export default function PokerBoard(props: { match: MatchView; events: EventBatch; stake?: Staked; speech?: Record<string, string>; turnMs?: number; onPresenting?: (busy: boolean) => void; onResult?: (id: string) => void })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const board = useBoard();
        const device = useDevice();
        const people = usePeople();
        const [amount, setAmount] = createSignal(0);
        const [wager, setWager] = createSignal<'raise' | 'call' | null>(null);
        let opener: HTMLElement | null = null;
        let lastPointer = '';
        const [shown, setShown] = createSignal<Felt | null>(null);
        const [arriving, setArriving] = createSignal<readonly number[]>(STILL.cards);
        const [lifted, setLifted] = createSignal(false);
        const [presenting, setPresenting] = createSignal(false);
        const [missed, setMissed] = createSignal(untrack(() => missesOf(props.match.players)));
        const game = createMemo(() => props.match);
        const view = createMemo(() => pokerOf(game()));
        const over = createMemo(() => game().finishedAt !== undefined);
        const result = createMemo(() => over() && !presenting());
        const mine = createMemo(() => game().mine);
        const viewer = createMemo(() => mine() ?? 0);
        const felt = createMemo(() =>
        {
            const viewNow = view();
            return shown() ?? (viewNow === null ? EMPTY : feltOf(viewNow, mine() ?? null));
        });
        const count = createMemo(() => view()?.seats.length ?? game().seats);
        const whoAt = createMemo(() => (seat: number) => game().players.find((one) => one.seat === seat)?.who ?? '');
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
        const chips = createMemo(() => (value: number) => locale.n(value));
        const myTurn = createMemo(() =>
        {
            const viewNow = view();
            const mineNow = mine();
            return viewNow !== null && !over() && mineNow !== undefined && viewNow.turn === mineNow;
        });
        const between = createMemo(() => { const viewNow = view(); const mineNow = mine(); const feltNow = felt(); return viewNow !== null && !over() && mineNow !== undefined
            && (feltNow.hand !== viewNow.hand || (arriving()[mineNow] ?? 0) > 0 || feltNow.board.length < viewNow.board.length); });
        const waiting = createMemo(() => between() && !lifted());
        const acting = createMemo(() => myTurn() && !waiting());
        const settings = useSettings();

        let sound: SoundHandle | null = null;

        const chime = turnChime(() => sound);

        // A hidden page plays nothing until it is seen, so there the turn is rung as the server says it.
        createEffect(() => {
            const told = acting() && props.match.mine !== undefined;
            const shown = told && felt().turn === mine();
            const at = game().rev;

            untrack(() => chime(typeof document !== 'undefined' && document.visibilityState === 'hidden' ? told : shown, at));
        });
        let uncap: () => void = () => undefined;
        let presenter: Presenter<Told> | null = null;
        let resultStands = false;

        const hurry = () =>
        {
            if (untrack(() => acting() && between()))
            {
                presenter?.act(() => undefined);
            }
        };

        const asked = () =>
        {
            setLifted.set(true);
            hurry();
        };
        createEffect(() => {
            const behind = between();

            untrack(() =>
            {
                uncap();
                setLifted.set(false);
                uncap = behind ? runtime().clock.after(BETWEEN_CAP, asked) : () => undefined;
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
        let root: HTMLElement | null = null;
        let layer: HTMLElement | null = null;
        let bursts: HTMLElement | null = null;
        let effects: ReturnType<typeof lazyVfx> | null = null;
        let held: Felt = EMPTY;
        let air: Air = STILL;
        const [coming, setComing] = createSignal<readonly number[]>(STILL.bets);
        const [ratio, setRatio] = createSignal(ROUND);
        let laying = 0;

        const feltNode = () => root?.querySelector<HTMLElement>('.poker-table') ?? null;

        const shape = () =>
        {
            const box = feltNode()?.getBoundingClientRect();
            const lying = box !== undefined && box.width > 0 && box.height > 0 ? Math.round((box.width / box.height) * 100) / 100 : null;

            if (lying === null || lying === untrack(() => ratio()))
            {
                return false;
            }

            setRatio.set(lying);

            return true;
        };

        const seatChips = () =>
        {
            laying = 0;

            const cloth = feltNode();

            if (cloth === null)
            {
                return;
            }

            if (shape())
            {
                reseat();
                return;
            }

            const table = cloth.getBoundingClientRect();
            const solid = (element: Element | null): Box[] =>
            {
                const box = element?.getBoundingClientRect();

                return box !== undefined && box.width > 0 && box.height > 0 ? [box] : [];
            };
            const reach = (element: Element): Box[] =>
            {
                const halo = getComputedStyle(element, '::before');
                const out = (side: string) => Math.max(0, -(parseFloat(side) || 0));

                return solid(element).map((box) => ({ left: box.left - out(halo.left), top: box.top - out(halo.top), right: box.right + out(halo.right), bottom: box.bottom + out(halo.bottom) }));
            };
            const joined = (boxes: readonly Box[]): Box => ({
                left: Math.min(...boxes.map((box) => box.left)),
                top: Math.min(...boxes.map((box) => box.top)),
                right: Math.max(...boxes.map((box) => box.right)),
                bottom: Math.max(...boxes.map((box) => box.bottom))
            });
            const atSeat = (seat: Element) => untrack(() => plateAt(Number(seat.getAttribute('data-seat'))));
            const puck = cloth.querySelector<HTMLElement>('.poker-puck');
            const dealer = puck === null ? null : cloth.querySelector(`.poker-seat[data-seat="${ puck.dataset.seat ?? '' }"]`);
            const [plate] = solid(dealer);

            if (puck !== null && dealer !== null && plate !== undefined)
            {
                const [face] = [...solid(dealer.querySelector('.table-plate-avatar')), plate];
                const size = puck.offsetWidth;
                const within = (wanted: number, from: number, to: number) => Math.min(Math.max(wanted, from), to - size);
                const inset = (face.bottom - face.top) * PUCK_IN;
                const across = within(face.right - inset - size / 2, plate.left, plate.right);
                const down = within((atSeat(dealer).y < 50 ? face.bottom - inset : face.top + inset) - size / 2, plate.top, plate.bottom);

                puck.style.translate = `${ (across - table.left).toFixed(1) }px ${ (down - table.top).toFixed(1) }px`;
                puck.dataset.placed = 'true';
            }

            const middle = [...cloth.querySelectorAll('.poker-centre > *, .poker-last > summary')].flatMap(reach);
            const touches = (one: Box, two: Box) => one.left < two.right - ROUND && two.left < one.right - ROUND && one.top < two.bottom - ROUND && two.top < one.bottom - ROUND;

            for (const backs of cloth.querySelectorAll<HTMLElement>('.poker-seat > .poker-backs:not(.poker-shown)'))
            {
                delete backs.dataset.crowded;

                const [box] = solid(backs);

                if (box !== undefined && middle.some((one) => touches(box, one)))
                {
                    backs.dataset.crowded = 'true';
                }
            }

            for (const hand of cloth.querySelectorAll<HTMLElement>('.poker-seat > .poker-shown'))
            {
                delete hand.dataset.tight;

                const [box] = solid(hand);
                const others = [...cloth.querySelectorAll('.table-plate, .poker-backs')].filter((one) => hand.parentElement?.contains(one) !== true).flatMap(solid);
                const beyond = box !== undefined && (box.left < table.left || box.top < table.top || box.right > table.right || box.bottom > table.bottom);

                if (box !== undefined && (beyond || [...others, ...middle].some((one) => touches(box, one))))
                {
                    hand.dataset.tight = 'true';
                }
            }

            const chips = [...cloth.querySelectorAll<HTMLElement>('.poker-seat > .poker-bet, .poker-seat > .poker-named')];
            const spots = seatBets(
                chips.map((chip) =>
                {
                    const seat = chip.parentElement!;
                    const { ux, uy } = atSeat(seat);
                    const cards = solid(seat.querySelector('.poker-backs'));

                    return {
                        plate: joined([seat.getBoundingClientRect(), ...cards]),
                        width: chip.offsetWidth,
                        height: chip.offsetHeight,
                        toward: { x: ux, y: uy },
                        lead: cards[0]
                    };
                }),
                table,
                [...cloth.querySelectorAll('.table-plate, .poker-backs')].flatMap(solid),
                middle,
                CHIP_GAP
            );

            chips.forEach((chip, index) =>
            {
                const spot = spots[index];

                chip.dataset.placed = 'true';

                if (spot === null)
                {
                    chip.style.removeProperty('left');
                    chip.style.removeProperty('top');
                    chip.style.removeProperty('translate');
                    return;
                }

                const from = chip.parentElement!.getBoundingClientRect();

                chip.style.left = `${ (spot.left - from.left).toFixed(1) }px`;
                chip.style.top = `${ (spot.top - from.top).toFixed(1) }px`;
                chip.style.translate = 'none';
            });
        };

        const reseat = () =>
        {
            if (laying === 0 && typeof requestAnimationFrame !== 'undefined')
            {
                laying = requestAnimationFrame(seatChips);
            }
        };

        const resized = () =>
        {
            shape();
            reseat();
        };

        const sightNow = (): Sight<Felt> | null => { const viewNow = view(); const gameNow = game(); const mineNow = mine(); return viewNow === null ? null : {
            id: gameNow.id, rev: gameNow.rev, seat: mineNow ?? null, view: feltOf(viewNow, mineNow ?? null)
        }; };

        const show = () => batch(() =>
        {
            setShown.set(drawnOf(held, air));
            setComing.set(air.bets);
            setArriving.set(air.cards);
        });

        const level = (sight: Sight<Felt>) => sameAs(held, sight.view) && held.turn === sight.view.turn;

        const reset = (sight: Sight<Felt>) =>
        {
            layer?.replaceChildren();
            air = STILL;
            held = sameAs(held, sight.view) ? (level(sight) ? held : { ...held, turn: sight.view.turn }) : sight.view;
            show();
        };

        const find = (selector: string) => root?.querySelector<HTMLElement>(selector) ?? null;

        const boxOf = (element: Element | null) =>
        {
            const box = layer === null || element === null ? null : rectIn(layer, element);

            return box !== null && box.width > 0 && box.height > 0 ? box : null;
        };

        const plateOf = (seat: number) => find(`.poker-seat[data-seat="${ seat }"] .table-plate`);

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

        const facesAt = (seat: number | undefined) => (seat === undefined ? null : worn(lookAt(seat)).faces);

        const backsAt = (seat: number) => worn(lookAt(seat)).backs;

        /** The winner's celebration in its look, risen from their seat at the table, with its voice. */
        const cheer = (seat: number | undefined) =>
        {
            const won = seat === undefined ? null : celebrationOf(lookAt(seat));

            if (won === null)
            {
                return;
            }

            sound?.play(`${ won }.victory`);

            const chair = find(`.poker-seat[data-seat="${ seat }"]`);

            if (bursts === null || chair === null)
            {
                return;
            }

            const place = rectIn(bursts, chair);
            const { steps, at, tune } = cheerAt(won, { x: place.x + place.width / 2, y: place.y + place.height / 2 }, place.width);

            effects?.play((vfx) => vfx.signature(steps, at, tune));
        };

        /** Each seat's entrance in the look of its felt, risen from its chair as the game opens, with its voice. */
        const enter = () =>
        {
            for (const player of untrack(() => game().players))
            {
                const entrance = entranceOf('poker', player.look);
                const chair = find(`.poker-seat[data-seat="${ player.seat }"]`);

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

        /** The collection of the mat in front of a seat, or null for Classic. */
        const matAt = (seat: number) => wornOf('felt', lookAt(seat)?.felt);

        /** The collection a seat's chips are in, or null for Classic. */
        const chipsAt = (seat: number) => wornOf('chips', lookAt(seat)?.chips);

        /** A card in flight, in the look of whoever it belongs to; none for the house's board and deck. */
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

            return dressCards(node, lookAt(seat));
        };

        /** Where a card in its owner's look is laid face up, that look's voice and its signature; the card's box is the flights' own. */
        const sparkAt = (seat: number, card: Rect) =>
        {
            const faces = facesAt(seat);

            if (faces === null)
            {
                return;
            }

            sound?.play(`${ faces }.card`);

            if (bursts === null || layer === null)
            {
                return;
            }

            const felt = rectIn(layer, bursts);
            const { steps, at, tune } = playAt(faces, { ...card, x: card.x - felt.x, y: card.y - felt.y });

            effects?.play((vfx) => vfx.signature(steps, at, tune));
        };

        const leaning = (event: PointerEvent) =>
        {
            if (facesAt(mine()) !== null)
            {
                lean(event);
            }
        };

        const spotOf = (seat: number) => boxOf(find(`.poker-seat[data-seat="${ seat }"] > .poker-bet > .chip-stack`));

        const potSpot = () => boxOf(find('.poker-pot > .chip-stack'));

        const cardWide = () => boxOf(find('.poker-backs > .card-back'))?.width ?? (boxOf(find('.poker-slot'))?.width ?? 0) / 2;

        const puckSpot = () =>
        {
            const puck = find('.poker-puck');
            const cloth = boxOf(feltNode());
            const [x = NaN, y = NaN] = (puck?.style.translate ?? '').split(' ').map(parseFloat);

            return puck === null || cloth === null || puck.dataset.placed !== 'true' || !Number.isFinite(x) || !Number.isFinite(y)
                ? null
                : { x: cloth.x + x, y: cloth.y + y, width: puck.offsetWidth, height: puck.offsetHeight };
        };

        const deckSpot = () =>
        {
            const around = puckSpot() ?? boxOf(plateOf(held.button)) ?? boxOf(feltNode());
            const wide = cardWide();

            return around === null || wide <= 0 ? null : cardAt(around, wide * DECK);
        };

        const leave = (over: HTMLElement, clone: HTMLElement, from: Rect, to: Rect, shape: Launch, ctx: Ctx) =>
        {
            const flown = launch(ctx.stage, over, clone, from, to, shape).done;

            ctx.stage.animate(clone, [{ opacity: 0 }, { opacity: 1 }], { duration: CARD_RISE, quiet: 'skip' });

            return flown;
        };

        const pocketOf = (nth: number) => find(`.poker-pocket:nth-child(${ nth + 1 })`);

        const placeOf = (seat: number, nth: number) =>
        {
            const back = find(`.poker-seat[data-seat="${ seat }"] > .poker-backs > .card-back:nth-child(${ nth + 1 })`);
            const lying = seat === mine() ? boxOf(pocketOf(nth)) : boxOf(back);
            const plate = boxOf(plateOf(seat));
            const wide = cardWide();

            if (lying !== null)
            {
                return { to: lying, tilt: back === null ? 0 : parseFloat(getComputedStyle(back).rotate) || 0, rests: true };
            }

            return plate === null || wide <= 0 ? null : { to: cardAt(plate, wide), tilt: 0, rests: false };
        };

        const facesOf = (selector: string, cards: readonly number[], seat?: number) => cards.flatMap((card, at) =>
        {
            const box = boxOf(find(`${ selector }:nth-child(${ at + 1 })`));

            return box === null ? [] : [{ card, box, seat }];
        });

        const pileOf = (seat: number) =>
        {
            const plate = boxOf(plateOf(seat));
            const wide = cardWide();

            return boxOf(find(`.poker-seat[data-seat="${ seat }"] > .poker-backs`)) ?? (plate === null || wide <= 0 ? null : cardAt(plate, wide));
        };

        const pilesOf = (seats: readonly number[]) => seats.flatMap((seat) =>
        {
            const box = pileOf(seat);

            return box === null ? [] : [{ box, seat }];
        });

        const shownOf = (seat: number, cards: readonly number[]) => cards.flatMap((card, at) =>
        {
            const face = find(`.poker-seat[data-seat="${ seat }"] > .poker-shown > .poker-face:nth-child(${ at + 1 })`);
            const box = boxOf(face);

            return face === null || box === null ? [] : [{ card, box, tilt: parseFloat(getComputedStyle(face).rotate) || 0, seat }];
        });

        const openOf = (lain: Felt) => lain.tabled
            .filter((one) => one.seat !== mine())
            .map((one) => ({ seat: one.seat, faces: shownOf(one.seat, one.cards) }))
            .filter((one) => one.faces.length > 0);

        const cardsOf = (seat: number): Lying =>
        {
            const lain = drawnOf(held, air);

            if (seat === mine())
            {
                return { faces: [], held: facesOf('.poker-pocket', lain.hole, mine()), piles: [] };
            }

            const open = openOf(lain).find((one) => one.seat === seat);

            return open === undefined ? { faces: [], held: [], piles: pilesOf([seat]) } : { faces: open.faces, held: [], piles: [] };
        };

        const lyingNow = (): Lying =>
        {
            const lain = drawnOf(held, air);
            const open = openOf(lain);

            return {
                faces: [...facesOf('.poker-slot', lain.board), ...facesOf('.poker-pocket', lain.hole, mine()), ...open.flatMap((one) => one.faces)],
                held: [],
                piles: pilesOf(held.chairs.map((chair) => chair.seat).filter((seat) => seat !== mine() && inHand(held, seat) && !open.some((one) => one.seat === seat)))
            };
        };

        const discAt = (place: Rect, like: Rect): Rect =>
        {
            const middle = centreOf(place);

            return { x: middle.x - like.width / 2, y: middle.y - like.height / 2, width: like.width, height: like.height };
        };

        const stackAt = (felt: Felt, seat: number) => felt.chairs.find((chair) => chair.seat === seat)?.stack ?? 0;

        const lift = (seat: number, toBet: number, toStack: number) =>
        {
            air = flying(air, held.chairs.length, seat, toBet, toStack);
            show();
        };

        const pause = async (ms: number, ctx: Ctx) =>
        {
            await ctx.stage.wait(ms);

            return ctx.live();
        };

        const chipsIn = async (seat: number, next: Felt, heavy: boolean, ctx: Ctx) =>
        {
            const chips = stackAt(held, seat) - stackAt(next, seat);
            const from = boxOf(plateOf(seat));

            held = next;
            lift(seat, chips, 0);
            seatChips();

            const to = spotOf(seat);

            if (layer !== null && from !== null && to !== null && chips > 0)
            {
                await pour(ctx.stage, layer, from, to, { discs: discsFor(chips, held.blinds.big), duration: CHIP_FLY, gap: DISC_GAP, easing: EASE.fly, chips: chipsAt(seat) }).done;
            }

            if (ctx.live())
            {
                lift(seat, 0 - chips, 0);
                sound?.play(heavy ? 'chips-stack' : 'chip-lay');
            }
        };

        const chipsBack = async (seat: number, next: Felt, ctx: Ctx) =>
        {
            const chips = stackAt(next, seat) - stackAt(held, seat);
            const from = spotOf(seat) ?? potSpot();
            const plate = boxOf(plateOf(seat));

            held = next;
            lift(seat, 0, chips);

            if (layer !== null && from !== null && plate !== null && chips > 0)
            {
                await pour(ctx.stage, layer, from, discAt(plate, from), { discs: discsFor(chips, held.blinds.big), duration: CHIP_FLY, gap: DISC_GAP, easing: EASE.fly, chips: chipsAt(seat) }).done;
            }

            if (ctx.live())
            {
                lift(seat, 0, 0 - chips);
            }
        };

        const gather = async (ctx: Ctx) =>
        {
            const to = potSpot();
            const piles = held.chairs.filter((chair) => chair.bet > 0).map((chair) => ({ from: spotOf(chair.seat), discs: discsFor(chair.bet, held.blinds.big), chips: chipsAt(chair.seat) }));
            const over = layer;

            if (piles.length === 0)
            {
                return;
            }

            sound?.play('chips-gather');
            held = swept(held);
            show();

            if (over !== null && to !== null)
            {
                await Promise.all(piles.flatMap((pile, at) => (pile.from === null
                    ? []
                    : [pour(ctx.stage, over, pile.from, to, { discs: pile.discs, duration: GATHER, gap: DISC_GAP, easing: EASE.gather, delay: at * GATHER_GAP, chips: pile.chips }).done])));
            }
        };

        const knock = async (seat: number, ctx: Ctx) =>
        {
            const plate = plateOf(seat);

            sound?.play('knock');

            if (plate !== null)
            {
                await ctx.stage.animate(plate, [{ translate: '0 0' }, { translate: '0 0.2rem', offset: 0.35 }, { translate: '0 0' }], { duration: KNOCK, quiet: 'skip' }).done;
            }
        };

        const sweep = async (lying: Lying, length: number, gap: number, ctx: Ctx) =>
        {
            const deck = deckSpot();
            const over = layer;
            const wide = cardWide();

            if (over === null || deck === null)
            {
                return;
            }

            const away = (clone: HTMLElement, from: Rect, nth: number, tilt = 0) => launch(ctx.stage, over, clone, from, cardAt(deck, from.width), {
                duration: length,
                delay: nth * gap,
                easing: EASE.fly,
                fromRotate: tilt,
                toScale: deck.width / from.width,
                toOpacity: 0,
                fadeFrom: 0.6,
                quiet: 'skip'
            }).done;

            await Promise.all([
                ...lying.faces.map((one, at) => away(dressed(cardNode(one.card, one.box.width), one.seat), one.box, at, one.tilt)),
                ...lying.held.map((one, at) => turn(ctx.stage, over, dressed(turnNode(one.card, one.box.width), one.seat), one.box, one.box, { duration: TURN, easing: EASE.snap, down: true }).done
                    .then(() => away(dressed(cardNode(null, one.box.width), one.seat), one.box, at))),
                ...lying.piles.map((one, at) => away(dressed(stackNode(HOLE, wide), one.seat), cardAt(one.box, wide), lying.faces.length + at))
            ]);
        };

        const newHand = async (next: Felt, ctx: Ctx) =>
        {
            const lying = lyingNow();
            const puck = find('.poker-puck');
            const was = puck?.style.translate ?? '';

            sound?.play('card-shuffle', { gain: 0.6 });
            held = next;
            air = dealing(air, held);
            show();
            seatChips();

            const now = puck?.style.translate ?? '';

            if (puck !== null && was !== '' && now !== '' && was !== now)
            {
                ctx.stage.animate(puck, [{ translate: was }, { translate: now }], { duration: PUCK, easing: EASE.fly });
            }

            await sweep(lying, COLLECT, collectGap(lying.faces.length + lying.held.length + lying.piles.length), ctx);
        };

        const dealTo = (seat: number, nth: number, ctx: Ctx) =>
        {
            const from = deckSpot();
            const place = placeOf(seat, nth);
            const over = layer;
            const card = seat === mine() ? held.hole[nth] : undefined;
            const arrive = () =>
            {
                air = landed(air, seat);
                show();
            };

            if (over === null || from === null || place === null)
            {
                arrive();

                return Promise.resolve();
            }

            const rests = place.rests && (seat !== mine() || card !== undefined);
            const flown = leave(over, dressed(cardNode(null, place.to.width), seat), from, place.to, {
                duration: CARD_FLY,
                easing: EASE.fly,
                toRotate: place.tilt,
                toOpacity: rests ? 1 : 0,
                fadeFrom: rests ? undefined : 0.8,
                quiet: 'skip',
                landed: card === undefined ? arrive : undefined
            }, ctx);

            return card === undefined
                ? flown
                : flown.then(() => turn(ctx.stage, over, dressed(turnNode(card, place.to.width), seat), place.to, place.to, { duration: TURN, easing: EASE.snap, landed: arrive }).done);
        };

        const dealOut = async (ctx: Ctx) =>
        {
            const order = dealOrder(held);
            const gap = dealGap(order.length);
            const landings: Promise<void>[] = [];

            if (!await pause(DEAL_LEAD, ctx))
            {
                return;
            }

            for (const [at, seat] of order.entries())
            {
                if (slides(at, order.length))
                {
                    sound?.play('card-slide', { gain: 0.7, rate: 0.97 + (at % 3) * 0.04 });
                }

                landings.push(dealTo(seat, at < order.length / HOLE ? 0 : 1, ctx));

                if (at < order.length - 1 && !await pause(gap, ctx))
                {
                    return;
                }
            }

            await Promise.all(landings);
        };

        const layOut = (card: number, slot: number, rest: number, ctx: Ctx) =>
        {
            const from = deckSpot();
            const to = boxOf(find(`.poker-slot:nth-child(${ slot + 1 })`));
            const over = layer;
            const faced = () =>
            {
                air = unturned(air, -1);
                show();
                sound?.play('card-place');
            };

            sound?.play('card-slide', { gain: 0.7 });

            if (over === null || from === null || to === null)
            {
                faced();

                return Promise.resolve();
            }

            return leave(over, cardNode(null, to.width), from, to, { duration: CARD_FLY, easing: EASE.fly, quiet: 'skip' }, ctx)
                .then(() => turn(ctx.stage, over, turnNode(card, to.width), to, to, { duration: TURN, delay: rest, easing: EASE.snap, landed: faced }).done);
        };

        const street = async (cards: readonly number[], next: Felt, ctx: Ctx) =>
        {
            const first = held.board.length;
            const turns: Promise<void>[] = [];

            held = next;
            air = unturned(air, cards.length);
            show();

            for (const [at, card] of cards.entries())
            {
                turns.push(layOut(card, first + at, (cards.length - 1 - at) * BOARD_OUT + at * BOARD_GAP, ctx));

                if (at < cards.length - 1 && !await pause(BOARD_OUT, ctx))
                {
                    return;
                }
            }

            await Promise.all(turns);
        };

        const tableHand = async (seat: number, cards: readonly number[], next: Felt, ctx: Ctx) =>
        {
            const over = layer;
            const backs = seat === mine() ? [] : cards.map((_, nth) => placeOf(seat, nth));

            held = next;
            sound?.play('card-fan', { gain: 0.6 });

            if (over === null || backs.length === 0 || backs.some((back) => back === null || !back.rests))
            {
                show();
                seatChips();
                await pause(CARD_GAP, ctx);

                return;
            }

            air = turning(air, held, seat);
            show();
            seatChips();

            await Promise.all(shownOf(seat, cards).map((face, nth) =>
            {
                const back = backs[nth];
                const up = () =>
                {
                    air = landed(air, seat);
                    show();
                    sparkAt(seat, face.box);
                };

                return back === null
                    ? Promise.resolve()
                    : turn(ctx.stage, over, dressed(turnNode(face.card, face.box.width), seat), back.to, face.box, {
                        duration: TURN,
                        delay: nth * CARD_GAP,
                        easing: EASE.snap,
                        fromRotate: back.tilt,
                        toRotate: face.tilt,
                        landed: up
                    }).done;
            }));

            if (ctx.live())
            {
                air = turned(air, seat);
                show();
                seatChips();
            }
        };

        const payOut = async (move: Told, next: Felt, ctx: Ctx) =>
        {
            const shares = [...sharesOf(held, move)].filter(([, chips]) => chips > 0);
            const from = potSpot();
            const over = layer;
            const seats = held.chairs.length;
            const big = held.blinds.big;
            const won = mine() !== undefined && shares.some(([seat]) => seat === mine());
            const rest = pause(POT_SPAN, ctx);

            held = next;
            air = shares.reduce((now, [seat, chips]) => flying(now, seats, seat, 0, chips), air);
            show();

            if (won)
            {
                sound?.play('hand-won');
            }

            if (over !== null && from !== null)
            {
                await Promise.all(shares.flatMap(([seat, chips]) =>
                {
                    const plate = boxOf(plateOf(seat));

                    return plate === null ? [] : [pour(ctx.stage, over, from, discAt(plate, from), { discs: discsFor(chips, big), duration: POT_FLY, gap: POT_GAP, easing: EASE.fly }).done];
                }));
            }

            if (ctx.live())
            {
                air = shares.reduce((now, [seat, chips]) => flying(now, seats, seat, 0, 0 - chips), air);
                show();
                sound?.play('chips-stack');

                if (won)
                {
                    haptic('hand');
                }
            }

            await rest;
        };

        const rackOff = async (seat: number, ctx: Ctx) =>
        {
            const chips = stackAt(held, seat);
            const plate = boxOf(plateOf(seat));
            const cloth = boxOf(feltNode());
            const like = potSpot();
            const over = layer;

            if (over === null || plate === null || cloth === null || like === null || chips <= 0)
            {
                return;
            }

            const from = centreOf(plate);
            const middle = centreOf(cloth);
            const far = Math.hypot(from.x - middle.x, from.y - middle.y) || 1;
            const reach = plate.height * RACK_OUT;
            const rail = { x: from.x + ((from.x - middle.x) / far) * reach, y: from.y + ((from.y - middle.y) / far) * reach, width: 0, height: 0 };

            await pour(ctx.stage, over, plate, discAt(rail, like), { discs: discsFor(chips, held.blinds.big), duration: RACK, gap: DISC_GAP, easing: EASE.fly, gone: true, chips: chipsAt(seat) }).done;
        };

    /** The reader's own result in the match on the page, or nothing for somebody watching. */
        const ownResult = (won: boolean) => untrack(() => mine() === undefined ? undefined : game().players.find((player) => player.seat === mine())?.result ?? (won ? 'won' : 'lost'));

        const scene = async (move: Told, next: Felt, ctx: Ctx, trail?: Promise<void>[]) =>
        {
            const seat = move.seat ?? -1;
            const mineToo = seat === mine();

            if (move.e === 'blind' || move.e === 'call' || move.e === 'raise' || move.e === 'allin')
            {
                await chipsIn(seat, next, move.e === 'allin', ctx);

                return;
            }

            if (move.e === 'refund')
            {
                await chipsBack(seat, next, ctx);

                return;
            }

            if (move.e === 'board' || move.e === 'show' || move.e === 'pot')
            {
                await gather(ctx);

                if (!ctx.live())
                {
                    return;
                }
            }

            if (move.e === 'deal')
            {
                await newHand(next, ctx);

                return;
            }

            if (move.e === 'board')
            {
                await street(move.cards ?? [], next, ctx);

                return;
            }

            if (move.e === 'show')
            {
                await tableHand(seat, move.cards ?? [], next, ctx);

                return;
            }

            if (move.e === 'pot')
            {
                await payOut(move, next, ctx);

                return;
            }

            if (move.e === 'forfeit')
            {
                await rackOff(seat, ctx);

                if (!ctx.live())
                {
                    return;
                }
            }

            const leaving = inHand(held, seat) && !inHand(next, seat) ? cardsOf(seat) : null;

            held = next;
            show();

            if (leaving !== null)
            {
                const away = sweep(leaving, MUCK, MUCK_GAP, ctx);

                sound?.play('card-gather', { gain: 0.6 });

                if (trail !== undefined)
                {
                    trail.push(away);
                }
                else
                {
                    await away;

                    if (!ctx.live())
                    {
                        return;
                    }
                }
            }

            if (move.e === 'check')
            {
                await knock(seat, ctx);
            }
            else if (move.e === 'bust' && mineToo)
            {
                sound?.play('pass');
                haptic('hit');
            }
            else if (move.e === 'finish')
            {
                if (await pause(WIN_AFTER, ctx))
                {
                    const sting = endCue(ownResult(mineToo));

                    if (sting !== null)
                    {
                        sound?.play(sting);
                    }

                    if (mineToo)
                    {
                        haptic('win');
                    }

                    cheer(move.seat);
                    await ctx.linger(PAUSES.end, WIN_AFTER, true);
                }
            }
        };

        const playedOf = (acts: readonly Act<Told>[]) => staged(acts.flatMap((act) => act.moves));

        const play = async (acts: readonly Act<Told>[], sight: Sight<Felt>, ctx: Ctx) =>
        {
            const moves = playedOf(acts);

            await Promise.resolve();

            const tables = ctx.live() ? through(held, moves, sight.view) : [];
            const from = latest(moves);
            const trail: Promise<void>[] = [];
            let out: Promise<void> | null = null;
            let shown = false;

            if (from > 0 && tables.length > 0)
            {
                layer?.replaceChildren();
                air = STILL;
                held = tables[from - 1];
                show();
            }

            for (let at = from; at < tables.length; at += 1)
            {
                const move = moves[at];

                const hold = heldBefore(shown, move, moves[at - 1]);

                if (move.e !== 'blind' && out !== null)
                {
                    await out;
                    out = null;
                }

                if (hold !== null && ctx.live())
                {
                    await (hold.moment === true ? ctx.linger(hold.ms, hold.least, true) : ctx.linger(untrack(() => myTurn()) ? hold.least : hold.ms, hold.least));
                }

                if (ctx.live())
                {
                    await scene(move, tables[at], ctx, trail);
                }

                if (!ctx.live())
                {
                    return;
                }

                shown = tabling(shown, move);

                if (move.e === 'deal')
                {
                    out = dealOut(ctx);
                }
            }

            if (out !== null)
            {
                await out;
            }

            if (trail.length > 0)
            {
                await Promise.all(trail);
            }
        };

        const mend = () =>
        {
            const sight = sightNow();

            if (presenter?.presenting() !== true)
            {
                setMissed.set(missesOf(game().players));
            }

            if (presenter !== null && !presenter.presenting() && sight !== null)
            {
                reset(sight);
            }
        };

        const staging: Table<Felt, Told> = {
            kind: 'poker',
            history: HISTORY,
            before: (sight) => ({ ...sight, view: before(sight.view) }),
            reset,
            same: level,
            settle: reset,
            play,
            estimate: (acts) =>
            {
                const moves = playedOf(acts);

                return spanOf(moves.slice(latest(moves)), untrack(() => count()));
            }
        };
        createEffect(() => {
            const batch = props.events;

            void game().id;
            void game().rev;

            untrack(() =>
            {
                presenter?.see(batch);
                mend();
                hurry();
            });
        });
        onMount(() => {
            const watcher = typeof ResizeObserver === 'undefined' || root === null ? null : new ResizeObserver(resized);
            const cloth = feltNode();
            const clock = runtime().clock;
            const report = (error: unknown) => console.error(error);
            sound = createSound(untrack(() => settings.settings().sound), 'poker');
            sound.wear(untrack(() => heard()), untrack(() => cheered()));

            const made = createPresenter<Felt, Told>({
                stage: createStage({ clock, quiet: () => device.reducedMotion(), report }),
                clock,
                table: staging,
                sight: () => untrack(sightNow),
                report,
                lead: () => (resultStands ? RESULT_OUT : 0),
                due: () => (over() ? RESULT_WAIT : null),
                opening: enter
            });
            const unwatch = made.watch((busy) =>
            {
                setPresenting.set(busy);
                props.onPresenting?.(busy);

                if (!busy)
                {
                    untrack(mend);
                }
            });

            presenter = made;
            made.frame(root);
            untrack(() => made.see(props.events));
            shape();

            if (watcher !== null && root !== null)
            {
                watcher.observe(root);
            }

            if (watcher !== null && cloth !== null)
            {
                watcher.observe(cloth);
            }

            void document.fonts?.ready.then(reseat);

            return () =>
            {
                watcher?.disconnect();

                if (laying !== 0)
                {
                    cancelAnimationFrame(laying);
                }

                unwatch();
                uncap();
                props.onPresenting?.(false);
                made.dispose();
                presenter = null;
                sound?.dispose();
                sound = null;
                effects?.dispose();
                effects = null;
            };
        });
        const toCall = createMemo(() => view()?.toCall ?? 0);
        const canRaise = createMemo(() =>
        {
            const viewNow = view();
            return acting() && viewNow?.minRaiseTo !== undefined && viewNow?.maxRaiseTo !== undefined;
        });
        const low = createMemo(() => view()?.minRaiseTo ?? 0);
        const high = createMemo(() => view()?.maxRaiseTo ?? 0);
        const highest = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null ? 0 : Math.max(0, ...viewNow.seats.map((row) => row.bet));
        });
        const myRow = createMemo(() => view()?.seats.find((row) => row.seat === viewer()));
        const myChair = createMemo(() => felt().chairs.find((chair) => chair.seat === viewer()));
        const captioned = createMemo(() => settings.settings().hintOutcome);
        // What the hand is worth now sits over the player's two cards whatever the hint settings say; the price of a call stays a hint.
        const holding = createMemo(() => mine() !== undefined ? handOf(felt()) : null);
        const price = createMemo(() =>
        {
            const viewNow = view();
            return viewNow === null || over() || waiting() || !captioned() ? null : priceOf(viewNow, mine());
        });
        const handNamed = createMemo(() => ((): string =>
        {
            const hand = holding();

            if (hand === null)
            {
                return '';
            }

            return locale.t(`helpers.poker.hand.${ hand.category }` as never, {
                top: locale.t(`helpers.poker.rank.one.${ hand.top }` as never),
                tops: locale.t(`helpers.poker.rank.many.${ hand.top }` as never),
                seconds: hand.second === null ? '' : locale.t(`helpers.poker.rank.many.${ hand.second }` as never)
            });
        })());
        const onBoard = createMemo(() => holding()?.board === true);
        const handSays = createMemo(() =>
        {
            const handNamedNow = handNamed();
            return handNamedNow === ''
                ? ''
                : locale.t(onBoard() ? 'helpers.poker.board' : 'helpers.poker.best', { hand: handNamedNow });
        });
        const handBrief = createMemo(() =>
        {
            const handNamedNow = handNamed();
            return onBoard() ? locale.t('helpers.poker.board.brief', { hand: handNamedNow }) : handNamedNow;
        });
        const costSays = createMemo(() =>
        {
            const priceNow = price();
            const chipsNow = chips();
            return priceNow === null
                ? ''
                : locale.t('helpers.poker.cost', { chips: chipsNow(priceNow.chips), pot: chipsNow(priceNow.pot) });
        });
        const answered = createMemo(() =>
        {
            const gameNow = game();
            return `${ gameNow.id } ${ gameNow.rev }`;
        });
        createEffect(() => {
            const floor = low();

            void answered();

            setAmount.set(floor);
            setWager.set(null);
        });
        const chosen = createMemo(() => Math.min(high(), Math.max(low(), amount())));
        const potSized = createMemo(() => (share: number) =>
        {
            const target = highest() + Math.round(((view()?.pot ?? 0) + toCall()) * share);

            return Math.min(high(), Math.max(low(), target));
        });
        const turnSeat = createMemo(() => felt().turn);
        const button = createMemo(() => felt().button);
        const stateOf = createMemo(() => (row: { seat: number; out: boolean; folded: boolean; allIn: boolean }): PlateTag | null =>
        {
            if (row.out)
            {
                return { text: locale.t('poker.out'), tone: 'neutral' };
            }

            if (row.allIn)
            {
                return { text: locale.t('poker.allIn'), tone: 'madder' };
            }

            if (row.folded)
            {
                return { text: locale.t('poker.folded'), tone: 'neutral' };
            }

            const seated = game().players.find((one) => one.seat === row.seat);
            const player = seated === undefined ? undefined : withMisses(seated, missed());

            if (player === undefined || !over() || result())
            {
                return plateTag(locale, player, over());
            }

            const { result: _unshown, ...plain } = player;

            return plateTag(locale, plain, over());
        });
        const ring = createMemo(() => aroundStadium(count(), ratio()));
        const plates = createMemo(() => new Map(felt().chairs.map((row): [number, typeof UNSEATED] =>
        {
            const spot = ring()[(row.seat - viewer() + count()) % count()] ?? UNSEATED;

            return [row.seat, {
                row,
                x: spot.x,
                y: spot.y,
                ux: spot.ux,
                uy: spot.uy,
                lies: spot.lies,
                live: !row.folded && !row.out,
                tag: stateOf()(row)
            }];
        })));
        const chairs = createMemo(() => [...plates().keys()]);
        const matted = createMemo(() => chairs().filter((seat) => matAt(seat) !== null));
        const plateAt = (seat: number) => plates().get(seat) ?? UNSEATED;
        const betOn = createMemo(() => (seat: number) =>
        {
            const lying = plateAt(seat).row.bet;

            return lying > 0 ? lying : (coming()[seat] ?? 0);
        });
        const placed = (seat: number) =>
        {
            const { x, y, ux, uy } = plateAt(seat);

            return `--x: ${ x.toFixed(2) }; --y: ${ y.toFixed(2) }; --ux: ${ ux.toFixed(3) }; --uy: ${ uy.toFixed(3) }`;
        };
        createEffect(() => {
            void plates();

            untrack(reseat);
        });
        const seated = createMemo(() => view() !== null);
        const playing = createMemo(() => !over());
        const blindsSay = createMemo(() =>
        {
            const chipsNow = chips();
            const feltNow = felt();
            return view() === null ? '' : `${ chipsNow(feltNow.blinds.small) }/${ chipsNow(feltNow.blinds.big) }`;
        });
        const streetSays = createMemo(() => locale.t(`poker.street.${ felt().street }` as never));
        const blindsTold = createMemo(() => { const feltNow = felt(); return view() === null
            ? ''
            : `${ locale.t('poker.blinds') }, ${ streetSays() }, ${ locale.plural('poker.next', feltNow.blinds.next) }, ${ locale.t('poker.hand', { n: locale.n(feltNow.hand) }) }, ${ locale.t('poker.level', { level: locale.n(feltNow.blinds.level) }) }`; });
        const slots = createMemo(() => BOARD_SLOTS.map((slot) => ({ slot, cards: felt().board.slice(slot, slot + 1) })));
        const potSays = createMemo(() => locale.t('poker.pot', { chips: chips()(felt().pot) }));
        const potDiscs = createMemo(() =>
        {
            const feltNow = felt();
            return discsFor(feltNow.pot, feltNow.blinds.big);
        });
        const layers = createMemo(() => felt().pots);
        const sided = createMemo(() => layers().length > 1);
        const potsSay = createMemo(() => locale.list(layers().map((pot, index) => locale.t(index === 0 ? 'poker.main' : 'poker.side', { chips: chips()(pot.amount) }))));
        const lastKnown = createMemo(() => felt().last !== null);
        const lastShown = createMemo(() =>
        {
            const feltNow = felt();
            return feltNow.last === null ? [] : feltNow.last.shown.map((row) => ({ ...row, cards: [...row.cards] }));
        });
        const lastTabled = createMemo(() => lastShown().length > 0);
        const inHole = createMemo(() => between() && lifted() && myTurn() ? (view()?.hole ?? []) : felt().hole);
        const pockets = createMemo(() => POCKETS.map((slot) => ({ slot, cards: inHole().slice(slot, slot + 1) })));
        const handed = createMemo(() =>
        {
            const myChairNow = myChair();
            return view() !== null && !result() && mine() !== undefined && myChairNow !== undefined && !myChairNow.out;
        });
        const opening = createMemo(() => highest() === 0);
        /** One press of − or + moves the amount by a big blind, the unit every bet is counted in. */
        const raiseStep = createMemo(() => Math.max(1, felt().blinds.big));
        const raiseDiscs = createMemo(() => discsFor(chosen(), felt().blinds.big));
        const presets = createMemo(() => { const potSizedNow = potSized(); return [
            { id: 'min', label: locale.t('poker.preset.min'), amount: low() },
            { id: 'half', label: locale.t('poker.preset.half'), amount: potSizedNow(0.5) },
            { id: 'pot', label: locale.t('poker.preset.pot'), amount: potSizedNow(1) },
            { id: 'allin', label: locale.t('poker.preset.allin'), amount: high() }
        ]; });
        const raiseTitle = createMemo(() => locale.t('poker.raise'));
        const raiseSays = createMemo(() => { const chosenNow = chosen(); const highNow = high(); const chipsNow = chips(); return chosenNow >= highNow
            ? locale.t('poker.allin', { chips: chipsNow(highNow) })
            : (opening() ? locale.t('poker.betTo', { chips: chipsNow(chosenNow) }) : locale.t('poker.raiseTo', { chips: chipsNow(chosenNow) })); });
        const rankSays = (card: number) =>
        {
            const rank = rankOf(card);

            return FACE_KEY[rank] === undefined ? locale.n(Number(rank)) : locale.t(FACE_KEY[rank]);
        };

        const cardSays = (card: number) =>
            locale.t('hokm.card', { rank: rankSays(card), suit: locale.t(`hokm.suit.${ suitOf(card) }` as never) });

        const cardsSay = (cards: readonly number[]) => locale.list(cards.map(cardSays));
        const tabledAt = createMemo(() => (seat: number) => { const feltNow = felt(); return inHand(feltNow, seat) ? feltNow.tabled.find((one) => one.seat === seat) : undefined; });
        const openAt = createMemo(() => (seat: number) => (seat === mine() ? NO_CARDS : (tabledAt()(seat)?.cards ?? NO_CARDS)));
        const namedAt = createMemo(() => (seat: number) =>
        {
            const hand = tabledAt()(seat);

            return hand === undefined ? '' : locale.t(`poker.category.${ hand.category }` as never);
        });
        const winners = createMemo(() => winnersOf(felt()));
        const says = createMemo(() => ((): string =>
        {
            if (view() === null)
            {
                return '';
            }

            if (mine() !== undefined && myChair()?.out === true)
            {
                return locale.t('poker.turn.out');
            }

            if (waiting())
            {
                return '';
            }

            if (myTurn())
            {
                return toCall() === 0 ? locale.t('poker.turn.check') : locale.t('poker.turn.call', { chips: chips()(toCall()) });
            }

            return view()!.turn === undefined ? '' : locale.t('match.turn.theirs', { name: nameOf()(view()!.turn!) });
        })());
        const wonLines = createMemo(() => (pots: readonly Paid[], hands: readonly Tabled[]) => pots.map((pot) =>
        {
            const names = locale.list(pot.winners.map(nameOf()));
            const hand = hands.find((row) => pot.winners.includes(row.seat));

            return hand === undefined
                ? locale.t('poker.last.won', { name: names, chips: chips()(pot.amount) })
                : locale.t('poker.last.with', { name: names, chips: chips()(pot.amount), category: locale.t(`poker.category.${ hand.category }` as never) });
        }));
        const lastSays = createMemo(() =>
        {
            const feltNow = felt();
            return feltNow.last === null ? [] : wonLines()(feltNow.last.pots, feltNow.last.shown);
        });
        /*
         * Who took the pot and why, on the table while it holds on its winner: the hand they showed,
         * or that everybody else folded when nobody had to show. It goes with the next deal.
         */
        const wonSays = createMemo(() => felt().paid.map((pot) => { const feltNow = felt(); return feltNow.tabled.length === 0
            ? locale.t('poker.won.folded', { name: locale.list(pot.winners.map(nameOf())), chips: chips()(pot.amount) })
            : wonLines()([pot], feltNow.tabled)[0]; }).join(' '));
        const send = async (verb: PokerVerb, amount?: number) =>
        {
            if (!acting() || board.busy()) return;

            const outcome = await board.play(verb === 'raise' ? { kind: 'poker', verb, amount: amount ?? 0 } : { kind: 'poker', verb });

            if (outcome === 'stale' || outcome === 'failed')
            {
                sound?.play('deny');
                haptic('deny');
            }
        };

        const act = async (verb: 'fold' | 'check' | 'call' | 'allin') =>
        {
            haptic('select');
            setWager.set(null);
            await send(verb);
        };
        const owing = createMemo(() => toCall() > 0);
        const priced = createMemo(() => acting() && costSays() !== '');
        const callAllIn = createMemo(() => owing() && toCall() >= (myRow()?.stack ?? 0));
        const choosing = createMemo(() =>
        {
            const wagerNow = wager();
            return acting() && (wagerNow === 'call' ? callAllIn() : wagerNow === 'raise' && canRaise());
        });
        const ranged = createMemo(() => low() < high());
        const named = createMemo(() => handSays() !== '');
        const callSays = createMemo(() => { const chipsNow = chips(); return callAllIn()
            ? locale.t('poker.callAllIn', { chips: chipsNow(myRow()?.stack ?? 0) })
            : locale.t('poker.call', { chips: chipsNow(toCall()) }); });
        const letGo = (event: PointerEvent) =>
        {
            const on = event.target instanceof Element ? event.target : null;
            const last = root?.querySelector<HTMLDetailsElement>('.poker-last') ?? null;

            if (event.isPrimary && on !== null && root?.contains(on))
            {
                lastPointer = event.pointerType;
            }

            if (last !== null && last.open && on?.closest('.poker-last') == null)
            {
                last.open = false;
            }
        };
        onMount(() => {
            document.addEventListener('pointerdown', letGo, true);

            return () => document.removeEventListener('pointerdown', letGo, true);
        });
        const openWager = (event: MouseEvent, which: 'raise' | 'call') =>
        {
            opener = event.currentTarget as HTMLElement;
            setWager.set(which);
            queueMicrotask(() => root?.querySelector<HTMLElement>('.poker-raise-head button')?.focus({ preventScroll: true }));
        };

        const openStack = (event: MouseEvent) =>
        {
            if (canRaise() && !choosing() && !board.busy())
            {
                openWager(event, 'raise');
            }
        };

        const closeWager = () =>
        {
            setWager.set(null);
            queueMicrotask(() => opener?.focus({ preventScroll: true }));
        };

        const touchPress = (event: MouseEvent) =>
        {
            const input = event.detail === 0 ? '' : lastPointer || (event as PointerEvent).pointerType;
            return input ? input === 'touch' || input === 'pen' : device.coarse();
        };

        const raise = async () =>
        {
            if (!canRaise() || board.busy()) return;
            haptic('select');
            setWager.set(null);

            await (chosen() >= high() ? send('allin') : send('raise', chosen()));
        };

        return h('div',
            {
                class: 'table-stage poker-stage',
                'data-rev': () => props.match.rev,
                'data-presenting': () => presenting() ? 'true' : undefined,
                ref: (element: HTMLDivElement) => root = element
            },
            h('div', { class: 'table-grid poker-grid' },
                Show({
                    get when() { return seated(); },
                    children: () => h('div', { class: 'table-fit' },
                        h('div',
                            {
                                class: 'table-surface poker-table',
                                role: 'group',
                                'aria-label': () => locale.t('poker.table'),
                                'data-seats': () => count()
                            },
                            h('div', { class: 'felt-mats', 'aria-hidden': 'true' },
                                For({
                                    get each() { return matted(); },
                                    key: (seat) => seat,
                                    children: (seat) => h('span',
                                        {
                                            class: 'felt-mat',
                                            'data-seat': () => seat(),
                                            'data-mat': () => matAt(seat()) ?? undefined,
                                            'data-turn': () => !over() && turnSeat() === seat() ? 'true' : undefined,
                                            style: () => placed(seat())
                                        }
                                    )
                                })
                            ),
                            h('div', { class: 'poker-burst', 'aria-hidden': 'true', ref: burstsIn }),
                            Show({
                                get when() { return playing() && wonSays() !== ''; },
                                children: () => h('p', { class: 'poker-won', role: 'status', 'data-won': true },
                                    Icon({ name: 'trophy', get size() { return 16; }, class: 'shrink-0' }),
                                    h('span', {}, () => wonSays())
                                )
                            }),
                            h('div', { class: 'poker-centre' },
                                h('ul', { class: 'poker-board', 'aria-label': () => locale.t('poker.board') },
                                    For({
                                        get each() { return slots(); },
                                        key: (one) => one.slot,
                                        children: (one) => h('li', { class: 'poker-slot' },
                                            For({
                                                get each() { return one().cards; },
                                                key: (card) => card,
                                                children: (card) => h('span',
                                                    { class: 'flex', role: 'img', 'aria-label': () => cardSays(card()) },
                                                    CardFace({ get card() { return card(); } })
                                                )
                                            })
                                        )
                                    })
                                ),
                                h('div', { class: 'poker-tally' },
                                    h('details', { class: 'poker-last', dir: () => locale.dir() },
                                        h('summary', {},
                                            Icon({ name: 'history', get size() { return 13; } }),
                                            h('span', { class: 'sr-only' }, () => locale.t('poker.last'))
                                        ),
                                        h('div', { class: 'poker-last-panel' },
                                            Show({
                                                get when() { return lastKnown(); },
                                                fallback: () => h('p', { class: 'text-ui-xs text-muted' },
                                                    () => locale.t('poker.last.none')
                                                ),
                                                children: () => h('div', { class: 'flex flex-col gap-2' },
                                                    For({
                                                        get each() { return lastSays(); },
                                                        key: (line, index) => `${ index }-${ line }`,
                                                        children: (line) => h('p', { class: 'text-ui-xs font-semibold text-text' },
                                                            () => line()
                                                        )
                                                    }),
                                                    Show({
                                                        get when() { return lastTabled(); },
                                                        children: () => h('ul', { class: 'flex flex-col gap-1.5 [--card-w:1.9rem]' },
                                                            For({
                                                                get each() { return lastShown(); },
                                                                key: (row) => row.seat,
                                                                children: (row) => h('li', { class: 'flex min-w-0 items-center gap-2' },
                                                                    h('span',
                                                                        {
                                                                            class: 'flex gap-0.5',
                                                                            role: 'img',
                                                                            'aria-label': () => cardsSay(row().cards)
                                                                        },
                                                                        For({
                                                                            get each() { return row().cards; },
                                                                            key: (card) => card,
                                                                            children: (card) => h('span', { class: 'flex' },
                                                                                CardFace({
                                                                                    get card() { return card(); }
                                                                                })
                                                                            )
                                                                        })
                                                                    ),
                                                                    h('span',
                                                                        {
                                                                            class: 'min-w-0 truncate text-ui-2xs text-muted',
                                                                            dir: 'auto'
                                                                        },
                                                                        () => nameOf()(row().seat)
                                                                    ),
                                                                    h('span',
                                                                        {
                                                                            class: 'ms-auto shrink-0 text-ui-2xs font-semibold text-text'
                                                                        },
                                                                        () => locale.t(
                                                                            `poker.category.${ row().category }` as never
                                                                        )
                                                                    )
                                                                )
                                                            })
                                                        )
                                                    })
                                                )
                                            })
                                        )
                                    ),
                                    h('p', { class: 'poker-pot' },
                                        h('span',
                                            {
                                                class: 'chip-stack',
                                                'aria-hidden': 'true',
                                                'data-discs': () => potDiscs()
                                            }
                                        ),
                                        h('span', {}, () => potSays())
                                    ),
                                    h('p', { class: 'poker-blinds' },
                                        h('span', { class: 'tally', 'aria-hidden': 'true' }, () => blindsSay()),
                                        h('span', { class: 'sr-only' }, () => blindsTold())
                                    )
                                ),
                                Show({
                                    get when() { return sided(); },
                                    children: () => h('p', { class: 'poker-pots' }, () => potsSay())
                                })
                            ),
                            For({
                                get each() { return chairs(); },
                                key: (seat) => seat,
                                children: (seat) => h('div',
                                    {
                                        class: 'poker-seat',
                                        'data-seat': () => seat(),
                                        'data-bank': () => seat() === mine() && canRaise() && !choosing() && !board.busy()
                                            ? 'true'
                                            : undefined,
                                        'data-lies': () => plateAt(seat()).lies,
                                        'data-backs': () => backsAt(seat()) ?? undefined,
                                        'data-faces': () => facesAt(seat()) ?? undefined,
                                        'data-chips': () => chipsAt(seat()) ?? undefined,
                                        style: () => placed(seat())
                                    },
                                    PokerSeat({
                                        get who() { return whoAt()(seat()); },
                                        get ai() { return game().players.find((player) => player.seat === seat())?.ai; },
                                        get look() { return lookAt(seat()); },
                                        get name() { return nameOf()(seat()); },
                                        get turn() { return !over() && turnSeat() === seat(); },
                                        get own() { return seat() === mine(); },
                                        get remainingMs() { return game().remainingMs; },
                                        get turnMs() { return props.turnMs; },
                                        get dim() { return !plateAt(seat()).live; },
                                        get tag() { return plateAt(seat()).tag?.text; },
                                        get tone() { return plateAt(seat()).tag?.tone; },
                                        get bubble() { return props.speech?.[whoAt()(seat())]; },
                                        get below() { return plateAt(seat()).y < 50; },
                                        get anchor()
                                        {
                                            const seatNow = seat();
                                            return plateAt(seatNow).x > 60
                                                ? 'end'
                                                : plateAt(seatNow).x < 40 ? 'start' : 'centre';
                                        },
                                        get button() { return button() === seat(); },
                                        get stack() { return chips()(plateAt(seat()).row.stack); },
                                        get onBank()
                                        {
                                            return seat() === mine() && canRaise() && !choosing() && !board.busy()
                                                ? openStack
                                                : undefined;
                                        },
                                        get bankLabel() { return raiseTitle(); },
                                        get holds()
                                        {
                                            const seatNow = seat();
                                            return inHand(felt(), seatNow) && seatNow !== mine();
                                        },
                                        get cards() { return HOLE - (arriving()[seat()] ?? 0); },
                                        get shown() { return openAt()(seat()); },
                                        get shownSays() { return cardsSay(openAt()(seat())); },
                                        get named() { return namedAt()(seat()); },
                                        get won() { return winners().includes(seat()); },
                                        get bet()
                                        {
                                            const betOnNow = betOn();
                                            const seatNow = seat();
                                            return betOnNow(seatNow) > 0 ? chips()(betOnNow(seatNow)) : '';
                                        },
                                        get discs() { return discsFor(betOn()(seat()), felt().blinds.big); },
                                        get landing() { return plateAt(seat()).row.bet === 0; }
                                    })
                                )
                            }),
                            h('span',
                                {
                                    class: 'poker-puck',
                                    'data-theme': 'dark',
                                    'aria-hidden': 'true',
                                    'data-seat': () => button()
                                },
                                'D'
                            )
                        ),
                        Show({
                            get when() { return playing(); },
                            children: () => h('p', { class: 'sr-only', 'aria-live': 'polite' }, () => says())
                        })
                    )
                }),
                Show({
                    get when() { return handed(); },
                    children: () => h('div', { class: 'table-hand poker-hand' },
                        Show({
                            get when() { return priced(); },
                            children: () => h('p', { class: 'poker-cost sr-only' }, () => costSays())
                        }),
                        Show({
                            get when() { return choosing(); },
                            children: () => h('div',
                                {
                                    class: 'poker-raise',
                                    role: 'group',
                                    'aria-label': () => wager() === 'call' ? callSays() : raiseTitle(),
                                    'data-all-in': () => wager() === 'call' || chosen() >= high() ? 'true' : undefined,
                                    onKeydown: (event: KeyboardEvent) =>
                                    {
                                        if (event.key === 'Escape') { event.stopPropagation(); closeWager(); }
                                    }
                                },
                                h('div', { class: 'poker-raise-head' },
                                    h('span', { class: 'poker-raise-title' },
                                        () => wager() === 'call' || !ranged() ? locale.t('poker.allIn') : raiseTitle()
                                    ),
                                    IconButton({
                                        icon: 'close',
                                        get label() { return locale.t('common.close'); },
                                        variant: 'ghost',
                                        get tip() { return false; },
                                        get onClick() { return closeWager; }
                                    })
                                ),
                                Show({
                                    get when() { return ranged() && wager() === 'raise'; },
                                    children: () => h('div', { class: 'poker-sizing flex flex-col gap-3' },
                                        h('div', { class: 'poker-raise-amount' },
                                            h('button',
                                                {
                                                    type: 'button',
                                                    class: 'poker-step',
                                                    'aria-label': () => locale.t('poker.raise.less'),
                                                    disabled: () => chosen() <= low(),
                                                    onClick: () => setAmount.set(
                                                        Math.max(low(), chosen() - raiseStep())
                                                    )
                                                },
                                                Icon({ name: 'minus', get size() { return 20; } })
                                            ),
                                            h('output', { class: 'poker-raise-chips', 'aria-live': 'polite' },
                                                h('span',
                                                    {
                                                        class: 'chip-stack',
                                                        'aria-hidden': 'true',
                                                        'data-discs': () => raiseDiscs()
                                                    }
                                                ),
                                                h('span', { class: 'tally' }, () => chips()(chosen()))
                                            ),
                                            h('button',
                                                {
                                                    type: 'button',
                                                    class: 'poker-step',
                                                    'aria-label': () => locale.t('poker.raise.more'),
                                                    disabled: () => chosen() >= high(),
                                                    onClick: () => setAmount.set(
                                                        Math.min(high(), chosen() + raiseStep())
                                                    )
                                                },
                                                Icon({ name: 'add', get size() { return 20; } })
                                            )
                                        ),
                                        h('div', { class: 'flex flex-col gap-1' },
                                            Slider({
                                                get value() { return chosen(); },
                                                get min() { return low(); },
                                                get max() { return high(); },
                                                get step() { return 1; },
                                                get label() { return locale.t('poker.raise.label'); },
                                                get valueText() { return chips()(chosen()); },
                                                onChange: (value) => setAmount.set(Math.round(value))
                                            }),
                                            h('div', { class: 'poker-raise-ends', 'aria-hidden': 'true' },
                                                h('span', { class: 'tally' }, () => chips()(low())),
                                                h('span', { class: 'tally' }, () => chips()(high()))
                                            )
                                        ),
                                        h('div',
                                            {
                                                class: 'poker-presets',
                                                role: 'group',
                                                'aria-label': () => locale.t('poker.raise.label')
                                            },
                                            For({
                                                get each() { return presets(); },
                                                key: (one) => one.id,
                                                children: (one) => h('button',
                                                    {
                                                        type: 'button',
                                                        class: 'poker-preset',
                                                        'data-preset': () => one().id,
                                                        'aria-pressed': () => chosen() === one().amount,
                                                        onClick: () => setAmount.set(one().amount)
                                                    },
                                                    () => one().label
                                                )
                                            })
                                        )
                                    )
                                }),
                                Button({
                                    variant: 'primary',
                                    size: 'lg',
                                    block: true,
                                    class: 'poker-raise-go',
                                    get disabled() { return board.busy(); },
                                    onClick: () => void (wager() === 'call' ? act('call') : raise()),
                                    children: () => wager() === 'call' ? callSays() : raiseSays()
                                })
                            )
                        }),
                        h('div', { class: 'poker-own' },
                            Show({
                                get when() { return named(); },
                                children: () => h('p', { class: 'sr-only' }, () => handSays())
                            }),
                            // Always there, empty between hands, so the row keeps its height whether a hand is named or not.
                            h('p', { class: 'poker-hand-name', 'aria-hidden': 'true' }, () => handBrief()),
                            h('ul',
                                {
                                    class: 'poker-hole',
                                    'aria-label': () => locale.t('poker.hole'),
                                    'data-faces': () => facesAt(mine()) ?? undefined
                                },
                                For({
                                    get each() { return pockets(); },
                                    key: (one) => one.slot,
                                    children: (one) => h('li', { class: 'poker-pocket', onPointermove: leaning, onPointerleave: unlean },
                                        For({
                                            get each() { return one().cards; },
                                            key: (card) => card,
                                            children: (card) => h('span',
                                                { class: 'flex', role: 'img', 'aria-label': () => cardSays(card()) },
                                                CardFace({ get card() { return card(); } })
                                            )
                                        })
                                    )
                                })
                            )
                        ),
                        h('div', { class: 'poker-side', inert: () => choosing() },
                            // All four answers stay in place for a player in the hand; the ones that cannot be given now are greyed.
                            Show({
                                get when() { return mine() !== undefined && myRow() !== undefined; },
                                children: () => h('div', { class: 'poker-acts' },
                                    h('button',
                                        {
                                            type: 'button',
                                            class: 'poker-thing',
                                            disabled: () => !acting() || !owing() || board.busy(),
                                            onClick: () => void act('fold')
                                        },
                                        h('span',
                                            { class: 'poker-disc', 'data-act': 'fold', 'aria-hidden': 'true' },
                                            Icon({ name: 'poker-fold', get size() { return 26; } })
                                        ),
                                        h('span', { class: 'poker-thing-says' }, () => locale.t('poker.fold'))
                                    ),
                                    h('button',
                                        {
                                            type: 'button',
                                            class: 'poker-thing',
                                            disabled: () => !acting() || owing() || board.busy(),
                                            onClick: () => void act('check')
                                        },
                                        h('span',
                                            { class: 'poker-disc', 'data-act': 'check', 'aria-hidden': 'true' },
                                            Icon({ name: 'poker-check', get size() { return 26; } })
                                        ),
                                        h('span', { class: 'poker-thing-says' }, () => locale.t('poker.check'))
                                    ),
                                    h('button',
                                        {
                                            type: 'button',
                                            class: 'poker-thing',
                                            disabled: () => !acting() || !owing() || board.busy(),
                                            onClick: (event: MouseEvent) => callAllIn() && touchPress(event)
                                                ? openWager(event, 'call')
                                                : void act('call')
                                        },
                                        h('span',
                                            { class: 'poker-disc', 'data-act': 'call', 'aria-hidden': 'true' },
                                            Icon({ name: 'poker-call', get size() { return 26; } })
                                        ),
                                        h('span', { class: 'poker-thing-says' }, () => acting() && owing() ? callSays() : locale.t('poker.callBare'))
                                    ),
                                    // All in is the top of the raise: it is offered inside the raise's sheet, not as a button of its own.
                                    h('button',
                                        {
                                            type: 'button',
                                            class: 'poker-thing',
                                            'aria-expanded': () => wager() === 'raise',
                                            disabled: () => !canRaise() || board.busy(),
                                            onClick: (event: MouseEvent) => openWager(event, 'raise')
                                        },
                                        h('span',
                                            { class: 'poker-disc', 'data-act': 'raise', 'aria-hidden': 'true' },
                                            Icon({ name: 'poker-raise', get size() { return 26; } })
                                        ),
                                        h('span', { class: 'poker-thing-says' }, () => locale.t('poker.raise'))
                                    )
                                )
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
