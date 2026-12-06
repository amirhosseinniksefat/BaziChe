import type { Dictionary } from '../en/index.ts';
import type { helpersBackgammon as reference } from '../en/helpers-backgammon.ts';

export const helpersBackgammon: Pick<Dictionary, keyof typeof reference> = {
    'backgammon.hand.select': 'Escolha uma peça',
    'backgammon.hand.to': 'Toque em um destino marcado'
};
