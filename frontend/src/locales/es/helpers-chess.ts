import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · Toca una casilla marcada.',
    'helpers.chess.touch.pick': 'Toca una pieza para ver sus movimientos.'
};
