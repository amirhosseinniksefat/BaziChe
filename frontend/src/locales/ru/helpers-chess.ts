import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · Коснитесь отмеченной клетки.',
    'helpers.chess.touch.pick': 'Коснитесь фигуры, чтобы увидеть её ходы.'
};
