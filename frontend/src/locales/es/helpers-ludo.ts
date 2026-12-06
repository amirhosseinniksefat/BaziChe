import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'Toca la casilla marcada o suelta la ficha en ella.',
    'helpers.ludo.touch.pick': 'Toca o arrastra una ficha para ver su recorrido.'
};
