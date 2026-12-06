import type { Dictionary } from '../en/index.ts';
import type { helpersBackgammon as reference } from '../en/helpers-backgammon.ts';

export const helpersBackgammon: Pick<Dictionary, keyof typeof reference> = {
    'backgammon.hand.select': 'Elige una ficha',
    'backgammon.hand.to': 'Toca un destino marcado'
};
