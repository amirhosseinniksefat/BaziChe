import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · المس مربعًا محددًا.',
    'helpers.chess.touch.pick': 'المس قطعة لرؤية نقلاتها.'
};
