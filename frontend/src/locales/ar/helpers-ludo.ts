import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'المس المربع المحدد أو أفلت البيدق عليه.',
    'helpers.ludo.touch.pick': 'المس البيدق أو اسحبه لرؤية مساره.'
};
