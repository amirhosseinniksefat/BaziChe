import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · Touchez une case marquée.',
    'helpers.chess.touch.pick': 'Touchez une pièce pour voir ses coups possibles.'
};
