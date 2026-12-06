import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'Touchez la case marquée ou déposez-y le pion.',
    'helpers.ludo.touch.pick': 'Touchez ou faites glisser un pion pour voir son trajet.'
};
