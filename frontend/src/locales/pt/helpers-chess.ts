import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · Toque em uma casa marcada.',
    'helpers.chess.touch.pick': 'Toque em uma peça para ver seus movimentos.'
};
