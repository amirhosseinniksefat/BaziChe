import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · İşaretli bir kareye dokun.',
    'helpers.chess.touch.pick': 'Hamlelerini görmek için bir taşa dokun.'
};
