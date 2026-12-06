import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · یکی از خانه‌های مشخص‌شده را لمس کن.',
    'helpers.chess.touch.pick': 'برای دیدن حرکت‌ها، یک مهره را لمس کن.'
};
