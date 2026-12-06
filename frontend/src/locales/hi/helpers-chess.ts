import type { Dictionary } from '../en/index.ts';
import type { helpersChess as reference } from '../en/helpers-chess.ts';

export const helpersChess: Pick<Dictionary, keyof typeof reference> = {
    'helpers.chess.touch.place': '{square} · चिह्नित खाना छुएँ।',
    'helpers.chess.touch.pick': 'संभव चालें देखने के लिए किसी मोहरे पर टैप करें।'
};
