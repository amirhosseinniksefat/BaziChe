import { FINISHED, RING_STEPS, YARD, cellAt, ringIndex, type LudoColour } from '../../../../../backend/src/contract.ts';
import type { LudoBoard, LudoSeat } from '../../core/match.ts';

const squareOf = (seat: LudoSeat, progress: number) => ringIndex(seat.colour as LudoColour, progress);

const onSquare = (seat: LudoSeat, square: number) =>
    seat.tokens.filter((token) => token.at >= 0 && token.at < RING_STEPS && squareOf(seat, token.at) === square).length;

const standingOn = (board: LudoBoard, side: number, square: number) =>
    board.seats
        .filter((other) => other.side !== side)
        .reduce((count, other) => count + onSquare(other, square), 0);

const landsAt = (at: number, die: number) => (at === YARD ? 0 : at + die);

const landing = (seat: LudoSeat, piece: number, die: number): number | null =>
{
    const token = seat.tokens.find((one) => one.piece === piece);

    if (token === undefined)
    {
        return null;
    }

    return landsAt(token.at, die);
};

const movedBy = (board: LudoBoard) => board.seats.find((one) => one.seat === board.controls);

export function pieceFor(board: LudoBoard, piece: number)
{
    if (board.moves.includes(piece))
    {
        return piece;
    }

    const tokens = movedBy(board)?.tokens ?? [];

    if (tokens.find((token) => token.piece === piece)?.at !== YARD)
    {
        return null;
    }

    return tokens.find((token) => token.at === YARD && board.moves.includes(token.piece))?.piece ?? null;
}

export function movedTo(board: LudoBoard, piece: number): LudoBoard | null
{
    const mover = movedBy(board);
    const to = mover === undefined || board.die === undefined || !board.moves.includes(piece) ? null : landing(mover, piece, board.die);

    if (mover === undefined || to === null || to > FINISHED)
    {
        return null;
    }

    const cell = cellAt(mover.colour as LudoColour, to);
    const next: LudoBoard = {
        ...board,
        moves: [],
        seats: board.seats.map((one) => one.seat !== mover.seat ? one : {
            ...one,
            home: one.home + (to === FINISHED ? 1 : 0),
            tokens: one.tokens.map((token) => token.piece !== piece ? token : {
                piece,
                at: to,
                ...(cell === null ? {} : { cell: { col: cell.col, row: cell.row } })
            })
        })
    };

    delete next.die;

    return next;
}

export function goalsOf(board: LudoBoard)
{
    const mover = movedBy(board);
    const die = board.die;

    if (mover === undefined || die === undefined)
    {
        return [];
    }

    return board.moves.flatMap((piece) =>
    {
        const from = mover.tokens.find((one) => one.piece === piece)?.at;

        if (from === undefined)
        {
            return [];
        }

        const to = landsAt(from, die);
        const takes = to < RING_STEPS ? standingOn(board, mover.side, squareOf(mover, to)) : 0;

        return [{ piece, from, to, takes }];
    });
}
