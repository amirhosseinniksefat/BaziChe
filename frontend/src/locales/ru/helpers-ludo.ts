import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'Коснитесь отмеченной клетки или отпустите фишку на ней.',
    'helpers.ludo.touch.pick': 'Коснитесь фишки или потяните её, чтобы увидеть путь.'
};
