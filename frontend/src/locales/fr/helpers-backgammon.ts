import type { Dictionary } from '../en/index.ts';
import type { helpersBackgammon as reference } from '../en/helpers-backgammon.ts';

export const helpersBackgammon: Pick<Dictionary, keyof typeof reference> = {
    'backgammon.hand.select': 'Choisissez un pion',
    'backgammon.hand.to': 'Touchez une destination indiquée'
};
