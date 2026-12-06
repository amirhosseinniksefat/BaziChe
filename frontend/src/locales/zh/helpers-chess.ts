import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · 轻点标记的格子。',
    'helpers.chess.touch.pick': '轻点棋子以查看可走的位置。'
};
