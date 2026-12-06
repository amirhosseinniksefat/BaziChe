import { describe, expect, it } from 'vitest';

import { goalsOf, movedTo, pieceFor } from '../src/engine/ludo/helpers/ludo.ts';
import type { LudoBoard } from '../src/engine/core/match.ts';
import { ludoEngine } from '../../backend/src/contract.ts';
import { ludoApply as apply, ludoCreate as create } from '../../backend/src/contract.ts';
import { FINISHED, RING_STEPS, coloursFor, ringIndex, type LudoColour } from '../../backend/src/contract.ts';
import type { GameEvent, LudoState } from '../../backend/src/contract.ts';

const YARD = [-1, -1, -1, -1];

const HOME = [FINISHED, FINISHED, FINISHED, FINISHED];

const PAIRED = [0, 1, 0, 1];

const position = (pieces: number[][], die: number | null, turn = 0, sixes = die === 6 ? 1 : 0, sides = pieces.map((_, seat) => seat)): LudoState =>
{
    const colours = coloursFor(pieces.length);

    return {
        v: 1,
        game: 'ludo',
        players: pieces.map((row, seat) => ({ seat, colour: colours[seat], pieces: [...row], out: false, side: sides[seat] })),
        turn,
        die,
        sixes,
        rev: 1,
        winner: null
    };
};

const pairs = (pieces: number[][], die: number | null, turn = 0) => position(pieces, die, turn, die === 6 ? 1 : 0, PAIRED);

const boardOf = (state: LudoState, seat: number | null = state.players[state.turn].seat) =>
    ludoEngine.view(state, seat) as LudoBoard;

const moved = (state: LudoState, piece: number) =>
{
    const outcome = apply(state, { kind: 'move', seat: state.players[state.turn].seat, piece });

    if (!outcome.ok)
    {
        throw new Error(outcome.reason);
    }

    return outcome;
};

describe('the board a ludo move leaves', () =>
{
    it('agrees with the engine over whole games at two, three and four', () =>
    {
        let seed = 11;
        const next = () =>
        {
            seed = (seed * 48271) % 2147483647;
            return seed;
        };

        let checked = 0;

        for (const count of [2, 3, 4])
        {
            for (let game = 0; game < 6; game += 1)
            {
                const seats = [0, 1, 2, 3].slice(0, count);
                let state = create(seats, game, seats);

                for (let step = 0; step < 4000 && state.winner === null; step += 1)
                {
                    const seat = state.players[state.turn].seat;

                    if (state.die === null)
                    {
                        const rolled = apply(state, { kind: 'roll', seat, die: next() % 6 + 1 });

                        if (!rolled.ok)
                        {
                            throw new Error(rolled.reason);
                        }

                        state = rolled.state;
                        continue;
                    }

                    const board = boardOf(state);
                    const piece = board.moves[next() % board.moves.length];
                    const ahead = movedTo(board, piece);
                    const after = moved(state, piece);

                    const mineAfter = boardOf(after.state, seat).seats.find((one) => one.seat === seat)!;
                    const guessed = ahead?.seats.find((one) => one.seat === seat);

                    expect(board.controls).toBe(seat);
                    expect(guessed?.tokens.find((token) => token.piece === piece)).toEqual(mineAfter.tokens.find((token) => token.piece === piece));
                    expect(guessed?.home).toBe(mineAfter.home);

                    checked += 1;
                    state = after.state;
                }
            }
        }

        expect(checked).toBeGreaterThan(1000);
    });
});

describe('a tap on any yard token means the yard token the server offered', () =>
{
    it('maps every yard token to the one entry on offer', () =>
    {
        const board = boardOf(position([[-1, 10, -1, -1], YARD], 6));

        expect(board.moves).toEqual([0, 1]);
        expect([0, 2, 3].map((piece) => pieceFor(board, piece))).toEqual([0, 0, 0]);
    });

    it('keeps a token the server offered and refuses one it did not', () =>
    {
        const board = boardOf(position([[-1, 10, 54, -1], YARD], 6));

        expect(pieceFor(board, 1)).toBe(1);
        expect(pieceFor(board, 2)).toBeNull();
    });

    it('maps no yard token without a six, and none for somebody watching', () =>
    {
        const six = position([[-1, 10, -1, -1], YARD], 6);

        expect(pieceFor(boardOf(position([[-1, 10, -1, -1], YARD], 4)), 2)).toBeNull();
        expect(pieceFor(boardOf(six, null), 2)).toBeNull();
    });
});

describe('two against two', () =>
{
    describe('what a move may land on', () =>
    {
        it('does not offer a landing on a partner', () =>
        {
            const state = pairs([[27, 5, -1, -1], YARD, [4, -1, -1, -1], YARD], 3);
            const board = boardOf(state);

            expect(board.moves).toEqual([1]);
            expect(movedTo(board, 0)).toBeNull();
        });

        it('still sends home an opponent it lands on', () =>
        {
            const state = pairs([[27, -1, -1, -1], [17, -1, -1, -1], [10, -1, -1, -1], YARD], 3);

            expect(moved(state, 0).events.map((event) => event.e)).toContain('capture');
        });
    });

    describe('a seat whose four are home', () =>
    {
        it('moves the tokens of its partner: the board ahead and a tap on the yard are theirs', () =>
        {
            const state = pairs([HOME, [25, -1, -1, -1], [10, -1, 20, -1], YARD], 2);
            const board = boardOf(state);
            const ahead = movedTo(board, 0)!;

            expect(board.controls).toBe(2);
            expect(board.moves).toEqual([0, 2]);
            expect(ahead.seats.find((one) => one.seat === 2)!.tokens.find((token) => token.piece === 0)!.at).toBe(12);
            expect(ahead.seats.find((one) => one.seat === 0)).toEqual(board.seats.find((one) => one.seat === 0));
            expect(pieceFor(board, 1)).toBeNull();
        });

        it('brings out a token of its partner onto the partner\'s start square', () =>
        {
            const state = pairs([HOME, YARD, [-1, 10, -1, -1], [13, -1, -1, -1]], 6);
            const board = boardOf(state);

            expect(board.moves).toEqual([0, 1]);
            expect([0, 2, 3].map((piece) => pieceFor(board, piece))).toEqual([0, 0, 0]);
            expect(moved(state, 0).events).toEqual([
                { e: 'enter', seat: 0, owner: 2, piece: 0 }
            ]);
        });
    });

    it('agrees with the engine over whole games and never sends a partner home', () =>
    {
        const TOKEN: readonly GameEvent['e'][] = ['enter', 'step', 'home', 'capture'];
        let seed = 29;
        const next = () =>
        {
            seed = (seed * 48271) % 2147483647;
            return seed;
        };

        let checked = 0;
        let helped = 0;
        let finished = 0;

        for (let game = 0; game < 6; game += 1)
        {
            let state = create([0, 1, 2, 3], game, PAIRED);

            for (let step = 0; step < 12_000 && state.winner === null; step += 1)
            {
                const seat = state.players[state.turn].seat;
                const board = boardOf(state);

                if (state.die === null)
                {
                    const rolled = apply(state, { kind: 'roll', seat, die: next() % 6 + 1 });

                    if (!rolled.ok)
                    {
                        throw new Error(rolled.reason);
                    }

                    state = rolled.state;
                    continue;
                }

                const hand = board.controls;
                const sideOf = (who: number) => board.seats.find((one) => one.seat === who)!.side;
                const piece = board.moves[next() % board.moves.length];
                const ahead = movedTo(board, piece);
                const after = moved(state, piece);

                const theirsAfter = boardOf(after.state, seat).seats.find((one) => one.seat === hand)!;
                const guessed = ahead?.seats.find((one) => one.seat === hand);
                const captures = after.events.filter((event) => event.e === 'capture');

                expect(sideOf(hand)).toBe(sideOf(seat));
                expect(guessed?.tokens.find((token) => token.piece === piece)).toEqual(theirsAfter.tokens.find((token) => token.piece === piece));
                expect(guessed?.home).toBe(theirsAfter.home);
                expect(ahead?.seats.filter((one) => one.seat !== hand)).toEqual(board.seats.filter((one) => one.seat !== hand));
                expect(after.events.filter((event) => TOKEN.includes(event.e)).every((event) => 'owner' in event && event.owner === hand)).toBe(true);

                expect(captures.every((event) => event.e === 'capture' && sideOf(event.victim) !== sideOf(seat)), 'a partner was sent home').toBe(true);

                for (const token of board.seats.find((one) => one.seat === hand)!.tokens)
                {
                    const mapped = pieceFor(board, token.piece);

                    expect(mapped === null || board.moves.includes(mapped)).toBe(true);
                    expect(board.moves.includes(token.piece) ? mapped : token.piece).toBe(token.piece);
                }

                checked += 1;
                helped += hand === seat ? 0 : 1;
                state = after.state;
            }

            finished += state.winner === null ? 0 : 1;
        }

        expect(checked).toBeGreaterThan(1000);
        expect(finished, 'a self-played team game did not end').toBe(6);
        expect(helped, 'no seat ever moved a token of its partner').toBeGreaterThan(0);
    });
});

describe('where each move on offer would end', () =>
{
    const standsOn = (colour: LudoColour, square: number) =>
    {
        for (let progress = 0; progress < RING_STEPS; progress += 1)
        {
            if (ringIndex(colour, progress) === square)
            {
                return progress;
            }
        }

        throw new Error(`no ${ colour } token can stand on ${ square }`);
    };

    it('names a square for every token the server offered, and nothing without a roll or for somebody watching', () =>
    {
        const rolled = position([[10, 20, -1, -1], [5, -1, -1, -1]], 3);

        expect(goalsOf(boardOf(rolled))).toEqual([{ piece: 0, from: 10, to: 13, takes: 0 }, { piece: 1, from: 20, to: 23, takes: 0 }]);
        expect(goalsOf(boardOf(position([[10, 20, -1, -1], [5, -1, -1, -1]], null)))).toEqual([]);
        expect(goalsOf(boardOf(rolled, null))).toEqual([]);
        expect(goalsOf(boardOf(rolled, 1))).toEqual([]);
    });

    it('counts captures and omits occupied stars from the goals', () =>
    {
        const [mine, theirs] = coloursFor(2) as LudoColour[];
        const open = ringIndex(mine, 12);
        const star = ringIndex(mine, 8);

        expect(goalsOf(boardOf(position([[10, -1, -1, -1], [standsOn(theirs, open), -1, -1, -1]], 2)))).toEqual([{ piece: 0, from: 10, to: 12, takes: 1 }]);
        expect(goalsOf(boardOf(position([[5, -1, -1, -1], [standsOn(theirs, star), -1, -1, -1]], 3)))).toEqual([]);
    });

    it('marks an empty start square and ends a home run at home', () =>
    {
        const out = goalsOf(boardOf(position([YARD, YARD], 6)));

        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ from: -1, to: 0, takes: 0 });
        expect(goalsOf(boardOf(position([YARD, [26, -1, -1, -1]], 6)))).toEqual([{ piece: 0, from: -1, to: 0, takes: 1 }]);
        expect(goalsOf(boardOf(position([[FINISHED - 2, FINISHED, FINISHED, FINISHED], [5, -1, -1, -1]], 2)))).toEqual([{ piece: 0, from: FINISHED - 2, to: FINISHED, takes: 0 }]);
    });

    it('agrees with the engine about every move of whole games, alone and two against two', () =>
    {
        let seed = 53;
        const next = () =>
        {
            seed = (seed * 48271) % 2147483647;
            return seed;
        };

        let checked = 0;
        let took = 0;
        let home = 0;

        for (const sides of [[0, 1], [0, 1, 2], [0, 1, 2, 3], PAIRED])
        {
            for (let game = 0; game < 4; game += 1)
            {
                const seats = sides.map((_, seat) => seat);
                let state = create(seats, game, sides);

                for (let step = 0; step < 12_000 && state.winner === null; step += 1)
                {
                    const seat = state.players[state.turn].seat;

                    if (state.die === null)
                    {
                        const rolled = apply(state, { kind: 'roll', seat, die: next() % 6 + 1 });

                        if (!rolled.ok)
                        {
                            throw new Error(rolled.reason);
                        }

                        state = rolled.state;
                        continue;
                    }

                    const board = boardOf(state);
                    const goals = goalsOf(board);

                    expect(goals.map((goal) => goal.piece)).toEqual(board.moves);

                    for (const goal of goals)
                    {
                        const before = board.seats.find((one) => one.seat === board.controls)!.tokens.find((one) => one.piece === goal.piece)!;
                        const after = moved(state, goal.piece);

                        expect(goal.from).toBe(before.at);
                        const token = boardOf(after.state, seat).seats.find((one) => one.seat === board.controls)!.tokens.find((one) => one.piece === goal.piece)!;

                        expect(token.at).toBe(goal.to);
                        expect(after.events.filter((event) => event.e === 'capture')).toHaveLength(goal.takes);

                        checked += 1;
                        took += goal.takes;
                        home += goal.to === FINISHED ? 1 : 0;
                    }

                    state = moved(state, board.moves[next() % board.moves.length]).state;
                }
            }
        }

        expect(checked).toBeGreaterThan(2000);
        expect(took, 'no move on offer ever sent anybody home').toBeGreaterThan(0);
        expect(home, 'no move on offer ever reached home').toBeGreaterThan(0);
    });
});
