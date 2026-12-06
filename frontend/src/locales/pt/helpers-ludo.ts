import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'Toque na casa marcada ou solte o peão nela.',
    'helpers.ludo.touch.pick': 'Toque ou arraste um peão para ver o percurso.'
};
